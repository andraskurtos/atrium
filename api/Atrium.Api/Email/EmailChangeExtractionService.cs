using System.Globalization;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Chat;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Proposals;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Email;

/// <summary>
/// Scans suggestions-enabled mailboxes for calendar/university logistics
/// changes and emits pending <see cref="AgentProposal"/> records through
/// <see cref="ProposalService"/>. Nothing is applied here; approval remains the
/// only write path. Raw message bodies stay in memory for the single LLM call
/// and are never persisted or logged.
/// </summary>
public sealed partial class EmailChangeExtractionService(
    AppDbContext db,
    AiConfigService aiConfigService,
    IImapConnectionService imap,
    SecretProtector secretProtector,
    ProposalService proposals,
    IHttpClientFactory httpClientFactory,
    ILogger<EmailChangeExtractionService> logger,
    TimeProvider? timeProvider = null)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private static readonly JsonSerializerOptions PromptJsonOptions = new(JsonSerializerDefaults.Web);

    private readonly TimeProvider _timeProvider = timeProvider ?? TimeProvider.System;

    private const string ExtractionSystemPrompt =
        "You scan email for calendar and university logistics changes (room changes, moved exams or classes, " +
        "deadline changes, and new events or deadlines). Return STRICT JSON only, with no markdown fences or " +
        "commentary, matching this shape: " +
        "{\"proposals\":[{\"targetType\":\"calendar_event|course|activity_item\",\"action\":\"update|create\"," +
        "\"courseHint\":\"course code or name or null\",\"targetTitleHint\":\"existing item title or null\"," +
        "\"dateHint\":\"YYYY-MM-DD or ISO-8601 date/time or null\",\"confidence\":0.0," +
        "\"changes\":[{\"field\":\"title|location|startAt|endAt|isAllDay|description|notes|name|code|semester|instructor|credits\"," +
        "\"newValue\":\"...\"}],\"sourceEmailIndex\":0,\"snippet\":\"short quote from the email\"}]}. " +
        "Only propose real calendar/university logistics changes. Emit one proposal per distinct change. " +
        "Use field \"location\" for rooms, \"startAt\"/\"endAt\" for dates and times. Omit unchanged fields. " +
        "If you are unsure whether an existing item matches, use action \"create\". " +
        "sourceEmailIndex must be the index of the email that triggered the proposal.";

    private sealed record ExtractionEmail(
        Guid MailboxId,
        string MailboxLabel,
        string SenderName,
        string SenderAddress,
        string Subject,
        DateTimeOffset ReceivedAt,
        string BodyText);

    private sealed record ExtractionActivityRef(
        Guid Id,
        Guid CourseId,
        string? Title,
        string ActivityType);

    private sealed record ExtractionCatalog(
        IReadOnlyList<EmailExtractionEventRef> Events,
        IReadOnlyList<EmailExtractionCourseRef> Courses,
        IReadOnlyList<EmailExtractionActivityItemRef> ActivityItems,
        IReadOnlyList<ExtractionActivityRef> Activities);

    private sealed record PreparedProposal(
        string TargetType,
        Guid? TargetId,
        List<EmailExtractionProposalChange> Changes);

    public async Task<EmailExtractionOutcome> RunAsync(Guid userId, Guid? mailboxId, CancellationToken ct)
    {
        var now = _timeProvider.GetUtcNow();

        var mailboxQuery = db.EmailMailboxes
            .Where(m => m.UserId == userId && m.SuggestionsEnabled);
        if (mailboxId.HasValue)
        {
            mailboxQuery = mailboxQuery.Where(m => m.Id == mailboxId.Value);
        }

        var mailboxes = (await mailboxQuery.ToListAsync(ct))
            .OrderBy(m => m.CreatedAt)
            .ThenBy(m => m.Id)
            .ToList();

        var errors = new List<string>();
        if (mailboxes.Count == 0)
        {
            if (mailboxId.HasValue)
            {
                errors.Add("Mailbox was not found or has suggestions disabled.");
            }

            return new EmailExtractionOutcome(
                true,
                new EmailExtractionRunResponse(0, 0, 0, [], errors),
                null);
        }

        var timezoneId = await db.Users
            .AsNoTracking()
            .Where(u => u.Id == userId)
            .Select(u => u.Timezone)
            .FirstOrDefaultAsync(ct);
        var timeZone = EmailScheduleCalculator.ResolveTimeZone(timezoneId);

        var emails = new List<ExtractionEmail>();
        var touchedMailboxes = new List<EmailMailbox>();
        foreach (var mailbox in mailboxes)
        {
            var password = secretProtector.Unprotect(mailbox.PasswordEncrypted);
            if (password is null)
            {
                errors.Add($"Mailbox '{mailbox.Label}': stored credentials could not be decrypted.");
                LogCredentialsUndecryptable(logger, mailbox.Label);
                continue;
            }

            var since = mailbox.LastSyncAt
                ?? now.AddDays(-EmailExtractionConstants.DefaultInitialSyncDays);
            var fetchResult = await imap.ReadRecentMessagesAsync(
                new ImapConnectionSettings(
                    mailbox.Host,
                    mailbox.Port,
                    mailbox.Username,
                    password,
                    mailbox.UseSsl),
                since,
                EmailConstants.MaxMessagesPerMailbox,
                ct);
            if (!fetchResult.Success || fetchResult.Value is null)
            {
                errors.Add($"Mailbox '{mailbox.Label}': {fetchResult.Error ?? "fetch failed"}");
                LogMailboxFetchFailed(logger, mailbox.Label, fetchResult.Error ?? "unknown error");
                continue;
            }

            touchedMailboxes.Add(mailbox);
            foreach (var message in fetchResult.Value)
            {
                if (message.ReceivedAt < since)
                {
                    continue;
                }

                var senderName = !string.IsNullOrWhiteSpace(message.FromName)
                    ? message.FromName!.Trim()
                    : (!string.IsNullOrWhiteSpace(message.FromAddress) ? message.FromAddress!.Trim() : "Unknown sender");
                var senderAddress = message.FromAddress?.Trim() ?? string.Empty;
                var subject = !string.IsNullOrWhiteSpace(message.Subject)
                    ? message.Subject!.Trim()
                    : "(no subject)";

                emails.Add(new ExtractionEmail(
                    mailbox.Id,
                    mailbox.Label,
                    senderName,
                    senderAddress,
                    subject,
                    message.ReceivedAt,
                    message.BodyText ?? string.Empty));
            }
        }

        emails = emails
            .OrderByDescending(e => e.ReceivedAt)
            .Take(EmailConstants.MaxCandidateMessages)
            .ToList();

        if (emails.Count == 0)
        {
            var emptyResult = new EmailExtractionRunResponse(
                mailboxes.Count,
                0,
                0,
                [],
                errors);
            await MarkRunCompletedAsync(userId, touchedMailboxes, now, ct);
            return new EmailExtractionOutcome(true, emptyResult, null);
        }

        var resolvedModel = await aiConfigService.ResolveFastModelAsync(userId, ct);
        if (!resolvedModel.Success || resolvedModel.Model is null)
        {
            return new EmailExtractionOutcome(
                false,
                null,
                resolvedModel.ErrorMessage ?? "No AI model is configured for change extraction.");
        }

        var catalog = await LoadCatalogAsync(userId, now, ct);
        var payload = await CallExtractionModelAsync(resolvedModel.Model, catalog, emails, timeZone, ct);
        if (payload is null)
        {
            errors.Add("The extraction model returned an invalid response.");
            return new EmailExtractionOutcome(
                true,
                new EmailExtractionRunResponse(mailboxes.Count, emails.Count, 0, [], errors),
                null);
        }

        var pendingKeys = await LoadPendingKeysAsync(userId, ct);
        var proposalIds = new List<Guid>();
        foreach (var modelProposal in payload.Proposals ?? [])
        {
            try
            {
                var proposalId = await ProcessProposalAsync(
                    userId,
                    modelProposal,
                    emails,
                    catalog,
                    timeZone,
                    pendingKeys,
                    errors,
                    ct);
                if (proposalId.HasValue)
                {
                    proposalIds.Add(proposalId.Value);
                }
            }
            catch (ProposalValidationException ex)
            {
                errors.Add($"Skipped a proposal the server rejected: {ex.Message}");
            }
        }

        await MarkRunCompletedAsync(userId, touchedMailboxes, now, ct);

        return new EmailExtractionOutcome(
            true,
            new EmailExtractionRunResponse(
                mailboxes.Count,
                emails.Count,
                proposalIds.Count,
                proposalIds,
                errors),
            null);
    }

    private async Task MarkRunCompletedAsync(
        Guid userId,
        List<EmailMailbox> touchedMailboxes,
        DateTimeOffset now,
        CancellationToken ct)
    {
        var settings = await db.EmailSettings.FirstOrDefaultAsync(s => s.UserId == userId, ct);
        if (settings is null)
        {
            settings = EmailSettings.CreateDefault(userId, now);
            db.EmailSettings.Add(settings);
        }

        settings.ExtractionLastRunAt = now;
        settings.UpdatedAt = now;

        foreach (var mailbox in touchedMailboxes)
        {
            mailbox.LastSyncAt = now;
        }

        await db.SaveChangesAsync(ct);
    }

    private async Task<ExtractionCatalog> LoadCatalogAsync(
        Guid userId,
        DateTimeOffset now,
        CancellationToken ct)
    {
        var windowStart = now.AddDays(-EmailExtractionConstants.CalendarWindowPastDays);
        var windowEnd = now.AddDays(EmailExtractionConstants.CalendarWindowFutureDays);

        var events = (await db.CalendarEvents
                .AsNoTracking()
                .Where(e => e.UserId == userId && !e.IsRecurrenceExceptionDeleted)
                .ToListAsync(ct))
            .Where(e => e.StartAt >= windowStart && e.StartAt <= windowEnd)
            .OrderBy(e => e.StartAt)
            .Take(EmailExtractionConstants.MaxCatalogEvents)
            .ToList();

        var courses = await db.UniversityCourses
            .AsNoTracking()
            .Where(c => c.UserId == userId)
            .OrderBy(c => c.Name)
            .Take(EmailExtractionConstants.MaxCatalogCourses)
            .ToListAsync(ct);

        var items = (await db.UniversityActivityItems
                .AsNoTracking()
                .Include(i => i.Activity)
                .Include(i => i.Course)
                .Include(i => i.CalendarEvent)
                .Where(i => i.UserId == userId)
                .ToListAsync(ct))
            .OrderBy(i => i.CreatedAt)
            .Take(EmailExtractionConstants.MaxCatalogActivityItems)
            .ToList();

        var activities = await db.UniversityCourseActivities
            .AsNoTracking()
            .Where(a => a.UserId == userId)
            .OrderBy(a => a.SortOrder)
            .Select(a => new ExtractionActivityRef(a.Id, a.CourseId, a.Title, a.ActivityType))
            .ToListAsync(ct);

        return new ExtractionCatalog(
            events
                .Select(e => new EmailExtractionEventRef(
                    e.Id,
                    e.Title,
                    e.StartAt,
                    e.EndAt,
                    e.Location,
                    e.Description,
                    e.IsAllDay,
                    e.Timezone))
                .ToList(),
            courses
                .Select(c => new EmailExtractionCourseRef(
                    c.Id,
                    c.Name,
                    c.Code,
                    c.Semester,
                    c.Description,
                    c.Instructor,
                    c.Credits))
                .ToList(),
            items
                .Select(i => new EmailExtractionActivityItemRef(
                    i.Id,
                    i.ActivityId,
                    i.CourseId,
                    i.Course?.Name,
                    i.Course?.Code,
                    i.Title,
                    i.Activity?.Title ?? string.Empty,
                    i.Activity?.ActivityType ?? string.Empty,
                    i.Activity?.DefaultLocation,
                    i.Notes,
                    i.CalendarEventId,
                    i.CalendarEvent?.StartAt,
                    i.CalendarEvent?.EndAt,
                    i.CalendarEvent?.IsAllDay ?? false,
                    i.CalendarEvent?.Timezone,
                    i.CalendarEvent?.Location))
                .ToList(),
            activities);
    }

    private async Task<EmailExtractionModelPayload?> CallExtractionModelAsync(
        ResolvedChatModel model,
        ExtractionCatalog catalog,
        List<ExtractionEmail> emails,
        TimeZoneInfo timeZone,
        CancellationToken ct)
    {
        var url = ResolveChatCompletionsUrl(model.BaseUrl);
        var promptCatalog = new
        {
            events = catalog.Events.Select(e => new
            {
                title = e.Title,
                localDate = FormatLocalDate(e.StartAt, timeZone),
                startAt = FormatLocalDateTime(e.StartAt, timeZone),
                endAt = FormatLocalDateTime(e.EndAt, timeZone),
                location = e.Location,
                description = Truncate(e.Description, EmailExtractionConstants.MaxCatalogTextChars),
                isAllDay = e.IsAllDay,
            }),
            courses = catalog.Courses.Select(c => new
            {
                name = c.Name,
                code = c.Code,
                semester = c.Semester,
                instructor = c.Instructor,
                description = Truncate(c.Description, EmailExtractionConstants.MaxCatalogTextChars),
            }),
            activityItems = catalog.ActivityItems.Select(i => new
            {
                courseName = i.CourseName,
                courseCode = i.CourseCode,
                activityTitle = i.ActivityTitle,
                activityType = i.ActivityType,
                title = i.ItemTitle,
                localDate = i.StartAt.HasValue ? FormatLocalDate(i.StartAt.Value, timeZone) : null,
                startAt = i.StartAt.HasValue ? FormatLocalDateTime(i.StartAt.Value, timeZone) : null,
                endAt = i.EndAt.HasValue ? FormatLocalDateTime(i.EndAt.Value, timeZone) : null,
                location = i.DefaultLocation ?? i.EventLocation,
                notes = Truncate(i.Notes, EmailExtractionConstants.MaxCatalogTextChars),
            }),
        };

        var promptEmails = emails
            .Select((e, index) => new
            {
                index,
                mailboxLabel = e.MailboxLabel,
                senderName = e.SenderName,
                senderAddress = e.SenderAddress,
                subject = e.Subject,
                receivedAt = e.ReceivedAt,
                bodyText = Truncate(e.BodyText, EmailExtractionConstants.MaxExtractionPromptBodyChars),
            })
            .ToList();

        var userContent =
            "Catalog:\n" + JsonSerializer.Serialize(promptCatalog, PromptJsonOptions) +
            "\nEmails:\n" + JsonSerializer.Serialize(promptEmails, PromptJsonOptions);
        var body = new
        {
            model = model.ModelId,
            stream = false,
            messages = new object[]
            {
                new { role = "system", content = ExtractionSystemPrompt },
                new { role = "user", content = userContent },
            },
        };

        try
        {
            var client = httpClientFactory.CreateClient(OpenAiChatService.HttpClientName);
            using var request = new HttpRequestMessage(HttpMethod.Post, url);
            request.Content = new StringContent(
                JsonSerializer.Serialize(body, JsonOptions),
                Encoding.UTF8,
                "application/json");
            if (!string.IsNullOrWhiteSpace(model.ApiKey))
            {
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", model.ApiKey);
            }

            using var response = await client.SendAsync(request, ct);
            var responseText = await response.Content.ReadAsStringAsync(ct);
            if (!response.IsSuccessStatusCode)
            {
                LogExtractionModelHttpFailure(logger, (int)response.StatusCode);
                return null;
            }

            return ParseExtractionResponse(responseText);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            LogExtractionModelCallFailed(logger, ex.Message);
            return null;
        }
    }

    private EmailExtractionModelPayload? ParseExtractionResponse(string responseText)
    {
        var json = responseText;
        try
        {
            using var doc = JsonDocument.Parse(responseText);
            if (doc.RootElement.TryGetProperty("choices", out var choices)
                && choices.ValueKind == JsonValueKind.Array
                && choices.GetArrayLength() > 0
                && choices[0].TryGetProperty("message", out var message)
                && message.TryGetProperty("content", out var content))
            {
                json = content.GetString() ?? responseText;
            }
        }
        catch (JsonException)
        {
            json = responseText;
        }

        json = StripMarkdownFence(json);
        try
        {
            return JsonSerializer.Deserialize<EmailExtractionModelPayload>(json, JsonOptions);
        }
        catch (JsonException)
        {
            LogInvalidExtractionJson(logger);
            return null;
        }
    }

    private async Task<HashSet<string>> LoadPendingKeysAsync(Guid userId, CancellationToken ct)
    {
        var pending = await db.AgentProposals
            .AsNoTracking()
            .Where(p => p.UserId == userId && p.Status == ProposalConstants.StatusPending)
            .ToListAsync(ct);

        var keys = new HashSet<string>(StringComparer.Ordinal);
        foreach (var proposal in pending)
        {
            foreach (var change in ProposalService.ParseChanges(proposal.ChangesJson))
            {
                keys.Add(DedupeKey(
                    proposal.SourceMailboxId,
                    proposal.SourceSubject,
                    proposal.SourceSender,
                    proposal.TargetType,
                    proposal.TargetId,
                    change.Field));
            }
        }

        return keys;
    }

    private static string DedupeKey(
        Guid? mailboxId,
        string? subject,
        string? sender,
        string targetType,
        Guid? targetId,
        string field) =>
        string.Join(
            '|',
            mailboxId?.ToString() ?? string.Empty,
            NormalizeKeyPart(subject),
            NormalizeKeyPart(sender),
            targetType.Trim().ToLowerInvariant(),
            targetId?.ToString() ?? "create",
            field.Trim().ToLowerInvariant());

    private static string NormalizeKeyPart(string? value) =>
        (value ?? string.Empty).Trim().ToLowerInvariant();

    private async Task<Guid?> ProcessProposalAsync(
        Guid userId,
        EmailExtractionModelProposal modelProposal,
        List<ExtractionEmail> emails,
        ExtractionCatalog catalog,
        TimeZoneInfo timeZone,
        HashSet<string> pendingKeys,
        List<string> errors,
        CancellationToken ct)
    {
        if (modelProposal is null)
        {
            return null;
        }

        var targetType = (modelProposal.TargetType ?? string.Empty).Trim().ToLowerInvariant();
        if (!ProposalConstants.ValidTargetTypes.Contains(targetType))
        {
            errors.Add($"Skipped a proposal with unsupported target type '{modelProposal.TargetType}'.");
            return null;
        }

        if (modelProposal.Changes is null || modelProposal.Changes.Count == 0)
        {
            return null;
        }

        var emailIndex = modelProposal.SourceEmailIndex;
        if (emailIndex < 0 || emailIndex >= emails.Count)
        {
            emailIndex = 0;
        }

        var email = emails[emailIndex];
        var action = (modelProposal.Action ?? string.Empty).Trim().ToLowerInvariant();
        var forceCreate = string.Equals(action, "create", StringComparison.Ordinal);

        var courseHint = !string.IsNullOrWhiteSpace(modelProposal.CourseHint)
            ? modelProposal.CourseHint
            : email.Subject;
        var matchedCourse = EmailExtractionMatcher.SelectUniqueCourse(
            catalog.Courses,
            c => c.Name,
            c => c.Code,
            courseHint);

        var hintTitle = !string.IsNullOrWhiteSpace(modelProposal.TargetTitleHint)
            ? modelProposal.TargetTitleHint
            : email.Subject;
        var hintDate = EmailExtractionMatcher.ParseDateHint(modelProposal.DateHint);

        PreparedProposal? prepared;
        if (targetType == ProposalConstants.TargetCalendarEvent)
        {
            var matched = forceCreate
                ? null
                : EmailExtractionMatcher.SelectUniqueMatch(
                    catalog.Events,
                    e => e.Title,
                    e => e.StartAt,
                    hintTitle,
                    hintDate,
                    timeZone);
            prepared = matched is null
                ? BuildEventCreate(modelProposal, hintTitle, hintDate)
                : BuildEventUpdate(matched, modelProposal.Changes);
        }
        else if (targetType == ProposalConstants.TargetActivityItem)
        {
            var candidates = matchedCourse is null
                ? catalog.ActivityItems
                : catalog.ActivityItems.Where(i => i.CourseId == matchedCourse.Id).ToList();
            var matched = forceCreate
                ? null
                : EmailExtractionMatcher.SelectUniqueMatch(
                    candidates,
                    i => i.ItemTitle,
                    i => i.StartAt,
                    hintTitle,
                    hintDate,
                    timeZone);
            prepared = matched is null
                ? BuildActivityCreate(modelProposal, catalog, matchedCourse, hintTitle, hintDate)
                : BuildActivityUpdate(matched, modelProposal.Changes);
        }
        else
        {
            var matched = forceCreate ? null : matchedCourse;
            prepared = matched is null
                ? BuildCourseCreate(modelProposal, matchedCourse, hintTitle)
                : BuildCourseUpdate(matched, modelProposal.Changes);
        }

        if (prepared is null || prepared.Changes.Count == 0)
        {
            return null;
        }

        var sender = !string.IsNullOrWhiteSpace(email.SenderAddress)
            ? email.SenderAddress
            : email.SenderName;
        var subject = Truncate(email.Subject, 300);
        var snippet = !string.IsNullOrWhiteSpace(modelProposal.Snippet)
            ? Truncate(modelProposal.Snippet.Trim(), EmailExtractionConstants.MaxSourceSnippetChars)
            : Truncate(email.Subject, EmailExtractionConstants.MaxSourceSnippetChars);

        var targetTypeFinal = prepared.TargetType;
        var targetId = prepared.TargetId;
        var freshChanges = new List<EmailExtractionProposalChange>();
        var freshKeys = new List<string>();
        foreach (var change in prepared.Changes)
        {
            var key = DedupeKey(
                email.MailboxId,
                subject,
                sender,
                targetTypeFinal,
                targetId,
                change.Field);
            if (pendingKeys.Contains(key))
            {
                continue;
            }

            freshChanges.Add(change);
            freshKeys.Add(key);
        }

        if (freshChanges.Count == 0)
        {
            return null;
        }

        var input = new CreateProposalInput(
            ProposalConstants.SourceEmail,
            email.MailboxId,
            sender,
            subject,
            snippet,
            targetTypeFinal,
            targetId,
            freshChanges
                .Select(c => new ProposalChangeDto(c.Field, c.OldValue, c.NewValue))
                .ToList());
        var created = await proposals.CreateProposalAsync(userId, input, ct);
        foreach (var key in freshKeys)
        {
            pendingKeys.Add(key);
        }

        return created.Id;
    }

    private static PreparedProposal? BuildEventUpdate(
        EmailExtractionEventRef evt,
        List<EmailExtractionModelProposalChange> modelChanges)
    {
        var changes = new List<EmailExtractionProposalChange>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var modelChange in modelChanges)
        {
            var field = EmailExtractionFields.CanonicalEventField(modelChange.Field);
            if (field is null || !seen.Add(field))
            {
                continue;
            }

            var newValue = NormalizeNewValue(field, modelChange.NewValue);
            if (newValue is null)
            {
                continue;
            }

            var oldValue = GetEventOldValue(evt, field);
            if (ValuesEqual(field, oldValue, newValue))
            {
                continue;
            }

            changes.Add(new EmailExtractionProposalChange(field, oldValue, newValue));
        }

        if (changes.Any(c => c.Field == "StartAt") && !changes.Any(c => c.Field == "EndAt"))
        {
            var newStart = ParseDate(changes.First(c => c.Field == "StartAt").NewValue!);
            var duration = evt.EndAt - evt.StartAt;
            if (newStart.HasValue && duration > TimeSpan.Zero)
            {
                var newEnd = FormatDate(newStart.Value + duration);
                var oldEnd = FormatDate(evt.EndAt);
                if (!ValuesEqual("EndAt", oldEnd, newEnd))
                {
                    changes.Add(new EmailExtractionProposalChange("EndAt", oldEnd, newEnd));
                }
            }
        }

        return changes.Count == 0
            ? null
            : new PreparedProposal(ProposalConstants.TargetCalendarEvent, evt.Id, changes);
    }

    private static PreparedProposal? BuildActivityUpdate(
        EmailExtractionActivityItemRef item,
        List<EmailExtractionModelProposalChange> modelChanges)
    {
        var changes = new List<EmailExtractionProposalChange>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var modelChange in modelChanges)
        {
            var field = EmailExtractionFields.CanonicalActivityField(modelChange.Field);
            if (field is null || !seen.Add(field))
            {
                continue;
            }

            var oldValue = GetActivityOldValue(item, field);
            var needsLinkedEvent = field is "StartAt" or "EndAt" or "IsAllDay" or "Timezone";
            if (needsLinkedEvent && item.CalendarEventId is null)
            {
                continue;
            }

            if (field is "StartAt" or "EndAt" && oldValue is null)
            {
                continue;
            }

            var newValue = NormalizeNewValue(field, modelChange.NewValue);
            if (newValue is null || ValuesEqual(field, oldValue, newValue))
            {
                continue;
            }

            changes.Add(new EmailExtractionProposalChange(field, oldValue, newValue));
        }

        if (changes.Any(c => c.Field == "StartAt")
            && !changes.Any(c => c.Field == "EndAt")
            && item.StartAt.HasValue
            && item.EndAt.HasValue)
        {
            var newStart = ParseDate(changes.First(c => c.Field == "StartAt").NewValue!);
            var duration = item.EndAt.Value - item.StartAt.Value;
            if (newStart.HasValue && duration > TimeSpan.Zero)
            {
                var newEnd = FormatDate(newStart.Value + duration);
                var oldEnd = FormatDate(item.EndAt.Value);
                if (!ValuesEqual("EndAt", oldEnd, newEnd))
                {
                    changes.Add(new EmailExtractionProposalChange("EndAt", oldEnd, newEnd));
                }
            }
        }

        return changes.Count == 0
            ? null
            : new PreparedProposal(ProposalConstants.TargetActivityItem, item.Id, changes);
    }

    private static PreparedProposal? BuildCourseUpdate(
        EmailExtractionCourseRef course,
        List<EmailExtractionModelProposalChange> modelChanges)
    {
        var changes = new List<EmailExtractionProposalChange>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var modelChange in modelChanges)
        {
            var field = EmailExtractionFields.CanonicalCourseField(modelChange.Field);
            if (field is null || !seen.Add(field))
            {
                continue;
            }

            var newValue = NormalizeNewValue(field, modelChange.NewValue);
            if (newValue is null)
            {
                continue;
            }

            var oldValue = GetCourseOldValue(course, field);
            if (ValuesEqual(field, oldValue, newValue))
            {
                continue;
            }

            changes.Add(new EmailExtractionProposalChange(field, oldValue, newValue));
        }

        return changes.Count == 0
            ? null
            : new PreparedProposal(ProposalConstants.TargetCourse, course.Id, changes);
    }

    private static PreparedProposal? BuildEventCreate(
        EmailExtractionModelProposal modelProposal,
        string? hintTitle,
        DateTimeOffset? hintDate)
    {
        var fields = new Dictionary<string, string>(StringComparer.Ordinal);
        var order = new List<string>();
        foreach (var modelChange in modelProposal.Changes ?? [])
        {
            var field = EmailExtractionFields.CanonicalEventField(modelChange.Field);
            if (field is null)
            {
                continue;
            }

            var value = NormalizeNewValue(field, modelChange.NewValue);
            if (value is null)
            {
                continue;
            }

            SetField(fields, order, field, value);
        }

        if (!fields.ContainsKey("Title") && !string.IsNullOrWhiteSpace(hintTitle))
        {
            SetField(fields, order, "Title", hintTitle.Trim());
        }

        if (!fields.ContainsKey("StartAt") && hintDate.HasValue)
        {
            SetField(fields, order, "StartAt", FormatDate(hintDate.Value));
        }

        if (!fields.ContainsKey("Title") || !fields.ContainsKey("StartAt"))
        {
            return null;
        }

        DropInvalidEndAt(fields, order);
        return new PreparedProposal(
            ProposalConstants.TargetCalendarEvent,
            null,
            ToChanges(order, fields));
    }

    private static void DropInvalidEndAt(Dictionary<string, string> fields, List<string> order)
    {
        if (!fields.TryGetValue("StartAt", out var startRaw) || !fields.TryGetValue("EndAt", out var endRaw))
        {
            return;
        }

        var start = ParseDate(startRaw);
        var end = ParseDate(endRaw);
        if (start.HasValue && end.HasValue && end.Value < start.Value)
        {
            fields.Remove("EndAt");
            order.Remove("EndAt");
        }
    }

    private static PreparedProposal? BuildCourseCreate(
        EmailExtractionModelProposal modelProposal,
        EmailExtractionCourseRef? matchedCourse,
        string? hintTitle)
    {
        var fields = new Dictionary<string, string>(StringComparer.Ordinal);
        var order = new List<string>();
        foreach (var modelChange in modelProposal.Changes ?? [])
        {
            var field = EmailExtractionFields.CanonicalCourseField(modelChange.Field);
            if (field is null)
            {
                continue;
            }

            var value = NormalizeNewValue(field, modelChange.NewValue);
            if (value is not null)
            {
                SetField(fields, order, field, value);
            }
        }

        if (!fields.ContainsKey("Name"))
        {
            var fallback = matchedCourse?.Name
                ?? (!string.IsNullOrWhiteSpace(modelProposal.CourseHint) ? modelProposal.CourseHint : null)
                ?? hintTitle;
            if (!string.IsNullOrWhiteSpace(fallback))
            {
                SetField(fields, order, "Name", fallback.Trim());
            }
        }

        if (!fields.ContainsKey("Name"))
        {
            return null;
        }

        return new PreparedProposal(
            ProposalConstants.TargetCourse,
            null,
            ToChanges(order, fields));
    }

    private static PreparedProposal? BuildActivityCreate(
        EmailExtractionModelProposal modelProposal,
        ExtractionCatalog catalog,
        EmailExtractionCourseRef? matchedCourse,
        string? hintTitle,
        DateTimeOffset? hintDate)
    {
        var activity = ResolveActivityForCreate(catalog, matchedCourse, hintTitle, modelProposal);
        if (activity is not null)
        {
            var fields = new Dictionary<string, string>(StringComparer.Ordinal);
            var order = new List<string>();
            foreach (var modelChange in modelProposal.Changes ?? [])
            {
                var field = EmailExtractionFields.CanonicalActivityField(modelChange.Field);
                if (field is null)
                {
                    continue;
                }

                var value = NormalizeNewValue(field, modelChange.NewValue);
                if (value is not null)
                {
                    SetField(fields, order, field, value);
                }
            }

            if (!fields.ContainsKey("Title") && !string.IsNullOrWhiteSpace(hintTitle))
            {
                SetField(fields, order, "Title", hintTitle.Trim());
            }

            if (!fields.ContainsKey("StartAt") && hintDate.HasValue)
            {
                SetField(fields, order, "StartAt", FormatDate(hintDate.Value));
            }

            if (fields.ContainsKey("Title"))
            {
                order.Insert(0, "ActivityId");
                fields["ActivityId"] = activity.Id.ToString();
                DropInvalidEndAt(fields, order);
                return new PreparedProposal(
                    ProposalConstants.TargetActivityItem,
                    null,
                    ToChanges(order, fields));
            }
        }

        // No existing activity could be resolved: fall back to a new calendar event.
        return BuildEventCreate(modelProposal, hintTitle, hintDate);
    }

    private static ExtractionActivityRef? ResolveActivityForCreate(
        ExtractionCatalog catalog,
        EmailExtractionCourseRef? matchedCourse,
        string? hintTitle,
        EmailExtractionModelProposal modelProposal)
    {
        if (matchedCourse is null)
        {
            return null;
        }

        var courseActivities = catalog.Activities
            .Where(a => a.CourseId == matchedCourse.Id)
            .ToList();
        if (courseActivities.Count == 1)
        {
            return courseActivities[0];
        }

        if (courseActivities.Count == 0)
        {
            return null;
        }

        var hint = !string.IsNullOrWhiteSpace(hintTitle)
            ? hintTitle
            : modelProposal.TargetTitleHint;
        var activityHint = string.Join(
            ' ',
            new[] { hint, modelProposal.CourseHint }
                .Where(v => !string.IsNullOrWhiteSpace(v)));
        return EmailExtractionMatcher.SelectUniqueCourse(
            courseActivities,
            a => a.Title,
            a => a.ActivityType,
            activityHint);
    }

    private static List<EmailExtractionProposalChange> ToChanges(
        List<string> order,
        Dictionary<string, string> fields) =>
        order
            .Select(field => new EmailExtractionProposalChange(field, null, fields[field]))
            .ToList();

    private static void SetField(
        Dictionary<string, string> fields,
        List<string> order,
        string field,
        string value)
    {
        if (!fields.ContainsKey(field))
        {
            order.Add(field);
        }

        fields[field] = value;
    }

    private static string? GetEventOldValue(EmailExtractionEventRef evt, string field) => field switch
    {
        "Title" => evt.Title,
        "Description" => evt.Description,
        "Location" => evt.Location,
        "StartAt" => FormatDate(evt.StartAt),
        "EndAt" => FormatDate(evt.EndAt),
        "IsAllDay" => FormatBool(evt.IsAllDay),
        "Timezone" => evt.Timezone,
        _ => null,
    };

    private static string? GetActivityOldValue(EmailExtractionActivityItemRef item, string field) => field switch
    {
        "Title" => item.ItemTitle,
        "Notes" => item.Notes,
        "Location" => item.DefaultLocation ?? item.EventLocation,
        "StartAt" => item.StartAt.HasValue ? FormatDate(item.StartAt.Value) : null,
        "EndAt" => item.EndAt.HasValue ? FormatDate(item.EndAt.Value) : null,
        "IsAllDay" => item.CalendarEventId.HasValue ? FormatBool(item.EventIsAllDay) : null,
        "Timezone" => item.EventTimezone,
        _ => null,
    };

    private static string? GetCourseOldValue(EmailExtractionCourseRef course, string field) => field switch
    {
        "Name" => course.Name,
        "Code" => course.Code,
        "Semester" => course.Semester,
        "Description" => course.Description,
        "Instructor" => course.Instructor,
        "Credits" => course.Credits?.ToString("0.############################", CultureInfo.InvariantCulture),
        _ => null,
    };

    private static string? NormalizeNewValue(string field, string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return null;
        }

        if (EmailExtractionFields.IsDateField(field))
        {
            var parsed = ParseDate(raw);
            return parsed.HasValue ? FormatDate(parsed.Value) : null;
        }

        if (EmailExtractionFields.IsBoolField(field))
        {
            var parsed = ParseBool(raw);
            return parsed.HasValue ? FormatBool(parsed.Value) : null;
        }

        if (EmailExtractionFields.IsNumericField(field))
        {
            if (!decimal.TryParse(
                    raw.Trim(),
                    NumberStyles.Number,
                    CultureInfo.InvariantCulture,
                    out var parsed))
            {
                return null;
            }

            return parsed.ToString("0.############################", CultureInfo.InvariantCulture);
        }

        return raw.Trim();
    }

    private static bool ValuesEqual(string field, string? current, string? next)
    {
        var c = current?.Trim() ?? string.Empty;
        var n = next?.Trim() ?? string.Empty;
        if (string.Equals(c, n, StringComparison.Ordinal))
        {
            return true;
        }

        if (EmailExtractionFields.IsDateField(field))
        {
            var currentDate = ParseDate(c);
            var nextDate = ParseDate(n);
            return currentDate.HasValue && nextDate.HasValue &&
                currentDate.Value.ToUniversalTime() == nextDate.Value.ToUniversalTime();
        }

        if (EmailExtractionFields.IsBoolField(field))
        {
            var currentBool = ParseBool(c);
            var nextBool = ParseBool(n);
            return currentBool.HasValue && nextBool.HasValue && currentBool.Value == nextBool.Value;
        }

        if (EmailExtractionFields.IsNumericField(field))
        {
            var currentNumber = decimal.TryParse(c, NumberStyles.Number, CultureInfo.InvariantCulture, out var cn);
            var nextNumber = decimal.TryParse(n, NumberStyles.Number, CultureInfo.InvariantCulture, out var nn);
            return currentNumber && nextNumber && cn == nn;
        }

        return false;
    }

    private static DateTimeOffset? ParseDate(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return null;
        }

        return DateTimeOffset.TryParse(
            raw.Trim(),
            CultureInfo.InvariantCulture,
            DateTimeStyles.AssumeUniversal | DateTimeStyles.AllowWhiteSpaces,
            out var parsed)
            ? parsed
            : null;
    }

    private static bool? ParseBool(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return null;
        }

        var trimmed = raw.Trim();
        if (bool.TryParse(trimmed, out var parsed))
        {
            return parsed;
        }

        return trimmed switch
        {
            "1" or "yes" => true,
            "0" or "no" => false,
            _ => null,
        };
    }

    private static string FormatDate(DateTimeOffset value) =>
        value.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture);

    private static string FormatBool(bool value) => value ? "true" : "false";

    private static string FormatLocalDate(DateTimeOffset value, TimeZoneInfo timeZone) =>
        TimeZoneInfo.ConvertTime(value, timeZone).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static string FormatLocalDateTime(DateTimeOffset value, TimeZoneInfo timeZone) =>
        TimeZoneInfo.ConvertTime(value, timeZone).ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture);

    private static string StripMarkdownFence(string json)
    {
        var trimmed = json.Trim();
        if (trimmed.StartsWith("```", StringComparison.Ordinal))
        {
            var firstNewline = trimmed.IndexOf('\n');
            if (firstNewline >= 0)
            {
                trimmed = trimmed[(firstNewline + 1)..];
            }

            var lastFence = trimmed.LastIndexOf("```", StringComparison.Ordinal);
            if (lastFence >= 0)
            {
                trimmed = trimmed[..lastFence];
            }
        }

        return trimmed.Trim();
    }

    private static string ResolveChatCompletionsUrl(string baseUrl)
    {
        var trimmed = baseUrl.Trim().TrimEnd('/');
        return trimmed.EndsWith("/chat/completions", StringComparison.OrdinalIgnoreCase)
            ? trimmed
            : $"{trimmed}/chat/completions";
    }

    private static string? Truncate(string? value, int maxLen)
    {
        if (string.IsNullOrEmpty(value))
        {
            return value;
        }

        return value.Length <= maxLen ? value : value[..maxLen];
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Email mailbox '{MailboxLabel}' credentials could not be decrypted.")]
    private static partial void LogCredentialsUndecryptable(ILogger logger, string mailboxLabel);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Email mailbox '{MailboxLabel}' fetch failed during extraction: {Error}")]
    private static partial void LogMailboxFetchFailed(ILogger logger, string mailboxLabel, string error);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Extraction model returned HTTP {StatusCode}.")]
    private static partial void LogExtractionModelHttpFailure(ILogger logger, int statusCode);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Extraction model call failed: {Error}")]
    private static partial void LogExtractionModelCallFailed(ILogger logger, string error);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Extraction model returned invalid JSON.")]
    private static partial void LogInvalidExtractionJson(ILogger logger);
}

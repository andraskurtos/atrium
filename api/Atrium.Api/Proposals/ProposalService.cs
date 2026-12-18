using System.Globalization;
using System.Text.Json;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Notifications;
using Atrium.Api.Notifications.Triggers;
using Atrium.Api.University;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Proposals;

public sealed class ProposalService(
    AppDbContext db,
    NotificationDeliveryService delivery,
    PushSubscriptionService pushSubscriptions,
    IPushSender pushSender)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private static readonly HashSet<string> DateFields = new(StringComparer.OrdinalIgnoreCase)
    {
        "StartAt",
        "EndAt",
    };

    private static readonly HashSet<string> BoolFields = new(StringComparer.OrdinalIgnoreCase)
    {
        "IsAllDay",
        "RequiredForSignature",
        "IsCompleted",
    };

    private static readonly HashSet<string> NumericFields = new(StringComparer.OrdinalIgnoreCase)
    {
        "Credits",
        "GradePercent",
        "GradeScore",
        "GradeMaxScore",
        "PassingGradePercent",
        "SequenceNumber",
        "ExamTargetMasteryPercent",
    };

    private sealed record ActivityTarget(
        UniversityActivityItem Item,
        UniversityCourseActivity Activity,
        CalendarEvent? Event);

    private sealed record ActivityCreateParsed(
        Guid ActivityId,
        Guid? CourseId,
        List<ProposalChangeDto> ItemChanges,
        List<ProposalChangeDto> EventChanges);

    public static List<ProposalChangeDto> ParseChanges(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
        {
            return [];
        }

        try
        {
            return JsonSerializer.Deserialize<List<ProposalChangeDto>>(json, JsonOptions) ?? [];
        }
        catch (JsonException)
        {
            return [];
        }
    }

    public static AgentProposalDto ToDto(AgentProposal proposal, IReadOnlyList<ProposalChangeDto>? changes = null) =>
        new(
            proposal.Id,
            proposal.SourceType,
            proposal.SourceMailboxId,
            proposal.SourceSender,
            proposal.SourceSubject,
            proposal.SourceSnippet,
            proposal.TargetType,
            proposal.TargetId,
            changes ?? ParseChanges(proposal.ChangesJson),
            proposal.Status,
            proposal.CreatedAt,
            proposal.ResolvedAt);

    public async Task<AgentProposalDto> CreateProposalAsync(
        Guid userId,
        CreateProposalInput input,
        CancellationToken ct)
    {
        var sourceType = NormalizeSourceType(input.SourceType);
        var targetType = NormalizeTargetType(input.TargetType);
        if (input.SourceMailboxId.HasValue)
        {
            var sourceMailbox = await db.EmailMailboxes
                .AsNoTracking()
                .FirstOrDefaultAsync(
                    m => m.Id == input.SourceMailboxId.Value && m.UserId == userId,
                    ct);
            if (sourceMailbox is null || !sourceMailbox.SuggestionsEnabled)
            {
                throw new ProposalValidationException(
                    "Source mailbox was not found or has suggestions disabled.");
            }
        }

        if (input.Changes is null || input.Changes.Count == 0)
        {
            throw new ProposalValidationException("At least one field change is required.");
        }

        var isCreate = input.TargetId is null;
        List<ProposalChangeDto> normalizedChanges;
        if (isCreate)
        {
            normalizedChanges = NormalizeFields(targetType, input.Changes, isCreate: true);
            ValidateCreateChanges(targetType, normalizedChanges);
        }
        else
        {
            normalizedChanges = await NormalizeUpdateChangesAsync(
                userId,
                targetType,
                input.TargetId!.Value,
                input.Changes,
                ct);
        }

        var now = DateTimeOffset.UtcNow;
        var proposal = new AgentProposal
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            SourceType = sourceType,
            SourceMailboxId = input.SourceMailboxId,
            SourceSender = Truncate(input.SourceSender, 255),
            SourceSubject = Truncate(input.SourceSubject, 300),
            SourceSnippet = Truncate(input.SourceSnippet, 500),
            TargetType = targetType,
            TargetId = input.TargetId,
            ChangesJson = JsonSerializer.Serialize(normalizedChanges, JsonOptions),
            Status = ProposalConstants.StatusPending,
            CreatedAt = now,
            ResolvedAt = null,
        };

        db.AgentProposals.Add(proposal);
        await db.SaveChangesAsync(ct);
        await NotifyProposalCreatedAsync(proposal, ct);
        return ToDto(proposal, normalizedChanges);
    }

    private async Task NotifyProposalCreatedAsync(AgentProposal proposal, CancellationToken ct)
    {
        if (!pushSender.IsConfigured)
        {
            return;
        }

        var preferences = await db.UserPreferences
            .AsNoTracking()
            .FirstOrDefaultAsync(p => p.UserId == proposal.UserId, ct);
        if (preferences is null || !preferences.EnablePushNotifications || !preferences.NotifyProposals)
        {
            return;
        }

        var targets = await pushSubscriptions.ListTargetsAsync(proposal.UserId, ct);
        if (targets.Count == 0)
        {
            return;
        }

        var dedupKey = $"{ProposalNotification.TriggerTypeValue}:{proposal.Id}";
        if (await delivery.HasProducedAsync(proposal.UserId, dedupKey, ct))
        {
            return;
        }

        const string title = "New proposal to review";
        var body = BuildProposalNotificationBody(proposal);
        var payload = new PushPayload(title, body, ProposalNotification.TargetUrl, ProposalNotification.PayloadTag);
        await delivery.DeliverAsync(
            proposal.UserId,
            ProposalNotification.TriggerTypeValue,
            dedupKey,
            title,
            body,
            ProposalNotification.TargetUrl,
            payload,
            targets,
            proposal.CreatedAt,
            ct);
    }

    private static string BuildProposalNotificationBody(AgentProposal proposal)
    {
        var targetLabel = NormalizeTargetType(proposal.TargetType) switch
        {
            ProposalConstants.TargetCalendarEvent => "calendar event",
            ProposalConstants.TargetCourse => "course",
            ProposalConstants.TargetActivityItem => "course activity",
            _ => "record",
        };

        var summary = !string.IsNullOrWhiteSpace(proposal.SourceSubject)
            ? proposal.SourceSubject.Trim()
            : !string.IsNullOrWhiteSpace(proposal.SourceSnippet)
                ? proposal.SourceSnippet.Trim()
                : "Tap to review.";
        var body = $"New pending {targetLabel} proposal: {summary}";
        return body.Length <= 200 ? body : body[..200];
    }

    public async Task<AgentProposalDto> ApproveAsync(Guid userId, Guid proposalId, CancellationToken ct)
    {
        var proposal = await db.AgentProposals
            .FirstOrDefaultAsync(p => p.Id == proposalId && p.UserId == userId, ct)
            ?? throw new KeyNotFoundException();

        if (!string.Equals(proposal.Status, ProposalConstants.StatusPending, StringComparison.OrdinalIgnoreCase))
        {
            throw new ProposalConflictException("Proposal has already been resolved.");
        }

        var changes = ParseChanges(proposal.ChangesJson);
        var now = DateTimeOffset.UtcNow;

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        try
        {
            await ApplyChangesAsync(proposal, changes, userId, now, ct);
            proposal.Status = ProposalConstants.StatusApproved;
            proposal.ResolvedAt = now;
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        catch
        {
            await tx.RollbackAsync(ct);
            throw;
        }

        return ToDto(proposal, changes);
    }

    public async Task<AgentProposalDto> RejectAsync(Guid userId, Guid proposalId, CancellationToken ct)
    {
        var proposal = await db.AgentProposals
            .FirstOrDefaultAsync(p => p.Id == proposalId && p.UserId == userId, ct)
            ?? throw new KeyNotFoundException();

        if (!string.Equals(proposal.Status, ProposalConstants.StatusPending, StringComparison.OrdinalIgnoreCase))
        {
            throw new ProposalConflictException("Proposal has already been resolved.");
        }

        var changes = ParseChanges(proposal.ChangesJson);
        proposal.Status = ProposalConstants.StatusRejected;
        proposal.ResolvedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);
        return ToDto(proposal, changes);
    }

    private async Task ApplyChangesAsync(
        AgentProposal proposal,
        List<ProposalChangeDto> changes,
        Guid userId,
        DateTimeOffset now,
        CancellationToken ct)
    {
        var targetType = NormalizeTargetType(proposal.TargetType);
        if (changes.Count == 0)
        {
            throw new ProposalValidationException("Proposal has no field changes.");
        }

        if (proposal.TargetId is null)
        {
            await ApplyCreateAsync(proposal, targetType, changes, userId, now, ct);
            return;
        }

        var targetId = proposal.TargetId.Value;
        var normalized = NormalizeFields(targetType, changes, isCreate: false);
        switch (targetType)
        {
            case ProposalConstants.TargetCalendarEvent:
            {
                var evt = await db.CalendarEvents
                    .FirstOrDefaultAsync(e => e.Id == targetId && e.UserId == userId, ct)
                    ?? throw new ProposalValidationException("Target calendar event was not found.");
                ApplyEventUpdate(evt, normalized, now);
                break;
            }
            case ProposalConstants.TargetCourse:
            {
                var course = await db.UniversityCourses
                    .FirstOrDefaultAsync(c => c.Id == targetId && c.UserId == userId, ct)
                    ?? throw new ProposalValidationException("Target course was not found.");
                ApplyCourseUpdate(course, normalized, now);
                break;
            }
            case ProposalConstants.TargetActivityItem:
            {
                var item = await db.UniversityActivityItems
                    .Include(i => i.Activity)
                    .Include(i => i.CalendarEvent)
                    .FirstOrDefaultAsync(i => i.Id == targetId && i.UserId == userId, ct)
                    ?? throw new ProposalValidationException("Target activity item was not found.");
                ApplyActivityUpdate(new ActivityTarget(item, item.Activity, item.CalendarEvent), normalized, now);
                break;
            }
            default:
                throw new ProposalValidationException($"Unsupported target type '{targetType}'.");
        }
    }

    private async Task ApplyCreateAsync(
        AgentProposal proposal,
        string targetType,
        List<ProposalChangeDto> changes,
        Guid userId,
        DateTimeOffset now,
        CancellationToken ct)
    {
        var normalized = NormalizeFields(targetType, changes, isCreate: true);
        switch (targetType)
        {
            case ProposalConstants.TargetCalendarEvent:
            {
                var calendars = await Atrium.Api.Endpoints.CalendarEndpoints.EnsureUserCalendarsAsync(db, userId, ct);
                var calendar = calendars
                    .OrderByDescending(c => c.IsDefault)
                    .ThenBy(c => c.CreatedAt)
                    .First();
                var evt = BuildNewCalendarEvent(normalized, calendar, userId, now);
                db.CalendarEvents.Add(evt);
                proposal.TargetId = evt.Id;
                break;
            }
            case ProposalConstants.TargetCourse:
            {
                var course = BuildNewCourse(normalized, userId, now);
                db.UniversityCourses.Add(course);
                proposal.TargetId = course.Id;
                break;
            }
            case ProposalConstants.TargetActivityItem:
            {
                var parsed = ParseActivityCreate(normalized);
                var activity = await db.UniversityCourseActivities
                    .Include(a => a.Course)
                    .FirstOrDefaultAsync(a => a.Id == parsed.ActivityId && a.UserId == userId, ct)
                    ?? throw new ProposalValidationException("Target activity was not found.");
                if (parsed.CourseId.HasValue && parsed.CourseId.Value != activity.CourseId)
                {
                    throw new ProposalValidationException("CourseId does not match the activity's course.");
                }

                var item = new UniversityActivityItem
                {
                    Id = Guid.NewGuid(),
                    ActivityId = activity.Id,
                    CourseId = activity.CourseId,
                    UserId = userId,
                    Title = string.Empty,
                    Activity = activity,
                    CreatedAt = now,
                    UpdatedAt = now,
                };

                foreach (var change in parsed.ItemChanges)
                {
                    SetActivityField(new ActivityTarget(item, activity, null), change.Field, change.NewValue, now);
                }

                if (string.IsNullOrWhiteSpace(item.Title))
                {
                    throw new ProposalValidationException("Field 'Title' is required when creating an activity item.");
                }

                if (parsed.EventChanges.Count > 0)
                {
                    var calendar = await EnsureUniversityCalendarAsync(userId, ct);
                    var linkedEvent = new CalendarEvent
                    {
                        Id = Guid.NewGuid(),
                        CalendarId = calendar.Id,
                        UserId = userId,
                        Title = string.Empty,
                        Timezone = calendar.Timezone,
                        Status = "confirmed",
                        Source = UniversityConstants.CalendarEventSource,
                        CreatedAt = now,
                        UpdatedAt = now,
                    };

                    foreach (var change in parsed.EventChanges)
                    {
                        SetEventField(linkedEvent, change.Field, change.NewValue);
                    }

                    if (linkedEvent.StartAt == default)
                    {
                        throw new ProposalValidationException("Field 'StartAt' is required when proposing a dated activity item.");
                    }

                    if (linkedEvent.EndAt == default)
                    {
                        linkedEvent.EndAt = linkedEvent.StartAt.AddHours(1);
                    }

                    if (linkedEvent.EndAt < linkedEvent.StartAt)
                    {
                        throw new ProposalValidationException("EndAt must be at or after StartAt.");
                    }

                    if (string.IsNullOrWhiteSpace(linkedEvent.Title))
                    {
                        linkedEvent.Title = BuildEventTitle(activity.Course, item.Title);
                    }

                    if (string.IsNullOrWhiteSpace(linkedEvent.Location))
                    {
                        linkedEvent.Location = activity.DefaultLocation;
                    }

                    db.CalendarEvents.Add(linkedEvent);
                    item.CalendarEventId = linkedEvent.Id;
                    item.CalendarEvent = linkedEvent;
                }

                db.UniversityActivityItems.Add(item);
                proposal.TargetId = item.Id;
                break;
            }
            default:
                throw new ProposalValidationException($"Unsupported target type '{targetType}'.");
        }
    }

    private async Task<List<ProposalChangeDto>> NormalizeUpdateChangesAsync(
        Guid userId,
        string targetType,
        Guid targetId,
        IReadOnlyList<ProposalChangeDto> changes,
        CancellationToken ct)
    {
        var normalized = NormalizeFields(targetType, changes, isCreate: false);
        var now = DateTimeOffset.UtcNow;
        switch (targetType)
        {
            case ProposalConstants.TargetCalendarEvent:
            {
                var evt = await db.CalendarEvents
                    .AsNoTracking()
                    .FirstOrDefaultAsync(e => e.Id == targetId && e.UserId == userId, ct)
                    ?? throw new ProposalValidationException("Target calendar event was not found.");
                FillOldValues(normalized, field => GetEventFieldValue(evt, field));
                ApplyEventUpdate(evt, normalized, now);
                return normalized;
            }
            case ProposalConstants.TargetCourse:
            {
                var course = await db.UniversityCourses
                    .AsNoTracking()
                    .FirstOrDefaultAsync(c => c.Id == targetId && c.UserId == userId, ct)
                    ?? throw new ProposalValidationException("Target course was not found.");
                FillOldValues(normalized, field => GetCourseFieldValue(course, field));
                ApplyCourseUpdate(course, normalized, now);
                return normalized;
            }
            case ProposalConstants.TargetActivityItem:
            {
                var item = await db.UniversityActivityItems
                    .AsNoTracking()
                    .Include(i => i.Activity)
                    .Include(i => i.CalendarEvent)
                    .FirstOrDefaultAsync(i => i.Id == targetId && i.UserId == userId, ct)
                    ?? throw new ProposalValidationException("Target activity item was not found.");
                var target = new ActivityTarget(item, item.Activity, item.CalendarEvent);
                FillOldValues(normalized, field => GetActivityFieldValue(target, field));
                ApplyActivityUpdate(target, normalized, now);
                return normalized;
            }
            default:
                throw new ProposalValidationException($"Unsupported target type '{targetType}'.");
        }
    }

    private static void ValidateCreateChanges(string targetType, List<ProposalChangeDto> changes)
    {
        var now = DateTimeOffset.UtcNow;
        switch (targetType)
        {
            case ProposalConstants.TargetCalendarEvent:
                BuildNewCalendarEvent(changes, new UserCalendar { Timezone = "UTC" }, Guid.Empty, now);
                break;
            case ProposalConstants.TargetCourse:
                BuildNewCourse(changes, Guid.Empty, now);
                break;
            case ProposalConstants.TargetActivityItem:
                ParseActivityCreate(changes);
                break;
            default:
                throw new ProposalValidationException($"Unsupported target type '{targetType}'.");
        }
    }

    private static List<ProposalChangeDto> NormalizeFields(
        string targetType,
        IReadOnlyList<ProposalChangeDto> changes,
        bool isCreate)
    {
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var list = new List<ProposalChangeDto>(changes.Count);
        foreach (var change in changes)
        {
            if (change is null)
            {
                throw new ProposalValidationException("Proposal changes cannot contain null entries.");
            }

            var field = CanonicalField(targetType, change.Field, isCreate);
            if (!seen.Add(field))
            {
                throw new ProposalValidationException($"Duplicate field '{field}' in proposal changes.");
            }

            list.Add(new ProposalChangeDto(field, isCreate ? null : change.OldValue, change.NewValue));
        }

        return list;
    }

    private static string CanonicalField(string targetType, string? rawField, bool isCreate)
    {
        var key = (rawField ?? string.Empty).Trim().ToLowerInvariant();
        if (string.IsNullOrEmpty(key))
        {
            throw new ProposalValidationException("Change field cannot be empty.");
        }

        return targetType switch
        {
            ProposalConstants.TargetCalendarEvent => key switch
            {
                "title" => "Title",
                "description" => "Description",
                "location" => "Location",
                "startat" => "StartAt",
                "endat" => "EndAt",
                "isallday" => "IsAllDay",
                "timezone" => "Timezone",
                "status" => "Status",
                _ => throw new ProposalValidationException($"Unknown field '{rawField}' for calendar_event proposals."),
            },
            ProposalConstants.TargetCourse => key switch
            {
                "name" => "Name",
                "code" => "Code",
                "semester" => "Semester",
                "description" => "Description",
                "instructor" => "Instructor",
                "credits" => "Credits",
                "color" => "Color",
                "status" => "Status",
                _ => throw new ProposalValidationException($"Unknown field '{rawField}' for course proposals."),
            },
            ProposalConstants.TargetActivityItem => key switch
            {
                "title" => "Title",
                "theme" => "Theme",
                "notes" => "Notes",
                "sequencenumber" => "SequenceNumber",
                "attendancestatus" => "AttendanceStatus",
                "gradepercent" => "GradePercent",
                "gradescore" => "GradeScore",
                "grademaxscore" => "GradeMaxScore",
                "passinggradepercent" => "PassingGradePercent",
                "requiredforsignature" => "RequiredForSignature",
                "iscompleted" or "completed" => "IsCompleted",
                "examtargetmasterypercent" => "ExamTargetMasteryPercent",
                "startat" => "StartAt",
                "endat" => "EndAt",
                "isallday" => "IsAllDay",
                "timezone" => "Timezone",
                "location" or "room" or "defaultlocation" => "Location",
                "activityid" when isCreate => "ActivityId",
                "courseid" when isCreate => "CourseId",
                _ => throw new ProposalValidationException($"Unknown field '{rawField}' for activity_item proposals."),
            },
            _ => throw new ProposalValidationException($"Unknown target type '{targetType}'."),
        };
    }

    private static void FillOldValues(List<ProposalChangeDto> changes, Func<string, string?> getCurrent)
    {
        for (var i = 0; i < changes.Count; i++)
        {
            var change = changes[i];
            var current = getCurrent(change.Field);
            if (change.OldValue is not null && !ValuesMatch(current, change.OldValue, change.Field))
            {
                throw new ProposalValidationException(
                    $"Old value for '{change.Field}' does not match the current value.");
            }

            changes[i] = change with { OldValue = current };
        }
    }

    private static bool ValuesMatch(string? current, string? supplied, string field)
    {
        var c = current?.Trim() ?? string.Empty;
        var s = supplied?.Trim() ?? string.Empty;
        if (string.Equals(c, s, StringComparison.Ordinal))
        {
            return true;
        }

        if (DateFields.Contains(field) &&
            DateTimeOffset.TryParse(c, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var cd) &&
            DateTimeOffset.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var sd))
        {
            return cd.ToUniversalTime() == sd.ToUniversalTime();
        }

        if (BoolFields.Contains(field) &&
            bool.TryParse(c, out var cb) &&
            bool.TryParse(s, out var sb))
        {
            return cb == sb;
        }

        if (NumericFields.Contains(field) &&
            decimal.TryParse(c, NumberStyles.Number, CultureInfo.InvariantCulture, out var cn) &&
            decimal.TryParse(s, NumberStyles.Number, CultureInfo.InvariantCulture, out var sn))
        {
            return cn == sn;
        }

        return false;
    }

    private static string? GetEventFieldValue(CalendarEvent evt, string field) => field switch
    {
        "Title" => evt.Title,
        "Description" => evt.Description,
        "Location" => evt.Location,
        "StartAt" => FormatValue(evt.StartAt),
        "EndAt" => FormatValue(evt.EndAt),
        "IsAllDay" => FormatValue(evt.IsAllDay),
        "Timezone" => evt.Timezone,
        "Status" => evt.Status,
        _ => throw new ProposalValidationException($"Unknown field '{field}' for calendar_event proposals."),
    };

    private static void SetEventField(CalendarEvent evt, string field, string? value)
    {
        switch (field)
        {
            case "Title":
                evt.Title = RequireNonEmpty(value, field);
                break;
            case "Description":
                evt.Description = NullableText(value);
                break;
            case "Location":
                evt.Location = NullableText(value);
                break;
            case "StartAt":
                evt.StartAt = ParseDate(value, field);
                break;
            case "EndAt":
                evt.EndAt = ParseDate(value, field);
                break;
            case "IsAllDay":
                evt.IsAllDay = ParseBool(value, field);
                break;
            case "Timezone":
                evt.Timezone = NullableText(value);
                break;
            case "Status":
            {
                var status = RequireNonEmpty(value, field).ToLowerInvariant();
                if (status is not ("confirmed" or "tentative" or "cancelled"))
                {
                    throw new ProposalValidationException("Status must be confirmed, tentative, or cancelled.");
                }

                evt.Status = status;
                break;
            }
            default:
                throw new ProposalValidationException($"Unknown field '{field}' for calendar_event proposals.");
        }
    }

    private static void ApplyEventUpdate(CalendarEvent evt, IReadOnlyList<ProposalChangeDto> changes, DateTimeOffset now)
    {
        foreach (var change in changes)
        {
            SetEventField(evt, change.Field, change.NewValue);
        }

        if (evt.StartAt != default && evt.EndAt != default && evt.EndAt < evt.StartAt)
        {
            throw new ProposalValidationException("EndAt must be at or after StartAt.");
        }

        evt.UpdatedAt = now;
    }

    private static CalendarEvent BuildNewCalendarEvent(
        IReadOnlyList<ProposalChangeDto> changes,
        UserCalendar calendar,
        Guid userId,
        DateTimeOffset now)
    {
        var evt = new CalendarEvent
        {
            Id = Guid.NewGuid(),
            CalendarId = calendar.Id,
            UserId = userId,
            Title = string.Empty,
            Status = "confirmed",
            Timezone = calendar.Timezone,
            Source = "Proposal",
            CreatedAt = now,
            UpdatedAt = now,
        };

        ApplyEventUpdate(evt, changes, now);
        if (string.IsNullOrWhiteSpace(evt.Title))
        {
            throw new ProposalValidationException("Field 'Title' is required when creating a calendar event.");
        }

        if (evt.StartAt == default)
        {
            throw new ProposalValidationException("Field 'StartAt' is required when creating a calendar event.");
        }

        if (evt.EndAt == default)
        {
            evt.EndAt = evt.StartAt.AddHours(1);
        }

        if (evt.EndAt < evt.StartAt)
        {
            throw new ProposalValidationException("EndAt must be at or after StartAt.");
        }

        return evt;
    }

    private static string? GetCourseFieldValue(UniversityCourse course, string field) => field switch
    {
        "Name" => course.Name,
        "Code" => course.Code,
        "Semester" => course.Semester,
        "Description" => course.Description,
        "Instructor" => course.Instructor,
        "Credits" => FormatValue(course.Credits),
        "Color" => course.Color,
        "Status" => course.Status,
        _ => throw new ProposalValidationException($"Unknown field '{field}' for course proposals."),
    };

    private static void SetCourseField(UniversityCourse course, string field, string? value)
    {
        switch (field)
        {
            case "Name":
                course.Name = RequireNonEmpty(value, field);
                break;
            case "Code":
                course.Code = NullableText(value);
                break;
            case "Semester":
                course.Semester = NullableText(value);
                break;
            case "Description":
                course.Description = NullableText(value);
                break;
            case "Instructor":
                course.Instructor = NullableText(value);
                break;
            case "Credits":
                course.Credits = ParseNullableDecimal(value, field);
                break;
            case "Color":
            {
                var color = RequireNonEmpty(value, field);
                if (color.Length > 16)
                {
                    throw new ProposalValidationException("Color must be 16 characters or fewer.");
                }

                course.Color = color;
                break;
            }
            case "Status":
            {
                var status = RequireNonEmpty(value, field).ToLowerInvariant();
                if (!UniversityConstants.ValidCourseStatuses.Contains(status))
                {
                    throw new ProposalValidationException("Status must be active, completed, or archived.");
                }

                course.Status = status;
                break;
            }
            default:
                throw new ProposalValidationException($"Unknown field '{field}' for course proposals.");
        }
    }

    private static void ApplyCourseUpdate(UniversityCourse course, IReadOnlyList<ProposalChangeDto> changes, DateTimeOffset now)
    {
        foreach (var change in changes)
        {
            SetCourseField(course, change.Field, change.NewValue);
        }

        course.UpdatedAt = now;
    }

    private static UniversityCourse BuildNewCourse(
        IReadOnlyList<ProposalChangeDto> changes,
        Guid userId,
        DateTimeOffset now)
    {
        var course = new UniversityCourse
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            Name = string.Empty,
            Color = "#3b6ea5",
            Status = "active",
            CreatedAt = now,
            UpdatedAt = now,
        };

        ApplyCourseUpdate(course, changes, now);
        if (string.IsNullOrWhiteSpace(course.Name))
        {
            throw new ProposalValidationException("Field 'Name' is required when creating a course.");
        }

        return course;
    }

    private static string? GetActivityFieldValue(ActivityTarget target, string field) => field switch
    {
        "Title" => target.Item.Title,
        "Theme" => target.Item.Theme,
        "Notes" => target.Item.Notes,
        "SequenceNumber" => FormatValue(target.Item.SequenceNumber),
        "AttendanceStatus" => target.Item.AttendanceStatus,
        "GradePercent" => FormatValue(target.Item.GradePercent),
        "GradeScore" => FormatValue(target.Item.GradeScore),
        "GradeMaxScore" => FormatValue(target.Item.GradeMaxScore),
        "PassingGradePercent" => FormatValue(target.Item.PassingGradePercent),
        "RequiredForSignature" => FormatValue(target.Item.RequiredForSignature),
        "IsCompleted" => FormatValue(target.Item.IsCompleted),
        "ExamTargetMasteryPercent" => FormatValue(target.Item.ExamTargetMasteryPercent),
        "Location" => target.Activity.DefaultLocation ?? target.Event?.Location,
        "StartAt" => target.Event is null ? null : FormatValue(target.Event.StartAt),
        "EndAt" => target.Event is null ? null : FormatValue(target.Event.EndAt),
        "IsAllDay" => target.Event is null ? null : FormatValue(target.Event.IsAllDay),
        "Timezone" => target.Event?.Timezone,
        _ => throw new ProposalValidationException($"Unknown field '{field}' for activity_item proposals."),
    };

    private static void SetActivityField(ActivityTarget target, string field, string? value, DateTimeOffset now)
    {
        switch (field)
        {
            case "Title":
                target.Item.Title = RequireNonEmpty(value, field);
                break;
            case "Theme":
                target.Item.Theme = NullableText(value);
                break;
            case "Notes":
                target.Item.Notes = NullableText(value);
                break;
            case "SequenceNumber":
                target.Item.SequenceNumber = ParseNullableInt(value, field);
                break;
            case "AttendanceStatus":
            {
                var status = RequireNonEmpty(value, field).ToLowerInvariant();
                if (!UniversityConstants.ValidAttendanceStatuses.Contains(status))
                {
                    throw new ProposalValidationException("AttendanceStatus must be pending, attended, missed, or excused.");
                }

                target.Item.AttendanceStatus = status;
                break;
            }
            case "GradePercent":
                target.Item.GradePercent = ParseNullableDecimal(value, field);
                break;
            case "GradeScore":
                target.Item.GradeScore = ParseNullableDecimal(value, field);
                break;
            case "GradeMaxScore":
                target.Item.GradeMaxScore = ParseNullableDecimal(value, field);
                break;
            case "PassingGradePercent":
                target.Item.PassingGradePercent = ParseNullableDecimal(value, field);
                break;
            case "RequiredForSignature":
                target.Item.RequiredForSignature = ParseBool(value, field);
                break;
            case "IsCompleted":
                target.Item.IsCompleted = ParseBool(value, field);
                break;
            case "ExamTargetMasteryPercent":
                target.Item.ExamTargetMasteryPercent = ParseNullableInt(value, field);
                break;
            case "Location":
            {
                var location = NullableText(value);
                target.Activity.DefaultLocation = location;
                target.Activity.UpdatedAt = now;
                if (target.Event is not null)
                {
                    target.Event.Location = location;
                    target.Event.UpdatedAt = now;
                }

                break;
            }
            case "StartAt":
            case "EndAt":
            case "IsAllDay":
            case "Timezone":
                if (target.Event is null)
                {
                    throw new ProposalValidationException(
                        $"Activity item has no linked calendar event for field '{field}'.");
                }

                SetEventField(target.Event, field, value);
                target.Event.UpdatedAt = now;
                break;
            default:
                throw new ProposalValidationException($"Unknown field '{field}' for activity_item proposals.");
        }
    }

    private static void ApplyActivityUpdate(ActivityTarget target, IReadOnlyList<ProposalChangeDto> changes, DateTimeOffset now)
    {
        foreach (var change in changes)
        {
            SetActivityField(target, change.Field, change.NewValue, now);
        }

        if (target.Event is not null &&
            target.Event.StartAt != default &&
            target.Event.EndAt != default &&
            target.Event.EndAt < target.Event.StartAt)
        {
            throw new ProposalValidationException("EndAt must be at or after StartAt.");
        }

        target.Item.UpdatedAt = now;
    }

    private static ActivityCreateParsed ParseActivityCreate(IReadOnlyList<ProposalChangeDto> changes)
    {
        Guid? activityId = null;
        Guid? courseId = null;
        var itemChanges = new List<ProposalChangeDto>();
        var eventChanges = new List<ProposalChangeDto>();

        foreach (var change in changes)
        {
            switch (change.Field)
            {
                case "ActivityId":
                    activityId = ParseGuid(change.NewValue, change.Field);
                    break;
                case "CourseId":
                    courseId = ParseGuid(change.NewValue, change.Field);
                    break;
                case "StartAt":
                case "EndAt":
                case "IsAllDay":
                case "Timezone":
                case "Location":
                    eventChanges.Add(change);
                    break;
                default:
                    itemChanges.Add(change);
                    break;
            }
        }

        if (activityId is null)
        {
            throw new ProposalValidationException("Field 'ActivityId' is required when creating an activity item.");
        }

        var probe = new UniversityActivityItem();
        foreach (var change in itemChanges)
        {
            SetActivityField(new ActivityTarget(probe, new UniversityCourseActivity(), null), change.Field, change.NewValue, DateTimeOffset.UtcNow);
        }

        if (string.IsNullOrWhiteSpace(probe.Title))
        {
            throw new ProposalValidationException("Field 'Title' is required when creating an activity item.");
        }

        if (eventChanges.Count > 0)
        {
            if (!eventChanges.Any(c => c.Field == "StartAt"))
            {
                throw new ProposalValidationException("Field 'StartAt' is required when proposing a dated activity item.");
            }

            var probeEvent = new CalendarEvent();
            foreach (var change in eventChanges)
            {
                SetEventField(probeEvent, change.Field, change.NewValue);
            }

            if (probeEvent.EndAt == default)
            {
                probeEvent.EndAt = probeEvent.StartAt.AddHours(1);
            }

            if (probeEvent.EndAt < probeEvent.StartAt)
            {
                throw new ProposalValidationException("EndAt must be at or after StartAt.");
            }
        }

        return new ActivityCreateParsed(activityId.Value, courseId, itemChanges, eventChanges);
    }

    private async Task<UserCalendar> EnsureUniversityCalendarAsync(Guid userId, CancellationToken ct)
    {
        var calendars = await Atrium.Api.Endpoints.CalendarEndpoints.EnsureUserCalendarsAsync(db, userId, ct);
        var existing = calendars.FirstOrDefault(c =>
            string.Equals(c.Module, UniversityConstants.CalendarModuleKey, StringComparison.OrdinalIgnoreCase));
        if (existing is not null)
        {
            return existing;
        }

        var userTimezone = await db.Users
            .AsNoTracking()
            .Where(u => u.Id == userId)
            .Select(u => u.Timezone)
            .FirstOrDefaultAsync(ct) ?? "UTC";

        var now = DateTimeOffset.UtcNow;
        var uniCalendar = new UserCalendar
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            Name = UniversityConstants.DefaultCalendarName,
            Description = UniversityConstants.DefaultCalendarDescription,
            Color = UniversityConstants.DefaultCalendarColor,
            Timezone = string.IsNullOrWhiteSpace(userTimezone) ? "UTC" : userTimezone,
            IsDefault = false,
            IsVisible = true,
            Module = UniversityConstants.CalendarModuleKey,
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.Calendars.Add(uniCalendar);
        return uniCalendar;
    }

    private static string BuildEventTitle(UniversityCourse course, string itemTitle)
    {
        var prefix = !string.IsNullOrWhiteSpace(course.Code) ? course.Code : course.Name;
        var combined = $"{prefix} · {itemTitle}";
        return combined.Length <= 200 ? combined : combined[..200];
    }

    private static string NormalizeSourceType(string? sourceType)
    {
        var normalized = string.IsNullOrWhiteSpace(sourceType)
            ? ProposalConstants.SourceChat
            : sourceType.Trim().ToLowerInvariant();
        if (!ProposalConstants.ValidSourceTypes.Contains(normalized))
        {
            throw new ProposalValidationException("Source type must be 'email' or 'chat'.");
        }

        return normalized;
    }

    private static string NormalizeTargetType(string? targetType)
    {
        var normalized = (targetType ?? string.Empty).Trim().ToLowerInvariant();
        if (!ProposalConstants.ValidTargetTypes.Contains(normalized))
        {
            throw new ProposalValidationException("Target type must be calendar_event, course, or activity_item.");
        }

        return normalized;
    }

    private static string? FormatValue(object? value) => value switch
    {
        null => null,
        DateTimeOffset dt => dt.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture),
        bool b => b ? "true" : "false",
        decimal d => d.ToString("0.############################", CultureInfo.InvariantCulture),
        int i => i.ToString(CultureInfo.InvariantCulture),
        string s => s,
        Guid g => g.ToString(),
        _ => Convert.ToString(value, CultureInfo.InvariantCulture),
    };

    private static string RequireNonEmpty(string? value, string field)
    {
        var trimmed = value?.Trim();
        if (string.IsNullOrEmpty(trimmed))
        {
            throw new ProposalValidationException($"Field '{field}' cannot be empty.");
        }

        return trimmed;
    }

    private static string? NullableText(string? value)
    {
        var trimmed = value?.Trim();
        return string.IsNullOrEmpty(trimmed) ? null : trimmed;
    }

    private static string? Truncate(string? value, int maxLength)
    {
        var trimmed = NullableText(value);
        if (trimmed is null)
        {
            return null;
        }

        return trimmed.Length <= maxLength ? trimmed : trimmed[..maxLength];
    }

    private static DateTimeOffset ParseDate(string? value, string field)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            throw new ProposalValidationException($"Field '{field}' must be a date/time value.");
        }

        if (!DateTimeOffset.TryParse(
                value.Trim(),
                CultureInfo.InvariantCulture,
                DateTimeStyles.AssumeUniversal | DateTimeStyles.AllowWhiteSpaces,
                out var parsed))
        {
            throw new ProposalValidationException($"Field '{field}' must be a valid date/time.");
        }

        return parsed.ToUniversalTime();
    }

    private static bool ParseBool(string? value, string field)
    {
        var trimmed = value?.Trim();
        if (bool.TryParse(trimmed, out var parsed))
        {
            return parsed;
        }

        if (trimmed is "1")
        {
            return true;
        }

        if (trimmed is "0")
        {
            return false;
        }

        throw new ProposalValidationException($"Field '{field}' must be true or false.");
    }

    private static decimal? ParseNullableDecimal(string? value, string field)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return null;
        }

        if (!decimal.TryParse(value.Trim(), NumberStyles.Number, CultureInfo.InvariantCulture, out var parsed))
        {
            throw new ProposalValidationException($"Field '{field}' must be a number.");
        }

        return parsed;
    }

    private static int? ParseNullableInt(string? value, string field)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return null;
        }

        if (!int.TryParse(value.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out var parsed))
        {
            throw new ProposalValidationException($"Field '{field}' must be an integer.");
        }

        return parsed;
    }

    private static Guid ParseGuid(string? value, string field)
    {
        if (!Guid.TryParse(value?.Trim(), out var parsed))
        {
            throw new ProposalValidationException($"Field '{field}' must be a GUID.");
        }

        return parsed;
    }
}

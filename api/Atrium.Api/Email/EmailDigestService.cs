using System.Globalization;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Chat;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Email;

/// <summary>
/// Produces a date-keyed digest from unread mail in the configured importance
/// window. Only derived item fields (sender/subject/category/urgency/summary)
/// are persisted; raw message bodies stay in memory for the single LLM call.
/// </summary>
public sealed partial class EmailDigestService(
    AppDbContext db,
    AiConfigService aiConfigService,
    IImapConnectionService imap,
    SecretProtector secretProtector,
    IHttpClientFactory httpClientFactory,
    ILogger<EmailDigestService> logger,
    TimeProvider? timeProvider = null)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private static readonly JsonSerializerOptions PromptJsonOptions = new(JsonSerializerDefaults.Web);

    private readonly TimeProvider _timeProvider = timeProvider ?? TimeProvider.System;

    private const string DigestSystemPrompt =
        "You triage email for a personal assistant app. Classify each email into exactly one category: " +
        "newsletter, social, ad, personal, or other. Score urgency from 0 (not important) to 100 " +
        "(urgent action required today). Write a one-sentence summary. Return STRICT JSON only, with no " +
        "markdown fences or commentary, matching this shape: " +
        "{\"overallSummary\":\"...\",\"items\":[{\"index\":0,\"category\":\"newsletter\",\"urgency\":0,\"summary\":\"...\"}]}. " +
        "Include every email index exactly once.";

    private sealed record DigestCandidate(
        Guid MailboxId,
        string MailboxLabel,
        string SenderName,
        string SenderAddress,
        string Subject,
        DateTimeOffset ReceivedAt,
        string BodyText);

    private sealed record DigestModelItem(int Index, string? Category, int Urgency, string? Summary);

    private sealed record DigestModelPayload(string? OverallSummary, List<DigestModelItem>? Items);

    public async Task<EmailDigestResult> GenerateForDateAsync(
        Guid userId,
        DateOnly dateKey,
        string trigger,
        CancellationToken ct)
    {
        var mailboxes = await db.EmailMailboxes
            .Where(m => m.UserId == userId && m.SummariesEnabled)
            .ToListAsync(ct);
        if (mailboxes.Count == 0)
        {
            return new EmailDigestResult(false, null, "No mailboxes with summaries enabled.");
        }

        mailboxes = mailboxes
            .OrderBy(m => m.CreatedAt)
            .ThenBy(m => m.Id)
            .ToList();

        var now = _timeProvider.GetUtcNow();
        var settings = await db.EmailSettings.FirstOrDefaultAsync(s => s.UserId == userId, ct);
        var effectiveSettings = settings ?? EmailSettings.CreateDefault(userId, now);

        var timezoneId = await db.Users
            .AsNoTracking()
            .Where(u => u.Id == userId)
            .Select(u => u.Timezone)
            .FirstOrDefaultAsync(ct);
        var timeZone = EmailScheduleCalculator.ResolveTimeZone(timezoneId);
        var windowDays = Math.Clamp(
            effectiveSettings.ImportanceWindowDays,
            EmailConstants.MinImportanceWindowDays,
            EmailConstants.MaxImportanceWindowDays);
        var window = EmailScheduleCalculator.ResolveWindow(dateKey, windowDays, timeZone);

        var excludedCategories = EmailSettingsMapper
            .ParseExcludedCategories(effectiveSettings.ExcludedCategoriesJson)
            .ToHashSet(StringComparer.Ordinal);

        var candidates = new List<DigestCandidate>();
        var touchedMailboxes = new List<EmailMailbox>();

        foreach (var mailbox in mailboxes)
        {
            var password = secretProtector.Unprotect(mailbox.PasswordEncrypted);
            if (password is null)
            {
                LogCredentialsUndecryptable(logger, mailbox.Label);
                continue;
            }

            var fetchResult = await imap.ReadRecentMessagesAsync(
                new ImapConnectionSettings(
                    mailbox.Host,
                    mailbox.Port,
                    mailbox.Username,
                    password,
                    mailbox.UseSsl),
                window.StartUtc,
                EmailConstants.MaxMessagesPerMailbox,
                ct);
            if (!fetchResult.Success || fetchResult.Value is null)
            {
                LogMailboxFetchFailed(logger, mailbox.Label, fetchResult.Error ?? "unknown error");
                continue;
            }

            touchedMailboxes.Add(mailbox);
            foreach (var message in fetchResult.Value)
            {
                if (message.IsRead)
                {
                    continue;
                }

                if (message.ReceivedAt < window.StartUtc || message.ReceivedAt >= window.EndUtc)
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

                candidates.Add(new DigestCandidate(
                    mailbox.Id,
                    mailbox.Label,
                    senderName,
                    senderAddress,
                    subject,
                    message.ReceivedAt,
                    message.BodyText ?? string.Empty));
            }
        }

        candidates = candidates
            .OrderByDescending(c => c.ReceivedAt)
            .Take(EmailConstants.MaxCandidateMessages)
            .ToList();

        string overallSummary;
        List<EmailDigestItemDto> items;

        if (candidates.Count == 0)
        {
            overallSummary = "No important emails found for this day.";
            items = [];
        }
        else
        {
            var modelResult = await aiConfigService.ResolveFastModelAsync(userId, ct);
            if (!modelResult.Success || modelResult.Model is null)
            {
                return new EmailDigestResult(
                    false,
                    null,
                    modelResult.ErrorMessage ?? "No AI model is configured for the digest.");
            }

            var payload = await CallDigestModelAsync(modelResult.Model, candidates, ct);
            if (payload is null)
            {
                return new EmailDigestResult(false, null, "The digest model returned an invalid response.");
            }

            var mapped = new List<EmailDigestItemDto>();
            foreach (var modelItem in payload.Items ?? [])
            {
                if (modelItem.Index < 0 || modelItem.Index >= candidates.Count)
                {
                    continue;
                }

                var candidate = candidates[modelItem.Index];
                var category = NormalizeCategory(modelItem.Category);
                if (excludedCategories.Contains(category))
                {
                    continue;
                }

                mapped.Add(new EmailDigestItemDto(
                    candidate.SenderName,
                    candidate.SenderAddress,
                    candidate.Subject,
                    category,
                    Math.Clamp(modelItem.Urgency, 0, 100),
                    (modelItem.Summary ?? string.Empty).Trim(),
                    candidate.ReceivedAt,
                    candidate.MailboxLabel));
            }

            items = mapped
                .OrderByDescending(i => i.Urgency)
                .ThenByDescending(i => i.ReceivedAt)
                .Take(EmailConstants.MaxDigestItems)
                .ToList();
            overallSummary = string.IsNullOrWhiteSpace(payload.OverallSummary)
                ? "Digest for " + dateKey.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)
                : payload.OverallSummary.Trim();
        }

        var digest = await db.EmailDigests
            .FirstOrDefaultAsync(d => d.UserId == userId && d.DateKey == dateKey, ct);
        if (digest is null)
        {
            digest = new EmailDigest
            {
                Id = Guid.NewGuid(),
                UserId = userId,
                DateKey = dateKey,
                CreatedAt = now,
            };
            db.EmailDigests.Add(digest);
        }

        digest.OverallSummary = overallSummary;
        digest.ItemsJson = JsonSerializer.Serialize(items, JsonOptions);
        digest.Trigger = trigger;
        digest.GeneratedAt = now;
        digest.UpdatedAt = now;

        if (settings is null)
        {
            settings = EmailSettings.CreateDefault(userId, now);
            db.EmailSettings.Add(settings);
        }

        settings.DigestLastRunAt = now;
        settings.UpdatedAt = now;

        foreach (var mailbox in touchedMailboxes)
        {
            mailbox.LastSyncAt = now;
        }

        await db.SaveChangesAsync(ct);

        return new EmailDigestResult(
            true,
            new EmailDigestDto(
                digest.Id,
                dateKey.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                digest.OverallSummary,
                items,
                digest.GeneratedAt,
                digest.Trigger,
                items.Count),
            null);
    }

    private async Task<DigestModelPayload?> CallDigestModelAsync(
        ResolvedChatModel model,
        List<DigestCandidate> candidates,
        CancellationToken ct)
    {
        var url = ResolveChatCompletionsUrl(model.BaseUrl);
        var promptCandidates = candidates
            .Select((c, index) => new
            {
                index,
                mailboxLabel = c.MailboxLabel,
                senderName = c.SenderName,
                senderAddress = c.SenderAddress,
                subject = c.Subject,
                receivedAt = c.ReceivedAt,
                bodyText = Truncate(c.BodyText, EmailConstants.MaxPromptBodyChars),
            })
            .ToList();

        var userContent = "Emails:\n" + JsonSerializer.Serialize(promptCandidates, PromptJsonOptions);
        var body = new
        {
            model = model.ModelId,
            stream = false,
            messages = new object[]
            {
                new { role = "system", content = DigestSystemPrompt },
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
                LogDigestModelHttpFailure(logger, (int)response.StatusCode);
                return null;
            }

            return ParseDigestResponse(responseText);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            LogDigestModelCallFailed(logger, ex.Message);
            return null;
        }
    }

    private DigestModelPayload? ParseDigestResponse(string responseText)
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
            return JsonSerializer.Deserialize<DigestModelPayload>(json, JsonOptions);
        }
        catch (JsonException)
        {
            LogInvalidDigestJson(logger, Truncate(json, 500));
            return null;
        }
    }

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

    private static string NormalizeCategory(string? category)
    {
        var normalized = (category ?? string.Empty).Trim().ToLowerInvariant();
        return EmailConstants.Categories.Contains(normalized, StringComparer.Ordinal)
            ? normalized
            : "other";
    }

    private static string ResolveChatCompletionsUrl(string baseUrl)
    {
        var trimmed = baseUrl.Trim().TrimEnd('/');
        return trimmed.EndsWith("/chat/completions", StringComparison.OrdinalIgnoreCase)
            ? trimmed
            : $"{trimmed}/chat/completions";
    }

    private static string Truncate(string value, int maxLen) =>
        value.Length <= maxLen ? value : value[..maxLen];

    [LoggerMessage(Level = LogLevel.Warning, Message = "Email mailbox '{MailboxLabel}' credentials could not be decrypted.")]
    private static partial void LogCredentialsUndecryptable(ILogger logger, string mailboxLabel);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Email mailbox '{MailboxLabel}' fetch failed: {Error}")]
    private static partial void LogMailboxFetchFailed(ILogger logger, string mailboxLabel, string error);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Digest model returned HTTP {StatusCode}.")]
    private static partial void LogDigestModelHttpFailure(ILogger logger, int statusCode);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Digest model call failed: {Error}")]
    private static partial void LogDigestModelCallFailed(ILogger logger, string error);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Digest model returned invalid JSON: {Json}")]
    private static partial void LogInvalidDigestJson(ILogger logger, string json);
}

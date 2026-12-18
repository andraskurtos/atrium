namespace Atrium.Api.Email;

public sealed record EmailDigestItemDto(
    string SenderName,
    string SenderAddress,
    string Subject,
    string Category,
    int Urgency,
    string Summary,
    DateTimeOffset ReceivedAt,
    string MailboxLabel);

public sealed record EmailDigestDto(
    Guid Id,
    string DateKey,
    string OverallSummary,
    IReadOnlyList<EmailDigestItemDto> Items,
    DateTimeOffset GeneratedAt,
    string Trigger,
    int ItemCount);

public sealed record RunEmailDigestRequest(string? Date = null);

public sealed record EmailScheduleDto(
    bool Enabled,
    string Frequency,
    int IntervalHours,
    string Time);

public sealed record EmailImportanceDto(
    int WindowDays,
    IReadOnlyList<string> ExcludedCategories);

public sealed record EmailSettingsDto(
    EmailScheduleDto Digest,
    EmailScheduleDto Extraction,
    EmailImportanceDto Importance);

public sealed record UpdateEmailSettingsRequest(
    EmailScheduleDto Digest,
    EmailScheduleDto Extraction,
    EmailImportanceDto Importance);

public sealed record EmailDigestResult(bool Success, EmailDigestDto? Digest, string? Error);

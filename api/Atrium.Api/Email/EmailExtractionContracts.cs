namespace Atrium.Api.Email;

public sealed record RunEmailExtractionRequest(Guid? MailboxId = null);

public sealed record EmailExtractionRunResponse(
    int MailboxesScanned,
    int EmailsScanned,
    int ProposalsCreated,
    IReadOnlyList<Guid> ProposalIds,
    IReadOnlyList<string> Errors);

public sealed record EmailExtractionOutcome(
    bool Success,
    EmailExtractionRunResponse? Result,
    string? Error);

public static class EmailExtractionConstants
{
    public const int CalendarWindowPastDays = 14;
    public const int CalendarWindowFutureDays = 120;
    public const int DefaultInitialSyncDays = 7;
    public const int MaxCatalogEvents = 150;
    public const int MaxCatalogCourses = 100;
    public const int MaxCatalogActivityItems = 150;
    public const int MaxCatalogTextChars = 160;

    public const double MatchThreshold = 0.75;
    public const double AmbiguityMargin = 0.15;
    public const double CourseMatchThreshold = 0.6;
    public const double TitleWeight = 0.6;
    public const double DateWeight = 0.4;

    public const int MaxSourceSnippetChars = 280;
    public const int MaxExtractionPromptBodyChars = 1500;
}

/// <summary>
/// Immutable catalog rows loaded from the database before matching. Kept as
/// plain records so the matching helpers stay free of EF/IO and unit-testable.
/// </summary>
public sealed record EmailExtractionEventRef(
    Guid Id,
    string Title,
    DateTimeOffset StartAt,
    DateTimeOffset EndAt,
    string? Location,
    string? Description,
    bool IsAllDay,
    string? Timezone);

public sealed record EmailExtractionCourseRef(
    Guid Id,
    string Name,
    string? Code,
    string? Semester,
    string? Description,
    string? Instructor,
    decimal? Credits);

public sealed record EmailExtractionActivityItemRef(
    Guid Id,
    Guid ActivityId,
    Guid CourseId,
    string? CourseName,
    string? CourseCode,
    string ItemTitle,
    string ActivityTitle,
    string ActivityType,
    string? DefaultLocation,
    string? Notes,
    Guid? CalendarEventId,
    DateTimeOffset? StartAt,
    DateTimeOffset? EndAt,
    bool EventIsAllDay,
    string? EventTimezone,
    string? EventLocation);

public sealed record EmailExtractionProposalChange(string Field, string? OldValue, string? NewValue);

public sealed record EmailExtractionModelPayload(List<EmailExtractionModelProposal>? Proposals);

public sealed record EmailExtractionModelProposal(
    string? TargetType,
    string? Action,
    string? CourseHint,
    string? TargetTitleHint,
    string? DateHint,
    double Confidence,
    List<EmailExtractionModelProposalChange>? Changes,
    int SourceEmailIndex,
    string? Snippet);

public sealed record EmailExtractionModelProposalChange(
    string? Field,
    string? OldValue,
    string? NewValue);

public sealed record EmailExtractionMatchResult(
    string TargetType,
    Guid? TargetId,
    IReadOnlyList<EmailExtractionProposalChange> Changes,
    string? TargetTitleHint);

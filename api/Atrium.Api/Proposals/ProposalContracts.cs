namespace Atrium.Api.Proposals;

public static class ProposalConstants
{
    public const string SourceEmail = "email";
    public const string SourceChat = "chat";

    public const string TargetCalendarEvent = "calendar_event";
    public const string TargetCourse = "course";
    public const string TargetActivityItem = "activity_item";

    public const string StatusPending = "pending";
    public const string StatusApproved = "approved";
    public const string StatusRejected = "rejected";

    public static readonly IReadOnlySet<string> ValidSourceTypes = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        SourceEmail,
        SourceChat,
    };

    public static readonly IReadOnlySet<string> ValidTargetTypes = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        TargetCalendarEvent,
        TargetCourse,
        TargetActivityItem,
    };

    public static readonly IReadOnlySet<string> ValidStatuses = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        StatusPending,
        StatusApproved,
        StatusRejected,
    };

    /// <summary>Human-readable label for a proposal target type (used in notifications).</summary>
    public static string TargetTypeDisplayLabel(string? targetType) =>
        (targetType ?? string.Empty).Trim().ToLowerInvariant() switch
        {
            TargetCalendarEvent => "calendar event",
            TargetCourse => "course",
            TargetActivityItem => "course activity",
            _ => "record",
        };
}

public sealed record ProposalChangeDto(
    string Field,
    string? OldValue,
    string? NewValue);

public sealed record CreateProposalInput(
    string SourceType,
    Guid? SourceMailboxId,
    string? SourceSender,
    string? SourceSubject,
    string? SourceSnippet,
    string TargetType,
    Guid? TargetId,
    IReadOnlyList<ProposalChangeDto> Changes);

public sealed record AgentProposalDto(
    Guid Id,
    string SourceType,
    Guid? SourceMailboxId,
    string? SourceSender,
    string? SourceSubject,
    string? SourceSnippet,
    string TargetType,
    Guid? TargetId,
    IReadOnlyList<ProposalChangeDto> Changes,
    string Status,
    DateTimeOffset CreatedAt,
    DateTimeOffset? ResolvedAt);

public sealed class ProposalValidationException(string message) : Exception(message);

public sealed class ProposalConflictException(string message) : Exception(message);

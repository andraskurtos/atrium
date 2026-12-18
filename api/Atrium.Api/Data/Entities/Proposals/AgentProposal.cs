namespace Atrium.Api.Data.Entities;

public sealed class AgentProposal
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string SourceType { get; set; } = "chat";
    public Guid? SourceMailboxId { get; set; }
    public string? SourceSender { get; set; }
    public string? SourceSubject { get; set; }
    public string? SourceSnippet { get; set; }
    public string TargetType { get; set; } = string.Empty;
    public Guid? TargetId { get; set; }
    public string ChangesJson { get; set; } = "[]";
    public string Status { get; set; } = "pending";
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset? ResolvedAt { get; set; }

    public User User { get; set; } = null!;
}

namespace Atrium.Api.Data.Entities;

public sealed class LearnPage
{
    public Guid Id { get; set; }
    public Guid LearnSessionId { get; set; }
    public int PageIndex { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Objective { get; set; } = string.Empty;
    public string PrerequisitePageIndicesJson { get; set; } = "[]";
    public string TargetSourceRefsJson { get; set; } = "[]";
    public string Status { get; set; } = "pending";
    public string? MarkdownContent { get; set; }
    public string? ReadAloudScript { get; set; }
    public string? CheckInPrompt { get; set; }
    public string AnalogyConceptIdsJson { get; set; } = "[]";
    public string CitationsJson { get; set; } = "[]";
    public DateTimeOffset UpdatedAt { get; set; }

    public LearnSession LearnSession { get; set; } = null!;
}

namespace Atrium.Api.Data.Entities;

public sealed class LearningTopic
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid CurriculumId { get; set; }
    public Guid ModuleId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string? Description { get; set; }
    public int SortOrder { get; set; }
    public string Status { get; set; } = "not_started";
    public string PrerequisiteTopicIdsJson { get; set; } = "[]";
    public string ExternalLinksJson { get; set; } = "[]";
    public int TargetMasteryPercent { get; set; } = 80;
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    public User User { get; set; } = null!;
    public LearningCurriculum Curriculum { get; set; } = null!;
    public LearningModule Module { get; set; } = null!;
}

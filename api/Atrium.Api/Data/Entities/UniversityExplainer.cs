namespace Atrium.Api.Data.Entities;

public sealed class UniversityExplainer
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid? CourseId { get; set; }
    public Guid? UniversityActivityItemId { get; set; }
    public Guid? LearningCurriculumId { get; set; }
    public Guid? LearningTopicId { get; set; }
    public Guid? LearnSessionId { get; set; }
    public Guid? ChatThreadId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string? Description { get; set; }
    public string HtmlContent { get; set; } = string.Empty;
    public int Version { get; set; } = 1;
    public string RevisionsJson { get; set; } = "[]";
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    public User User { get; set; } = null!;
    public UniversityCourse? Course { get; set; }
    public UniversityActivityItem? ActivityItem { get; set; }
    public LearningCurriculum? LearningCurriculum { get; set; }
    public LearningTopic? LearningTopic { get; set; }
    public LearnSession? LearnSession { get; set; }
    public ChatThread? ChatThread { get; set; }
}

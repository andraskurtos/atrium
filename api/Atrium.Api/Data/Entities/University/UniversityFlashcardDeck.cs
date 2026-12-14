namespace Atrium.Api.Data.Entities;

public sealed class UniversityFlashcardDeck
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid? CourseId { get; set; }
    public Guid? UniversityActivityItemId { get; set; }
    public Guid? LearningCurriculumId { get; set; }
    public Guid? LearningTopicId { get; set; }
    public Guid? LearnSessionId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string? Description { get; set; }
    public string CardsJson { get; set; } = "[]";
    public int CardCount { get; set; }
    public int AttemptCount { get; set; }
    public int? LastMasteredCount { get; set; }
    public int? BestMasteredCount { get; set; }
    public DateTimeOffset? LastPlayedAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    public User User { get; set; } = null!;
    public UniversityCourse? Course { get; set; }
    public UniversityActivityItem? ActivityItem { get; set; }
    public LearningCurriculum? LearningCurriculum { get; set; }
    public LearningTopic? LearningTopic { get; set; }
    public LearnSession? LearnSession { get; set; }
}

namespace Atrium.Api.Data.Entities;

public sealed class LearningModule
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid CurriculumId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string? Description { get; set; }
    public int SortOrder { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    public User User { get; set; } = null!;
    public LearningCurriculum Curriculum { get; set; } = null!;
    public ICollection<LearningTopic> Topics { get; } = [];
}

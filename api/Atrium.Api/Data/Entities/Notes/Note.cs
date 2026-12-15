namespace Atrium.Api.Data.Entities;

public sealed class Note
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid? FolderId { get; set; }
    public Guid? UniversityCourseId { get; set; }
    public Guid? UniversityActivityItemId { get; set; }
    public Guid? LearningCurriculumId { get; set; }
    public Guid? LearningTopicId { get; set; }
    public Guid? CalendarEventId { get; set; }
    public DateTimeOffset? CalendarOccurrenceStartAt { get; set; }
    public DateOnly? DailyDate { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Content { get; set; } = string.Empty;
    public string? ReadAloudScript { get; set; }
    public string ContentHash { get; set; } = string.Empty;
    public int Version { get; set; } = 1;
    public bool AllowAgentRead { get; set; } = true;
    public bool? SyncToKnowledgeGraph { get; set; }
    public string NoteKind { get; set; } = "markdown";
    public Guid? PrimarySketchId { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
    public DateTimeOffset? DeletedAt { get; set; }

    public User User { get; set; } = null!;
    public NoteFolder? Folder { get; set; }
    public UniversityCourse? UniversityCourse { get; set; }
    public UniversityActivityItem? UniversityActivityItem { get; set; }
    public LearningCurriculum? LearningCurriculum { get; set; }
    public LearningTopic? LearningTopic { get; set; }
    public CalendarEvent? CalendarEvent { get; set; }
    public Recipe? Recipe { get; set; }
    public NoteSketch? PrimarySketch { get; set; }
    public ICollection<NoteSketch> Sketches { get; } = [];
    public ICollection<NoteTag> Tags { get; } = [];
}


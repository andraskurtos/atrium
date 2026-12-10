namespace Atrium.Api.Data.Entities;

public sealed class Attachment
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string Kind { get; set; } = "artifact";
    public string FileName { get; set; } = string.Empty;
    public string ContentType { get; set; } = "application/octet-stream";
    public long SizeBytes { get; set; }
    public string Sha256 { get; set; } = string.Empty;
    public string StorageKey { get; set; } = string.Empty;
    public Guid? NoteId { get; set; }
    public Guid? UniversityCourseId { get; set; }
    public Guid? UniversityActivityItemId { get; set; }
    public Guid? LearningCurriculumId { get; set; }
    public Guid? LearningTopicId { get; set; }
    public Guid? CalendarEventId { get; set; }
    public DateTimeOffset? CalendarOccurrenceStartAt { get; set; }
    public bool AllowAgentRead { get; set; } = true;
    public string TextExtractionStatus { get; set; } = "pending";
    public int? ExtractedPageCount { get; set; }
    public DateTimeOffset? TextExtractedAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset? DeletedAt { get; set; }

    public User User { get; set; } = null!;
    public Note? Note { get; set; }
    public UniversityCourse? UniversityCourse { get; set; }
    public UniversityActivityItem? UniversityActivityItem { get; set; }
    public LearningCurriculum? LearningCurriculum { get; set; }
    public LearningTopic? LearningTopic { get; set; }
    public CalendarEvent? CalendarEvent { get; set; }
    public ICollection<AttachmentTextChunk> TextChunks { get; } = [];
}


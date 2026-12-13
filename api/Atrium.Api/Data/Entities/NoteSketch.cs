namespace Atrium.Api.Data.Entities;

public sealed class NoteSketch
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid? NoteId { get; set; }
    public Guid? LearnSessionId { get; set; }
    public string Title { get; set; } = "Sketch";
    public string StrokeJson { get; set; } = "{}";
    public Guid? PreviewAttachmentId { get; set; }
    public int PageCount { get; set; } = 1;
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    public User User { get; set; } = null!;
    public Note? Note { get; set; }
    public LearnSession? LearnSession { get; set; }
    public Attachment? PreviewAttachment { get; set; }
}

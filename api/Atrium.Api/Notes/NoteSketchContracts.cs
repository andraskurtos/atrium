namespace Atrium.Api.Notes;

public sealed record NoteSketchDto(
    Guid Id,
    Guid? NoteId,
    Guid? LearnSessionId,
    string Title,
    string StrokeJson,
    string? PreviewUrl,
    int PageCount,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public sealed record CreateNoteSketchRequest(
    Guid? NoteId,
    Guid? LearnSessionId,
    string? Title,
    string StrokeJson,
    string? PreviewPngBase64,
    int PageCount = 1);

public sealed record UpdateNoteSketchRequest(
    string? Title,
    string StrokeJson,
    string? PreviewPngBase64,
    int PageCount = 1);

public sealed record TranscribeHandwritingRequest(
    Guid? SketchId,
    int? PageIndex,
    string? ImageBase64);

public sealed record TranscribeHandwritingResponse(
    string Markdown,
    string ModelDisplayName);

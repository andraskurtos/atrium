namespace Atrium.Api.University;

public sealed record FlashcardItemDto(
    string Front,
    string Back,
    string? Hint = null,
    string? Category = null,
    string? SourceReference = null);

public sealed record UniversityFlashcardDeckSummaryDto(
    Guid Id,
    Guid? CourseId,
    Guid? UniversityActivityItemId,
    string Title,
    string? Description,
    int CardCount,
    int AttemptCount,
    int? LastMasteredCount,
    int? BestMasteredCount,
    DateTimeOffset? LastPlayedAt,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public sealed record UniversityFlashcardDeckDetailDto(
    Guid Id,
    Guid? CourseId,
    Guid? UniversityActivityItemId,
    string Title,
    string? Description,
    int CardCount,
    int AttemptCount,
    int? LastMasteredCount,
    int? BestMasteredCount,
    DateTimeOffset? LastPlayedAt,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    IReadOnlyList<FlashcardItemDto> Cards);

public sealed record RecordFlashcardAttemptRequest(
    int MasteredCount);

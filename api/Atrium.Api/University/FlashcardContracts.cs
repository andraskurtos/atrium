namespace Atrium.Api.University;

public sealed record FlashcardItemDto(
    string Front,
    string Back,
    string? Hint = null,
    string? Category = null,
    string? SourceReference = null,
    string? TargetKind = null,
    Guid? TargetId = null);

public sealed record FlashcardMasteryUpdateDto(
    string TargetKind,
    Guid TargetId,
    decimal MasteryPercent,
    DateTimeOffset? NextReviewAt,
    string Rating);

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
    DateTimeOffset UpdatedAt,
    Guid? LearningCurriculumId = null,
    Guid? LearningTopicId = null,
    Guid? LearnSessionId = null,
    FlashcardMasteryUpdateDto? MasteryUpdate = null);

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
    IReadOnlyList<FlashcardItemDto> Cards,
    Guid? LearningCurriculumId = null,
    Guid? LearningTopicId = null,
    Guid? LearnSessionId = null);

public sealed record FlashcardCardResultInput(
    int CardIndex,
    bool Mastered);

public sealed record RecordFlashcardAttemptRequest(
    int MasteredCount,
    IReadOnlyList<FlashcardCardResultInput>? CardResults = null);

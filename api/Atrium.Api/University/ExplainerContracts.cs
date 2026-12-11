namespace Atrium.Api.University;

public sealed record ExplainerRevisionSnapshot(
    int Version,
    string Title,
    string? Description,
    string HtmlContent,
    DateTimeOffset SavedAt);

public sealed record UniversityExplainerRevisionDto(
    int Version,
    string Title,
    string? Description,
    DateTimeOffset SavedAt);

public sealed record UniversityExplainerSummaryDto(
    Guid Id,
    Guid? CourseId,
    Guid? UniversityActivityItemId,
    Guid? ChatThreadId,
    string Title,
    string? Description,
    int Version,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    Guid? LearningCurriculumId = null,
    Guid? LearningTopicId = null);

public sealed record UniversityExplainerDetailDto(
    Guid Id,
    Guid? CourseId,
    Guid? UniversityActivityItemId,
    Guid? ChatThreadId,
    string Title,
    string? Description,
    int Version,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    string HtmlContent,
    IReadOnlyList<UniversityExplainerRevisionDto> Revisions,
    Guid? LearningCurriculumId = null,
    Guid? LearningTopicId = null);

public sealed record ExplainerPatchOperation(
    string Find,
    string Replace);

public sealed record RestoreExplainerRevisionRequest(
    int Version);

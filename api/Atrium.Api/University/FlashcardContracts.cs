using System.Text.Json;
using Atrium.Api.Data.Entities;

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

public static class FlashcardMapper
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public static UniversityFlashcardDeckSummaryDto ToSummaryDto(
        UniversityFlashcardDeck d,
        FlashcardMasteryUpdateDto? masteryUpdate = null) => new(
        d.Id,
        d.CourseId,
        d.UniversityActivityItemId,
        d.Title,
        d.Description,
        d.CardCount,
        d.AttemptCount,
        d.LastMasteredCount,
        d.BestMasteredCount,
        d.LastPlayedAt,
        d.CreatedAt,
        d.UpdatedAt,
        d.LearningCurriculumId,
        d.LearningTopicId,
        d.LearnSessionId,
        masteryUpdate);

    public static List<FlashcardItemDto> DeserializeCards(string? cardsJson)
    {
        if (string.IsNullOrWhiteSpace(cardsJson))
        {
            return [];
        }

        try
        {
            return JsonSerializer.Deserialize<List<FlashcardItemDto>>(cardsJson, JsonOptions) ?? [];
        }
        catch (JsonException)
        {
            return [];
        }
    }
}

using System.Security.Claims;
using System.Text.Encodings.Web;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Learning;
using Atrium.Api.University;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Endpoints;

public static class FlashcardEndpoints
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    public static void MapFlashcardEndpoints(this IEndpointRouteBuilder app)
    {
        var uniGroup = app.MapGroup("/api/university")
            .RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        uniGroup.MapGet("/courses/{courseId:guid}/flashcards", async (
            Guid courseId,
            ClaimsPrincipal principal,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var courseExists = await db.UniversityCourses
                .AsNoTracking()
                .AnyAsync(c => c.Id == courseId && c.UserId == userId.Value, ct);
            if (!courseExists) return Results.NotFound();

            var decks = (await db.UniversityFlashcardDecks
                .AsNoTracking()
                .Where(d => d.UserId == userId.Value && d.CourseId == courseId)
                .ToListAsync(ct))
                .OrderByDescending(d => d.CreatedAt)
                .Select(d => ToSummaryDto(d))
                .ToList();

            return Results.Ok(decks);
        });

        uniGroup.MapGet("/flashcards/{id:guid}", GetDeckDetailCoreAsync);
        uniGroup.MapPost("/flashcards/{id:guid}/attempt", RecordAttemptCoreAsync);
        uniGroup.MapDelete("/flashcards/{id:guid}", DeleteDeckCoreAsync);

        // Generalized /api/flashcards routes
        var group = app.MapGroup("/api/flashcards")
            .RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapGet("/", async (
            Guid? courseId,
            Guid? activityItemId,
            Guid? curriculumId,
            Guid? topicId,
            Guid? learnSessionId,
            ClaimsPrincipal principal,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var query = db.UniversityFlashcardDecks
                .AsNoTracking()
                .Where(d => d.UserId == userId.Value);

            if (courseId.HasValue)
            {
                query = query.Where(d => d.CourseId == courseId.Value);
            }

            if (activityItemId.HasValue)
            {
                query = query.Where(d => d.UniversityActivityItemId == activityItemId.Value);
            }

            if (curriculumId.HasValue)
            {
                query = query.Where(d => d.LearningCurriculumId == curriculumId.Value);
            }

            if (topicId.HasValue)
            {
                query = query.Where(d => d.LearningTopicId == topicId.Value);
            }

            if (learnSessionId.HasValue)
            {
                query = query.Where(d => d.LearnSessionId == learnSessionId.Value);
            }

            var decks = (await query.ToListAsync(ct))
                .OrderByDescending(d => d.CreatedAt)
                .Select(d => ToSummaryDto(d))
                .ToList();

            return Results.Ok(decks);
        });

        group.MapGet("/{id:guid}", GetDeckDetailCoreAsync);
        group.MapPost("/{id:guid}/attempt", RecordAttemptCoreAsync);
        group.MapDelete("/{id:guid}", DeleteDeckCoreAsync);
    }

    private static async Task<IResult> GetDeckDetailCoreAsync(
        Guid id,
        ClaimsPrincipal principal,
        AppDbContext db,
        CancellationToken ct)
    {
        var userId = principal.GetUserId();
        if (userId is null) return Results.Unauthorized();

        var deck = await db.UniversityFlashcardDecks
            .AsNoTracking()
            .FirstOrDefaultAsync(d => d.Id == id && d.UserId == userId.Value, ct);
        return deck is null ? Results.NotFound() : Results.Ok(ToDetailDto(deck));
    }

    private static async Task<IResult> RecordAttemptCoreAsync(
        Guid id,
        RecordFlashcardAttemptRequest request,
        ClaimsPrincipal principal,
        AppDbContext db,
        MasteryService masteryService,
        TimeProvider timeProvider,
        CancellationToken ct)
    {
        var userId = principal.GetUserId();
        if (userId is null) return Results.Unauthorized();

        var deck = await db.UniversityFlashcardDecks
            .FirstOrDefaultAsync(d => d.Id == id && d.UserId == userId.Value, ct);
        if (deck is null) return Results.NotFound();

        if (request.MasteredCount < 0 || request.MasteredCount > deck.CardCount)
        {
            return Results.BadRequest(new { error = $"MasteredCount must be between 0 and {deck.CardCount}." });
        }

        var now = timeProvider.GetUtcNow();
        deck.AttemptCount += 1;
        deck.LastMasteredCount = request.MasteredCount;
        deck.BestMasteredCount = deck.BestMasteredCount.HasValue
            ? Math.Max(deck.BestMasteredCount.Value, request.MasteredCount)
            : request.MasteredCount;
        deck.LastPlayedAt = now;
        deck.UpdatedAt = now;
        await db.SaveChangesAsync(ct);

        FlashcardMasteryUpdateDto? masteryUpdate = null;
        if (deck.CardCount > 0)
        {
            var scorePercent = Math.Round(
                (decimal)request.MasteredCount / deck.CardCount * 100m,
                2,
                MidpointRounding.AwayFromZero);

            var targets = new List<(string TargetKind, Guid TargetId, decimal ScorePercent)>();

            if (request.CardResults is { Count: > 0 })
            {
                var cards = DeserializeCards(deck.CardsJson);
                var grouped = request.CardResults
                    .Where(r => r.CardIndex >= 0 && r.CardIndex < cards.Count)
                    .Select(r => (Result: r, Card: cards[r.CardIndex]))
                    .Where(x => !string.IsNullOrWhiteSpace(x.Card.TargetKind) && x.Card.TargetId.HasValue)
                    .GroupBy(x => (TargetKind: x.Card.TargetKind!.Trim().ToLowerInvariant(), TargetId: x.Card.TargetId!.Value));

                foreach (var group in grouped)
                {
                    var items = group.ToList();
                    var mastered = items.Count(x => x.Result.Mastered);
                    var subPercent = Math.Round((decimal)mastered / items.Count * 100m, 2, MidpointRounding.AwayFromZero);
                    targets.Add((group.Key.TargetKind, group.Key.TargetId, subPercent));
                }
            }

            if (targets.Count == 0)
            {
                if (deck.UniversityActivityItemId.HasValue)
                {
                    var examScopeIds = await masteryService.ResolveExamScopeTargetIdsAsync(
                        userId.Value,
                        deck.UniversityActivityItemId.Value,
                        ct);
                    if (examScopeIds is not null)
                    {
                        foreach (var scopeItemId in examScopeIds)
                        {
                            targets.Add((LearningConstants.MasteryTargetUniItem, scopeItemId, scorePercent));
                        }
                    }
                    else
                    {
                        targets.Add((LearningConstants.MasteryTargetUniItem, deck.UniversityActivityItemId.Value, scorePercent));
                    }
                }

                if (deck.LearningTopicId.HasValue)
                {
                    targets.Add((LearningConstants.MasteryTargetLearningTopic, deck.LearningTopicId.Value, scorePercent));
                }
            }

            if (targets.Count > 0)
            {
                var updatedStates = await masteryService.RecordActiveRecallReviewsAsync(
                    userId.Value,
                    targets,
                    "flashcard_deck",
                    deck.Id,
                    ct);
                if (updatedStates.Count > 0)
                {
                    var primary = updatedStates[0];
                    masteryUpdate = new FlashcardMasteryUpdateDto(
                        primary.TargetKind,
                        primary.TargetId,
                        MasteryService.ComputeFsrsMasteryPercent(primary, now),
                        primary.NextReviewAt,
                        FsrsScheduler.MapScoreToRating(scorePercent).ToString());
                }
            }
        }

        return Results.Ok(ToSummaryDto(deck, masteryUpdate));
    }

    private static async Task<IResult> DeleteDeckCoreAsync(
        Guid id,
        ClaimsPrincipal principal,
        AppDbContext db,
        CancellationToken ct)
    {
        var userId = principal.GetUserId();
        if (userId is null) return Results.Unauthorized();

        var deck = await db.UniversityFlashcardDecks
            .FirstOrDefaultAsync(d => d.Id == id && d.UserId == userId.Value, ct);
        if (deck is null) return Results.NotFound();

        db.UniversityFlashcardDecks.Remove(deck);
        await db.SaveChangesAsync(ct);
        return Results.NoContent();
    }

    public static UniversityFlashcardDeckSummaryDto ToSummaryDto(UniversityFlashcardDeck d) =>
        ToSummaryDto(d, null);

    public static UniversityFlashcardDeckSummaryDto ToSummaryDto(
        UniversityFlashcardDeck d,
        FlashcardMasteryUpdateDto? masteryUpdate) => new(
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

    private static List<FlashcardItemDto> DeserializeCards(string? cardsJson)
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

    public static UniversityFlashcardDeckDetailDto ToDetailDto(UniversityFlashcardDeck d)
    {
        var cards = DeserializeCards(d.CardsJson);

        return new UniversityFlashcardDeckDetailDto(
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
            cards,
            d.LearningCurriculumId,
            d.LearningTopicId,
            d.LearnSessionId);
    }
}

using System.Security.Claims;
using System.Text.Encodings.Web;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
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
        var group = app.MapGroup("/api/university")
            .RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapGet("/courses/{courseId:guid}/flashcards", async (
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
                .Select(ToSummaryDto)
                .ToList();

            return Results.Ok(decks);
        });

        group.MapGet("/flashcards/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var deck = await db.UniversityFlashcardDecks
                .AsNoTracking()
                .FirstOrDefaultAsync(d => d.Id == id && d.UserId == userId.Value, ct);
            if (deck is null) return Results.NotFound();

            return Results.Ok(ToDetailDto(deck));
        });

        group.MapPost("/flashcards/{id:guid}/attempt", async (
            Guid id,
            RecordFlashcardAttemptRequest request,
            ClaimsPrincipal principal,
            AppDbContext db,
            CancellationToken ct) =>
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

            var now = DateTimeOffset.UtcNow;
            deck.AttemptCount += 1;
            deck.LastMasteredCount = request.MasteredCount;
            deck.BestMasteredCount = deck.BestMasteredCount.HasValue
                ? Math.Max(deck.BestMasteredCount.Value, request.MasteredCount)
                : request.MasteredCount;
            deck.LastPlayedAt = now;
            deck.UpdatedAt = now;
            await db.SaveChangesAsync(ct);

            return Results.Ok(ToSummaryDto(deck));
        });

        group.MapDelete("/flashcards/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var deck = await db.UniversityFlashcardDecks
                .FirstOrDefaultAsync(d => d.Id == id && d.UserId == userId.Value, ct);
            if (deck is null) return Results.NotFound();

            db.UniversityFlashcardDecks.Remove(deck);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });
    }

    public static UniversityFlashcardDeckSummaryDto ToSummaryDto(UniversityFlashcardDeck d) => new(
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
        d.UpdatedAt);

    public static UniversityFlashcardDeckDetailDto ToDetailDto(UniversityFlashcardDeck d)
    {
        List<FlashcardItemDto> cards;
        try
        {
            cards = JsonSerializer.Deserialize<List<FlashcardItemDto>>(d.CardsJson, JsonOptions) ?? [];
        }
        catch (JsonException)
        {
            cards = [];
        }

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
            cards);
    }
}

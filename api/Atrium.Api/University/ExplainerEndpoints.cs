using System.Security.Claims;
using System.Text.Encodings.Web;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.University;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Endpoints;

public static class ExplainerEndpoints
{
    private const int MaxStoredRevisions = 10;

    internal static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    public static void MapExplainerEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/university")
            .RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapGet("/courses/{courseId:guid}/explainers", async (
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

            var explainers = await QuerySummaryDtosAsync(
                db.UniversityExplainers
                    .AsNoTracking()
                    .Where(e => e.UserId == userId.Value && e.CourseId == courseId),
                ct);

            return Results.Ok(explainers);
        });

        app.MapGet("/api/learning/curriculums/{curriculumId:guid}/explainers", async (
            Guid curriculumId,
            ClaimsPrincipal principal,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var curriculumExists = await db.LearningCurriculums
                .AsNoTracking()
                .AnyAsync(c => c.Id == curriculumId && c.UserId == userId.Value, ct);
            if (!curriculumExists) return Results.NotFound();

            var explainers = await QuerySummaryDtosAsync(
                db.UniversityExplainers
                    .AsNoTracking()
                    .Where(e => e.UserId == userId.Value && e.LearningCurriculumId == curriculumId),
                ct);

            return Results.Ok(explainers);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        app.MapGet("/api/explainers/general", async (
            ClaimsPrincipal principal,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var explainers = await QuerySummaryDtosAsync(
                db.UniversityExplainers
                    .AsNoTracking()
                    .Where(e =>
                        e.UserId == userId.Value
                        && e.CourseId == null
                        && e.LearningCurriculumId == null
                        && e.LearningTopicId == null),
                ct);

            return Results.Ok(explainers);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapGet("/explainers/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var explainer = await db.UniversityExplainers
                .AsNoTracking()
                .FirstOrDefaultAsync(e => e.Id == id && e.UserId == userId.Value, ct);
            if (explainer is null) return Results.NotFound();

            return Results.Ok(ToDetailDto(explainer));
        });

        group.MapPost("/explainers/{id:guid}/restore", async (
            Guid id,
            RestoreExplainerRevisionRequest request,
            ClaimsPrincipal principal,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var explainer = await db.UniversityExplainers
                .FirstOrDefaultAsync(e => e.Id == id && e.UserId == userId.Value, ct);
            if (explainer is null) return Results.NotFound();

            var snapshots = DeserializeRevisions(explainer.RevisionsJson);
            var target = snapshots.FirstOrDefault(s => s.Version == request.Version);
            if (target is null)
            {
                return Results.NotFound(new { error = $"Revision v{request.Version} not found." });
            }

            var now = DateTimeOffset.UtcNow;
            snapshots.Add(new ExplainerRevisionSnapshot(
                explainer.Version,
                explainer.Title,
                explainer.Description,
                explainer.HtmlContent,
                explainer.UpdatedAt));
            if (snapshots.Count > MaxStoredRevisions)
            {
                snapshots = snapshots.Skip(snapshots.Count - MaxStoredRevisions).ToList();
            }

            explainer.Title = target.Title;
            explainer.Description = target.Description;
            explainer.HtmlContent = target.HtmlContent;
            explainer.Version += 1;
            explainer.RevisionsJson = JsonSerializer.Serialize(snapshots, JsonOptions);
            explainer.UpdatedAt = now;

            await db.SaveChangesAsync(ct);
            return Results.Ok(ToDetailDto(explainer));
        });

        group.MapDelete("/explainers/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var explainer = await db.UniversityExplainers
                .FirstOrDefaultAsync(e => e.Id == id && e.UserId == userId.Value, ct);
            if (explainer is null) return Results.NotFound();

            db.UniversityExplainers.Remove(explainer);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });
    }

    public static List<ExplainerRevisionSnapshot> DeserializeRevisions(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return [];
        try
        {
            return JsonSerializer.Deserialize<List<ExplainerRevisionSnapshot>>(json, JsonOptions) ?? [];
        }
        catch (JsonException)
        {
            return [];
        }
    }

    private static async Task<List<UniversityExplainerSummaryDto>> QuerySummaryDtosAsync(
        IQueryable<UniversityExplainer> query,
        CancellationToken ct)
    {
        return (await query
            .Select(e => new UniversityExplainerSummaryDto(
                e.Id,
                e.CourseId,
                e.UniversityActivityItemId,
                e.ChatThreadId,
                e.Title,
                e.Description,
                e.Version,
                e.CreatedAt,
                e.UpdatedAt,
                e.LearningCurriculumId,
                e.LearningTopicId))
            .ToListAsync(ct))
            .OrderByDescending(e => e.UpdatedAt)
            .ToList();
    }

    public static UniversityExplainerSummaryDto ToSummaryDto(UniversityExplainer e) => new(
        e.Id,
        e.CourseId,
        e.UniversityActivityItemId,
        e.ChatThreadId,
        e.Title,
        e.Description,
        e.Version,
        e.CreatedAt,
        e.UpdatedAt,
        e.LearningCurriculumId,
        e.LearningTopicId);

    public static UniversityExplainerDetailDto ToDetailDto(UniversityExplainer e)
    {
        var revisions = DeserializeRevisions(e.RevisionsJson)
            .OrderByDescending(r => r.Version)
            .Select(r => new UniversityExplainerRevisionDto(r.Version, r.Title, r.Description, r.SavedAt))
            .ToList();

        return new UniversityExplainerDetailDto(
            e.Id,
            e.CourseId,
            e.UniversityActivityItemId,
            e.ChatThreadId,
            e.Title,
            e.Description,
            e.Version,
            e.CreatedAt,
            e.UpdatedAt,
            e.HtmlContent,
            revisions,
            e.LearningCurriculumId,
            e.LearningTopicId);
    }
}

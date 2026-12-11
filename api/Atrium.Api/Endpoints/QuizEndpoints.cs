using System.Security.Claims;
using System.Text.Encodings.Web;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Knowledge;
using Atrium.Api.Learning;
using Atrium.Api.University;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Endpoints;

public static class QuizEndpoints
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    public static void MapQuizEndpoints(this IEndpointRouteBuilder app)
    {
        var uniGroup = app.MapGroup("/api/university")
            .RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        uniGroup.MapGet("/courses/{courseId:guid}/quizzes", async (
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

            var quizzes = (await db.UniversityQuizzes
                .AsNoTracking()
                .Where(q => q.UserId == userId.Value && q.CourseId == courseId)
                .ToListAsync(ct))
                .OrderByDescending(q => q.CreatedAt)
                .Select(ToSummaryDto)
                .ToList();

            return Results.Ok(quizzes);
        });

        uniGroup.MapGet("/quizzes/{id:guid}", GetQuizDetailCoreAsync);

        uniGroup.MapPost("/quizzes/{id:guid}/attempt", async (
            Guid id,
            RecordQuizAttemptRequest request,
            ClaimsPrincipal principal,
            AppDbContext db,
            MasteryService mastery,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var quiz = await db.UniversityQuizzes
                .FirstOrDefaultAsync(q => q.Id == id && q.UserId == userId.Value, ct);
            if (quiz is null) return Results.NotFound();

            var result = await mastery.RecordQuizAttemptAsync(userId.Value, quiz, request, ct);
            return result.IsSuccess
                ? Results.Ok(ToSummaryDto(quiz))
                : ToErrorResult(result);
        });

        uniGroup.MapDelete("/quizzes/{id:guid}", DeleteQuizCoreAsync);

        // Generalized /api/quizzes routes (University, Structured Learning, Learn Sessions, standalone)
        var group = app.MapGroup("/api/quizzes")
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

            var query = db.UniversityQuizzes
                .AsNoTracking()
                .Where(q => q.UserId == userId.Value);

            if (courseId.HasValue)
            {
                query = query.Where(q => q.CourseId == courseId.Value);
            }

            if (activityItemId.HasValue)
            {
                query = query.Where(q => q.UniversityActivityItemId == activityItemId.Value);
            }

            if (curriculumId.HasValue)
            {
                query = query.Where(q => q.LearningCurriculumId == curriculumId.Value);
            }

            if (topicId.HasValue)
            {
                query = query.Where(q => q.LearningTopicId == topicId.Value);
            }

            if (learnSessionId.HasValue)
            {
                query = query.Where(q => q.LearnSessionId == learnSessionId.Value);
            }

            var quizzes = (await query.ToListAsync(ct))
                .OrderByDescending(q => q.CreatedAt)
                .Select(ToSummaryDto)
                .ToList();

            return Results.Ok(quizzes);
        });

        group.MapGet("/{id:guid}", GetQuizDetailCoreAsync);

        group.MapPost("/{id:guid}/attempt", async (
            Guid id,
            RecordQuizAttemptRequest request,
            ClaimsPrincipal principal,
            AppDbContext db,
            MasteryService mastery,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var quiz = await db.UniversityQuizzes
                .FirstOrDefaultAsync(q => q.Id == id && q.UserId == userId.Value, ct);
            if (quiz is null) return Results.NotFound();

            var result = await mastery.RecordQuizAttemptAsync(userId.Value, quiz, request, ct);
            return result.IsSuccess && result.Value is not null
                ? Results.Ok(result.Value)
                : ToErrorResult(result);
        });

        group.MapGet("/{id:guid}/attempts", async (
            Guid id,
            ClaimsPrincipal principal,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var quizExists = await db.UniversityQuizzes
                .AsNoTracking()
                .AnyAsync(q => q.Id == id && q.UserId == userId.Value, ct);
            if (!quizExists) return Results.NotFound();

            var attempts = (await db.QuizAttempts
                .AsNoTracking()
                .Include(a => a.QuestionAttempts)
                .Where(a => a.UserId == userId.Value && a.QuizId == id)
                .ToListAsync(ct))
                .OrderByDescending(a => a.CompletedAt)
                .Select(MasteryService.ToAttemptDetailDto)
                .ToList();

            return Results.Ok(attempts);
        });

        group.MapPost("/{id:guid}/attempts/{attemptId:guid}/flashcards-from-misses", async (
            Guid id,
            Guid attemptId,
            ClaimsPrincipal principal,
            MasteryService mastery,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var result = await mastery.CreateFlashcardsFromMissedAttemptAsync(userId.Value, id, attemptId, ct);
            return result.IsSuccess && result.Value is not null
                ? Results.Created($"/api/flashcards/{result.Value.Id}", result.Value)
                : ToErrorResult(result);
        });

        group.MapDelete("/{id:guid}", DeleteQuizCoreAsync);
    }

    private static async Task<IResult> GetQuizDetailCoreAsync(
        Guid id,
        ClaimsPrincipal principal,
        AppDbContext db,
        CancellationToken ct)
    {
        var userId = principal.GetUserId();
        if (userId is null) return Results.Unauthorized();

        var quiz = await db.UniversityQuizzes
            .AsNoTracking()
            .FirstOrDefaultAsync(q => q.Id == id && q.UserId == userId.Value, ct);
        return quiz is null ? Results.NotFound() : Results.Ok(ToDetailDto(quiz));
    }

    private static async Task<IResult> DeleteQuizCoreAsync(
        Guid id,
        ClaimsPrincipal principal,
        AppDbContext db,
        CancellationToken ct)
    {
        var userId = principal.GetUserId();
        if (userId is null) return Results.Unauthorized();

        var quiz = await db.UniversityQuizzes
            .FirstOrDefaultAsync(q => q.Id == id && q.UserId == userId.Value, ct);
        if (quiz is null) return Results.NotFound();

        db.UniversityQuizzes.Remove(quiz);
        await db.SaveChangesAsync(ct);
        return Results.NoContent();
    }

    public static UniversityQuizSummaryDto ToSummaryDto(UniversityQuiz q) => new(
        q.Id,
        q.CourseId,
        q.UniversityActivityItemId,
        q.Title,
        q.Description,
        q.QuestionCount,
        q.AttemptCount,
        q.LastScore,
        q.BestScore,
        q.LastPlayedAt,
        q.CreatedAt,
        q.UpdatedAt,
        q.LearningCurriculumId,
        q.LearningTopicId,
        q.LearnSessionId,
        q.Purpose);

    public static UniversityQuizDetailDto ToDetailDto(UniversityQuiz q)
    {
        List<QuizQuestionDto> questions;
        try
        {
            questions = JsonSerializer.Deserialize<List<QuizQuestionDto>>(q.QuestionsJson, JsonOptions) ?? [];
        }
        catch (JsonException)
        {
            questions = [];
        }

        return new UniversityQuizDetailDto(
            q.Id,
            q.CourseId,
            q.UniversityActivityItemId,
            q.Title,
            q.Description,
            q.QuestionCount,
            q.AttemptCount,
            q.LastScore,
            q.BestScore,
            q.LastPlayedAt,
            q.CreatedAt,
            q.UpdatedAt,
            questions,
            q.LearningCurriculumId,
            q.LearningTopicId,
            q.LearnSessionId,
            q.Purpose);
    }

    private static IResult ToErrorResult<T>(KnowledgeResult<T> result) => result.StatusCode switch
    {
        StatusCodes.Status400BadRequest => Results.BadRequest(new { error = result.Error }),
        StatusCodes.Status401Unauthorized => Results.Unauthorized(),
        StatusCodes.Status403Forbidden => Results.Forbid(),
        StatusCodes.Status404NotFound => Results.NotFound(new { error = result.Error }),
        _ => Results.Json(new { error = result.Error ?? "Unexpected error." }, statusCode: result.StatusCode),
    };
}

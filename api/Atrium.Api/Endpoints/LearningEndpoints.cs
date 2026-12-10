using System.Security.Claims;
using Atrium.Api.Auth;
using Atrium.Api.Knowledge;
using Atrium.Api.Learning;

namespace Atrium.Api.Endpoints;

public static class LearningEndpoints
{
    public static void MapLearningEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/learning");

        group.MapGet("/curriculums", async (
            string? status,
            ClaimsPrincipal principal,
            LearningService learning,
            CancellationToken ct) =>
        {
            var result = await learning.ListCurriculumsAsync(principal, enforceAgentPrivacy: false, status, ct);
            return ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        group.MapPost("/curriculums", async (
            CreateCurriculumRequest request,
            ClaimsPrincipal principal,
            LearningService learning,
            CancellationToken ct) =>
        {
            var result = await learning.CreateCurriculumAsync(principal, request, ct);
            return result.IsSuccess && result.Value is not null
                ? Results.Created($"/api/learning/curriculums/{result.Value.Id}", result.Value)
                : ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        group.MapGet("/curriculums/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            LearningService learning,
            CancellationToken ct) =>
        {
            var result = await learning.GetCurriculumAsync(principal, enforceAgentPrivacy: false, id, ct);
            return ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        group.MapPut("/curriculums/{id:guid}", async (
            Guid id,
            UpdateCurriculumRequest request,
            ClaimsPrincipal principal,
            LearningService learning,
            CancellationToken ct) =>
        {
            var result = await learning.UpdateCurriculumAsync(principal, id, request, ct);
            return ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        group.MapDelete("/curriculums/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            LearningService learning,
            CancellationToken ct) =>
        {
            var result = await learning.DeleteCurriculumAsync(principal, id, ct);
            return result.IsSuccess ? Results.NoContent() : ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapPost("/curriculums/{id:guid}/modules", async (
            Guid id,
            CreateLearningModuleRequest request,
            ClaimsPrincipal principal,
            LearningService learning,
            CancellationToken ct) =>
        {
            var result = await learning.CreateModuleAsync(principal, id, request, ct);
            return result.IsSuccess && result.Value is not null
                ? Results.Created($"/api/learning/modules/{result.Value.Id}", result.Value)
                : ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        group.MapPut("/modules/{id:guid}", async (
            Guid id,
            UpdateLearningModuleRequest request,
            ClaimsPrincipal principal,
            LearningService learning,
            CancellationToken ct) =>
        {
            var result = await learning.UpdateModuleAsync(principal, id, request, ct);
            return ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        group.MapDelete("/modules/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            LearningService learning,
            CancellationToken ct) =>
        {
            var result = await learning.DeleteModuleAsync(principal, id, ct);
            return result.IsSuccess ? Results.NoContent() : ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapPost("/modules/{id:guid}/topics", async (
            Guid id,
            CreateLearningTopicRequest request,
            ClaimsPrincipal principal,
            LearningService learning,
            CancellationToken ct) =>
        {
            var result = await learning.CreateTopicAsync(principal, id, request, ct);
            return result.IsSuccess && result.Value is not null
                ? Results.Created($"/api/learning/topics/{result.Value.Id}", result.Value)
                : ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        group.MapPut("/topics/{id:guid}", async (
            Guid id,
            UpdateLearningTopicRequest request,
            ClaimsPrincipal principal,
            LearningService learning,
            CancellationToken ct) =>
        {
            var result = await learning.UpdateTopicAsync(principal, id, request, ct);
            return ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        group.MapDelete("/topics/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            LearningService learning,
            CancellationToken ct) =>
        {
            var result = await learning.DeleteTopicAsync(principal, id, ct);
            return result.IsSuccess ? Results.NoContent() : ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapGet("/recommendations", async (
            int? limit,
            ClaimsPrincipal principal,
            MasteryService mastery,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var isPat = string.Equals(
                principal.FindFirstValue(AuthConstants.AuthTypeClaim),
                AuthConstants.PatAuthType,
                StringComparison.Ordinal);
            if (isPat && !principal.FindAll(AuthConstants.ScopeClaim)
                .Any(c => string.Equals(c.Value, "learning:read", StringComparison.Ordinal)))
            {
                return Results.Forbid();
            }

            var items = await mastery.GetRecommendationsAsync(userId.Value, limit ?? 20, ct);
            return Results.Ok(items);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);
    }

    private static IResult ToHttpResult<T>(KnowledgeResult<T> result) => result.StatusCode switch
    {
        StatusCodes.Status200OK => Results.Ok(result.Value),
        StatusCodes.Status201Created => Results.Ok(result.Value),
        StatusCodes.Status400BadRequest => Results.BadRequest(new { error = result.Error }),
        StatusCodes.Status401Unauthorized => Results.Unauthorized(),
        StatusCodes.Status403Forbidden => Results.Forbid(),
        StatusCodes.Status404NotFound => Results.NotFound(new { error = result.Error }),
        _ => Results.Json(new { error = result.Error ?? "Unexpected error." }, statusCode: result.StatusCode),
    };
}

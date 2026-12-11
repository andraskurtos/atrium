using System.Security.Claims;
using Atrium.Api.Auth;
using Atrium.Api.Knowledge;
using Atrium.Api.Learning;

namespace Atrium.Api.Endpoints;

public static class LearnEndpoints
{
    public static void MapLearnEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/learn/sessions");

        group.MapPost("/", async (
            CreateLearnSessionRequest request,
            ClaimsPrincipal principal,
            LearnSessionService sessions,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var result = await sessions.CreateSessionAsync(userId.Value, request, ct);
            return result.IsSuccess && result.Value is not null
                ? Results.Created($"/api/learn/sessions/{result.Value.Id}", result.Value)
                : ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapGet("/", async (
            string? stage,
            Guid? courseId,
            Guid? activityItemId,
            Guid? curriculumId,
            Guid? topicId,
            ClaimsPrincipal principal,
            LearnSessionService sessions,
            CancellationToken ct) =>
        {
            var result = await sessions.ListSessionsAsync(
                principal,
                enforceAgentPrivacy: false,
                stage,
                courseId,
                activityItemId,
                curriculumId,
                topicId,
                ct);
            return ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        group.MapGet("/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            LearnSessionService sessions,
            CancellationToken ct) =>
        {
            var result = await sessions.GetSessionAsync(principal, enforceAgentPrivacy: false, id, ct);
            return ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        group.MapPatch("/{id:guid}/page", async (
            Guid id,
            UpdateLearnActivePageRequest request,
            ClaimsPrincipal principal,
            LearnSessionService sessions,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var result = await sessions.SetActivePageAsync(userId.Value, id, request.PageIndex, ct);
            return ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapDelete("/{id:guid}", async (
            Guid id,
            bool? removeGraphLinks,
            ClaimsPrincipal principal,
            LearnSessionService sessions,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var result = await sessions.DeleteSessionAsync(userId.Value, id, removeGraphLinks ?? false, ct);
            return result.IsSuccess ? Results.NoContent() : ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);
    }

    private static IResult ToHttpResult<T>(KnowledgeResult<T> result) => result.StatusCode switch
    {
        StatusCodes.Status200OK => Results.Ok(result.Value),
        StatusCodes.Status201Created => Results.Ok(result.Value),
        StatusCodes.Status400BadRequest => Results.BadRequest(new { error = result.Error }),
        StatusCodes.Status401Unauthorized => Results.Unauthorized(),
        StatusCodes.Status403Forbidden => Results.Forbid(),
        StatusCodes.Status404NotFound => Results.NotFound(new { error = result.Error }),
        StatusCodes.Status409Conflict => Results.Conflict(new { error = result.Error }),
        _ => Results.Json(new { error = result.Error ?? "Unexpected error." }, statusCode: result.StatusCode),
    };
}

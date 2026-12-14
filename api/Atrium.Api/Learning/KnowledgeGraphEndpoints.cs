using System.Security.Claims;
using Atrium.Api.Auth;
using Atrium.Api.Knowledge;
using Atrium.Api.Learning;

namespace Atrium.Api.Endpoints;

public static class KnowledgeGraphEndpoints
{
    public static void MapKnowledgeGraphEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/learning/graph");

        group.MapGet("/", async (
            string? domain,
            string? query,
            string? masteryBand,
            ClaimsPrincipal principal,
            KnowledgeGraphService service,
            CancellationToken ct) =>
        {
            var result = await service.GetSnapshotAsync(principal, enforceAgentPrivacy: false, domain, query, masteryBand, ct);
            return ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        group.MapGet("/concepts/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            KnowledgeGraphService service,
            CancellationToken ct) =>
        {
            var result = await service.GetConceptDetailAsync(principal, enforceAgentPrivacy: false, id, ct);
            return ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        group.MapGet("/query", async (
            string? topic,
            string? mode,
            string? currentDomain,
            int? maxResults,
            ClaimsPrincipal principal,
            KnowledgeGraphService service,
            CancellationToken ct) =>
        {
            var result = await service.QueryGraphAsync(
                principal,
                enforceAgentPrivacy: false,
                topic ?? string.Empty,
                mode ?? "mastery",
                currentDomain,
                maxResults ?? 8,
                ct);
            return ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        group.MapPost("/concepts", async (
            CreateKnowledgeConceptRequest request,
            ClaimsPrincipal principal,
            KnowledgeGraphService service,
            CancellationToken ct) =>
        {
            var result = await service.CreateConceptAsync(principal, request, ct);
            return result.IsSuccess
                ? Results.Created($"/api/learning/graph/concepts/{result.Value!.Concept.Id}", result.Value)
                : ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapPatch("/concepts/{id:guid}", async (
            Guid id,
            UpdateKnowledgeConceptRequest request,
            ClaimsPrincipal principal,
            KnowledgeGraphService service,
            CancellationToken ct) =>
        {
            var result = await service.UpdateConceptAsync(principal, id, request, ct);
            return ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapPost("/concepts/{sourceId:guid}/merge/{targetId:guid}", async (
            Guid sourceId,
            Guid targetId,
            ClaimsPrincipal principal,
            KnowledgeGraphService service,
            CancellationToken ct) =>
        {
            var result = await service.MergeConceptsAsync(principal, sourceId, targetId, ct);
            return ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapDelete("/concepts/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            KnowledgeGraphService service,
            CancellationToken ct) =>
        {
            var result = await service.DeleteConceptAsync(principal, id, ct);
            return result.IsSuccess ? Results.NoContent() : ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapPost("/edges", async (
            CreateKnowledgeEdgeRequest request,
            ClaimsPrincipal principal,
            KnowledgeGraphService service,
            CancellationToken ct) =>
        {
            var result = await service.CreateEdgeAsync(principal, request, ct);
            return result.IsSuccess
                ? Results.Created($"/api/learning/graph/edges/{result.Value!.Id}", result.Value)
                : ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapDelete("/edges/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            KnowledgeGraphService service,
            CancellationToken ct) =>
        {
            var result = await service.DeleteEdgeAsync(principal, id, ct);
            return result.IsSuccess ? Results.NoContent() : ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapGet("/tombstones", async (
            ClaimsPrincipal principal,
            KnowledgeGraphService service,
            CancellationToken ct) =>
        {
            var result = await service.ListTombstonesAsync(principal, ct);
            return ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapDelete("/tombstones/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            KnowledgeGraphService service,
            CancellationToken ct) =>
        {
            var result = await service.RestoreTombstoneAsync(principal, id, ct);
            return result.IsSuccess ? Results.NoContent() : ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapGet("/settings", async (
            ClaimsPrincipal principal,
            KnowledgeGraphService service,
            CancellationToken ct) =>
        {
            var result = await service.GetSettingsAsync(principal, ct);
            return ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapPut("/settings", async (
            UpdateKnowledgeGraphSettingsRequest request,
            ClaimsPrincipal principal,
            KnowledgeGraphService service,
            CancellationToken ct) =>
        {
            var result = await service.UpdateSettingsAsync(principal, request, ct);
            return ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapPost("/sync-notes", async (
            SyncNotesToGraphRequest request,
            ClaimsPrincipal principal,
            KnowledgeGraphService service,
            CancellationToken ct) =>
        {
            var result = await service.SyncNotesAsync(principal, request, ct);
            return result.IsSuccess ? Results.Ok(new { enqueued = result.Value }) : ToHttpResult(result);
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

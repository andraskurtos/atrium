using System.Security.Claims;
using Atrium.Api.Auth;
using Atrium.Api.Knowledge;
using Atrium.Api.Notes;

namespace Atrium.Api.Endpoints;

public static class NoteSketchEndpoints
{
    public static void MapNoteSketchEndpoints(this IEndpointRouteBuilder app)
    {
        var sketches = app.MapGroup("/api/notes/sketches");

        sketches.MapPost("/", async (
            CreateNoteSketchRequest request,
            ClaimsPrincipal principal,
            NoteSketchService service,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var result = await service.CreateAsync(userId.Value, request, ct);
            if (!result.IsSuccess || result.Value is null)
            {
                return ToErrorResult(result);
            }

            return Results.Created($"/api/notes/sketches/{result.Value.Id}", result.Value);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        sketches.MapGet("/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            NoteSketchService service,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var result = await service.GetAsync(userId.Value, id, ct);
            return ToResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        sketches.MapPut("/{id:guid}", async (
            Guid id,
            UpdateNoteSketchRequest request,
            ClaimsPrincipal principal,
            NoteSketchService service,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var result = await service.UpdateAsync(userId.Value, id, request, ct);
            return ToResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        sketches.MapDelete("/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            NoteSketchService service,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var result = await service.DeleteAsync(userId.Value, id, ct);
            if (!result.IsSuccess)
            {
                return ToErrorResult(result);
            }

            return Results.NoContent();
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        sketches.MapGet("/{id:guid}/preview", async (
            Guid id,
            HttpContext httpContext,
            ClaimsPrincipal principal,
            NoteSketchService service,
            CancellationToken ct) =>
        {
            var result = await service.GetPreviewAsync(principal, id, ct);
            if (result.StatusCode != StatusCodes.Status200OK || result.Stream is null)
            {
                return result.StatusCode switch
                {
                    StatusCodes.Status401Unauthorized => Results.Unauthorized(),
                    StatusCodes.Status403Forbidden => Results.Forbid(),
                    _ => Results.NotFound(),
                };
            }

            httpContext.Response.Headers.XContentTypeOptions = "nosniff";
            httpContext.Response.Headers.CacheControl = "private, no-cache";
            httpContext.Response.Headers.ContentDisposition = "inline";
            return Results.Stream(result.Stream, contentType: result.ContentType ?? "image/png");
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        app.MapGet("/api/learn/sessions/{id:guid}/scratchpad", async (
            Guid id,
            ClaimsPrincipal principal,
            NoteSketchService service,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var result = await service.GetLearnScratchpadAsync(userId.Value, id, ct);
            if (result.StatusCode == StatusCodes.Status204NoContent)
            {
                return Results.NoContent();
            }

            return ToResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        app.MapPut("/api/learn/sessions/{id:guid}/scratchpad", async (
            Guid id,
            UpdateNoteSketchRequest request,
            ClaimsPrincipal principal,
            NoteSketchService service,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var result = await service.UpsertLearnScratchpadAsync(userId.Value, id, request, ct);
            return ToResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        app.MapPost("/api/ai/transcribe-handwriting", async (
            TranscribeHandwritingRequest request,
            ClaimsPrincipal principal,
            NoteSketchService service,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var result = await service.TranscribeHandwritingAsync(userId.Value, request, ct);
            return ToResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);
    }

    private static IResult ToResult<T>(KnowledgeResult<T> result)
    {
        if (!result.IsSuccess)
        {
            return ToErrorResult(result);
        }

        return Results.Ok(result.Value);
    }

    private static IResult ToErrorResult<T>(KnowledgeResult<T> result) => result.StatusCode switch
    {
        StatusCodes.Status401Unauthorized => Results.Unauthorized(),
        StatusCodes.Status403Forbidden => Results.Forbid(),
        StatusCodes.Status404NotFound => Results.NotFound(new { error = result.Error }),
        StatusCodes.Status502BadGateway => Results.Json(new { error = result.Error }, statusCode: StatusCodes.Status502BadGateway),
        _ => Results.BadRequest(new { error = result.Error }),
    };
}

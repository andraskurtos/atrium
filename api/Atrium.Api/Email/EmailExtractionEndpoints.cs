using System.Security.Claims;
using Atrium.Api.Auth;
using Atrium.Api.Email;

namespace Atrium.Api.Endpoints;

public static class EmailExtractionEndpoints
{
    public static void MapEmailExtractionEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/email")
            .RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapPost("/workflows/extraction/run", async (
            RunEmailExtractionRequest? request,
            ClaimsPrincipal principal,
            EmailChangeExtractionService extractionService,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var outcome = await extractionService.RunAsync(userId.Value, request?.MailboxId, ct);
            if (!outcome.Success || outcome.Result is null)
            {
                return Results.BadRequest(new { error = outcome.Error ?? "Change extraction could not run." });
            }

            return Results.Ok(outcome.Result);
        });
    }
}

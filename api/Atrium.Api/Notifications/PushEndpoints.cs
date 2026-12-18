using System.Security.Claims;
using Atrium.Api.Auth;
using Atrium.Api.Notifications;
using Microsoft.Extensions.Options;

namespace Atrium.Api.Endpoints;

public static class PushEndpoints
{
    public static void MapPushEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/push")
            .RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapGet("/public-key", (IPushSender pushSender, IOptions<PushOptions> options) =>
        {
            if (!pushSender.IsConfigured)
            {
                return Results.Ok(new PushPublicKeyDto(false, null));
            }

            var publicKey = options.Value.VapidPublicKey;
            return string.IsNullOrWhiteSpace(publicKey)
                ? Results.Ok(new PushPublicKeyDto(false, null))
                : Results.Ok(new PushPublicKeyDto(true, publicKey));
        });

        group.MapGet("/subscriptions", async (
            ClaimsPrincipal principal,
            PushSubscriptionService service,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();
            return Results.Ok(await service.ListAsync(userId.Value, ct));
        });

        group.MapPost("/subscriptions", async (
            SubscribePushRequest request,
            ClaimsPrincipal principal,
            PushSubscriptionService service,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            try
            {
                var subscription = await service.SubscribeAsync(userId.Value, request, ct);
                return Results.Created($"/api/push/subscriptions/{subscription.Id}", subscription);
            }
            catch (PushSubscriptionValidationException ex)
            {
                return Results.BadRequest(new { error = ex.Message });
            }
        });

        group.MapDelete("/subscriptions/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            PushSubscriptionService service,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var removed = await service.UnsubscribeAsync(userId.Value, id, ct);
            return removed ? Results.NoContent() : Results.NotFound();
        });

        group.MapPost("/test", async (
            ClaimsPrincipal principal,
            PushSubscriptionService service,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            return Results.Ok(await service.SendTestAsync(userId.Value, ct));
        });
    }
}

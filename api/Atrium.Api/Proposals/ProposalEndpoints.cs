using System.Security.Claims;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Proposals;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Endpoints;

public static class ProposalEndpoints
{
    public static void MapProposalEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/proposals")
            .RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapGet("/", async (
            string? status,
            ClaimsPrincipal principal,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var filter = string.IsNullOrWhiteSpace(status) ? ProposalConstants.StatusPending : status.Trim().ToLowerInvariant();
            if (filter is not "all" && !ProposalConstants.ValidStatuses.Contains(filter))
            {
                return Results.BadRequest(new { error = "Status must be pending, approved, rejected, or all." });
            }

            var query = db.AgentProposals
                .AsNoTracking()
                .Where(p => p.UserId == userId.Value);
            if (filter is not "all")
            {
                query = query.Where(p => p.Status == filter);
            }

            var proposals = await query.ToListAsync(ct);

            return Results.Ok(proposals
                .OrderByDescending(p => p.CreatedAt)
                .ThenByDescending(p => p.Id)
                .Select(p => ProposalService.ToDto(p))
                .ToList());
        });

        group.MapPost("/{id:guid}/approve", async (
            Guid id,
            ClaimsPrincipal principal,
            ProposalService proposals,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            try
            {
                var result = await proposals.ApproveAsync(userId.Value, id, ct);
                return Results.Ok(result);
            }
            catch (KeyNotFoundException)
            {
                return Results.NotFound();
            }
            catch (ProposalConflictException ex)
            {
                return Results.Conflict(new { error = ex.Message });
            }
            catch (ProposalValidationException ex)
            {
                return Results.BadRequest(new { error = ex.Message });
            }
        });

        group.MapPost("/{id:guid}/reject", async (
            Guid id,
            ClaimsPrincipal principal,
            ProposalService proposals,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            try
            {
                var result = await proposals.RejectAsync(userId.Value, id, ct);
                return Results.Ok(result);
            }
            catch (KeyNotFoundException)
            {
                return Results.NotFound();
            }
            catch (ProposalConflictException ex)
            {
                return Results.Conflict(new { error = ex.Message });
            }
        });
    }
}

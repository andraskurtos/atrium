using System.Security.Claims;
using Atrium.Api.Auth;
using Atrium.Api.Recipes;

namespace Atrium.Api.Endpoints;

public static class RecipeEndpoints
{
    public static void MapRecipeEndpoints(this WebApplication app)
    {
        var ingredientsGroup = app.MapGroup("/api/ingredients");

        ingredientsGroup.MapGet("/", async (
            string? q,
            string? category,
            int? limit,
            ClaimsPrincipal principal,
            RecipeService recipeService,
            CancellationToken ct) =>
        {
            var accessError = CheckAccess(principal, "notes:read", out _, out _);
            if (accessError is not null) return accessError;

            var items = await recipeService.ListIngredientsAsync(q, category, limit ?? 100, ct);
            return Results.Ok(items);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        ingredientsGroup.MapPost("/", async (
            CreateIngredientRequest request,
            ClaimsPrincipal principal,
            RecipeService recipeService,
            CancellationToken ct) =>
        {
            var accessError = CheckAccess(principal, "notes:write", out var userId, out _);
            if (accessError is not null) return accessError;

            var result = await recipeService.CreateOrGetIngredientAsync(userId, request, ct);
            return ToHttpResult(result, createdLocation: result.Value is not null ? $"/api/ingredients/{result.Value.Id}" : null);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        ingredientsGroup.MapPut("/{id:guid}", async (
            Guid id,
            UpdateIngredientRequest request,
            ClaimsPrincipal principal,
            RecipeService recipeService,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var result = await recipeService.UpdateIngredientAsync(id, request, ct);
            return ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        ingredientsGroup.MapDelete("/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            RecipeService recipeService,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var result = await recipeService.DeleteIngredientAsync(id, ct);
            return result.StatusCode == StatusCodes.Status204NoContent
                ? Results.NoContent()
                : ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        var recipesGroup = app.MapGroup("/api/recipes");

        recipesGroup.MapGet("/", async (
            string? q,
            Guid? ingredientId,
            bool? sharedOnly,
            ClaimsPrincipal principal,
            RecipeService recipeService,
            CancellationToken ct) =>
        {
            var accessError = CheckAccess(principal, "notes:read", out var userId, out var isPat);
            if (accessError is not null) return accessError;

            var items = await recipeService.ListRecipesAsync(userId, isPat, q, ingredientId, sharedOnly, ct);
            return Results.Ok(items);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        recipesGroup.MapGet("/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            RecipeService recipeService,
            CancellationToken ct) =>
        {
            var accessError = CheckAccess(principal, "notes:read", out var userId, out var isPat);
            if (accessError is not null) return accessError;

            var detail = await recipeService.GetRecipeByIdAsync(userId, id, isPat, ct);
            return detail is null ? Results.NotFound() : Results.Ok(detail);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        recipesGroup.MapGet("/by-note/{noteId:guid}", async (
            Guid noteId,
            ClaimsPrincipal principal,
            RecipeService recipeService,
            CancellationToken ct) =>
        {
            var accessError = CheckAccess(principal, "notes:read", out var userId, out var isPat);
            if (accessError is not null) return accessError;

            var detail = await recipeService.GetRecipeByNoteIdAsync(userId, noteId, isPat, ct);
            return detail is null ? Results.NotFound() : Results.Ok(detail);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        recipesGroup.MapPost("/", async (
            CreateRecipeRequest request,
            ClaimsPrincipal principal,
            RecipeService recipeService,
            CancellationToken ct) =>
        {
            var accessError = CheckAccess(principal, "notes:write", out var userId, out _);
            if (accessError is not null) return accessError;

            var result = await recipeService.CreateRecipeAsync(userId, request, ct);
            return ToHttpResult(result, createdLocation: result.Value is not null ? $"/api/recipes/{result.Value.Id}" : null);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        recipesGroup.MapPut("/{id:guid}", async (
            Guid id,
            UpdateRecipeRequest request,
            ClaimsPrincipal principal,
            RecipeService recipeService,
            CancellationToken ct) =>
        {
            var accessError = CheckAccess(principal, "notes:write", out var userId, out var isPat);
            if (accessError is not null) return accessError;

            var result = await recipeService.UpdateRecipeAsync(userId, id, request, isPat, ct);
            return ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanOrAgentPolicy);

        recipesGroup.MapDelete("/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            RecipeService recipeService,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var result = await recipeService.DeleteRecipeAsync(userId.Value, id, ct);
            return result.StatusCode == StatusCodes.Status204NoContent
                ? Results.NoContent()
                : ToHttpResult(result);
        }).RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);
    }

    private static IResult? CheckAccess(
        ClaimsPrincipal principal,
        string requiredPatScope,
        out Guid userId,
        out bool isPat)
    {
        userId = Guid.Empty;
        isPat = false;

        var resolvedUserId = principal.GetUserId();
        if (resolvedUserId is null)
        {
            return Results.Unauthorized();
        }

        userId = resolvedUserId.Value;

        var authType = principal.FindFirstValue(AuthConstants.AuthTypeClaim);
        if (string.Equals(authType, AuthConstants.PatAuthType, StringComparison.Ordinal))
        {
            isPat = true;
            var hasScope = principal.FindAll(AuthConstants.ScopeClaim)
                .Any(c => string.Equals(c.Value, requiredPatScope, StringComparison.Ordinal));
            if (!hasScope)
            {
                return Results.Forbid();
            }
        }

        return null;
    }

    private static IResult ToHttpResult<T>(RecipeServiceResult<T> result, string? createdLocation = null)
    {
        return result.StatusCode switch
        {
            StatusCodes.Status201Created when createdLocation is not null => Results.Created(createdLocation, result.Value),
            StatusCodes.Status200OK => Results.Ok(result.Value),
            StatusCodes.Status204NoContent => Results.NoContent(),
            StatusCodes.Status400BadRequest => Results.BadRequest(new { error = result.Error }),
            StatusCodes.Status403Forbidden => Results.Json(new { error = result.Error }, statusCode: StatusCodes.Status403Forbidden),
            StatusCodes.Status404NotFound => Results.NotFound(new { error = result.Error }),
            StatusCodes.Status409Conflict => Results.Conflict(new { error = result.Error }),
            _ => Results.StatusCode(result.StatusCode),
        };
    }
}

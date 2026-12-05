namespace Atrium.Api.Recipes;

public sealed record IngredientDto(
    Guid Id,
    string Name,
    string NormalizedName,
    string? Category,
    string? DefaultUnit,
    int UsageCount,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public sealed record RecipeIngredientDto(
    Guid Id,
    Guid IngredientId,
    string IngredientName,
    string? Category,
    decimal? Quantity,
    string? Unit,
    string? Preparation,
    string? GroupName,
    int SortOrder);

public sealed record RecipeSummaryDto(
    Guid Id,
    Guid NoteId,
    Guid OwnerUserId,
    string OwnerDisplayName,
    bool IsOwner,
    bool IsShared,
    string Title,
    IReadOnlyList<string> Tags,
    string Excerpt,
    int? Servings,
    int? PrepMinutes,
    int? CookMinutes,
    string? SourceUrl,
    int IngredientCount,
    bool AllowAgentRead,
    int Version,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public sealed record RecipeDetailDto(
    Guid Id,
    Guid NoteId,
    Guid OwnerUserId,
    string OwnerDisplayName,
    bool IsOwner,
    bool IsShared,
    string Title,
    string Content,
    IReadOnlyList<string> Tags,
    string ContentHash,
    int Version,
    bool AllowAgentRead,
    int? Servings,
    int? PrepMinutes,
    int? CookMinutes,
    string? SourceUrl,
    IReadOnlyList<RecipeIngredientDto> Ingredients,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public sealed record CreateIngredientRequest(
    string Name,
    string? Category = null,
    string? DefaultUnit = null);

public sealed record UpdateIngredientRequest(
    string? Name = null,
    string? Category = null,
    bool ClearCategory = false,
    string? DefaultUnit = null,
    bool ClearDefaultUnit = false);

public sealed record RecipeIngredientInput(
    Guid? IngredientId = null,
    string? Name = null,
    string? Category = null,
    decimal? Quantity = null,
    string? Unit = null,
    string? Preparation = null,
    string? GroupName = null);

public sealed record CreateRecipeRequest(
    string? Title = null,
    string? Content = null,
    bool IsShared = false,
    bool AllowAgentRead = true,
    int? Servings = null,
    int? PrepMinutes = null,
    int? CookMinutes = null,
    string? SourceUrl = null,
    IReadOnlyList<RecipeIngredientInput>? Ingredients = null);

public sealed record UpdateRecipeRequest(
    string? Title = null,
    string? Content = null,
    bool? IsShared = null,
    bool? AllowAgentRead = null,
    int? Servings = null,
    bool ClearServings = false,
    int? PrepMinutes = null,
    bool ClearPrepMinutes = false,
    int? CookMinutes = null,
    bool ClearCookMinutes = false,
    string? SourceUrl = null,
    bool ClearSourceUrl = false,
    IReadOnlyList<RecipeIngredientInput>? Ingredients = null,
    int? ExpectedVersion = null);

using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Notes;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Recipes;

public sealed record RecipeServiceResult<T>(
    T? Value,
    string? Error,
    int StatusCode)
{
    public bool IsSuccess => StatusCode is >= 200 and < 300;
}

public static class RecipeServiceResult
{
    public static RecipeServiceResult<T> Ok<T>(T value, int statusCode = StatusCodes.Status200OK) => new(value, null, statusCode);
    public static RecipeServiceResult<T> BadRequest<T>(string error) => new(default, error, StatusCodes.Status400BadRequest);
    public static RecipeServiceResult<T> NotFound<T>(string error = "Not found.") => new(default, error, StatusCodes.Status404NotFound);
    public static RecipeServiceResult<T> Forbidden<T>(string error = "Forbidden.") => new(default, error, StatusCodes.Status403Forbidden);
    public static RecipeServiceResult<T> Conflict<T>(string error) => new(default, error, StatusCodes.Status409Conflict);
}

public sealed class RecipeService(AppDbContext db)
{
    public const int MaxIngredientNameLength = 120;
    public const int MaxCategoryLength = 60;
    public const int MaxUnitLength = 32;
    public const int MaxPreparationLength = 160;
    public const int MaxGroupNameLength = 80;
    public const int MaxSourceUrlLength = 500;
    public const int MaxTitleLength = 200;
    public const int MaxContentLength = 500_000;
    public const int MaxIngredientsPerRecipe = 150;

    public async Task<IReadOnlyList<IngredientDto>> ListIngredientsAsync(
        string? query,
        string? category,
        int limit = 100,
        CancellationToken ct = default)
    {
        var clampedLimit = Math.Clamp(limit, 1, 500);
        var normalizedQuery = RecipeMarkdownSync.NormalizeIngredientName(query);
        var normalizedCategory = category?.Trim();

        var ingredients = await db.Ingredients
            .AsNoTracking()
            .Select(i => new
            {
                Ingredient = i,
                UsageCount = i.RecipeIngredients.Count(ri => ri.Recipe.DeletedAt == null && ri.Recipe.Note.DeletedAt == null),
            })
            .ToListAsync(ct);

        var filtered = ingredients.AsEnumerable();
        if (!string.IsNullOrEmpty(normalizedQuery))
        {
            filtered = filtered.Where(x =>
                x.Ingredient.NormalizedName.Contains(normalizedQuery, StringComparison.Ordinal));
        }

        if (!string.IsNullOrEmpty(normalizedCategory))
        {
            filtered = filtered.Where(x =>
                string.Equals(x.Ingredient.Category, normalizedCategory, StringComparison.OrdinalIgnoreCase));
        }

        return filtered
            .OrderByDescending(x => !string.IsNullOrEmpty(normalizedQuery)
                && x.Ingredient.NormalizedName.StartsWith(normalizedQuery, StringComparison.Ordinal))
            .ThenByDescending(x => x.UsageCount)
            .ThenBy(x => x.Ingredient.Name, StringComparer.OrdinalIgnoreCase)
            .Take(clampedLimit)
            .Select(x => ToIngredientDto(x.Ingredient, x.UsageCount))
            .ToList();
    }

    public async Task<RecipeServiceResult<IngredientDto>> CreateOrGetIngredientAsync(
        Guid userId,
        CreateIngredientRequest request,
        CancellationToken ct = default)
    {
        var displayName = RecipeMarkdownSync.NormalizeDisplayName(request.Name);
        if (displayName.Length == 0 || displayName.Length > MaxIngredientNameLength)
        {
            return RecipeServiceResult.BadRequest<IngredientDto>(
                $"Ingredient name must be 1–{MaxIngredientNameLength} characters.");
        }

        var normalized = RecipeMarkdownSync.NormalizeIngredientName(displayName);
        var category = TrimToNull(request.Category);
        if (category is not null && category.Length > MaxCategoryLength)
        {
            return RecipeServiceResult.BadRequest<IngredientDto>(
                $"Category must be {MaxCategoryLength} characters or fewer.");
        }

        var defaultUnit = TrimToNull(request.DefaultUnit);
        if (defaultUnit is not null && defaultUnit.Length > MaxUnitLength)
        {
            return RecipeServiceResult.BadRequest<IngredientDto>(
                $"Default unit must be {MaxUnitLength} characters or fewer.");
        }

        var existing = await db.Ingredients
            .FirstOrDefaultAsync(i => i.NormalizedName == normalized, ct);
        if (existing is not null)
        {
            var usage = await db.RecipeIngredients
                .CountAsync(ri => ri.IngredientId == existing.Id && ri.Recipe.DeletedAt == null && ri.Recipe.Note.DeletedAt == null, ct);
            return RecipeServiceResult.Ok<IngredientDto>(ToIngredientDto(existing, usage), StatusCodes.Status200OK);
        }

        var now = DateTimeOffset.UtcNow;
        var entity = new Ingredient
        {
            Id = Guid.NewGuid(),
            Name = displayName,
            NormalizedName = normalized,
            Category = category,
            DefaultUnit = defaultUnit,
            CreatedByUserId = userId,
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.Ingredients.Add(entity);
        await db.SaveChangesAsync(ct);

        return RecipeServiceResult.Ok<IngredientDto>(ToIngredientDto(entity, 0), StatusCodes.Status201Created);
    }

    public async Task<RecipeServiceResult<IngredientDto>> UpdateIngredientAsync(
        Guid ingredientId,
        UpdateIngredientRequest request,
        CancellationToken ct = default)
    {
        var entity = await db.Ingredients.FirstOrDefaultAsync(i => i.Id == ingredientId, ct);
        if (entity is null)
        {
            return RecipeServiceResult.NotFound<IngredientDto>("Ingredient not found.");
        }

        if (request.Name is not null)
        {
            var displayName = RecipeMarkdownSync.NormalizeDisplayName(request.Name);
            if (displayName.Length == 0 || displayName.Length > MaxIngredientNameLength)
            {
                return RecipeServiceResult.BadRequest<IngredientDto>(
                    $"Ingredient name must be 1–{MaxIngredientNameLength} characters.");
            }

            var normalized = RecipeMarkdownSync.NormalizeIngredientName(displayName);
            var conflict = await db.Ingredients
                .AnyAsync(i => i.Id != entity.Id && i.NormalizedName == normalized, ct);
            if (conflict)
            {
                return RecipeServiceResult.Conflict<IngredientDto>(
                    $"An ingredient named '{displayName}' already exists.");
            }

            entity.Name = displayName;
            entity.NormalizedName = normalized;
        }

        if (request.ClearCategory)
        {
            entity.Category = null;
        }
        else if (request.Category is not null)
        {
            var category = TrimToNull(request.Category);
            if (category is not null && category.Length > MaxCategoryLength)
            {
                return RecipeServiceResult.BadRequest<IngredientDto>(
                    $"Category must be {MaxCategoryLength} characters or fewer.");
            }

            entity.Category = category;
        }

        if (request.ClearDefaultUnit)
        {
            entity.DefaultUnit = null;
        }
        else if (request.DefaultUnit is not null)
        {
            var defaultUnit = TrimToNull(request.DefaultUnit);
            if (defaultUnit is not null && defaultUnit.Length > MaxUnitLength)
            {
                return RecipeServiceResult.BadRequest<IngredientDto>(
                    $"Default unit must be {MaxUnitLength} characters or fewer.");
            }

            entity.DefaultUnit = defaultUnit;
        }

        entity.UpdatedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);

        var usage = await db.RecipeIngredients
            .CountAsync(ri => ri.IngredientId == entity.Id && ri.Recipe.DeletedAt == null && ri.Recipe.Note.DeletedAt == null, ct);
        return RecipeServiceResult.Ok<IngredientDto>(ToIngredientDto(entity, usage));
    }

    public async Task<RecipeServiceResult<bool>> DeleteIngredientAsync(
        Guid ingredientId,
        CancellationToken ct = default)
    {
        var entity = await db.Ingredients.FirstOrDefaultAsync(i => i.Id == ingredientId, ct);
        if (entity is null)
        {
            return RecipeServiceResult.NotFound<bool>("Ingredient not found.");
        }

        var inActiveRecipe = await db.RecipeIngredients
            .AnyAsync(ri => ri.IngredientId == ingredientId && ri.Recipe.DeletedAt == null && ri.Recipe.Note.DeletedAt == null, ct);
        if (inActiveRecipe)
        {
            return RecipeServiceResult.Conflict<bool>("Cannot delete an ingredient that is used by active recipes.");
        }

        var staleLinks = await db.RecipeIngredients
            .Where(ri => ri.IngredientId == ingredientId)
            .ToListAsync(ct);
        if (staleLinks.Count > 0)
        {
            db.RecipeIngredients.RemoveRange(staleLinks);
        }

        db.Ingredients.Remove(entity);
        await db.SaveChangesAsync(ct);
        return RecipeServiceResult.Ok<bool>(true, StatusCodes.Status204NoContent);
    }

    public async Task<IReadOnlyList<RecipeSummaryDto>> ListRecipesAsync(
        Guid userId,
        bool enforceAgentPrivacy = false,
        string? query = null,
        Guid? ingredientId = null,
        bool? sharedOnly = null,
        CancellationToken ct = default)
    {
        var recipes = await db.Recipes
            .AsNoTracking()
            .Include(r => r.User)
            .Include(r => r.Note)
                .ThenInclude(n => n.Tags)
            .Include(r => r.Ingredients)
                .ThenInclude(ri => ri.Ingredient)
            .Where(r => r.DeletedAt == null
                && r.Note.DeletedAt == null
                && (r.UserId == userId || r.IsShared))
            .ToListAsync(ct);

        var filtered = recipes.AsEnumerable();

        if (enforceAgentPrivacy)
        {
            filtered = filtered.Where(r => r.Note.AllowAgentRead);
        }

        if (sharedOnly == true)
        {
            filtered = filtered.Where(r => r.IsShared);
        }

        if (ingredientId.HasValue)
        {
            filtered = filtered.Where(r => r.Ingredients.Any(ri => ri.IngredientId == ingredientId.Value));
        }

        var trimmedQuery = query?.Trim();
        if (!string.IsNullOrEmpty(trimmedQuery))
        {
            filtered = filtered.Where(r =>
                r.Note.Title.Contains(trimmedQuery, StringComparison.OrdinalIgnoreCase)
                || r.Note.Tags.Any(t => t.Tag.Contains(trimmedQuery, StringComparison.OrdinalIgnoreCase))
                || r.Ingredients.Any(ri => ri.Ingredient.Name.Contains(trimmedQuery, StringComparison.OrdinalIgnoreCase)));
        }

        return filtered
            .OrderByDescending(r => r.Note.UpdatedAt)
            .Select(r => ToSummaryDto(r, userId))
            .ToList();
    }

    public async Task<RecipeDetailDto?> GetRecipeByIdAsync(
        Guid userId,
        Guid recipeId,
        bool enforceAgentPrivacy = false,
        CancellationToken ct = default)
    {
        var recipe = await db.Recipes
            .AsNoTracking()
            .Include(r => r.User)
            .Include(r => r.Note)
                .ThenInclude(n => n.Tags)
            .Include(r => r.Ingredients)
                .ThenInclude(ri => ri.Ingredient)
            .FirstOrDefaultAsync(r =>
                r.Id == recipeId
                && r.DeletedAt == null
                && r.Note.DeletedAt == null
                && (r.UserId == userId || r.IsShared), ct);

        if (recipe is null) return null;
        if (enforceAgentPrivacy && !recipe.Note.AllowAgentRead) return null;

        return ToDetailDto(recipe, userId);
    }

    public async Task<RecipeDetailDto?> GetRecipeByNoteIdAsync(
        Guid userId,
        Guid noteId,
        bool enforceAgentPrivacy = false,
        CancellationToken ct = default)
    {
        var recipe = await db.Recipes
            .AsNoTracking()
            .Include(r => r.User)
            .Include(r => r.Note)
                .ThenInclude(n => n.Tags)
            .Include(r => r.Ingredients)
                .ThenInclude(ri => ri.Ingredient)
            .FirstOrDefaultAsync(r =>
                r.NoteId == noteId
                && r.DeletedAt == null
                && r.Note.DeletedAt == null
                && (r.UserId == userId || r.IsShared), ct);

        if (recipe is null) return null;
        if (enforceAgentPrivacy && !recipe.Note.AllowAgentRead) return null;

        return ToDetailDto(recipe, userId);
    }

    public async Task<RecipeServiceResult<RecipeDetailDto>> CreateRecipeAsync(
        Guid userId,
        CreateRecipeRequest request,
        CancellationToken ct = default)
    {
        var metaError = ValidateMetadata(request.Servings, request.PrepMinutes, request.CookMinutes, request.SourceUrl);
        if (metaError is not null)
        {
            return RecipeServiceResult.BadRequest<RecipeDetailDto>(metaError);
        }

        var rawContent = request.Content ?? string.Empty;
        if (rawContent.Length > MaxContentLength)
        {
            return RecipeServiceResult.BadRequest<RecipeDetailDto>(
                $"Recipe content must be {MaxContentLength} characters or fewer.");
        }

        var (resolvedIngredients, ingError) = await ResolveIngredientInputsAsync(
            userId,
            request.Ingredients ?? [],
            ct);
        if (ingError is not null)
        {
            return RecipeServiceResult.BadRequest<RecipeDetailDto>(ingError);
        }

        var syncedContent = RecipeMarkdownSync.SyncIngredientsIntoMarkdown(
            rawContent,
            resolvedIngredients.Select(x => new RecipeIngredientRenderItem(
                x.Ingredient.Name,
                x.Quantity,
                x.Unit,
                x.Preparation,
                x.GroupName)).ToList());

        var parsed = NoteFrontmatter.Parse(syncedContent);
        var title = !string.IsNullOrWhiteSpace(request.Title)
            ? request.Title.Trim()
            : (!string.IsNullOrWhiteSpace(parsed.Title) ? parsed.Title.Trim() : "Untitled Recipe");
        if (title.Length == 0 || title.Length > MaxTitleLength)
        {
            return RecipeServiceResult.BadRequest<RecipeDetailDto>(
                $"Recipe title must be 1–{MaxTitleLength} characters.");
        }

        var now = DateTimeOffset.UtcNow;
        var note = new Note
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            Title = title,
            Content = syncedContent,
            ContentHash = NoteFrontmatter.ComputeContentHash(syncedContent),
            Version = 1,
            AllowAgentRead = request.AllowAgentRead,
            CreatedAt = now,
            UpdatedAt = now,
        };

        foreach (var tag in parsed.Tags)
        {
            note.Tags.Add(new NoteTag
            {
                NoteId = note.Id,
                UserId = userId,
                Tag = tag,
            });
        }

        var recipe = new Recipe
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            NoteId = note.Id,
            Note = note,
            IsShared = request.IsShared,
            Servings = request.Servings,
            PrepMinutes = request.PrepMinutes,
            CookMinutes = request.CookMinutes,
            SourceUrl = TrimToNull(request.SourceUrl),
            CreatedAt = now,
            UpdatedAt = now,
        };

        for (var i = 0; i < resolvedIngredients.Count; i++)
        {
            var item = resolvedIngredients[i];
            recipe.Ingredients.Add(new RecipeIngredient
            {
                Id = Guid.NewGuid(),
                RecipeId = recipe.Id,
                IngredientId = item.Ingredient.Id,
                Ingredient = item.Ingredient,
                Quantity = item.Quantity,
                Unit = item.Unit,
                Preparation = item.Preparation,
                GroupName = item.GroupName,
                SortOrder = i,
            });
        }

        db.Notes.Add(note);
        db.Recipes.Add(recipe);
        await db.SaveChangesAsync(ct);

        var loaded = await GetRecipeByIdAsync(userId, recipe.Id, enforceAgentPrivacy: false, ct);
        return RecipeServiceResult.Ok<RecipeDetailDto>(loaded!, StatusCodes.Status201Created);
    }

    public async Task<RecipeServiceResult<RecipeDetailDto>> UpdateRecipeAsync(
        Guid userId,
        Guid recipeId,
        UpdateRecipeRequest request,
        bool enforceAgentPrivacy = false,
        CancellationToken ct = default)
    {
        var recipe = await db.Recipes
            .Include(r => r.User)
            .Include(r => r.Note)
                .ThenInclude(n => n.Tags)
            .Include(r => r.Ingredients)
                .ThenInclude(ri => ri.Ingredient)
            .FirstOrDefaultAsync(r =>
                r.Id == recipeId
                && r.DeletedAt == null
                && r.Note.DeletedAt == null, ct);

        if (recipe is null)
        {
            return RecipeServiceResult.NotFound<RecipeDetailDto>("Recipe not found.");
        }

        if (recipe.UserId != userId)
        {
            return recipe.IsShared
                ? RecipeServiceResult.Forbidden<RecipeDetailDto>("Shared recipes are read-only for other household members.")
                : RecipeServiceResult.NotFound<RecipeDetailDto>("Recipe not found.");
        }

        if (enforceAgentPrivacy && !recipe.Note.AllowAgentRead)
        {
            return RecipeServiceResult.NotFound<RecipeDetailDto>("Recipe not found.");
        }

        if (request.ExpectedVersion.HasValue && request.ExpectedVersion.Value != recipe.Note.Version)
        {
            return RecipeServiceResult.Conflict<RecipeDetailDto>("Recipe was modified by another session.");
        }

        var nextServings = request.ClearServings ? null : (request.Servings ?? recipe.Servings);
        var nextPrep = request.ClearPrepMinutes ? null : (request.PrepMinutes ?? recipe.PrepMinutes);
        var nextCook = request.ClearCookMinutes ? null : (request.CookMinutes ?? recipe.CookMinutes);
        var nextSourceUrl = request.ClearSourceUrl
            ? null
            : (request.SourceUrl is not null ? TrimToNull(request.SourceUrl) : recipe.SourceUrl);

        var metaError = ValidateMetadata(nextServings, nextPrep, nextCook, nextSourceUrl);
        if (metaError is not null)
        {
            return RecipeServiceResult.BadRequest<RecipeDetailDto>(metaError);
        }

        if (request.Content is not null && request.Content.Length > MaxContentLength)
        {
            return RecipeServiceResult.BadRequest<RecipeDetailDto>(
                $"Recipe content must be {MaxContentLength} characters or fewer.");
        }

        if (request.Title is not null)
        {
            var trimmedTitle = request.Title.Trim();
            if (trimmedTitle.Length == 0 || trimmedTitle.Length > MaxTitleLength)
            {
                return RecipeServiceResult.BadRequest<RecipeDetailDto>(
                    $"Recipe title must be 1–{MaxTitleLength} characters.");
            }

            recipe.Note.Title = trimmedTitle;
        }

        if (request.IsShared.HasValue)
        {
            recipe.IsShared = request.IsShared.Value;
        }

        if (request.AllowAgentRead.HasValue)
        {
            recipe.Note.AllowAgentRead = request.AllowAgentRead.Value;
        }

        recipe.Servings = nextServings;
        recipe.PrepMinutes = nextPrep;
        recipe.CookMinutes = nextCook;
        recipe.SourceUrl = nextSourceUrl;

        List<RecipeIngredientRenderItem> renderItems;
        if (request.Ingredients is not null)
        {
            var (resolvedIngredients, ingError) = await ResolveIngredientInputsAsync(
                userId,
                request.Ingredients,
                ct);
            if (ingError is not null)
            {
                return RecipeServiceResult.BadRequest<RecipeDetailDto>(ingError);
            }

            if (recipe.Ingredients.Count > 0)
            {
                db.RecipeIngredients.RemoveRange(recipe.Ingredients);
                recipe.Ingredients.Clear();
            }

            for (var i = 0; i < resolvedIngredients.Count; i++)
            {
                var item = resolvedIngredients[i];
                var entity = new RecipeIngredient
                {
                    Id = Guid.NewGuid(),
                    RecipeId = recipe.Id,
                    IngredientId = item.Ingredient.Id,
                    Ingredient = item.Ingredient,
                    Quantity = item.Quantity,
                    Unit = item.Unit,
                    Preparation = item.Preparation,
                    GroupName = item.GroupName,
                    SortOrder = i,
                };
                recipe.Ingredients.Add(entity);
                db.RecipeIngredients.Add(entity);
            }

            renderItems = resolvedIngredients.Select(x => new RecipeIngredientRenderItem(
                x.Ingredient.Name,
                x.Quantity,
                x.Unit,
                x.Preparation,
                x.GroupName)).ToList();
        }
        else
        {
            renderItems = recipe.Ingredients
                .OrderBy(ri => ri.SortOrder)
                .Select(ri => new RecipeIngredientRenderItem(
                    ri.Ingredient.Name,
                    ri.Quantity,
                    ri.Unit,
                    ri.Preparation,
                    ri.GroupName))
                .ToList();
        }

        var baseContent = request.Content ?? recipe.Note.Content;
        var syncedContent = RecipeMarkdownSync.SyncIngredientsIntoMarkdown(baseContent, renderItems);
        recipe.Note.Content = syncedContent;
        recipe.Note.ContentHash = NoteFrontmatter.ComputeContentHash(syncedContent);

        var parsed = NoteFrontmatter.Parse(syncedContent);
        if (request.Title is null && !string.IsNullOrWhiteSpace(parsed.Title))
        {
            var fmTitle = parsed.Title.Trim();
            if (fmTitle.Length <= MaxTitleLength)
            {
                recipe.Note.Title = fmTitle;
            }
        }

        SyncNoteTags(recipe.Note, parsed.Tags, userId);

        var now = DateTimeOffset.UtcNow;
        recipe.Note.Version += 1;
        recipe.Note.UpdatedAt = now;
        recipe.UpdatedAt = now;

        await db.SaveChangesAsync(ct);

        var loaded = await GetRecipeByIdAsync(userId, recipe.Id, enforceAgentPrivacy: false, ct);
        return RecipeServiceResult.Ok<RecipeDetailDto>(loaded!);
    }

    public async Task<RecipeServiceResult<bool>> DeleteRecipeAsync(
        Guid userId,
        Guid recipeId,
        CancellationToken ct = default)
    {
        var recipe = await db.Recipes
            .Include(r => r.Note)
                .ThenInclude(n => n.Tags)
            .FirstOrDefaultAsync(r =>
                r.Id == recipeId
                && r.DeletedAt == null
                && r.Note.DeletedAt == null, ct);

        if (recipe is null)
        {
            return RecipeServiceResult.NotFound<bool>("Recipe not found.");
        }

        if (recipe.UserId != userId)
        {
            return recipe.IsShared
                ? RecipeServiceResult.Forbidden<bool>("Shared recipes can only be deleted by their owner.")
                : RecipeServiceResult.NotFound<bool>("Recipe not found.");
        }

        var now = DateTimeOffset.UtcNow;
        recipe.DeletedAt = now;
        recipe.UpdatedAt = now;
        recipe.Note.DeletedAt = now;
        recipe.Note.UpdatedAt = now;
        if (recipe.Note.Tags.Count > 0)
        {
            db.NoteTags.RemoveRange(recipe.Note.Tags);
        }

        await db.SaveChangesAsync(ct);
        return RecipeServiceResult.Ok<bool>(true, StatusCodes.Status204NoContent);
    }

    public static IReadOnlyList<RecipeIngredientRenderItem> ToRenderItems(Recipe recipe)
    {
        return recipe.Ingredients
            .OrderBy(ri => ri.SortOrder)
            .Select(ri => new RecipeIngredientRenderItem(
                ri.Ingredient.Name,
                ri.Quantity,
                ri.Unit,
                ri.Preparation,
                ri.GroupName))
            .ToList();
    }

    private sealed record ResolvedIngredientItem(
        Ingredient Ingredient,
        decimal? Quantity,
        string? Unit,
        string? Preparation,
        string? GroupName);

    private async Task<(List<ResolvedIngredientItem> Items, string? Error)> ResolveIngredientInputsAsync(
        Guid userId,
        IReadOnlyList<RecipeIngredientInput> inputs,
        CancellationToken ct)
    {
        if (inputs.Count > MaxIngredientsPerRecipe)
        {
            return ([], $"A recipe can have at most {MaxIngredientsPerRecipe} ingredients.");
        }

        var requestedIds = inputs
            .Where(i => i.IngredientId.HasValue)
            .Select(i => i.IngredientId!.Value)
            .Distinct()
            .ToList();

        var existingById = requestedIds.Count > 0
            ? await db.Ingredients
                .Where(i => requestedIds.Contains(i.Id))
                .ToDictionaryAsync(i => i.Id, ct)
            : new Dictionary<Guid, Ingredient>();

        var requestedNames = inputs
            .Where(i => !i.IngredientId.HasValue && !string.IsNullOrWhiteSpace(i.Name))
            .Select(i => RecipeMarkdownSync.NormalizeIngredientName(i.Name))
            .Where(n => n.Length > 0)
            .Distinct(StringComparer.Ordinal)
            .ToList();

        var existingByNorm = requestedNames.Count > 0
            ? await db.Ingredients
                .Where(i => requestedNames.Contains(i.NormalizedName))
                .ToDictionaryAsync(i => i.NormalizedName, StringComparer.Ordinal, ct)
            : new Dictionary<string, Ingredient>(StringComparer.Ordinal);

        var now = DateTimeOffset.UtcNow;
        var resolved = new List<ResolvedIngredientItem>(inputs.Count);

        foreach (var input in inputs)
        {
            if (input.Quantity.HasValue && input.Quantity.Value < 0)
            {
                return ([], "Ingredient quantity cannot be negative.");
            }

            var unit = TrimToNull(input.Unit);
            if (unit is not null && unit.Length > MaxUnitLength)
            {
                return ([], $"Ingredient unit must be {MaxUnitLength} characters or fewer.");
            }

            var preparation = TrimToNull(input.Preparation);
            if (preparation is not null && preparation.Length > MaxPreparationLength)
            {
                return ([], $"Ingredient preparation must be {MaxPreparationLength} characters or fewer.");
            }

            var groupName = TrimToNull(input.GroupName);
            if (groupName is not null && groupName.Length > MaxGroupNameLength)
            {
                return ([], $"Ingredient group name must be {MaxGroupNameLength} characters or fewer.");
            }

            Ingredient ingredient;
            if (input.IngredientId.HasValue)
            {
                if (!existingById.TryGetValue(input.IngredientId.Value, out ingredient!))
                {
                    return ([], $"Ingredient {input.IngredientId.Value} was not found.");
                }
            }
            else
            {
                var displayName = RecipeMarkdownSync.NormalizeDisplayName(input.Name);
                if (displayName.Length == 0 || displayName.Length > MaxIngredientNameLength)
                {
                    return ([], $"Each ingredient must specify an ingredientId or a name (1–{MaxIngredientNameLength} characters).");
                }

                var normalized = RecipeMarkdownSync.NormalizeIngredientName(displayName);
                if (!existingByNorm.TryGetValue(normalized, out ingredient!))
                {
                    var category = TrimToNull(input.Category);
                    if (category is not null && category.Length > MaxCategoryLength)
                    {
                        category = category[..MaxCategoryLength];
                    }

                    ingredient = new Ingredient
                    {
                        Id = Guid.NewGuid(),
                        Name = displayName,
                        NormalizedName = normalized,
                        Category = category,
                        DefaultUnit = unit,
                        CreatedByUserId = userId,
                        CreatedAt = now,
                        UpdatedAt = now,
                    };

                    db.Ingredients.Add(ingredient);
                    existingByNorm[normalized] = ingredient;
                }
            }

            resolved.Add(new ResolvedIngredientItem(
                ingredient,
                input.Quantity,
                unit,
                preparation,
                groupName));
        }

        return (resolved, null);
    }

    private void SyncNoteTags(Note note, IReadOnlyList<string> parsedTags, Guid userId)
    {
        var desiredTags = new HashSet<string>(parsedTags, StringComparer.Ordinal);
        var toRemove = note.Tags.Where(t => !desiredTags.Contains(t.Tag)).ToList();
        foreach (var oldTag in toRemove)
        {
            note.Tags.Remove(oldTag);
            db.NoteTags.Remove(oldTag);
        }

        var existingTagNames = note.Tags.Select(t => t.Tag).ToHashSet(StringComparer.Ordinal);
        foreach (var newTag in desiredTags)
        {
            if (!existingTagNames.Contains(newTag))
            {
                note.Tags.Add(new NoteTag
                {
                    NoteId = note.Id,
                    UserId = userId,
                    Tag = newTag,
                });
            }
        }
    }

    private static string? ValidateMetadata(int? servings, int? prepMinutes, int? cookMinutes, string? sourceUrl)
    {
        if (servings is < 1 or > 1000)
        {
            return "Servings must be between 1 and 1000.";
        }

        if (prepMinutes is < 0 or > 10080)
        {
            return "Prep time must be between 0 and 10080 minutes.";
        }

        if (cookMinutes is < 0 or > 10080)
        {
            return "Cook time must be between 0 and 10080 minutes.";
        }

        var trimmedUrl = TrimToNull(sourceUrl);
        if (trimmedUrl is not null)
        {
            if (trimmedUrl.Length > MaxSourceUrlLength)
            {
                return $"Source URL must be {MaxSourceUrlLength} characters or fewer.";
            }

            if (!Uri.TryCreate(trimmedUrl, UriKind.Absolute, out var parsedUri)
                || (parsedUri.Scheme != Uri.UriSchemeHttp && parsedUri.Scheme != Uri.UriSchemeHttps))
            {
                return "Source URL must be a valid http:// or https:// URL.";
            }
        }

        return null;
    }

    private static string? TrimToNull(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        return value.Trim();
    }

    private static IngredientDto ToIngredientDto(Ingredient i, int usageCount) =>
        new(
            i.Id,
            i.Name,
            i.NormalizedName,
            i.Category,
            i.DefaultUnit,
            usageCount,
            i.CreatedAt,
            i.UpdatedAt);

    public static RecipeSummaryDto ToSummaryDto(Recipe r, Guid viewerUserId)
    {
        var tags = r.Note.Tags.Select(t => t.Tag).OrderBy(t => t, StringComparer.Ordinal).ToList();
        return new RecipeSummaryDto(
            r.Id,
            r.NoteId,
            r.UserId,
            r.User?.DisplayName ?? string.Empty,
            r.UserId == viewerUserId,
            r.IsShared,
            r.Note.Title,
            tags,
            NoteFrontmatter.BuildExcerpt(r.Note.Content),
            r.Servings,
            r.PrepMinutes,
            r.CookMinutes,
            r.SourceUrl,
            r.Ingredients.Count,
            r.Note.AllowAgentRead,
            r.Note.Version,
            r.CreatedAt,
            r.Note.UpdatedAt);
    }

    public static RecipeDetailDto ToDetailDto(Recipe r, Guid viewerUserId)
    {
        var tags = r.Note.Tags.Select(t => t.Tag).OrderBy(t => t, StringComparer.Ordinal).ToList();
        var ingredients = r.Ingredients
            .OrderBy(ri => ri.SortOrder)
            .Select(ri => new RecipeIngredientDto(
                ri.Id,
                ri.IngredientId,
                ri.Ingredient.Name,
                ri.Ingredient.Category,
                ri.Quantity,
                ri.Unit,
                ri.Preparation,
                ri.GroupName,
                ri.SortOrder))
            .ToList();

        return new RecipeDetailDto(
            r.Id,
            r.NoteId,
            r.UserId,
            r.User?.DisplayName ?? string.Empty,
            r.UserId == viewerUserId,
            r.IsShared,
            r.Note.Title,
            r.Note.Content,
            tags,
            r.Note.ContentHash,
            r.Note.Version,
            r.Note.AllowAgentRead,
            r.Servings,
            r.PrepMinutes,
            r.CookMinutes,
            r.SourceUrl,
            ingredients,
            r.CreatedAt,
            r.Note.UpdatedAt);
    }
}

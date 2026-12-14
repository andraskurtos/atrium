using System.Security.Claims;
using Atrium.Api.Auth;
using Atrium.Api.Chat;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Endpoints;

public static class AiConfigEndpoints
{
    public static void MapAiConfigEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/ai")
            .RequireAuthorization(AuthConstants.HumanJwtOnlyPolicy);

        group.MapGet("/config", async (
            ClaimsPrincipal principal,
            AiConfigService service,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();
            var config = await service.GetConfigAsync(userId.Value, ct);
            return Results.Ok(config);
        });

        group.MapPost("/providers", async (
            CreateAiProviderRequest request,
            ClaimsPrincipal principal,
            AppDbContext db,
            SecretProtector secretProtector,
            AiConfigService service,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            await service.EnsureLegacyBackfillAsync(userId.Value, ct);

            var name = request.Name?.Trim() ?? string.Empty;
            if (name.Length is 0 or > 80)
            {
                return Results.BadRequest(new { error = "Provider name must be 1–80 characters." });
            }

            if (!AiConfigService.IsValidHttpUrl(request.BaseUrl, out var normalizedUrl))
            {
                return Results.BadRequest(new { error = "Base URL must be a valid http(s) URL (max 500 characters)." });
            }

            var now = DateTimeOffset.UtcNow;
            var provider = new AiProvider
            {
                Id = Guid.NewGuid(),
                UserId = userId.Value,
                Name = name,
                BaseUrl = normalizedUrl,
                ApiKeyEncrypted = !string.IsNullOrWhiteSpace(request.ApiKey)
                    ? secretProtector.Protect(request.ApiKey.Trim())
                    : null,
                CreatedAt = now,
                UpdatedAt = now,
            };

            db.AiProviders.Add(provider);

            var userPrefs = await db.UserPreferences.FirstOrDefaultAsync(p => p.UserId == userId.Value, ct);
            if (userPrefs is not null && userPrefs.UseOwnerAiConfig is null)
            {
                var isOwner = await db.Users
                    .AsNoTracking()
                    .AnyAsync(u => u.Id == userId.Value && u.Role == AuthConstants.OwnerRole, ct);
                if (!isOwner)
                {
                    userPrefs.UseOwnerAiConfig = false;
                }
            }

            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/ai/providers/{provider.Id}", AiConfigService.ToProviderDto(provider));
        });

        group.MapPut("/providers/{id:guid}", async (
            Guid id,
            UpdateAiProviderRequest request,
            ClaimsPrincipal principal,
            AppDbContext db,
            SecretProtector secretProtector,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var provider = await db.AiProviders
                .FirstOrDefaultAsync(p => p.Id == id && p.UserId == userId.Value, ct);
            if (provider is null) return Results.NotFound();

            var name = request.Name?.Trim() ?? string.Empty;
            if (name.Length is 0 or > 80)
            {
                return Results.BadRequest(new { error = "Provider name must be 1–80 characters." });
            }

            if (!AiConfigService.IsValidHttpUrl(request.BaseUrl, out var normalizedUrl))
            {
                return Results.BadRequest(new { error = "Base URL must be a valid http(s) URL (max 500 characters)." });
            }

            provider.Name = name;
            provider.BaseUrl = normalizedUrl;
            if (request.ClearApiKey)
            {
                provider.ApiKeyEncrypted = null;
            }
            else if (!string.IsNullOrWhiteSpace(request.ApiKey))
            {
                provider.ApiKeyEncrypted = secretProtector.Protect(request.ApiKey.Trim());
            }

            provider.UpdatedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);
            return Results.Ok(AiConfigService.ToProviderDto(provider));
        });

        group.MapDelete("/providers/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var provider = await db.AiProviders
                .Include(p => p.Models)
                .FirstOrDefaultAsync(p => p.Id == id && p.UserId == userId.Value, ct);
            if (provider is null) return Results.NotFound();

            var removedModelIds = provider.Models.Select(m => m.Id).ToHashSet();
            if (removedModelIds.Count > 0)
            {
                var affectedPrefs = await db.UserPreferences
                    .Where(p =>
                        (p.DefaultAiModelId.HasValue && removedModelIds.Contains(p.DefaultAiModelId.Value))
                        || (p.DefaultVisionModelId.HasValue && removedModelIds.Contains(p.DefaultVisionModelId.Value))
                        || (p.DefaultFastModelId.HasValue && removedModelIds.Contains(p.DefaultFastModelId.Value)))
                    .ToListAsync(ct);
                foreach (var pref in affectedPrefs)
                {
                    if (pref.DefaultAiModelId.HasValue && removedModelIds.Contains(pref.DefaultAiModelId.Value))
                    {
                        pref.DefaultAiModelId = null;
                    }

                    if (pref.DefaultVisionModelId.HasValue && removedModelIds.Contains(pref.DefaultVisionModelId.Value))
                    {
                        pref.DefaultVisionModelId = null;
                    }

                    if (pref.DefaultFastModelId.HasValue && removedModelIds.Contains(pref.DefaultFastModelId.Value))
                    {
                        pref.DefaultFastModelId = null;
                    }
                }
            }

            db.AiProviders.Remove(provider);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        group.MapPost("/providers/{id:guid}/discover-models", async (
            Guid id,
            ClaimsPrincipal principal,
            AiConfigService service,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var result = await service.DiscoverModelsAsync(userId.Value, id, ct);
            return Results.Ok(result);
        });

        group.MapPost("/models", async (
            CreateAiModelRequest request,
            ClaimsPrincipal principal,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var provider = await db.AiProviders
                .AsNoTracking()
                .FirstOrDefaultAsync(p => p.Id == request.ProviderId && p.UserId == userId.Value, ct);
            if (provider is null) return Results.NotFound(new { error = "Provider not found." });

            var modelId = request.ModelId?.Trim() ?? string.Empty;
            if (modelId.Length is 0 or > 160)
            {
                return Results.BadRequest(new { error = "Model ID must be 1–160 characters." });
            }

            var displayName = string.IsNullOrWhiteSpace(request.DisplayName) ? modelId : request.DisplayName.Trim();
            if (displayName.Length > 120)
            {
                displayName = displayName[..120];
            }

            var now = DateTimeOffset.UtcNow;
            var model = new AiModel
            {
                Id = Guid.NewGuid(),
                UserId = userId.Value,
                ProviderId = provider.Id,
                ModelId = modelId,
                DisplayName = displayName,
                SupportsVision = request.SupportsVision,
                SortOrder = request.SortOrder,
                CreatedAt = now,
                UpdatedAt = now,
            };

            db.AiModels.Add(model);

            var prefs = await db.UserPreferences.FirstOrDefaultAsync(p => p.UserId == userId.Value, ct);
            if (prefs is not null)
            {
                prefs.DefaultAiModelId ??= model.Id;
                if (model.SupportsVision && prefs.DefaultVisionModelId is null)
                {
                    prefs.DefaultVisionModelId = model.Id;
                }
            }

            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/ai/models/{model.Id}", AiConfigService.ToModelDto(model, provider.Name));
        });

        group.MapPut("/models/{id:guid}", async (
            Guid id,
            UpdateAiModelRequest request,
            ClaimsPrincipal principal,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var model = await db.AiModels
                .Include(m => m.Provider)
                .FirstOrDefaultAsync(m => m.Id == id && m.UserId == userId.Value, ct);
            if (model is null) return Results.NotFound();

            var modelId = request.ModelId?.Trim() ?? string.Empty;
            if (modelId.Length is 0 or > 160)
            {
                return Results.BadRequest(new { error = "Model ID must be 1–160 characters." });
            }

            var displayName = string.IsNullOrWhiteSpace(request.DisplayName) ? modelId : request.DisplayName.Trim();
            if (displayName.Length > 120)
            {
                displayName = displayName[..120];
            }

            model.ModelId = modelId;
            model.DisplayName = displayName;
            model.SupportsVision = request.SupportsVision;
            model.SortOrder = request.SortOrder;
            model.UpdatedAt = DateTimeOffset.UtcNow;

            if (!model.SupportsVision)
            {
                var affectedVisionPrefs = await db.UserPreferences
                    .Where(p => p.DefaultVisionModelId == model.Id)
                    .ToListAsync(ct);
                foreach (var pref in affectedVisionPrefs)
                {
                    pref.DefaultVisionModelId = null;
                }
            }

            await db.SaveChangesAsync(ct);
            return Results.Ok(AiConfigService.ToModelDto(model, model.Provider.Name));
        });

        group.MapDelete("/models/{id:guid}", async (
            Guid id,
            ClaimsPrincipal principal,
            AppDbContext db,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var model = await db.AiModels
                .FirstOrDefaultAsync(m => m.Id == id && m.UserId == userId.Value, ct);
            if (model is null) return Results.NotFound();

            var affectedPrefs = await db.UserPreferences
                .Where(p => p.DefaultAiModelId == model.Id || p.DefaultVisionModelId == model.Id || p.DefaultFastModelId == model.Id)
                .ToListAsync(ct);
            foreach (var pref in affectedPrefs)
            {
                if (pref.DefaultAiModelId == model.Id) pref.DefaultAiModelId = null;
                if (pref.DefaultVisionModelId == model.Id) pref.DefaultVisionModelId = null;
                if (pref.DefaultFastModelId == model.Id) pref.DefaultFastModelId = null;
            }

            db.AiModels.Remove(model);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        group.MapPut("/sharing", async (
            UpdateAiSharingRequest request,
            ClaimsPrincipal principal,
            AppDbContext db,
            AiConfigService service,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var user = await db.Users
                .AsNoTracking()
                .FirstOrDefaultAsync(u => u.Id == userId.Value && u.IsActive, ct);
            if (user is null) return Results.Unauthorized();

            var prefs = await db.UserPreferences.FirstOrDefaultAsync(p => p.UserId == userId.Value, ct);
            if (prefs is null) return Results.NotFound();

            var isOwner = string.Equals(user.Role, AuthConstants.OwnerRole, StringComparison.OrdinalIgnoreCase);

            if (request.ShareWithHousehold.HasValue)
            {
                if (!isOwner)
                {
                    return Results.Forbid();
                }

                prefs.ShareAiConfigWithHousehold = request.ShareWithHousehold.Value;
            }

            if (request.UseOwnerConfig.HasValue)
            {
                if (isOwner)
                {
                    return Results.BadRequest(new { error = "Household owners always use their own AI configuration." });
                }

                if (request.UseOwnerConfig.Value)
                {
                    var ownerSharingEnabled = await db.Users
                        .AsNoTracking()
                        .Where(u => u.Role == AuthConstants.OwnerRole && u.IsActive)
                        .Join(
                            db.UserPreferences.AsNoTracking(),
                            u => u.Id,
                            p => p.UserId,
                            (_, p) => p.ShareAiConfigWithHousehold)
                        .FirstOrDefaultAsync(ct);
                    if (!ownerSharingEnabled)
                    {
                        return Results.BadRequest(new { error = "The household owner has not enabled shared AI API access." });
                    }
                }

                prefs.UseOwnerAiConfig = request.UseOwnerConfig.Value;
            }

            await db.SaveChangesAsync(ct);
            var updated = await service.GetConfigAsync(userId.Value, ct);
            return Results.Ok(updated);
        });

        group.MapPut("/defaults", async (
            UpdateAiDefaultsRequest request,
            ClaimsPrincipal principal,
            AppDbContext db,
            SecretProtector secretProtector,
            AiConfigService service,
            CancellationToken ct) =>
        {
            var userId = principal.GetUserId();
            if (userId is null) return Results.Unauthorized();

            var prefs = await db.UserPreferences.FirstOrDefaultAsync(p => p.UserId == userId.Value, ct);
            if (prefs is null) return Results.NotFound();

            var sharingState = await service.GetSharingStateAsync(userId.Value, ct);
            var effectiveModelUserId = sharingState.EffectiveConfigUserId;

            if (request.DefaultModelId.HasValue)
            {
                var exists = await db.AiModels.AnyAsync(
                    m => m.Id == request.DefaultModelId.Value && m.UserId == effectiveModelUserId,
                    ct);
                if (!exists)
                {
                    return Results.BadRequest(new { error = "Default model not found." });
                }
            }

            if (request.DefaultVisionModelId.HasValue)
            {
                var visionModel = await db.AiModels
                    .AsNoTracking()
                    .FirstOrDefaultAsync(
                        m => m.Id == request.DefaultVisionModelId.Value && m.UserId == effectiveModelUserId,
                        ct);
                if (visionModel is null)
                {
                    return Results.BadRequest(new { error = "Default vision model not found." });
                }

                if (!visionModel.SupportsVision)
                {
                    return Results.BadRequest(new { error = "Default vision model must have vision enabled." });
                }
            }

            if (request.DefaultFastModelId.HasValue)
            {
                var exists = await db.AiModels.AnyAsync(
                    m => m.Id == request.DefaultFastModelId.Value && m.UserId == effectiveModelUserId,
                    ct);
                if (!exists)
                {
                    return Results.BadRequest(new { error = "Default fast model not found." });
                }
            }

            prefs.DefaultAiModelId = request.DefaultModelId;
            prefs.DefaultVisionModelId = request.DefaultVisionModelId;
            prefs.DefaultFastModelId = request.DefaultFastModelId;

            // When using the household owner's shared AI config, web search also uses the owner's config
            // so do not overwrite the member's personal web search credentials.
            if (!sharingState.UsingOwnerConfig)
            {
                var webProvider = string.IsNullOrWhiteSpace(request.WebSearchProvider)
                    ? WebSearchProviders.DuckDuckGo
                    : request.WebSearchProvider.Trim().ToLowerInvariant();
                if (!WebSearchProviders.Valid.Contains(webProvider))
                {
                    return Results.BadRequest(new { error = "Unsupported web search provider." });
                }

                string? normalizedWebUrl = null;
                if (!string.IsNullOrWhiteSpace(request.WebSearchUrl))
                {
                    if (!AiConfigService.IsValidHttpUrl(request.WebSearchUrl, out var validUrl))
                    {
                        return Results.BadRequest(new { error = "Web search URL must be a valid http(s) URL." });
                    }

                    normalizedWebUrl = validUrl;
                }
                else if (webProvider == WebSearchProviders.SearXng)
                {
                    return Results.BadRequest(new { error = "SearXNG requires a base URL." });
                }

                prefs.WebSearchProvider = webProvider;
                prefs.WebSearchUrl = normalizedWebUrl;

                if (request.ClearWebSearchApiKey)
                {
                    prefs.WebSearchApiKeyEncrypted = null;
                }
                else if (!string.IsNullOrWhiteSpace(request.WebSearchApiKey))
                {
                    prefs.WebSearchApiKeyEncrypted = secretProtector.Protect(request.WebSearchApiKey.Trim());
                }
            }

            await db.SaveChangesAsync(ct);
            var updated = await service.GetConfigAsync(userId.Value, ct);
            return Results.Ok(updated);
        });
    }
}


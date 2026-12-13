using System.Net.Http.Headers;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Chat;

public sealed class AiConfigService(
    AppDbContext db,
    SecretProtector secretProtector,
    IHttpClientFactory httpClientFactory)
{
    public sealed record EffectiveAiSharingState(
        bool UsingOwnerConfig,
        Guid EffectiveConfigUserId);

    public sealed record VoiceSharingResolution(
        bool UsingOwnerConfig,
        Guid EffectiveConfigUserId,
        UserPreferences? CallerPreferences,
        UserPreferences? OwnerPreferences);

    private sealed record AiSharingContext(
        bool IsOwner,
        bool ShareWithHousehold,
        bool OwnerSharingAvailable,
        bool UsingOwnerConfig,
        Guid EffectiveConfigUserId,
        string? OwnerDisplayName,
        UserPreferences? CallerPreferences,
        UserPreferences? OwnerPreferences);

    public async Task<EffectiveAiSharingState> GetSharingStateAsync(Guid userId, CancellationToken ct)
    {
        var ctx = await ResolveSharingContextAsync(userId, ct);
        return new EffectiveAiSharingState(ctx.UsingOwnerConfig, ctx.EffectiveConfigUserId);
    }

    public async Task<VoiceSharingResolution> GetEffectiveVoiceOwnerAsync(Guid userId, CancellationToken ct)
    {
        var ctx = await ResolveSharingContextAsync(userId, ct);
        return new VoiceSharingResolution(
            ctx.UsingOwnerConfig,
            ctx.EffectiveConfigUserId,
            ctx.CallerPreferences,
            ctx.OwnerPreferences);
    }

    public async Task<AiConfigResponse> GetConfigAsync(Guid userId, CancellationToken ct)
    {
        var ctx = await ResolveSharingContextAsync(userId, ct);

        var providers = (await db.AiProviders
            .AsNoTracking()
            .Where(p => p.UserId == ctx.EffectiveConfigUserId)
            .ToListAsync(ct))
            .OrderBy(p => p.CreatedAt)
            .ToList();

        var providerNames = providers.ToDictionary(p => p.Id, p => p.Name);

        var models = (await db.AiModels
            .AsNoTracking()
            .Where(m => m.UserId == ctx.EffectiveConfigUserId)
            .ToListAsync(ct))
            .OrderBy(m => m.SortOrder)
            .ThenBy(m => m.CreatedAt)
            .ToList();

        // Never expose owner provider base URLs or key metadata to household members.
        var providerDtos = ctx.UsingOwnerConfig
            ? []
            : providers.Select(ToProviderDto).ToList();

        var modelDtos = models
            .Select(m => ToModelDto(m, providerNames.GetValueOrDefault(m.ProviderId, string.Empty)))
            .ToList();

        var modelIds = models.Select(m => m.Id).ToHashSet();
        var visionModelIds = models.Where(m => m.SupportsVision).Select(m => m.Id).ToHashSet();

        Guid? defaultModelId = ctx.CallerPreferences?.DefaultAiModelId is Guid callerDefault && modelIds.Contains(callerDefault)
            ? callerDefault
            : null;
        Guid? defaultVisionModelId = ctx.CallerPreferences?.DefaultVisionModelId is Guid callerVision && visionModelIds.Contains(callerVision)
            ? callerVision
            : null;
        Guid? defaultFastModelId = ctx.CallerPreferences?.DefaultFastModelId is Guid callerFast && modelIds.Contains(callerFast)
            ? callerFast
            : null;

        if (ctx.UsingOwnerConfig)
        {
            defaultModelId ??= ctx.OwnerPreferences?.DefaultAiModelId is Guid ownerDefault && modelIds.Contains(ownerDefault)
                ? ownerDefault
                : null;
            defaultVisionModelId ??= ctx.OwnerPreferences?.DefaultVisionModelId is Guid ownerVision && visionModelIds.Contains(ownerVision)
                ? ownerVision
                : null;
            defaultFastModelId ??= ctx.OwnerPreferences?.DefaultFastModelId is Guid ownerFast && modelIds.Contains(ownerFast)
                ? ownerFast
                : null;
        }

        WebSearchConfigDto webSearch;
        if (ctx.UsingOwnerConfig)
        {
            var ownerWebProvider = string.IsNullOrWhiteSpace(ctx.OwnerPreferences?.WebSearchProvider)
                ? WebSearchProviders.DuckDuckGo
                : ctx.OwnerPreferences.WebSearchProvider;
            // Do not expose owner's private SearXNG URL or API key state to members.
            webSearch = new WebSearchConfigDto(ownerWebProvider, null, false);
        }
        else
        {
            var webProvider = string.IsNullOrWhiteSpace(ctx.CallerPreferences?.WebSearchProvider)
                ? WebSearchProviders.DuckDuckGo
                : ctx.CallerPreferences.WebSearchProvider;
            webSearch = new WebSearchConfigDto(
                webProvider,
                ctx.CallerPreferences?.WebSearchUrl,
                !string.IsNullOrWhiteSpace(ctx.CallerPreferences?.WebSearchApiKeyEncrypted));
        }

        var sharing = new HouseholdAiSharingDto(
            ctx.IsOwner,
            ctx.ShareWithHousehold,
            ctx.OwnerSharingAvailable,
            ctx.UsingOwnerConfig,
            ctx.OwnerDisplayName);

        return new AiConfigResponse(
            providerDtos,
            modelDtos,
            defaultModelId,
            defaultVisionModelId,
            webSearch,
            sharing,
            defaultFastModelId);
    }

    public async Task<ResolvedWebSearchSettings> GetWebSearchSettingsAsync(Guid userId, CancellationToken ct)
    {
        var ctx = await ResolveSharingContextAsync(userId, ct);
        var activePrefs = ctx.UsingOwnerConfig ? ctx.OwnerPreferences : ctx.CallerPreferences;

        var provider = string.IsNullOrWhiteSpace(activePrefs?.WebSearchProvider)
            ? WebSearchProviders.DuckDuckGo
            : activePrefs.WebSearchProvider.Trim().ToLowerInvariant();

        string? apiKey = null;
        if (!string.IsNullOrWhiteSpace(activePrefs?.WebSearchApiKeyEncrypted))
        {
            apiKey = secretProtector.Unprotect(activePrefs.WebSearchApiKeyEncrypted);
        }

        return new ResolvedWebSearchSettings(provider, activePrefs?.WebSearchUrl, apiKey);
    }

    public async Task<ResolvedChatModelResult> ResolveModelForChatAsync(
        Guid userId,
        Guid? requestedModelId,
        bool turnHasImages,
        CancellationToken ct)
    {
        var ctx = await ResolveSharingContextAsync(userId, ct);

        var models = (await db.AiModels
            .AsNoTracking()
            .Include(m => m.Provider)
            .Where(m => m.UserId == ctx.EffectiveConfigUserId)
            .ToListAsync(ct))
            .OrderBy(m => m.SortOrder)
            .ThenBy(m => m.CreatedAt)
            .ToList();

        AiModel? selected = null;
        if (requestedModelId.HasValue)
        {
            selected = models.FirstOrDefault(m => m.Id == requestedModelId.Value);
            if (selected is null)
            {
                return new ResolvedChatModelResult(
                    false,
                    "Selected AI model was not found.",
                    null,
                    false,
                    null);
            }
        }
        else
        {
            if (ctx.CallerPreferences?.DefaultAiModelId is Guid defaultId)
            {
                selected = models.FirstOrDefault(m => m.Id == defaultId);
            }

            if (selected is null && ctx.UsingOwnerConfig && ctx.OwnerPreferences?.DefaultAiModelId is Guid ownerDefaultId)
            {
                selected = models.FirstOrDefault(m => m.Id == ownerDefaultId);
            }
        }

        selected ??= models.FirstOrDefault();

        if (selected is null)
        {
            var notConfiguredMsg = ctx.UsingOwnerConfig
                ? "The household owner has enabled shared AI access, but has not configured any AI models yet. Switch to your own API in Account → AI Assistant or ask the owner to add a model."
                : "AI Assistant is not configured yet. Add an AI provider and model in Account → AI Assistant.";
            return new ResolvedChatModelResult(
                false,
                notConfiguredMsg,
                null,
                false,
                null);
        }

        var userSelectedModelId = selected.Id;
        var active = selected;
        var switchedToVision = false;

        if (turnHasImages && !selected.SupportsVision)
        {
            var visionModel = ctx.CallerPreferences?.DefaultVisionModelId is Guid visionId
                ? models.FirstOrDefault(m => m.Id == visionId && m.SupportsVision)
                : null;

            if (visionModel is null && ctx.UsingOwnerConfig && ctx.OwnerPreferences?.DefaultVisionModelId is Guid ownerVisionId)
            {
                visionModel = models.FirstOrDefault(m => m.Id == ownerVisionId && m.SupportsVision);
            }

            if (visionModel is null)
            {
                var visionErr = ctx.UsingOwnerConfig
                    ? "This message includes images, but neither the selected model nor a Default Vision Model supports vision. Ask the household owner to configure a vision-capable model, or configure your own API in Account → AI Assistant."
                    : "This message includes images, but neither the selected model nor a Default Vision Model supports vision. Configure a vision-capable model in Account → AI Assistant.";
                return new ResolvedChatModelResult(
                    false,
                    visionErr,
                    null,
                    false,
                    userSelectedModelId);
            }

            active = visionModel;
            switchedToVision = true;
        }

        string? apiKey = null;
        if (!string.IsNullOrWhiteSpace(active.Provider.ApiKeyEncrypted))
        {
            apiKey = secretProtector.Unprotect(active.Provider.ApiKeyEncrypted);
            if (apiKey is null)
            {
                var decryptErr = ctx.UsingOwnerConfig
                    ? "The household owner's stored API key could not be decrypted. Ask the owner to re-enter it in Account → AI Assistant, or configure your own API."
                    : $"Stored API key for provider '{active.Provider.Name}' could not be decrypted. Please re-enter it in Account → AI Assistant.";
                return new ResolvedChatModelResult(
                    false,
                    decryptErr,
                    null,
                    false,
                    userSelectedModelId);
            }
        }

        var resolved = new ResolvedChatModel(
            active.Id,
            active.Provider.BaseUrl,
            active.ModelId,
            active.DisplayName,
            apiKey,
            active.SupportsVision);

        return new ResolvedChatModelResult(true, null, resolved, switchedToVision, userSelectedModelId);
    }

    public async Task<ResolvedChatModelResult> ResolveFastModelAsync(Guid userId, CancellationToken ct)
    {
        var ctx = await ResolveSharingContextAsync(userId, ct);

        Guid? fastModelId = ctx.CallerPreferences?.DefaultFastModelId;
        if (fastModelId is null && ctx.UsingOwnerConfig)
        {
            fastModelId = ctx.OwnerPreferences?.DefaultFastModelId;
        }

        if (fastModelId is Guid id)
        {
            var resolved = await ResolveModelForChatAsync(userId, id, turnHasImages: false, ct);
            if (resolved.Success)
            {
                return resolved;
            }
        }

        // No fast model configured (or it is no longer resolvable): fall back to the default chat model.
        return await ResolveModelForChatAsync(userId, requestedModelId: null, turnHasImages: false, ct);
    }

    private async Task<AiSharingContext> ResolveSharingContextAsync(Guid userId, CancellationToken ct)
    {
        await EnsureLegacyBackfillAsync(userId, ct);

        var caller = await db.Users
            .AsNoTracking()
            .Where(u => u.Id == userId)
            .Select(u => new { u.Id, u.Role, u.DisplayName })
            .FirstOrDefaultAsync(ct);

        var callerPrefs = await db.UserPreferences
            .AsNoTracking()
            .FirstOrDefaultAsync(p => p.UserId == userId, ct);

        var isOwner = string.Equals(caller?.Role, AuthConstants.OwnerRole, StringComparison.OrdinalIgnoreCase);
        if (isOwner)
        {
            var shareWithHousehold = callerPrefs?.ShareAiConfigWithHousehold ?? false;
            return new AiSharingContext(
                IsOwner: true,
                ShareWithHousehold: shareWithHousehold,
                OwnerSharingAvailable: shareWithHousehold,
                UsingOwnerConfig: false,
                EffectiveConfigUserId: userId,
                OwnerDisplayName: caller?.DisplayName,
                CallerPreferences: callerPrefs,
                OwnerPreferences: callerPrefs);
        }

        var owner = await db.Users
            .AsNoTracking()
            .Where(u => u.Role == AuthConstants.OwnerRole && u.IsActive)
            .Select(u => new { u.Id, u.DisplayName })
            .FirstOrDefaultAsync(ct);

        if (owner is null)
        {
            return new AiSharingContext(
                IsOwner: false,
                ShareWithHousehold: false,
                OwnerSharingAvailable: false,
                UsingOwnerConfig: false,
                EffectiveConfigUserId: userId,
                OwnerDisplayName: null,
                CallerPreferences: callerPrefs,
                OwnerPreferences: null);
        }

        var ownerPrefs = await db.UserPreferences
            .AsNoTracking()
            .FirstOrDefaultAsync(p => p.UserId == owner.Id, ct);

        var ownerSharingAvailable = ownerPrefs?.ShareAiConfigWithHousehold ?? false;
        bool usingOwnerConfig;
        if (!ownerSharingAvailable)
        {
            usingOwnerConfig = false;
        }
        else if (callerPrefs?.UseOwnerAiConfig is bool explicitChoice)
        {
            usingOwnerConfig = explicitChoice;
        }
        else
        {
            var hasPersonalProviders = await db.AiProviders.AnyAsync(p => p.UserId == userId, ct);
            usingOwnerConfig = !hasPersonalProviders;
        }

        if (usingOwnerConfig)
        {
            await EnsureLegacyBackfillAsync(owner.Id, ct);
            ownerPrefs = await db.UserPreferences
                .AsNoTracking()
                .FirstOrDefaultAsync(p => p.UserId == owner.Id, ct);
        }

        return new AiSharingContext(
            IsOwner: false,
            ShareWithHousehold: ownerSharingAvailable,
            OwnerSharingAvailable: ownerSharingAvailable,
            UsingOwnerConfig: usingOwnerConfig,
            EffectiveConfigUserId: usingOwnerConfig ? owner.Id : userId,
            OwnerDisplayName: owner.DisplayName,
            CallerPreferences: callerPrefs,
            OwnerPreferences: ownerPrefs);
    }

    public async Task<DiscoverProviderModelsResponse> DiscoverModelsAsync(
        Guid userId,
        Guid providerId,
        CancellationToken ct)
    {
        var provider = await db.AiProviders
            .AsNoTracking()
            .FirstOrDefaultAsync(p => p.Id == providerId && p.UserId == userId, ct);
        if (provider is null)
        {
            return new DiscoverProviderModelsResponse([], "Provider not found.");
        }

        var modelsUrl = ResolveModelsUrl(provider.BaseUrl);
        string? apiKey = null;
        if (!string.IsNullOrWhiteSpace(provider.ApiKeyEncrypted))
        {
            apiKey = secretProtector.Unprotect(provider.ApiKeyEncrypted);
        }

        try
        {
            var client = httpClientFactory.CreateClient(OpenAiChatService.HttpClientName);
            using var req = new HttpRequestMessage(HttpMethod.Get, modelsUrl);
            if (!string.IsNullOrWhiteSpace(apiKey))
            {
                req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);
            }

            using var resp = await client.SendAsync(req, ct);
            if (!resp.IsSuccessStatusCode)
            {
                return new DiscoverProviderModelsResponse(
                    [],
                    $"Provider returned HTTP {(int)resp.StatusCode} from {modelsUrl}. You can still add model IDs manually.");
            }

            var json = await resp.Content.ReadAsStringAsync(ct);
            using var doc = JsonDocument.Parse(json);
            var ids = new List<string>();
            if (doc.RootElement.TryGetProperty("data", out var dataEl) && dataEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in dataEl.EnumerateArray())
                {
                    if (item.TryGetProperty("id", out var idEl) && idEl.ValueKind == JsonValueKind.String)
                    {
                        var id = idEl.GetString()?.Trim();
                        if (!string.IsNullOrWhiteSpace(id))
                        {
                            ids.Add(id);
                        }
                    }
                }
            }

            var distinct = ids.Distinct(StringComparer.Ordinal).OrderBy(x => x, StringComparer.OrdinalIgnoreCase).Take(200).ToList();
            return new DiscoverProviderModelsResponse(distinct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            return new DiscoverProviderModelsResponse(
                [],
                $"Could not fetch models from {modelsUrl}: {ex.Message}");
        }
    }

    public async Task EnsureLegacyBackfillAsync(Guid userId, CancellationToken ct)
    {
        var hasProviders = await db.AiProviders.AnyAsync(p => p.UserId == userId, ct);
        if (hasProviders) return;

        var prefs = await db.UserPreferences.FirstOrDefaultAsync(p => p.UserId == userId, ct);
        if (prefs is null
            || string.IsNullOrWhiteSpace(prefs.AiInferenceUrl)
            || string.IsNullOrWhiteSpace(prefs.AiModel))
        {
            return;
        }

        var now = DateTimeOffset.UtcNow;
        var provider = new AiProvider
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            Name = "Default",
            BaseUrl = prefs.AiInferenceUrl.Trim(),
            ApiKeyEncrypted = prefs.AiApiKeyEncrypted,
            CreatedAt = now,
            UpdatedAt = now,
        };

        var model = new AiModel
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            ProviderId = provider.Id,
            ModelId = prefs.AiModel.Trim(),
            DisplayName = prefs.AiModel.Trim(),
            SupportsVision = false,
            SortOrder = 0,
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.AiProviders.Add(provider);
        db.AiModels.Add(model);
        prefs.DefaultAiModelId = model.Id;
        prefs.AiInferenceUrl = null;
        prefs.AiModel = null;
        prefs.AiApiKeyEncrypted = null;
        await db.SaveChangesAsync(ct);
    }

    public static AiProviderDto ToProviderDto(AiProvider p) =>
        new(p.Id, p.Name, p.BaseUrl, !string.IsNullOrWhiteSpace(p.ApiKeyEncrypted), p.CreatedAt, p.UpdatedAt);

    public static AiModelDto ToModelDto(AiModel m, string providerName) =>
        new(m.Id, m.ProviderId, providerName, m.ModelId, m.DisplayName, m.SupportsVision, m.SortOrder, m.CreatedAt, m.UpdatedAt);

    public static bool IsValidHttpUrl(string? raw, out string normalized)
    {
        normalized = string.Empty;
        if (string.IsNullOrWhiteSpace(raw)) return false;
        var trimmed = raw.Trim();
        if (trimmed.Length > 500) return false;
        if (!Uri.TryCreate(trimmed, UriKind.Absolute, out var uri)) return false;
        if (uri.Scheme is not ("http" or "https")) return false;
        normalized = trimmed;
        return true;
    }

    private static string ResolveModelsUrl(string baseUrl)
    {
        var trimmed = baseUrl.Trim().TrimEnd('/');
        if (trimmed.EndsWith("/chat/completions", StringComparison.OrdinalIgnoreCase))
        {
            trimmed = trimmed[..^"/chat/completions".Length];
        }

        return trimmed.EndsWith("/models", StringComparison.OrdinalIgnoreCase)
            ? trimmed
            : $"{trimmed}/models";
    }
}

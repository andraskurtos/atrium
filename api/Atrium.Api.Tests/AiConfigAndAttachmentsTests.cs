using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Chat;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Storage;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class AiConfigAndAttachmentsTests
{
    private const string OwnerPassword = "Atrium-Owner-Pass-2026!";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private static async Task<AuthSessionResponse> SetupOwnerAsync(HttpClient client)
    {
        var res = await client.PostAsJsonAsync(
            "/api/auth/setup",
            new SetupRequest("andras", "andras@atrium.local", "András", OwnerPassword));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var session = await res.Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return session;
    }

    private static async Task<AuthSessionResponse> RegisterSecondUserAsync(HttpClient ownerClient, HttpClient secondClient)
    {
        var inviteRes = await ownerClient.PostAsJsonAsync("/api/account/invites", new CreateInviteRequest("Second", 7));
        Assert.Equal(HttpStatusCode.Created, inviteRes.StatusCode);
        var invite = await inviteRes.Content.ReadFromJsonAsync<CreateInviteResponse>();
        Assert.NotNull(invite);

        var regRes = await secondClient.PostAsJsonAsync(
            "/api/auth/register",
            new RegisterWithInviteRequest(invite.Code, "bela", "bela@atrium.local", "Béla", OwnerPassword));
        Assert.Equal(HttpStatusCode.OK, regRes.StatusCode);
        var session = await regRes.Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        secondClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return session;
    }

    [Fact]
    public async Task AiConfig_LegacyPreferences_AutoBackfillIntoDefaultProviderAndModel()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var prefRes = await client.PutAsJsonAsync(
            "/api/account/preferences",
            new UpdatePreferencesRequest(
                "system",
                "monday",
                "24h",
                true,
                true,
                true,
                AiInferenceUrl: "https://legacy.example.test/v1",
                AiModel: "gpt-4o-mini",
                AiApiKey: "sk-legacy-secret-123"));
        Assert.Equal(HttpStatusCode.OK, prefRes.StatusCode);

        var configRes = await client.GetAsync("/api/ai/config");
        Assert.Equal(HttpStatusCode.OK, configRes.StatusCode);
        var rawJson = await configRes.Content.ReadAsStringAsync();
        Assert.DoesNotContain("sk-legacy-secret-123", rawJson, StringComparison.Ordinal);

        var config = JsonSerializer.Deserialize<AiConfigResponse>(rawJson, JsonOptions);
        Assert.NotNull(config);
        Assert.Single(config.Providers);
        Assert.Equal("Default", config.Providers[0].Name);
        Assert.Equal("https://legacy.example.test/v1", config.Providers[0].BaseUrl);
        Assert.True(config.Providers[0].HasApiKey);

        Assert.Single(config.Models);
        Assert.Equal("gpt-4o-mini", config.Models[0].ModelId);
        Assert.Equal(config.Models[0].Id, config.DefaultModelId);
        Assert.Equal("duckduckgo", config.WebSearch.Provider);

        // Deleting the migrated provider must NOT resurrect it on the next GET /api/ai/config
        var delMigrated = await client.DeleteAsync($"/api/ai/providers/{config.Providers[0].Id}");
        Assert.Equal(HttpStatusCode.NoContent, delMigrated.StatusCode);

        var afterDelete = await client.GetFromJsonAsync<AiConfigResponse>("/api/ai/config");
        Assert.NotNull(afterDelete);
        Assert.Empty(afterDelete.Providers);
        Assert.Empty(afterDelete.Models);
    }

    [Fact]
    public async Task AiConfig_CrudProvidersModelsDefaults_AndDeleteNullsDefaults()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        var p1Res = await client.PostAsJsonAsync(
            "/api/ai/providers",
            new CreateAiProviderRequest("OpenRouter", "https://openrouter.ai/api/v1", "sk-or-secret"));
        Assert.Equal(HttpStatusCode.Created, p1Res.StatusCode);
        var p1 = await p1Res.Content.ReadFromJsonAsync<AiProviderDto>();
        Assert.NotNull(p1);
        Assert.True(p1.HasApiKey);

        var m1Res = await client.PostAsJsonAsync(
            "/api/ai/models",
            new CreateAiModelRequest(p1.Id, "deepseek/deepseek-r1", "DeepSeek R1", SupportsVision: false));
        Assert.Equal(HttpStatusCode.Created, m1Res.StatusCode);
        var m1 = await m1Res.Content.ReadFromJsonAsync<AiModelDto>();
        Assert.NotNull(m1);

        var m2Res = await client.PostAsJsonAsync(
            "/api/ai/models",
            new CreateAiModelRequest(p1.Id, "openai/gpt-4o", "GPT-4o Vision", SupportsVision: true));
        Assert.Equal(HttpStatusCode.Created, m2Res.StatusCode);
        var m2 = await m2Res.Content.ReadFromJsonAsync<AiModelDto>();
        Assert.NotNull(m2);

        var defaultsRes = await client.PutAsJsonAsync(
            "/api/ai/defaults",
            new UpdateAiDefaultsRequest(
                DefaultModelId: m1.Id,
                DefaultVisionModelId: m2.Id,
                WebSearchProvider: "tavily",
                WebSearchUrl: null,
                WebSearchApiKey: "tvly-secret-key",
                ClearWebSearchApiKey: false));
        Assert.Equal(HttpStatusCode.OK, defaultsRes.StatusCode);
        var updated = await defaultsRes.Content.ReadFromJsonAsync<AiConfigResponse>();
        Assert.NotNull(updated);
        Assert.Equal(m1.Id, updated.DefaultModelId);
        Assert.Equal(m2.Id, updated.DefaultVisionModelId);
        Assert.Equal("tavily", updated.WebSearch.Provider);
        Assert.True(updated.WebSearch.HasApiKey);

        // Deleting a model referenced as DefaultVisionModelId should cleanly null it out
        var delRes = await client.DeleteAsync($"/api/ai/models/{m2.Id}");
        Assert.Equal(HttpStatusCode.NoContent, delRes.StatusCode);

        var afterDel = await client.GetFromJsonAsync<AiConfigResponse>("/api/ai/config");
        Assert.NotNull(afterDel);
        Assert.Equal(m1.Id, afterDel.DefaultModelId);
        Assert.Null(afterDel.DefaultVisionModelId);
        Assert.Single(afterDel.Models);
    }

    [Fact]
    public async Task AiConfig_CrossUserIsolation_RejectsOtherUsersProviderAndModel()
    {
        await using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        using var secondClient = factory.CreateClient();
        await SetupOwnerAsync(ownerClient);
        await RegisterSecondUserAsync(ownerClient, secondClient);

        var pRes = await ownerClient.PostAsJsonAsync(
            "/api/ai/providers",
            new CreateAiProviderRequest("OwnerProvider", "https://owner.example.test/v1", "sk-owner"));
        Assert.Equal(HttpStatusCode.Created, pRes.StatusCode);
        var p = await pRes.Content.ReadFromJsonAsync<AiProviderDto>();
        Assert.NotNull(p);

        var mRes = await ownerClient.PostAsJsonAsync(
            "/api/ai/models",
            new CreateAiModelRequest(p.Id, "owner-model", "Owner Model", SupportsVision: true));
        Assert.Equal(HttpStatusCode.Created, mRes.StatusCode);
        var m = await mRes.Content.ReadFromJsonAsync<AiModelDto>();
        Assert.NotNull(m);

        var delOtherProvider = await secondClient.DeleteAsync($"/api/ai/providers/{p.Id}");
        Assert.Equal(HttpStatusCode.NotFound, delOtherProvider.StatusCode);

        var addModelToOtherProvider = await secondClient.PostAsJsonAsync(
            "/api/ai/models",
            new CreateAiModelRequest(p.Id, "hijack", "Hijack", false));
        Assert.Equal(HttpStatusCode.NotFound, addModelToOtherProvider.StatusCode);

        var setOtherDefault = await secondClient.PutAsJsonAsync(
            "/api/ai/defaults",
            new UpdateAiDefaultsRequest(m.Id, null, null, null, null, false));
        Assert.Equal(HttpStatusCode.BadRequest, setOtherDefault.StatusCode);
    }

    [Fact]
    public async Task ChatAttachments_UploadIcsTxtPng_RejectsExe_AndQueryNeptunIcs()
    {
        await using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        using var secondClient = factory.CreateClient();
        var owner = await SetupOwnerAsync(ownerClient);
        await RegisterSecondUserAsync(ownerClient, secondClient);

        const string sampleIcs = """
            BEGIN:VCALENDAR
            VERSION:2.0
            X-WR-TIMEZONE:Europe/Budapest
            BEGIN:VEVENT
            UID:e1
            DTSTART:20260908T101500Z
            DTEND:20260908T120000Z
            LOCATION:IE220
            SUMMARY:Mesterséges általános intelligencia ( - EA) - Dr. Antal Péter - Tanóra
            END:VEVENT
            BEGIN:VEVENT
            UID:e2
            DTSTART:20260915T101500Z
            DTEND:20260915T120000Z
            LOCATION:IE220
            SUMMARY:Mesterséges általános intelligencia ( - EA) - Dr. Antal Péter - Tanóra
            END:VEVENT
            BEGIN:VEVENT
            UID:e3
            DTSTART:20260910T081500Z
            DTEND:20260910T100000Z
            LOCATION:QBF10
            SUMMARY:Deep Learning ( - LAB) - Tanóra
            END:VEVENT
            END:VCALENDAR
            """;

        using var icsForm = new MultipartFormDataContent();
        using var icsBytes = new ByteArrayContent(Encoding.UTF8.GetBytes(sampleIcs));
        icsBytes.Headers.ContentType = MediaTypeHeaderValue.Parse("text/calendar");
        icsForm.Add(icsBytes, "file", "NeptunExport.ics");
        var icsRes = await ownerClient.PostAsync("/api/chat/attachments", icsForm);
        Assert.Equal(HttpStatusCode.Created, icsRes.StatusCode);
        var icsDto = await icsRes.Content.ReadFromJsonAsync<ChatAttachmentDto>();
        Assert.NotNull(icsDto);
        Assert.Equal("ics", icsDto.Kind);
        Assert.Contains("3 events", icsDto.Summary, StringComparison.OrdinalIgnoreCase);

        // Disallowed extension rejected
        using var exeForm = new MultipartFormDataContent();
        using var exeBytes = new ByteArrayContent("MZ"u8.ToArray());
        exeForm.Add(exeBytes, "file", "malware.exe");
        var exeRes = await ownerClient.PostAsync("/api/chat/attachments", exeForm);
        Assert.Equal(HttpStatusCode.BadRequest, exeRes.StatusCode);

        // Cross-user download blocked
        var otherGet = await secondClient.GetAsync($"/api/chat/attachments/{icsDto.Id}");
        Assert.Equal(HttpStatusCode.NotFound, otherGet.StatusCode);

        // Owner download works
        var ownerGet = await ownerClient.GetAsync($"/api/chat/attachments/{icsDto.Id}");
        Assert.Equal(HttpStatusCode.OK, ownerGet.StatusCode);

        // Bind to a thread and query via ChatAttachmentService
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var svc = scope.ServiceProvider.GetRequiredService<ChatAttachmentService>();
        var storage = scope.ServiceProvider.GetRequiredService<IAttachmentStorage>();

        var thread = new ChatThread
        {
            Id = Guid.NewGuid(),
            UserId = owner.User.Id,
            Title = "Course setup",
            CreatedAt = DateTimeOffset.UtcNow,
            UpdatedAt = DateTimeOffset.UtcNow,
        };
        var msg = new ChatMessageEntity
        {
            Id = Guid.NewGuid(),
            ThreadId = thread.Id,
            UserId = owner.User.Id,
            Role = "user",
            Content = "Set up my course",
            CreatedAt = DateTimeOffset.UtcNow,
        };
        db.ChatThreads.Add(thread);
        db.ChatMessages.Add(msg);
        await db.SaveChangesAsync();

        var bound = await svc.BindToMessageAsync(owner.User.Id, thread.Id, msg.Id, [icsDto.Id], CancellationToken.None);
        Assert.Single(bound);
        var storageKey = bound[0].StorageKey;

        var overviewJson = await svc.QueryIcsAsync(owner.User.Id, thread.Id, icsDto.Id, null, null, null, 20, "Europe/Budapest", CancellationToken.None);
        Assert.Contains("Mesterséges általános intelligencia", overviewJson, StringComparison.Ordinal);
        Assert.Contains("Deep Learning", overviewJson, StringComparison.Ordinal);

        var filteredJson = await svc.QueryIcsAsync(owner.User.Id, thread.Id, icsDto.Id, "Mesterséges", null, null, 20, "Europe/Budapest", CancellationToken.None);
        Assert.Contains("IE220", filteredJson, StringComparison.Ordinal);
        Assert.DoesNotContain("Deep Learning", filteredJson, StringComparison.Ordinal);

        // Deleting thread cleans up backing file in storage
        var delThreadRes = await ownerClient.DeleteAsync($"/api/chat/threads/{thread.Id}");
        Assert.Equal(HttpStatusCode.NoContent, delThreadRes.StatusCode);
        var afterStream = await storage.OpenReadAsync(storageKey, CancellationToken.None);
        Assert.Null(afterStream);
    }

    [Fact]
    public async Task HouseholdAiSharing_OwnerEnablesSharing_RoutesMemberModelAndWebSearchWithoutLeakingSecrets()
    {
        await using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        using var memberClient = factory.CreateClient();
        var owner = await SetupOwnerAsync(ownerClient);
        var member = await RegisterSecondUserAsync(ownerClient, memberClient);

        var providerRes = await ownerClient.PostAsJsonAsync(
            "/api/ai/providers",
            new CreateAiProviderRequest("OpenRouter", "https://owner-secret.example.test/v1", "sk-owner-super-secret"));
        Assert.Equal(HttpStatusCode.Created, providerRes.StatusCode);
        var provider = await providerRes.Content.ReadFromJsonAsync<AiProviderDto>();
        Assert.NotNull(provider);

        var textModelRes = await ownerClient.PostAsJsonAsync(
            "/api/ai/models",
            new CreateAiModelRequest(provider.Id, "deepseek/r1", "DeepSeek R1", SupportsVision: false));
        Assert.Equal(HttpStatusCode.Created, textModelRes.StatusCode);
        var textModel = await textModelRes.Content.ReadFromJsonAsync<AiModelDto>();
        Assert.NotNull(textModel);

        var visionModelRes = await ownerClient.PostAsJsonAsync(
            "/api/ai/models",
            new CreateAiModelRequest(provider.Id, "openai/gpt-4o", "GPT-4o Vision", SupportsVision: true));
        Assert.Equal(HttpStatusCode.Created, visionModelRes.StatusCode);
        var visionModel = await visionModelRes.Content.ReadFromJsonAsync<AiModelDto>();
        Assert.NotNull(visionModel);

        var ownerDefaultsRes = await ownerClient.PutAsJsonAsync(
            "/api/ai/defaults",
            new UpdateAiDefaultsRequest(
                DefaultModelId: textModel.Id,
                DefaultVisionModelId: visionModel.Id,
                WebSearchProvider: "tavily",
                WebSearchUrl: null,
                WebSearchApiKey: "tvly-owner-secret",
                ClearWebSearchApiKey: false));
        Assert.Equal(HttpStatusCode.OK, ownerDefaultsRes.StatusCode);

        // Before Owner enables sharing: member cannot see or use owner's models or enable sharing.
        var memberConfigBefore = await memberClient.GetFromJsonAsync<AiConfigResponse>("/api/ai/config");
        Assert.NotNull(memberConfigBefore);
        Assert.False(memberConfigBefore.Sharing.IsOwner);
        Assert.False(memberConfigBefore.Sharing.OwnerSharingAvailable);
        Assert.False(memberConfigBefore.Sharing.UsingOwnerConfig);
        Assert.Empty(memberConfigBefore.Models);
        Assert.Equal("duckduckgo", memberConfigBefore.WebSearch.Provider);

        var memberTryShare = await memberClient.PutAsJsonAsync(
            "/api/ai/sharing",
            new UpdateAiSharingRequest(ShareWithHousehold: true));
        Assert.Equal(HttpStatusCode.Forbidden, memberTryShare.StatusCode);

        var memberTryUseOwnerBefore = await memberClient.PutAsJsonAsync(
            "/api/ai/sharing",
            new UpdateAiSharingRequest(UseOwnerConfig: true));
        Assert.Equal(HttpStatusCode.BadRequest, memberTryUseOwnerBefore.StatusCode);

        // Owner enables household sharing.
        var enableShareRes = await ownerClient.PutAsJsonAsync(
            "/api/ai/sharing",
            new UpdateAiSharingRequest(ShareWithHousehold: true));
        Assert.Equal(HttpStatusCode.OK, enableShareRes.StatusCode);
        var ownerSharedCfg = await enableShareRes.Content.ReadFromJsonAsync<AiConfigResponse>();
        Assert.NotNull(ownerSharedCfg);
        Assert.True(ownerSharedCfg.Sharing.IsOwner);
        Assert.True(ownerSharedCfg.Sharing.ShareWithHousehold);
        Assert.False(ownerSharedCfg.Sharing.UsingOwnerConfig);

        // Member with no personal providers automatically defaults to using owner's shared API.
        var memberConfigRes = await memberClient.GetAsync("/api/ai/config");
        Assert.Equal(HttpStatusCode.OK, memberConfigRes.StatusCode);
        var memberRawJson = await memberConfigRes.Content.ReadAsStringAsync();
        Assert.DoesNotContain("sk-owner-super-secret", memberRawJson, StringComparison.Ordinal);
        Assert.DoesNotContain("tvly-owner-secret", memberRawJson, StringComparison.Ordinal);
        Assert.DoesNotContain("https://owner-secret.example.test/v1", memberRawJson, StringComparison.Ordinal);

        var memberConfig = JsonSerializer.Deserialize<AiConfigResponse>(memberRawJson, JsonOptions);
        Assert.NotNull(memberConfig);
        Assert.True(memberConfig.Sharing.OwnerSharingAvailable);
        Assert.True(memberConfig.Sharing.UsingOwnerConfig);
        Assert.Equal("András", memberConfig.Sharing.OwnerDisplayName);
        Assert.Empty(memberConfig.Providers);
        Assert.Equal(2, memberConfig.Models.Count);
        Assert.Equal(textModel.Id, memberConfig.DefaultModelId);
        Assert.Equal(visionModel.Id, memberConfig.DefaultVisionModelId);
        Assert.Equal("tavily", memberConfig.WebSearch.Provider);
        Assert.Null(memberConfig.WebSearch.Url);
        Assert.False(memberConfig.WebSearch.HasApiKey);

        // Member still cannot edit/delete/discover owner's providers or models.
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.DeleteAsync($"/api/ai/providers/{provider.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.DeleteAsync($"/api/ai/models/{textModel.Id}")).StatusCode);
        Assert.Equal(
            HttpStatusCode.NotFound,
            (await memberClient.PutAsJsonAsync($"/api/ai/models/{textModel.Id}", new UpdateAiModelRequest("hijack", "Hijack", false))).StatusCode);

        // Member can choose their own default model from the owner's shared models without altering owner's default.
        var memberSetDefRes = await memberClient.PutAsJsonAsync(
            "/api/ai/defaults",
            new UpdateAiDefaultsRequest(visionModel.Id, visionModel.Id, null, null, null, false));
        Assert.Equal(HttpStatusCode.OK, memberSetDefRes.StatusCode);
        var memberUpdated = await memberSetDefRes.Content.ReadFromJsonAsync<AiConfigResponse>();
        Assert.NotNull(memberUpdated);
        Assert.Equal(visionModel.Id, memberUpdated.DefaultModelId);

        var ownerCheck = await ownerClient.GetFromJsonAsync<AiConfigResponse>("/api/ai/config");
        Assert.NotNull(ownerCheck);
        Assert.Equal(textModel.Id, ownerCheck.DefaultModelId);

        // Backend chat & web search resolution routes member through owner's credentials server-side.
        using var scope = factory.Services.CreateScope();
        var aiConfigService = scope.ServiceProvider.GetRequiredService<AiConfigService>();

        var resolvedChat = await aiConfigService.ResolveModelForChatAsync(member.User.Id, null, false, CancellationToken.None);
        Assert.True(resolvedChat.Success);
        Assert.NotNull(resolvedChat.Model);
        Assert.Equal(visionModel.Id, resolvedChat.Model.ModelEntityId);
        Assert.Equal("https://owner-secret.example.test/v1", resolvedChat.Model.BaseUrl);
        Assert.Equal("sk-owner-super-secret", resolvedChat.Model.ApiKey);

        // Explicit text model + image attachment auto-switches to vision model on owner's credentials.
        var resolvedVision = await aiConfigService.ResolveModelForChatAsync(member.User.Id, textModel.Id, true, CancellationToken.None);
        Assert.True(resolvedVision.Success);
        Assert.True(resolvedVision.SwitchedToVision);
        Assert.Equal(visionModel.Id, resolvedVision.Model!.ModelEntityId);
        Assert.Equal("sk-owner-super-secret", resolvedVision.Model.ApiKey);

        var resolvedWeb = await aiConfigService.GetWebSearchSettingsAsync(member.User.Id, CancellationToken.None);
        Assert.Equal("tavily", resolvedWeb.Provider);
        Assert.Equal("tvly-owner-secret", resolvedWeb.ApiKey);

        // Verify owner still resolves cleanly too.
        var resolvedOwnerChat = await aiConfigService.ResolveModelForChatAsync(owner.User.Id, null, false, CancellationToken.None);
        Assert.True(resolvedOwnerChat.Success);
        Assert.Equal(textModel.Id, resolvedOwnerChat.Model!.ModelEntityId);
    }

    [Fact]
    public async Task HouseholdAiSharing_MemberSwitchesBetweenOwnerAndOwn_PreservesOwnConfigAndRespectsOwnerRevoke()
    {
        await using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        using var memberClient = factory.CreateClient();
        await SetupOwnerAsync(ownerClient);
        var member = await RegisterSecondUserAsync(ownerClient, memberClient);

        var ownerProvider = await (await ownerClient.PostAsJsonAsync(
            "/api/ai/providers",
            new CreateAiProviderRequest("OwnerAPI", "https://owner.example.test/v1", "sk-owner"))).Content.ReadFromJsonAsync<AiProviderDto>();
        var ownerModel = await (await ownerClient.PostAsJsonAsync(
            "/api/ai/models",
            new CreateAiModelRequest(ownerProvider!.Id, "owner-gpt", "Owner GPT", false))).Content.ReadFromJsonAsync<AiModelDto>();
        Assert.Equal(
            HttpStatusCode.OK,
            (await ownerClient.PutAsJsonAsync("/api/ai/sharing", new UpdateAiSharingRequest(ShareWithHousehold: true))).StatusCode);

        // Member switches to "Configure my own" and sets up their own provider + web search.
        var switchOwnRes = await memberClient.PutAsJsonAsync(
            "/api/ai/sharing",
            new UpdateAiSharingRequest(UseOwnerConfig: false));
        Assert.Equal(HttpStatusCode.OK, switchOwnRes.StatusCode);
        var ownCfgEmpty = await switchOwnRes.Content.ReadFromJsonAsync<AiConfigResponse>();
        Assert.NotNull(ownCfgEmpty);
        Assert.True(ownCfgEmpty.Sharing.OwnerSharingAvailable);
        Assert.False(ownCfgEmpty.Sharing.UsingOwnerConfig);
        Assert.Empty(ownCfgEmpty.Models);

        var memberProvider = await (await memberClient.PostAsJsonAsync(
            "/api/ai/providers",
            new CreateAiProviderRequest("MemberAPI", "https://member.example.test/v1", "sk-member"))).Content.ReadFromJsonAsync<AiProviderDto>();
        var memberModel = await (await memberClient.PostAsJsonAsync(
            "/api/ai/models",
            new CreateAiModelRequest(memberProvider!.Id, "member-llm", "Member LLM", false))).Content.ReadFromJsonAsync<AiModelDto>();
        Assert.Equal(
            HttpStatusCode.OK,
            (await memberClient.PutAsJsonAsync(
                "/api/ai/defaults",
                new UpdateAiDefaultsRequest(memberModel!.Id, null, "brave", null, "brave-member-key", false))).StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var svc = scope.ServiceProvider.GetRequiredService<AiConfigService>();
            var ownResolved = await svc.ResolveModelForChatAsync(member.User.Id, null, false, CancellationToken.None);
            Assert.True(ownResolved.Success);
            Assert.Equal("https://member.example.test/v1", ownResolved.Model!.BaseUrl);
            Assert.Equal("sk-member", ownResolved.Model.ApiKey);

            var ownWeb = await svc.GetWebSearchSettingsAsync(member.User.Id, CancellationToken.None);
            Assert.Equal("brave", ownWeb.Provider);
            Assert.Equal("brave-member-key", ownWeb.ApiKey);
        }

        // Member switches back to Owner's API.
        var switchOwnerRes = await memberClient.PutAsJsonAsync(
            "/api/ai/sharing",
            new UpdateAiSharingRequest(UseOwnerConfig: true));
        Assert.Equal(HttpStatusCode.OK, switchOwnerRes.StatusCode);
        var usingOwnerCfg = await switchOwnerRes.Content.ReadFromJsonAsync<AiConfigResponse>();
        Assert.True(usingOwnerCfg!.Sharing.UsingOwnerConfig);
        Assert.Single(usingOwnerCfg.Models);
        Assert.Equal(ownerModel!.Id, usingOwnerCfg.Models[0].Id);

        using (var scope = factory.Services.CreateScope())
        {
            var svc = scope.ServiceProvider.GetRequiredService<AiConfigService>();
            var sharedResolved = await svc.ResolveModelForChatAsync(member.User.Id, null, false, CancellationToken.None);
            Assert.True(sharedResolved.Success);
            Assert.Equal("https://owner.example.test/v1", sharedResolved.Model!.BaseUrl);
            Assert.Equal("sk-owner", sharedResolved.Model.ApiKey);
        }

        // Owner turns sharing OFF — member immediately falls back to own preserved config and cannot access owner's model.
        Assert.Equal(
            HttpStatusCode.OK,
            (await ownerClient.PutAsJsonAsync("/api/ai/sharing", new UpdateAiSharingRequest(ShareWithHousehold: false))).StatusCode);

        var afterRevoke = await memberClient.GetFromJsonAsync<AiConfigResponse>("/api/ai/config");
        Assert.NotNull(afterRevoke);
        Assert.False(afterRevoke.Sharing.OwnerSharingAvailable);
        Assert.False(afterRevoke.Sharing.UsingOwnerConfig);
        Assert.Single(afterRevoke.Providers);
        Assert.Equal("MemberAPI", afterRevoke.Providers[0].Name);
        Assert.Single(afterRevoke.Models);
        Assert.Equal(memberModel.Id, afterRevoke.Models[0].Id);
        Assert.Equal("brave", afterRevoke.WebSearch.Provider);
        Assert.True(afterRevoke.WebSearch.HasApiKey);

        using (var scope = factory.Services.CreateScope())
        {
            var svc = scope.ServiceProvider.GetRequiredService<AiConfigService>();
            var blockedOwnerModel = await svc.ResolveModelForChatAsync(member.User.Id, ownerModel.Id, false, CancellationToken.None);
            Assert.False(blockedOwnerModel.Success);
        }
    }

    [Fact]
    public async Task HouseholdAiSharing_ExistingMemberWithOwnProvider_NotHijackedWhenOwnerEnablesSharing()
    {
        await using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        using var memberClient = factory.CreateClient();
        await SetupOwnerAsync(ownerClient);
        await RegisterSecondUserAsync(ownerClient, memberClient);

        // Member sets up their own provider BEFORE owner enables sharing.
        var memberProvider = await (await memberClient.PostAsJsonAsync(
            "/api/ai/providers",
            new CreateAiProviderRequest("Personal", "https://personal.example.test/v1", "sk-personal"))).Content.ReadFromJsonAsync<AiProviderDto>();
        await memberClient.PostAsJsonAsync(
            "/api/ai/models",
            new CreateAiModelRequest(memberProvider!.Id, "personal-model", "Personal Model", false));

        // Owner configures provider and enables sharing.
        var ownerProvider = await (await ownerClient.PostAsJsonAsync(
            "/api/ai/providers",
            new CreateAiProviderRequest("Household", "https://household.example.test/v1", "sk-household"))).Content.ReadFromJsonAsync<AiProviderDto>();
        await ownerClient.PostAsJsonAsync(
            "/api/ai/models",
            new CreateAiModelRequest(ownerProvider!.Id, "household-model", "Household Model", false));
        Assert.Equal(
            HttpStatusCode.OK,
            (await ownerClient.PutAsJsonAsync("/api/ai/sharing", new UpdateAiSharingRequest(ShareWithHousehold: true))).StatusCode);

        // Member remains on their personal config, with the option to opt in to owner's config.
        var memberConfig = await memberClient.GetFromJsonAsync<AiConfigResponse>("/api/ai/config");
        Assert.NotNull(memberConfig);
        Assert.True(memberConfig.Sharing.OwnerSharingAvailable);
        Assert.False(memberConfig.Sharing.UsingOwnerConfig);
        Assert.Single(memberConfig.Providers);
        Assert.Equal("Personal", memberConfig.Providers[0].Name);
    }

    [Fact]
    public async Task DefaultFastModelId_SavesResolvesAndFallsBack_IncludingHouseholdSharing()
    {
        await using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        using var memberClient = factory.CreateClient();
        var owner = await SetupOwnerAsync(ownerClient);
        var member = await RegisterSecondUserAsync(ownerClient, memberClient);

        var provider = await (await ownerClient.PostAsJsonAsync(
            "/api/ai/providers",
            new CreateAiProviderRequest("OpenRouter", "https://owner-secret.example.test/v1", "«redacted:sk-…»"))).Content.ReadFromJsonAsync<AiProviderDto>();
        var pro = await (await ownerClient.PostAsJsonAsync(
            "/api/ai/models",
            new CreateAiModelRequest(provider!.Id, "pro", "Pro", SupportsVision: false))).Content.ReadFromJsonAsync<AiModelDto>();
        var mini = await (await ownerClient.PostAsJsonAsync(
            "/api/ai/models",
            new CreateAiModelRequest(provider.Id, "mini", "Mini", SupportsVision: false))).Content.ReadFromJsonAsync<AiModelDto>();

        var defaultsRes = await ownerClient.PutAsJsonAsync(
            "/api/ai/defaults",
            new UpdateAiDefaultsRequest(
                DefaultModelId: pro!.Id,
                DefaultVisionModelId: null,
                WebSearchProvider: "duckduckgo",
                WebSearchUrl: null,
                WebSearchApiKey: null,
                ClearWebSearchApiKey: false,
                DefaultFastModelId: mini!.Id));
        Assert.Equal(HttpStatusCode.OK, defaultsRes.StatusCode);
        var cfg = await defaultsRes.Content.ReadFromJsonAsync<AiConfigResponse>();
        Assert.NotNull(cfg);
        Assert.Equal(pro.Id, cfg.DefaultModelId);
        Assert.Equal(mini.Id, cfg.DefaultFastModelId);

        using (var scope = factory.Services.CreateScope())
        {
            var svc = scope.ServiceProvider.GetRequiredService<AiConfigService>();
            var resolved = await svc.ResolveFastModelAsync(owner.User.Id, CancellationToken.None);
            Assert.True(resolved.Success);
            Assert.NotNull(resolved.Model);
            Assert.Equal(mini.Id, resolved.Model.ModelEntityId);
            Assert.Equal("mini", resolved.Model.ModelId);
        }

        // Clearing DefaultFastModelId falls back to the default chat model (Pro).
        var clearFastRes = await ownerClient.PutAsJsonAsync(
            "/api/ai/defaults",
            new UpdateAiDefaultsRequest(
                DefaultModelId: pro.Id,
                DefaultVisionModelId: null,
                WebSearchProvider: "duckduckgo",
                WebSearchUrl: null,
                WebSearchApiKey: null,
                ClearWebSearchApiKey: false,
                DefaultFastModelId: null));
        Assert.Equal(HttpStatusCode.OK, clearFastRes.StatusCode);
        var clearCfg = await clearFastRes.Content.ReadFromJsonAsync<AiConfigResponse>();
        Assert.NotNull(clearCfg);
        Assert.Null(clearCfg.DefaultFastModelId);

        using (var scope = factory.Services.CreateScope())
        {
            var svc = scope.ServiceProvider.GetRequiredService<AiConfigService>();
            var fallback = await svc.ResolveFastModelAsync(owner.User.Id, CancellationToken.None);
            Assert.True(fallback.Success);
            Assert.Equal(pro.Id, fallback.Model!.ModelEntityId);
        }

        // Re-set the fast model and enable household sharing so the member inherits it.
        Assert.Equal(
            HttpStatusCode.OK,
            (await ownerClient.PutAsJsonAsync(
                "/api/ai/defaults",
                new UpdateAiDefaultsRequest(pro.Id, null, "duckduckgo", null, null, false, DefaultFastModelId: mini.Id))).StatusCode);
        Assert.Equal(
            HttpStatusCode.OK,
            (await ownerClient.PutAsJsonAsync("/api/ai/sharing", new UpdateAiSharingRequest(ShareWithHousehold: true))).StatusCode);

        // Member with no personal providers inherits owner's DefaultFastModelId without seeing owner secrets.
        var memberCfgRes = await memberClient.GetAsync("/api/ai/config");
        Assert.Equal(HttpStatusCode.OK, memberCfgRes.StatusCode);
        var memberRaw = await memberCfgRes.Content.ReadAsStringAsync();
        Assert.DoesNotContain("https://owner-secret.example.test/v1", memberRaw, StringComparison.Ordinal);
        Assert.DoesNotContain("«redacted:sk-…»", memberRaw, StringComparison.Ordinal);

        var memberCfg = JsonSerializer.Deserialize<AiConfigResponse>(memberRaw, JsonOptions);
        Assert.NotNull(memberCfg);
        Assert.True(memberCfg.Sharing.UsingOwnerConfig);
        Assert.Equal(mini.Id, memberCfg.DefaultFastModelId);

        using (var scope = factory.Services.CreateScope())
        {
            var svc = scope.ServiceProvider.GetRequiredService<AiConfigService>();
            var memberResolved = await svc.ResolveFastModelAsync(member.User.Id, CancellationToken.None);
            Assert.True(memberResolved.Success);
            Assert.Equal(mini.Id, memberResolved.Model!.ModelEntityId);
            Assert.Equal("mini", memberResolved.Model.ModelId);
        }
    }
}

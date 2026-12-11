using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Chat;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Knowledge;
using Atrium.Api.Learning;
using Atrium.Api.Notes;
using Atrium.Api.University;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class KnowledgeGraphToolsAndMcpTests
{
    private const string OwnerPassword = "Atrium-Owner-Pass-2026!";

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private sealed class FakeOpenAiHandler(Func<HttpRequestMessage, string, int, HttpResponseMessage> responder)
        : HttpMessageHandler
    {
        private int _callCount;
        public List<string> RecordedBodies { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var body = request.Content is not null ? await request.Content.ReadAsStringAsync(ct) : string.Empty;
            RecordedBodies.Add(body);
            var idx = Interlocked.Increment(ref _callCount) - 1;
            return responder(request, body, idx);
        }
    }

    private static HttpClient CreateChatClient(TestAppFactory baseFactory, FakeOpenAiHandler handler)
    {
        var configured = baseFactory.WithWebHostBuilder(builder =>
            builder.ConfigureServices(services =>
                services.AddHttpClient(OpenAiChatService.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => handler)));
        return configured.CreateClient();
    }

    private static HttpResponseMessage SseResponse(params string[] dataLines)
    {
        var sb = new StringBuilder();
        foreach (var line in dataLines)
        {
            sb.Append("data: ").Append(line).Append("\n\n");
        }

        sb.Append("data: [DONE]\n\n");
        return new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent(sb.ToString(), Encoding.UTF8, "text/event-stream"),
        };
    }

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

    private static async Task ConfigureAiAsync(HttpClient client)
    {
        var res = await client.PutAsJsonAsync(
            "/api/account/preferences",
            new UpdatePreferencesRequest("system", "monday", "24h", true, true, true, "https://inference.local/v1", "gpt-4o-mini", "sk-test-123", false));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
    }

    private static async Task<string> CreatePatAsync(HttpClient client, string name, params string[] scopes)
    {
        var res = await client.PostAsJsonAsync("/api/account/tokens", new CreateAgentTokenRequest(name, scopes));
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        var created = await res.Content.ReadFromJsonAsync<CreateAgentTokenResponse>();
        Assert.NotNull(created);
        return created.Secret;
    }

    private static async Task<HttpResponseMessage> PostMcpAsync(HttpClient client, string bearerToken, object jsonRpcPayload)
    {
        using var req = new HttpRequestMessage(HttpMethod.Post, "/mcp");
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", bearerToken);
        req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("text/event-stream"));
        req.Content = new StringContent(JsonSerializer.Serialize(jsonRpcPayload, JsonOptions), Encoding.UTF8, "application/json");
        return await client.SendAsync(req);
    }

    private static async Task<(bool IsError, string Text)> CallMcpToolAsync(HttpClient client, string pat, string toolName, object arguments)
    {
        var payload = new
        {
            jsonrpc = "2.0",
            id = 1,
            method = "tools/call",
            @params = new { name = toolName, arguments },
        };

        using var res = await PostMcpAsync(client, pat, payload);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var raw = await res.Content.ReadAsStringAsync();
        var mediaType = res.Content.Headers.ContentType?.MediaType;
        if (string.Equals(mediaType, "text/event-stream", StringComparison.OrdinalIgnoreCase))
        {
            raw = raw.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .First(l => l.StartsWith("data:", StringComparison.Ordinal))["data:".Length..].Trim();
        }

        using var doc = JsonDocument.Parse(raw);
        var result = doc.RootElement.GetProperty("result");
        var isError = result.TryGetProperty("isError", out var errProp) && errProp.ValueKind == JsonValueKind.True;
        var text = result.GetProperty("content")[0].GetProperty("text").GetString() ?? string.Empty;
        return (isError, text);
    }

    [Fact]
    public async Task LearnTeaching_QueriesKnowledgeGraphForAnalogies_PublishesHydratedAnalogyPills_AndStripsHallucinatedIds()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);

        Guid fluidPressureId;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;
            var fluidPressure = new KnowledgeConcept { Id = Guid.NewGuid(), UserId = owner.User.Id, CanonicalName = "Fluid Pressure", Slug = "fluid-pressure", Domain = "Physics", MasteryScore = 88m, Summary = "Pressure in a fluid at depth.", CreatedAt = now, UpdatedAt = now };
            var gradientDescent = new KnowledgeConcept { Id = Guid.NewGuid(), UserId = owner.User.Id, CanonicalName = "Gradient Descent", Slug = "gradient-descent", Domain = "Deep Learning", MasteryScore = 95m, CreatedAt = now, UpdatedAt = now };
            db.KnowledgeConcepts.AddRange(fluidPressure, gradientDescent);
            fluidPressureId = fluidPressure.Id;
            await db.SaveChangesAsync();
        }

        // Analogy query excludes the current domain and returns Fluid Pressure.
        var queryRes = await client.GetAsync("/api/learning/graph/query?topic=Gradient&mode=analogies&currentDomain=Deep%20Learning&maxResults=8");
        Assert.Equal(HttpStatusCode.OK, queryRes.StatusCode);
        var queryResult = await queryRes.Content.ReadFromJsonAsync<KnowledgeGraphQueryResultDto>();
        Assert.NotNull(queryResult);
        var names = queryResult.Hits.Select(h => h.CanonicalName).ToList();
        Assert.Contains("Fluid Pressure", names);
        Assert.DoesNotContain("Gradient Descent", names);

        // Publish a page whose analogyConceptIds include a hallucinated GUID.
        Guid sessionId;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;
            var thread = new ChatThread { Id = Guid.NewGuid(), UserId = owner.User.Id, Title = "Gradients", CreatedAt = now, UpdatedAt = now };
            db.ChatThreads.Add(thread);
            sessionId = Guid.NewGuid();
            var session = new LearnSession { Id = sessionId, UserId = owner.User.Id, ChatThreadId = thread.Id, Title = "Gradients", Stage = "teaching", CreatedAt = now, UpdatedAt = now };
            session.Pages.Add(new LearnPage
            {
                Id = Guid.NewGuid(),
                LearnSessionId = sessionId,
                PageIndex = 0,
                Title = "Gradient",
                MarkdownContent = "A gradient points uphill.",
                Status = "active",
                AnalogyConceptIdsJson = JsonSerializer.Serialize(new[] { fluidPressureId, Guid.NewGuid() }, JsonOptions),
                UpdatedAt = now,
            });
            db.LearnSessions.Add(session);
            await db.SaveChangesAsync();
        }

        var detailRes = await client.GetAsync($"/api/learn/sessions/{sessionId}");
        Assert.Equal(HttpStatusCode.OK, detailRes.StatusCode);
        var detail = await detailRes.Content.ReadFromJsonAsync<LearnSessionDetailDto>();
        Assert.NotNull(detail);
        var analogies = detail.Pages[0].AnalogyConcepts;
        Assert.NotNull(analogies);
        var analogy = Assert.Single(analogies);
        Assert.Equal("Fluid Pressure", analogy.CanonicalName);
        Assert.Equal("Physics", analogy.Domain);
        Assert.Equal(88m, analogy.EffectiveMastery);
    }

    [Fact]
    public async Task GeneralChat_QueryKnowledgeGraph_WorksUnscoped_AndIsOmittedInCourseLockedChat()
    {
        using var handler = new FakeOpenAiHandler((_, _, round) =>
        {
            if (round == 0)
            {
                return SseResponse("""{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"query_knowledge_graph","arguments":"{\"topic\":\"Fluid\",\"mode\":\"mastery\"}"}}]}}]}""");
            }

            return SseResponse("""{"choices":[{"delta":{"content":"Here is what you know."}}]}""");
        });

        using var factory = new TestAppFactory();
        using var client = CreateChatClient(factory, handler);
        var owner = await SetupOwnerAsync(client);
        await ConfigureAiAsync(client);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;
            db.KnowledgeConcepts.Add(new KnowledgeConcept { Id = Guid.NewGuid(), UserId = owner.User.Id, CanonicalName = "Fluid Pressure", Slug = "fluid-pressure", Domain = "Physics", MasteryScore = 88m, CreatedAt = now, UpdatedAt = now });
            await db.SaveChangesAsync();
        }

        var chatRes = await client.PostAsJsonAsync(
            "/api/chat/stream",
            new ChatStreamRequest([new ChatMessageInput("user", "What do I know about fluid pressure?")]));
        Assert.Equal(HttpStatusCode.OK, chatRes.StatusCode);
        var sseBody = await chatRes.Content.ReadAsStringAsync();

        // The tool result (Fluid Pressure) was fed back into the second model call.
        Assert.Equal(2, handler.RecordedBodies.Count);
        Assert.Contains("Fluid Pressure", handler.RecordedBodies[1], StringComparison.Ordinal);

        // Course-locked chat omits the tool: the model's call is rejected.
        using var courseHandler = new FakeOpenAiHandler((_, _, round) =>
        {
            if (round == 0)
            {
                return SseResponse("""{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"query_knowledge_graph","arguments":"{\"topic\":\"Fluid\",\"mode\":\"mastery\"}"}}]}}]}""");
            }

            return SseResponse("""{"choices":[{"delta":{"content":"Tool unavailable here."}}]}""");
        });
        using var courseClient = CreateChatClient(factory, courseHandler);
        courseClient.DefaultRequestHeaders.Authorization = client.DefaultRequestHeaders.Authorization;
        var course = await (await courseClient.PostAsJsonAsync("/api/university/courses", new CreateCourseRequest("Algorithms", "CS201", "2026 Fall"))).Content.ReadFromJsonAsync<UniversityCourseDto>();
        Assert.NotNull(course);

        var lockedRes = await courseClient.PostAsJsonAsync(
            "/api/chat/stream",
            new ChatStreamRequest([new ChatMessageInput("user", "Query the graph")], course.Id));
        Assert.Equal(HttpStatusCode.OK, lockedRes.StatusCode);
        Assert.Equal(2, courseHandler.RecordedBodies.Count);
        Assert.Contains("not available", courseHandler.RecordedBodies[1], StringComparison.Ordinal);
    }

    [Fact]
    public async Task Mcp_QueryKnowledgeGraph_EnforcesLearningReadScope()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;
            db.KnowledgeConcepts.Add(new KnowledgeConcept { Id = Guid.NewGuid(), UserId = owner.User.Id, CanonicalName = "Fluid Pressure", Slug = "fluid-pressure", Domain = "Physics", MasteryScore = 88m, CreatedAt = now, UpdatedAt = now });
            await db.SaveChangesAsync();
        }

        var noScopePat = await CreatePatAsync(client, "NoLearning", "notes:read");
        var (noScopeErr, _) = await CallMcpToolAsync(client, noScopePat, "query_knowledge_graph", new { topic = "Fluid", mode = "mastery" });
        Assert.True(noScopeErr);

        var readPat = await CreatePatAsync(client, "LearningRead", "learning:read");
        var (readErr, readText) = await CallMcpToolAsync(client, readPat, "query_knowledge_graph", new { topic = "Fluid", mode = "mastery" });
        Assert.False(readErr);
        Assert.Contains("Fluid Pressure", readText, StringComparison.Ordinal);
    }
}

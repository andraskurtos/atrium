using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Chat;
using Atrium.Api.Email;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class EmailReadChatTests
{
    private const string OwnerPassword = "Atrium-Owner-Pass-2026!";
    private const string MailboxSecret = "app-password-super-secret-98";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private sealed class FakeOpenAiHandler(Func<HttpRequestMessage, string, int, HttpResponseMessage> responder)
        : HttpMessageHandler
    {
        private int callCount;

        protected override async Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            var body = request.Content is not null
                ? await request.Content.ReadAsStringAsync(cancellationToken)
                : string.Empty;
            var idx = Interlocked.Increment(ref callCount) - 1;
            return responder(request, body, idx);
        }
    }

    private sealed class StubImapConnectionService : IImapConnectionService
    {
        public ImapConnectionTestResult TestResult { get; set; } = new(true, null);
        public ImapReadResult<IReadOnlyList<ImapEmailSummary>> SearchResult { get; set; } =
            new(true, [], null);
        public ImapReadResult<ImapEmailBody> ReadResult { get; set; } =
            new(true, new ImapEmailBody("1", "a@example.edu", "b@example.edu", "Subject", DateTimeOffset.UtcNow, "Body"), null);

        public List<ImapConnectionSettings> TestCalls { get; } = [];
        public List<(ImapConnectionSettings Settings, string? Query, int Limit)> SearchCalls { get; } = [];
        public List<(ImapConnectionSettings Settings, string Uid)> ReadCalls { get; } = [];

        public Task<ImapConnectionTestResult> TestConnectionAsync(
            ImapConnectionSettings settings,
            CancellationToken cancellationToken)
        {
            TestCalls.Add(settings);
            return Task.FromResult(TestResult);
        }

        public Task<ImapReadResult<IReadOnlyList<ImapEmailSummary>>> SearchMessagesAsync(
            ImapConnectionSettings settings,
            string? query,
            int limit,
            CancellationToken cancellationToken)
        {
            SearchCalls.Add((settings, query, limit));
            return Task.FromResult(SearchResult);
        }

        public Task<ImapReadResult<ImapEmailBody>> ReadMessageAsync(
            ImapConnectionSettings settings,
            string uid,
            CancellationToken cancellationToken)
        {
            ReadCalls.Add((settings, uid));
            return Task.FromResult(ReadResult);
        }

        public Task<ImapReadResult<IReadOnlyList<ImapRecentMessage>>> ReadRecentMessagesAsync(
            ImapConnectionSettings settings,
            DateTimeOffset sinceUtc,
            int limit,
            CancellationToken cancellationToken)
        {
            return Task.FromResult(new ImapReadResult<IReadOnlyList<ImapRecentMessage>>(true, [], null));
        }
    }

    private static WebApplicationFactory<Program> CreateFactory(
        TestAppFactory baseFactory,
        FakeOpenAiHandler handler,
        StubImapConnectionService imap)
    {
        return baseFactory.WithWebHostBuilder(builder =>
        {
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<IImapConnectionService>();
                services.AddSingleton<IImapConnectionService>(imap);
                services.AddHttpClient(OpenAiChatService.HttpClientName)
                    .ConfigurePrimaryHttpMessageHandler(() => handler);
            });
        });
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

    private static string ToolCallSse(string id, string name, string arguments)
    {
        return JsonSerializer.Serialize(new
        {
            choices = new[]
            {
                new
                {
                    delta = new
                    {
                        tool_calls = new[]
                        {
                            new
                            {
                                index = 0,
                                id,
                                type = "function",
                                function = new { name, arguments },
                            },
                        },
                    },
                },
            },
        });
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

    private static async Task<HttpClient> RegisterMemberAsync(
        WebApplicationFactory<Program> factory,
        HttpClient ownerClient)
    {
        var inviteRes = await ownerClient.PostAsJsonAsync(
            "/api/account/invites",
            new CreateInviteRequest("Partner", 7));
        Assert.Equal(HttpStatusCode.Created, inviteRes.StatusCode);
        var invite = await inviteRes.Content.ReadFromJsonAsync<CreateInviteResponse>();
        Assert.NotNull(invite);

        var memberClient = factory.CreateClient(new WebApplicationFactoryClientOptions
        {
            HandleCookies = false,
        });
        var regRes = await memberClient.PostAsJsonAsync(
            "/api/auth/register",
            new RegisterWithInviteRequest(invite.Code, "maya", "maya@atrium.local", "Maya", OwnerPassword));
        Assert.Equal(HttpStatusCode.OK, regRes.StatusCode);
        var session = await regRes.Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        memberClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return memberClient;
    }

    private static async Task ConfigureAiAsync(HttpClient client)
    {
        var p = await (await client.PostAsJsonAsync(
            "/api/ai/providers",
            new CreateAiProviderRequest("Test", "https://text.example.test/v1", "sk-test-98")))
            .Content.ReadFromJsonAsync<AiProviderDto>();
        Assert.NotNull(p);
        var modelRes = await client.PostAsJsonAsync(
            "/api/ai/models",
            new CreateAiModelRequest(p.Id, "m1", "M1", SupportsVision: false));
        Assert.True(
            modelRes.StatusCode is HttpStatusCode.OK or HttpStatusCode.Created,
            $"Unexpected model creation status: {modelRes.StatusCode}");
        var prefRes = await client.PutAsJsonAsync(
            "/api/account/preferences",
            new UpdatePreferencesRequest(
                "system",
                "monday",
                "24h",
                true,
                true,
                true,
                "https://text.example.test/v1",
                "m1",
                "sk-test-98",
                false));
        Assert.Equal(HttpStatusCode.OK, prefRes.StatusCode);
    }

    private static async Task<EmailMailboxDto> CreateMailboxAsync(HttpClient client, string label = "Uni Mail")
    {
        var createRes = await client.PostAsJsonAsync(
            "/api/email/mailboxes",
            new CreateEmailMailboxRequest(
                label,
                "imap.example.edu",
                993,
                "student@example.edu",
                MailboxSecret,
                UseSsl: true,
                SummariesEnabled: true,
                SuggestionsEnabled: true));
        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
        var created = await createRes.Content.ReadFromJsonAsync<EmailMailboxDto>();
        Assert.NotNull(created);
        return created;
    }

    private static HashSet<string> ToolNamesFromRequest(string body)
    {
        using var doc = JsonDocument.Parse(body);
        return doc.RootElement.GetProperty("tools")
            .EnumerateArray()
            .Select(t => t.GetProperty("function").GetProperty("name").GetString()!)
            .ToHashSet(StringComparer.Ordinal);
    }

    private static string LastToolMessageContent(string body)
    {
        using var doc = JsonDocument.Parse(body);
        var toolMsg = doc.RootElement.GetProperty("messages")
            .EnumerateArray()
            .Last(m => m.GetProperty("role").GetString() == "tool");
        return toolMsg.GetProperty("content").GetString() ?? string.Empty;
    }

    [Fact]
    public async Task EmailToggle_DefaultsOff_ExcludesToolAndRefusesEmailToolCall()
    {
        var handler = new FakeOpenAiHandler((_, body, idx) =>
        {
            if (idx == 0)
            {
                var toolNames = ToolNamesFromRequest(body);
                Assert.DoesNotContain("read_email", toolNames);
                Assert.DoesNotContain("send_email", toolNames);
                return SseResponse(ToolCallSse("c_email_off", "read_email", """{"query":"exam"}"""));
            }

            var toolContent = LastToolMessageContent(body);
            using var toolDoc = JsonDocument.Parse(toolContent);
            Assert.True(toolDoc.RootElement.TryGetProperty("error", out var err));
            Assert.Contains("disabled", err.GetString(), StringComparison.OrdinalIgnoreCase);
            return SseResponse("""{"choices":[{"delta":{"content":"Email reading is off."}}]}""");
        });

        using var baseFactory = new TestAppFactory();
        var imap = new StubImapConnectionService();
        using var factory = CreateFactory(baseFactory, handler, imap);
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);
        await CreateMailboxAsync(client);
        await ConfigureAiAsync(client);

        // EnableEmailRead omitted => defaults to false.
        var res = await client.PostAsJsonAsync(
            "/api/chat/stream",
            new ChatStreamRequest([new ChatMessageInput("user", "Any exam news in my email?")]));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var sse = await res.Content.ReadAsStringAsync();
        Assert.Contains("Email reading is off.", sse, StringComparison.Ordinal);
        Assert.Empty(imap.SearchCalls);
        Assert.Empty(imap.ReadCalls);
    }

    [Fact]
    public async Task EmailToggleOn_ExposesReadTool_AndReturnsStubbedMailboxData()
    {
        var handler = new FakeOpenAiHandler((_, body, idx) =>
        {
            if (idx == 0)
            {
                var toolNames = ToolNamesFromRequest(body);
                Assert.Contains("read_email", toolNames);
                return SseResponse(
                    ToolCallSse("c_email_search", "read_email", """{"query":"exam","limit":3}"""));
            }

            var toolContent = LastToolMessageContent(body);
            using var toolDoc = JsonDocument.Parse(toolContent);
            var messages = toolDoc.RootElement.GetProperty("messages");
            Assert.Equal(1, messages.GetArrayLength());
            var first = messages[0];
            Assert.Equal("registrar@example.edu", first.GetProperty("from").GetString());
            Assert.Equal("Exam room change", first.GetProperty("subject").GetString());
            Assert.Contains("room 204", first.GetProperty("snippet").GetString(), StringComparison.OrdinalIgnoreCase);
            return SseResponse("""{"choices":[{"delta":{"content":"Your exam moved to room 204."}}]}""");
        });

        using var baseFactory = new TestAppFactory();
        var imap = new StubImapConnectionService
        {
            SearchResult = new(true,
                [
                    new ImapEmailSummary(
                        "42",
                        "registrar@example.edu",
                        "Exam room change",
                        new DateTimeOffset(2026, 12, 10, 9, 0, 0, TimeSpan.Zero),
                        "Your exam has moved to room 204."),
                ],
                null),
        };
        using var factory = CreateFactory(baseFactory, handler, imap);
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);
        var mailbox = await CreateMailboxAsync(client);
        await ConfigureAiAsync(client);

        var res = await client.PostAsJsonAsync(
            "/api/chat/stream",
            new ChatStreamRequest(
                [new ChatMessageInput("user", "Any exam news in my email?")],
                EnableEmailRead: true));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var sse = await res.Content.ReadAsStringAsync();
        Assert.Contains("Your exam moved to room 204.", sse, StringComparison.Ordinal);

        var call = Assert.Single(imap.SearchCalls);
        Assert.Equal("exam", call.Query);
        Assert.Equal(3, call.Limit);
        Assert.Equal(MailboxSecret, call.Settings.Password);
        Assert.Equal("imap.example.edu", call.Settings.Host);
        Assert.Equal("student@example.edu", call.Settings.Username);
    }

    [Fact]
    public async Task EmailToggleOn_ReadMessageByUid_ReturnsCappedBodyText()
    {
        var longBody = new string('x', 20_000);
        var handler = new FakeOpenAiHandler((_, body, idx) =>
        {
            if (idx == 0)
            {
                return SseResponse(
                    ToolCallSse("c_email_read", "read_email", """{"uid":"42"}"""));
            }

            var toolContent = LastToolMessageContent(body);
            using var toolDoc = JsonDocument.Parse(toolContent);
            Assert.Equal("registrar@example.edu", toolDoc.RootElement.GetProperty("from").GetString());
            Assert.Equal("Full body text", toolDoc.RootElement.GetProperty("subject").GetString());
            var bodyText = toolDoc.RootElement.GetProperty("body").GetString() ?? string.Empty;
            Assert.True(bodyText.Length <= 8000, $"Expected capped body, got {bodyText.Length} chars.");
            Assert.True(toolDoc.RootElement.GetProperty("truncated").GetBoolean());
            return SseResponse("""{"choices":[{"delta":{"content":"Read it."}}]}""");
        });

        using var baseFactory = new TestAppFactory();
        var imap = new StubImapConnectionService
        {
            ReadResult = new(true,
                new ImapEmailBody(
                    "42",
                    "registrar@example.edu",
                    "student@example.edu",
                    "Full body text",
                    new DateTimeOffset(2026, 12, 10, 9, 0, 0, TimeSpan.Zero),
                    longBody),
                null),
        };
        using var factory = CreateFactory(baseFactory, handler, imap);
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);
        var mailbox = await CreateMailboxAsync(client);
        await ConfigureAiAsync(client);

        var res = await client.PostAsJsonAsync(
            "/api/chat/stream",
            new ChatStreamRequest(
                [new ChatMessageInput("user", "Read that email")],
                EnableEmailRead: true));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var sse = await res.Content.ReadAsStringAsync();
        Assert.Contains("Read it.", sse, StringComparison.Ordinal);

        var call = Assert.Single(imap.ReadCalls);
        Assert.Equal("42", call.Uid);
        Assert.Equal(MailboxSecret, call.Settings.Password);
        Assert.Equal("student@example.edu", call.Settings.Username);
        Assert.NotEqual(Guid.Empty, mailbox.Id);
    }

    [Fact]
    public async Task EmailTool_IsScopedToOwnersMailboxes()
    {
        var handler = new FakeOpenAiHandler((_, body, idx) =>
        {
            if (idx == 0)
            {
                return SseResponse(
                    ToolCallSse("c_email_scope", "read_email", """{"query":"exam"}"""));
            }

            var toolContent = LastToolMessageContent(body);
            using var toolDoc = JsonDocument.Parse(toolContent);
            Assert.True(toolDoc.RootElement.TryGetProperty("error", out var err));
            Assert.Contains("No email mailboxes", err.GetString(), StringComparison.OrdinalIgnoreCase);
            return SseResponse("""{"choices":[{"delta":{"content":"You have no connected mailboxes."}}]}""");
        });

        using var baseFactory = new TestAppFactory();
        var imap = new StubImapConnectionService
        {
            SearchResult = new(true,
                [new ImapEmailSummary("42", "registrar@example.edu", "Exam room change", DateTimeOffset.UtcNow, "Moved")],
                null),
        };
        using var factory = CreateFactory(baseFactory, handler, imap);
        using var ownerClient = factory.CreateClient();
        await SetupOwnerAsync(ownerClient);
        await CreateMailboxAsync(ownerClient, "Owner Mail");

        using var memberClient = await RegisterMemberAsync(factory, ownerClient);
        await ConfigureAiAsync(memberClient);

        var res = await memberClient.PostAsJsonAsync(
            "/api/chat/stream",
            new ChatStreamRequest(
                [new ChatMessageInput("user", "Any email about exams?")],
                EnableEmailRead: true));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var sse = await res.Content.ReadAsStringAsync();
        Assert.Contains("You have no connected mailboxes.", sse, StringComparison.Ordinal);
        Assert.Empty(imap.SearchCalls);
        Assert.Empty(imap.ReadCalls);
    }

    [Fact]
    public async Task EmailTool_OnlyExposesReadOnlyTool_AndImapInterfaceHasNoSendMethods()
    {
        var handler = new FakeOpenAiHandler((_, body, idx) =>
        {
            if (idx == 0)
            {
                var emailTools = ToolNamesFromRequest(body)
                    .Where(name => name.Contains("email", StringComparison.OrdinalIgnoreCase))
                    .OrderBy(name => name, StringComparer.Ordinal)
                    .ToList();
                Assert.Equal(["read_email"], emailTools);
                return SseResponse("""{"choices":[{"delta":{"content":"No mail needed."}}]}""");
            }

            return SseResponse("""{"choices":[{"delta":{"content":"Done."}}]}""");
        });

        using var baseFactory = new TestAppFactory();
        var imap = new StubImapConnectionService();
        using var factory = CreateFactory(baseFactory, handler, imap);
        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);
        await ConfigureAiAsync(client);

        var res = await client.PostAsJsonAsync(
            "/api/chat/stream",
            new ChatStreamRequest(
                [new ChatMessageInput("user", "Hello")],
                EnableEmailRead: true));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        await res.Content.ReadAsStringAsync();

        var interfaceMethods = typeof(IImapConnectionService)
            .GetMethods()
            .Select(m => m.Name)
            .ToList();
        Assert.DoesNotContain(interfaceMethods, name => name.Contains("Send", StringComparison.OrdinalIgnoreCase));
        Assert.DoesNotContain(interfaceMethods, name => name.Contains("Draft", StringComparison.OrdinalIgnoreCase));
        Assert.DoesNotContain(interfaceMethods, name => name.Contains("Delete", StringComparison.OrdinalIgnoreCase));
        Assert.All(interfaceMethods, name =>
            Assert.True(
                name.StartsWith("Test", StringComparison.Ordinal) ||
                name.StartsWith("Read", StringComparison.Ordinal) ||
                name.StartsWith("Search", StringComparison.Ordinal),
                $"Unexpected non-read IMAP operation: {name}"));
    }
}

using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Atrium.Api.Attachments;
using Atrium.Api.Auth;
using Atrium.Api.Chat;
using Atrium.Api.Data;
using Atrium.Api.Learning;
using Atrium.Api.University;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class PlotRunnerTests
{
    private const string OwnerPassword = "Atrium-Owner-Pass-2026!";
    private const string MemberPassword = "Atrium-Member-Pass-2026!";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private sealed class FakeHttpHandler(Func<HttpRequestMessage, string, int, HttpResponseMessage> responder)
        : HttpMessageHandler
    {
        private int callCount;
        public List<(Uri? Uri, string Body)> RecordedRequests { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            var body = request.Content is not null
                ? await request.Content.ReadAsStringAsync(cancellationToken)
                : string.Empty;
            RecordedRequests.Add((request.RequestUri, body));
            var idx = Interlocked.Increment(ref callCount) - 1;
            return responder(request, body, idx);
        }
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

    private static string GetLastToolMessageContent(string openAiRequestBody)
    {
        using var doc = JsonDocument.Parse(openAiRequestBody);
        var messages = doc.RootElement.GetProperty("messages");
        for (var i = messages.GetArrayLength() - 1; i >= 0; i--)
        {
            var msg = messages[i];
            if (msg.GetProperty("role").GetString() == "tool")
            {
                return msg.GetProperty("content").GetString() ?? string.Empty;
            }
        }

        return string.Empty;
    }

    private static bool RequestHasTool(string openAiRequestBody, string toolName)
    {
        using var doc = JsonDocument.Parse(openAiRequestBody);
        if (!doc.RootElement.TryGetProperty("tools", out var tools))
        {
            return false;
        }

        foreach (var tool in tools.EnumerateArray())
        {
            if (tool.GetProperty("function").GetProperty("name").GetString() == toolName)
            {
                return true;
            }
        }

        return false;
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

    private static async Task<AuthSessionResponse> RegisterSecondUserAsync(HttpClient ownerClient, HttpClient memberClient)
    {
        var inviteRes = await ownerClient.PostAsJsonAsync(
            "/api/account/invites",
            new CreateInviteRequest("Partner", 7));
        Assert.Equal(HttpStatusCode.Created, inviteRes.StatusCode);
        var invite = await inviteRes.Content.ReadFromJsonAsync<CreateInviteResponse>();
        Assert.NotNull(invite);

        var regRes = await memberClient.PostAsJsonAsync(
            "/api/auth/register",
            new RegisterWithInviteRequest(invite.Code, "partner", "partner@atrium.local", "Partner", MemberPassword));
        Assert.Equal(HttpStatusCode.OK, regRes.StatusCode);
        var session = await regRes.Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        memberClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
        return session;
    }

    private static async Task ConfigureAiAsync(HttpClient client)
    {
        var res = await client.PutAsJsonAsync(
            "/api/account/preferences",
            new UpdatePreferencesRequest("system", "monday", "24h", true, true, true, "https://inference.local/v1", "gpt-4o-mini", "sk-test", false));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
    }

    [Fact]
    public async Task RenderPlot_SelfHealsTraceback_SavesAttachment_AndServesSvgWithStrictCsp()
    {
        const string validSvg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M0 0 L100 100"/></svg>""";
        var validSvgBase64 = Convert.ToBase64String(Encoding.UTF8.GetBytes(validSvg));

        using var plotHandler = new FakeHttpHandler((_, _, callIdx) =>
        {
            if (callIdx == 0)
            {
                return new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent(
                        JsonSerializer.Serialize(new { ok = false, error = "NameError: name 'x' is not defined" }, JsonOptions),
                        Encoding.UTF8,
                        "application/json"),
                };
            }

            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(
                    JsonSerializer.Serialize(new { ok = true, contentType = "image/svg+xml", dataBase64 = validSvgBase64 }, JsonOptions),
                    Encoding.UTF8,
                    "application/json"),
            };
        });

        using var openAiHandler = new FakeHttpHandler((_, body, round) =>
        {
            if (round == 0)
            {
                Assert.True(RequestHasTool(body, "render_plot"));
                return SseResponse(
                    """{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_plot_1","function":{"name":"render_plot","arguments":"{\"title\":\"Sine Wave\",\"code\":\"import matplotlib.pyplot as plt\\nplt.plot(x, x)\"}"}}]}}]}""");
            }

            if (round == 1)
            {
                var toolOut = GetLastToolMessageContent(body);
                Assert.Contains("NameError: name 'x' is not defined", toolOut, StringComparison.Ordinal);
                return SseResponse(
                    """{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_plot_2","function":{"name":"render_plot","arguments":"{\"title\":\"Sine Wave\",\"code\":\"import numpy as np\\nimport matplotlib.pyplot as plt\\nx = np.linspace(0, 6, 50)\\nplt.plot(x, np.sin(x))\"}"}}]}}]}""");
            }

            var successToolOut = GetLastToolMessageContent(body);
            Assert.Contains("/api/attachments/", successToolOut, StringComparison.Ordinal);
            return SseResponse("""{"choices":[{"delta":{"content":"Here is the plot."}}]}""");
        });

        await using var baseFactory = new TestAppFactory();
        using var configured = baseFactory.WithWebHostBuilder(builder =>
        {
            builder.UseSetting("Atrium:PlotRunner:Mode", "sidecar");
            builder.UseSetting("Atrium:PlotRunner:Url", "http://plot-runner.test");
            builder.ConfigureServices(services =>
            {
                services.AddHttpClient(OpenAiChatService.HttpClientName)
                    .ConfigurePrimaryHttpMessageHandler(() => openAiHandler);
                services.AddHttpClient(PlotRunnerService.HttpClientName)
                    .ConfigurePrimaryHttpMessageHandler(() => plotHandler);
            });
        });

        using var ownerClient = configured.CreateClient();
        using var memberClient = configured.CreateClient();
        await SetupOwnerAsync(ownerClient);
        await RegisterSecondUserAsync(ownerClient, memberClient);
        await ConfigureAiAsync(ownerClient);

        var chatRes = await ownerClient.PostAsJsonAsync(
            "/api/chat/stream",
            new ChatStreamRequest([new ChatMessageInput("user", "Plot a sine wave")]));
        Assert.Equal(HttpStatusCode.OK, chatRes.StatusCode);

        var sseBody = await chatRes.Content.ReadAsStringAsync();
        Assert.Contains("Here is the plot.", sseBody, StringComparison.Ordinal);
        Assert.Equal(2, plotHandler.RecordedRequests.Count);
        Assert.Equal("http://plot-runner.test/render", plotHandler.RecordedRequests[0].Uri?.ToString());
        Assert.Equal(3, openAiHandler.RecordedRequests.Count);

        Guid attachmentId;
        using (var scope = configured.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var attachment = await db.Attachments.SingleAsync(a => a.Kind == AttachmentKinds.GeneratedPlot);
            Assert.Equal("image/svg+xml", attachment.ContentType);
            attachmentId = attachment.Id;
        }

        var getRes = await ownerClient.GetAsync($"/api/attachments/{attachmentId}");
        Assert.Equal(HttpStatusCode.OK, getRes.StatusCode);
        Assert.Equal("image/svg+xml", getRes.Content.Headers.ContentType?.MediaType);
        Assert.Equal("inline", getRes.Content.Headers.ContentDisposition?.DispositionType);
        Assert.Equal("nosniff", getRes.Headers.GetValues("X-Content-Type-Options").Single());
        var csp = getRes.Headers.GetValues("Content-Security-Policy").Single();
        Assert.Contains("default-src 'none'", csp, StringComparison.Ordinal);
        Assert.Contains("sandbox", csp, StringComparison.Ordinal);

        var downloadedSvg = await getRes.Content.ReadAsStringAsync();
        Assert.Equal(validSvg, downloadedSvg);

        var secondUserRes = await memberClient.GetAsync($"/api/attachments/{attachmentId}");
        Assert.Equal(HttpStatusCode.NotFound, secondUserRes.StatusCode);

        var secondUserMetaRes = await memberClient.GetAsync($"/api/attachments/{attachmentId}/meta");
        Assert.Equal(HttpStatusCode.NotFound, secondUserMetaRes.StatusCode);
    }

    [Fact]
    public async Task RenderPlot_WhenDisabled_IsOmittedFromOpenAiToolList_AndDirectCallRejected()
    {
        using var openAiHandler = new FakeHttpHandler((_, _, _) =>
            SseResponse("""{"choices":[{"delta":{"content":"Done."}}]}"""));

        await using var baseFactory = new TestAppFactory();
        using var configured = baseFactory.WithWebHostBuilder(builder =>
        {
            builder.UseSetting("Atrium:PlotRunner:Mode", "disabled");
            builder.ConfigureServices(services =>
            {
                services.AddHttpClient(OpenAiChatService.HttpClientName)
                    .ConfigurePrimaryHttpMessageHandler(() => openAiHandler);
            });
        });

        using var client = configured.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await ConfigureAiAsync(client);

        var chatRes = await client.PostAsJsonAsync(
            "/api/chat/stream",
            new ChatStreamRequest([new ChatMessageInput("user", "Hello")]));
        Assert.Equal(HttpStatusCode.OK, chatRes.StatusCode);

        Assert.Single(openAiHandler.RecordedRequests);
        Assert.False(RequestHasTool(openAiHandler.RecordedRequests[0].Body, "render_plot"));

        using var scope = configured.Services.CreateScope();
        var plotService = scope.ServiceProvider.GetRequiredService<PlotRunnerService>();
        Assert.False(plotService.IsEnabled);
        var result = await plotService.RenderAndSavePlotAsync(
            owner.User.Id,
            new RenderPlotRequest("import matplotlib.pyplot as plt\nplt.plot([1,2],[1,2])"),
            null,
            null,
            null,
            CancellationToken.None);
        Assert.False(result.Ok);
        Assert.Contains("disabled", result.Error, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task RenderPlot_CourseScopedAndReadOnlyChat_LocksCourseId_AndBlocksLearningIds()
    {
        const string validSvg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0 L10 10"/></svg>""";
        var validSvgBase64 = Convert.ToBase64String(Encoding.UTF8.GetBytes(validSvg));

        using var plotHandler = new FakeHttpHandler((_, _, _) =>
            new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(
                    JsonSerializer.Serialize(new { ok = true, contentType = "image/svg+xml", dataBase64 = validSvgBase64 }, JsonOptions),
                    Encoding.UTF8,
                    "application/json"),
            });

        var courseBId = Guid.Empty;
        var curriculumId = Guid.Empty;

        using var openAiHandler = new FakeHttpHandler((_, body, round) =>
        {
            if (round == 0)
            {
                Assert.True(RequestHasTool(body, "render_plot"));
                return SseResponse(
                    $"{{\"choices\":[{{\"delta\":{{\"tool_calls\":[{{\"index\":0,\"id\":\"c0\",\"function\":{{\"name\":\"render_plot\",\"arguments\":\"{{\\\"code\\\":\\\"import matplotlib.pyplot as plt\\\\nplt.plot([1,2])\\\",\\\"learningCurriculumId\\\":\\\"{curriculumId}\\\"}}\"}}}}]}}}}]}}");
            }

            if (round == 1)
            {
                Assert.Contains("Access denied", GetLastToolMessageContent(body), StringComparison.Ordinal);
                return SseResponse(
                    $"{{\"choices\":[{{\"delta\":{{\"tool_calls\":[{{\"index\":0,\"id\":\"c1\",\"function\":{{\"name\":\"render_plot\",\"arguments\":\"{{\\\"code\\\":\\\"import matplotlib.pyplot as plt\\\\nplt.plot([1,2])\\\",\\\"courseId\\\":\\\"{courseBId}\\\"}}\"}}}}]}}}}]}}");
            }

            if (round == 2)
            {
                Assert.Contains("Access denied", GetLastToolMessageContent(body), StringComparison.Ordinal);
                return SseResponse(
                    """{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c2","function":{"name":"render_plot","arguments":"{\"title\":\"Course Plot\",\"code\":\"import matplotlib.pyplot as plt\\nplt.plot([1,2],[3,4])\"}"}}]}}]}""");
            }

            Assert.Contains("/api/attachments/", GetLastToolMessageContent(body), StringComparison.Ordinal);
            return SseResponse("""{"choices":[{"delta":{"content":"Rendered in read-only course chat."}}]}""");
        });

        await using var baseFactory = new TestAppFactory();
        using var configured = baseFactory.WithWebHostBuilder(builder =>
        {
            builder.UseSetting("Atrium:PlotRunner:Mode", "sidecar");
            builder.UseSetting("Atrium:PlotRunner:Url", "http://plot-runner.test");
            builder.ConfigureServices(services =>
            {
                services.AddHttpClient(OpenAiChatService.HttpClientName)
                    .ConfigurePrimaryHttpMessageHandler(() => openAiHandler);
                services.AddHttpClient(PlotRunnerService.HttpClientName)
                    .ConfigurePrimaryHttpMessageHandler(() => plotHandler);
            });
        });

        using var client = configured.CreateClient();
        await SetupOwnerAsync(client);
        await ConfigureAiAsync(client);

        var courseA = await (await client.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest("Signals", "EE201", "2026 Fall")))
            .Content.ReadFromJsonAsync<UniversityCourseDto>();
        var courseB = await (await client.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest("History", "HI101", "2026 Fall")))
            .Content.ReadFromJsonAsync<UniversityCourseDto>();
        var curr = await (await client.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest("Rust")))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(courseA);
        Assert.NotNull(courseB);
        Assert.NotNull(curr);
        courseBId = courseB.Id;
        curriculumId = curr.Id;

        var chatRes = await client.PostAsJsonAsync(
            "/api/chat/stream",
            new ChatStreamRequest(
                [new ChatMessageInput("user", "Plot signal")],
                CourseId: courseA.Id,
                AllowWriteTools: false));
        Assert.Equal(HttpStatusCode.OK, chatRes.StatusCode);

        var sseBody = await chatRes.Content.ReadAsStringAsync();
        Assert.Contains("Rendered in read-only course chat.", sseBody, StringComparison.Ordinal);
        Assert.Single(plotHandler.RecordedRequests);

        using var scope = configured.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var attachment = await db.Attachments.SingleAsync(a => a.Kind == AttachmentKinds.GeneratedPlot);
        Assert.Equal(courseA.Id, attachment.UniversityCourseId);
    }

    [Fact]
    public async Task RenderPlot_PngAndValidationGuards_ValidateMagicBytes_SvgScripts_AndOwnership()
    {
        byte[] validPng = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00];
        var callCounter = 0;

        using var plotHandler = new FakeHttpHandler((_, _, _) =>
        {
            var current = Interlocked.Increment(ref callCounter);
            if (current == 1)
            {
                return new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent(
                        JsonSerializer.Serialize(new
                        {
                            ok = true,
                            contentType = "image/png",
                            dataBase64 = Convert.ToBase64String(validPng),
                        }, JsonOptions),
                        Encoding.UTF8,
                        "application/json"),
                };
            }

            if (current == 2)
            {
                return new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent(
                        JsonSerializer.Serialize(new
                        {
                            ok = true,
                            contentType = "image/png",
                            dataBase64 = Convert.ToBase64String("NOTPNG"u8.ToArray()),
                        }, JsonOptions),
                        Encoding.UTF8,
                        "application/json"),
                };
            }

            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(
                    JsonSerializer.Serialize(new
                    {
                        ok = true,
                        contentType = "image/svg+xml",
                        dataBase64 = Convert.ToBase64String("<svg><script>alert(1)</script></svg>"u8.ToArray()),
                    }, JsonOptions),
                    Encoding.UTF8,
                    "application/json"),
            };
        });

        await using var baseFactory = new TestAppFactory();
        using var configured = baseFactory.WithWebHostBuilder(builder =>
        {
            builder.UseSetting("Atrium:PlotRunner:Mode", "sidecar");
            builder.UseSetting("Atrium:PlotRunner:Url", "http://plot-runner.test");
            builder.ConfigureServices(services =>
            {
                services.AddHttpClient(PlotRunnerService.HttpClientName)
                    .ConfigurePrimaryHttpMessageHandler(() => plotHandler);
            });
        });

        using var ownerClient = configured.CreateClient();
        using var memberClient = configured.CreateClient();
        var owner = await SetupOwnerAsync(ownerClient);
        var member = await RegisterSecondUserAsync(ownerClient, memberClient);

        using var scope = configured.Services.CreateScope();
        var plotService = scope.ServiceProvider.GetRequiredService<PlotRunnerService>();

        // 1. Valid PNG persists and serves inline without SVG sandbox CSP
        var pngResult = await plotService.RenderAndSavePlotAsync(
            owner.User.Id,
            new RenderPlotRequest("import matplotlib.pyplot as plt\nplt.imshow([[1,2]])", "Heatmap", "png"),
            null,
            null,
            null,
            CancellationToken.None);
        Assert.True(pngResult.Ok);
        Assert.NotNull(pngResult.AttachmentId);
        Assert.Equal($"![Heatmap](/api/attachments/{pngResult.AttachmentId})", pngResult.Markdown);

        var pngRes = await ownerClient.GetAsync($"/api/attachments/{pngResult.AttachmentId}");
        Assert.Equal(HttpStatusCode.OK, pngRes.StatusCode);
        Assert.Equal("image/png", pngRes.Content.Headers.ContentType?.MediaType);
        Assert.Equal("inline", pngRes.Content.Headers.ContentDisposition?.DispositionType);
        Assert.Equal("nosniff", pngRes.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.False(pngRes.Headers.Contains("Content-Security-Policy"));

        // 2. Corrupted PNG signature rejected cleanly
        var badPngResult = await plotService.RenderAndSavePlotAsync(
            owner.User.Id,
            new RenderPlotRequest("import matplotlib.pyplot as plt\nplt.plot([1])", "Bad", "png"),
            null,
            null,
            null,
            CancellationToken.None);
        Assert.False(badPngResult.Ok);

        // 3. Unsanitized SVG containing <script> rejected by C# defense-in-depth
        var badSvgResult = await plotService.RenderAndSavePlotAsync(
            owner.User.Id,
            new RenderPlotRequest("import matplotlib.pyplot as plt\nplt.plot([1])", "BadSvg", "svg"),
            null,
            null,
            null,
            CancellationToken.None);
        Assert.False(badSvgResult.Ok);

        // 4. Cross-user courseId rejected before calling sidecar
        var ownerCourse = await (await ownerClient.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest("Math", "M1", "2026 Fall")))
            .Content.ReadFromJsonAsync<UniversityCourseDto>();
        Assert.NotNull(ownerCourse);

        var crossUserResult = await plotService.RenderAndSavePlotAsync(
            member.User.Id,
            new RenderPlotRequest("import matplotlib.pyplot as plt\nplt.plot([1])"),
            ownerCourse.Id,
            null,
            null,
            CancellationToken.None);
        Assert.False(crossUserResult.Ok);
        Assert.Equal(3, plotHandler.RecordedRequests.Count);
    }

    [Fact]
    public async Task RenderPlot_SubprocessMode_EnforcesAstAndTimeoutOnRealPythonCli()
    {
        var scriptPath = Path.GetFullPath(
            Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..", "..", "plot-runner", "plot_runner.py"));
        Assert.True(File.Exists(scriptPath), $"Expected plot_runner.py at {scriptPath}");

        await using var baseFactory = new TestAppFactory();
        using var configured = baseFactory.WithWebHostBuilder(builder =>
        {
            builder.UseSetting("Atrium:PlotRunner:Mode", "subprocess");
            builder.UseSetting("Atrium:PlotRunner:PythonExecutable", "python3");
            builder.UseSetting("Atrium:PlotRunner:ScriptPath", scriptPath);
            builder.UseSetting("Atrium:PlotRunner:TimeoutSeconds", "1");
        });

        using var client = configured.CreateClient();
        var owner = await SetupOwnerAsync(client);

        using var scope = configured.Services.CreateScope();
        var plotService = scope.ServiceProvider.GetRequiredService<PlotRunnerService>();
        Assert.True(plotService.IsEnabled);

        var forbiddenResult = await plotService.RenderAndSavePlotAsync(
            owner.User.Id,
            new RenderPlotRequest("import os\nos.system('id')"),
            null,
            null,
            null,
            CancellationToken.None);
        Assert.False(forbiddenResult.Ok);
        Assert.Contains("os", forbiddenResult.Error, StringComparison.OrdinalIgnoreCase);

        var timeoutResult = await plotService.RenderAndSavePlotAsync(
            owner.User.Id,
            new RenderPlotRequest("while True:\n    pass\n"),
            null,
            null,
            null,
            CancellationToken.None);
        Assert.False(timeoutResult.Ok);
        Assert.Contains("timeout", timeoutResult.Error, StringComparison.OrdinalIgnoreCase);
    }
}

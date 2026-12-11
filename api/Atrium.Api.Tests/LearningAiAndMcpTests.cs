using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using Atrium.Api.Attachments;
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

public sealed class LearningAiAndMcpTests
{
    private const string OwnerPassword = "Atrium-Owner-Pass-2026!";
    private const string MemberPassword = "Atrium-Member-Pass-2026!";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private static readonly string[] MovesPrereq = ["moves"];
    private static readonly string[] LifetimesPrereq = ["lifetimes"];
    private static readonly string[] CatPrereq = ["cat"];
    private static readonly string[] NatPrereq = ["nat"];
    private static readonly string[] BayesOptions = ["Prior", "Evidence P(B)", "Posterior"];
    private static readonly string[] BayesConcepts = ["Bayes Rule", "Normalization"];
    private static readonly string[] PosteriorOptions = ["Prior", "Posterior"];
    private static readonly string[] PosteriorConcepts = ["Posterior"];

    private sealed class FakeOpenAiHandler(Func<HttpRequestMessage, string, int, HttpResponseMessage> responder)
        : HttpMessageHandler
    {
        private int callCount;
        public List<string> RecordedBodies { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            var body = request.Content is not null
                ? await request.Content.ReadAsStringAsync(cancellationToken)
                : string.Empty;
            RecordedBodies.Add(body);
            var idx = Interlocked.Increment(ref callCount) - 1;
            return responder(request, body, idx);
        }
    }

    private static HttpClient CreateChatClient(TestAppFactory baseFactory, FakeOpenAiHandler handler) =>
        baseFactory.WithWebHostBuilder(b =>
            b.ConfigureServices(s =>
                s.AddHttpClient(OpenAiChatService.HttpClientName)
                    .ConfigurePrimaryHttpMessageHandler(() => handler)))
            .CreateClient();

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

    private static async Task<AuthSessionResponse> CreateInvitedMemberAsync(
        HttpClient ownerClient,
        HttpClient memberClient)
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
        var p = await (await client.PostAsJsonAsync(
            "/api/ai/providers",
            new CreateAiProviderRequest("P", "https://text.example.test/v1", "sk-1")))
            .Content.ReadFromJsonAsync<AiProviderDto>();
        Assert.NotNull(p);
        var mRes = await client.PostAsJsonAsync(
            "/api/ai/models",
            new CreateAiModelRequest(p.Id, "m1", "M1", SupportsVision: false));
        Assert.Equal(HttpStatusCode.Created, mRes.StatusCode);
    }

    private static async Task<string> CreatePatAsync(HttpClient client, string name, params string[] scopes)
    {
        var res = await client.PostAsJsonAsync(
            "/api/account/tokens",
            new CreateAgentTokenRequest(name, scopes));
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        var created = await res.Content.ReadFromJsonAsync<CreateAgentTokenResponse>();
        Assert.NotNull(created);
        return created.Secret;
    }

    private static async Task<(bool IsError, string Text)> CallMcpToolAsync(
        HttpClient client,
        string pat,
        string toolName,
        object arguments)
    {
        var payload = new
        {
            jsonrpc = "2.0",
            id = 1,
            method = "tools/call",
            @params = new
            {
                name = toolName,
                arguments,
            },
        };

        using var req = new HttpRequestMessage(HttpMethod.Post, "/mcp");
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", pat);
        req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("text/event-stream"));
        req.Content = new StringContent(JsonSerializer.Serialize(payload, JsonOptions), Encoding.UTF8, "application/json");

        using var res = await client.SendAsync(req);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        var raw = await res.Content.ReadAsStringAsync();
        var mediaType = res.Content.Headers.ContentType?.MediaType;
        JsonDocument doc;
        if (string.Equals(mediaType, "text/event-stream", StringComparison.OrdinalIgnoreCase))
        {
            var dataLine = raw
                .Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .FirstOrDefault(line => line.StartsWith("data:", StringComparison.Ordinal));
            Assert.False(string.IsNullOrWhiteSpace(dataLine), $"Expected SSE data line in response:\n{raw}");
            doc = JsonDocument.Parse(dataLine!["data:".Length..].Trim());
        }
        else
        {
            doc = JsonDocument.Parse(raw);
        }

        using (doc)
        {
            var result = doc.RootElement.GetProperty("result");
            var isError = result.TryGetProperty("isError", out var errProp) && errProp.ValueKind == JsonValueKind.True;
            var text = result.GetProperty("content")[0].GetProperty("text").GetString() ?? string.Empty;
            return (isError, text);
        }
    }

    private static async Task<AttachmentDto> UploadTextArtifactAsync(
        HttpClient client,
        string fileName,
        string content,
        Guid? learningTopicId = null,
        bool? allowAgentRead = null,
        Guid? learningCurriculumId = null)
    {
        using var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(Encoding.UTF8.GetBytes(content));
        file.Headers.ContentType = new MediaTypeHeaderValue("text/plain");
        form.Add(file, "file", fileName);
        form.Add(new StringContent(AttachmentKinds.Artifact), "kind");
        if (learningCurriculumId.HasValue) form.Add(new StringContent(learningCurriculumId.Value.ToString()), "learningCurriculumId");
        if (learningTopicId.HasValue) form.Add(new StringContent(learningTopicId.Value.ToString()), "learningTopicId");
        if (allowAgentRead.HasValue) form.Add(new StringContent(allowAgentRead.Value ? "true" : "false"), "allowAgentRead");

        var res = await client.PostAsync("/api/attachments", form);
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        var dto = await res.Content.ReadFromJsonAsync<AttachmentDto>();
        Assert.NotNull(dto);
        return dto;
    }

    private static ClaimsPrincipal BuildPatPrincipal(Guid userId, params string[] scopes)
    {
        var claims = new List<Claim>
        {
            new("sub", userId.ToString()),
            new(AuthConstants.AuthTypeClaim, AuthConstants.PatAuthType),
        };
        foreach (var scope in scopes)
        {
            claims.Add(new Claim(AuthConstants.ScopeClaim, scope));
        }

        return new ClaimsPrincipal(new ClaimsIdentity(claims, AuthConstants.PatScheme));
    }

    [Fact]
    public async Task Chat_CreateCurriculumTool_CreatesNestedRoadmap_AndEmitsLearningMutationEvent()
    {
        var toolArgs = JsonSerializer.Serialize(new
        {
            title = "Rust Systems Programming",
            description = "Memory safety without GC",
            goal = "Build async CLI & network tools",
            color = "#2f7d6d",
            modules = new object[]
            {
                new
                {
                    title = "Ownership & Borrowing",
                    description = "Core memory model",
                    topics = new object[]
                    {
                        new { title = "Move Semantics", tempKey = "moves", targetMasteryPercent = 85 },
                        new { title = "Lifetimes", tempKey = "lifetimes", prerequisiteTempKeys = MovesPrereq },
                    },
                },
                new
                {
                    title = "Concurrency",
                    description = "Fearless async and threads",
                    topics = new object[]
                    {
                        new { title = "Send & Sync", tempKey = "send_sync", prerequisiteTempKeys = LifetimesPrereq },
                    },
                },
            },
        });

        using var handler = new FakeOpenAiHandler((_, _, round) =>
        {
            if (round == 0)
            {
                var callJson = JsonSerializer.Serialize(new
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
                                        id = "curr_1",
                                        type = "function",
                                        function = new
                                        {
                                            name = "create_curriculum",
                                            arguments = toolArgs,
                                        },
                                    },
                                },
                            },
                        },
                    },
                });
                return SseResponse(callJson);
            }

            return SseResponse("""{"choices":[{"delta":{"content":"Created your Rust roadmap!"}}]}""");
        });

        await using var baseFactory = new TestAppFactory();
        using var client = CreateChatClient(baseFactory, handler);
        await SetupOwnerAsync(client);
        await ConfigureAiAsync(client);

        var streamRes = await client.PostAsJsonAsync(
            "/api/chat/stream",
            new ChatStreamRequest([new ChatMessageInput("user", "Build me a Rust systems curriculum")]));
        Assert.Equal(HttpStatusCode.OK, streamRes.StatusCode);

        var sseBody = await streamRes.Content.ReadAsStringAsync();
        Assert.Contains("\"type\":\"mutation\"", sseBody, StringComparison.Ordinal);
        Assert.Contains("\"domain\":\"learning\"", sseBody, StringComparison.Ordinal);
        Assert.Contains("Creating learning curriculum", sseBody, StringComparison.Ordinal);

        var list = await client.GetFromJsonAsync<List<LearningCurriculumSummaryDto>>("/api/learning/curriculums");
        Assert.NotNull(list);
        var summary = Assert.Single(list);
        Assert.Equal("Rust Systems Programming", summary.Title);
        Assert.Equal(2, summary.ModuleCount);
        Assert.Equal(3, summary.TopicCount);

        var detail = await client.GetFromJsonAsync<LearningCurriculumDetailDto>($"/api/learning/curriculums/{summary.Id}");
        Assert.NotNull(detail);
        Assert.Equal("Build async CLI & network tools", detail.Goal);
        Assert.Equal(2, detail.Modules.Count);

        var mod1 = detail.Modules[0];
        var mod2 = detail.Modules[1];
        Assert.Equal("Ownership & Borrowing", mod1.Title);
        Assert.Equal(2, mod1.Topics.Count);
        Assert.Equal("Concurrency", mod2.Title);
        var mod2Topic = Assert.Single(mod2.Topics);

        var moves = mod1.Topics[0];
        var lifetimes = mod1.Topics[1];
        Assert.Equal(85, moves.TargetMasteryPercent);
        Assert.Empty(moves.PrerequisiteTopicIds);
        Assert.Equal([moves.Id], lifetimes.PrerequisiteTopicIds);
        Assert.Equal([lifetimes.Id], mod2Topic.PrerequisiteTopicIds);
    }

    [Fact]
    public async Task Chat_CreateQuizForLearningTopic_SucceedsWithoutUniversityCourse()
    {
        Guid topicId = Guid.Empty;
        Guid curriculumId = Guid.Empty;

        using var handler = new FakeOpenAiHandler((_, _, round) =>
        {
            if (round == 0)
            {
                var quizArgs = JsonSerializer.Serialize(new
                {
                    title = "Bayesian Inference Check",
                    description = "Core Bayes rule questions",
                    learningTopicId = topicId,
                    purpose = "diagnostic",
                    questions = new object[]
                    {
                        new
                        {
                            prompt = "What appears in the denominator of Bayes' theorem?",
                            options = BayesOptions,
                            correctIndex = 1,
                            explanation = "P(B) normalizes the posterior probability.",
                            concepts = BayesConcepts,
                            targetKind = "learning_topic",
                            targetId = topicId,
                        },
                        new
                        {
                            prompt = "Which distribution updates after observing data?",
                            options = PosteriorOptions,
                            correctIndex = 1,
                            explanation = "The posterior reflects updated belief given the evidence.",
                            concepts = PosteriorConcepts,
                            targetKind = "learning_topic",
                            targetId = topicId,
                        },
                    },
                });
                var callJson = JsonSerializer.Serialize(new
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
                                        id = "quiz_1",
                                        type = "function",
                                        function = new
                                        {
                                            name = "create_quiz",
                                            arguments = quizArgs,
                                        },
                                    },
                                },
                            },
                        },
                    },
                });
                return SseResponse(callJson);
            }

            return SseResponse("""{"choices":[{"delta":{"content":"Diagnostic quiz ready!"}}]}""");
        });

        await using var baseFactory = new TestAppFactory();
        using var client = CreateChatClient(baseFactory, handler);
        await SetupOwnerAsync(client);
        await ConfigureAiAsync(client);

        var curr = await (await client.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest(
                "Probabilistic Modeling",
                Modules:
                [
                    new CreateCurriculumModuleInput(
                        "Foundations",
                        Topics: [new CreateCurriculumTopicInput("Bayes Theorem")]),
                ])))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(curr);
        curriculumId = curr.Id;
        topicId = curr.Modules[0].Topics[0].Id;

        var streamRes = await client.PostAsJsonAsync(
            "/api/chat/stream",
            new ChatStreamRequest([new ChatMessageInput("user", "Quiz me on Bayes Theorem")]));
        Assert.Equal(HttpStatusCode.OK, streamRes.StatusCode);

        var sse = await streamRes.Content.ReadAsStringAsync();
        Assert.Contains("\"type\":\"mutation\"", sse, StringComparison.Ordinal);
        Assert.Contains("\"domain\":\"learning\"", sse, StringComparison.Ordinal);

        var quizzes = await client.GetFromJsonAsync<List<UniversityQuizSummaryDto>>($"/api/quizzes?topicId={topicId}");
        Assert.NotNull(quizzes);
        var summary = Assert.Single(quizzes);
        Assert.Null(summary.CourseId);
        Assert.Equal(curriculumId, summary.LearningCurriculumId);
        Assert.Equal(topicId, summary.LearningTopicId);
        Assert.Equal("diagnostic", summary.Purpose);

        var playable = await client.GetFromJsonAsync<UniversityQuizDetailDto>($"/api/quizzes/{summary.Id}");
        Assert.NotNull(playable);
        Assert.Null(playable.CourseId);
        Assert.Equal(topicId, playable.LearningTopicId);
        Assert.Equal("diagnostic", playable.Purpose);
        Assert.Equal(2, playable.Questions.Count);
        Assert.Equal(["Bayes Rule", "Normalization"], playable.Questions[0].Concepts);
        Assert.Equal("learning_topic", playable.Questions[0].TargetKind);
        Assert.Equal(topicId, playable.Questions[0].TargetId);

        // Verify playable attempt updates topic mastery
        var attemptRes = await client.PostAsJsonAsync(
            $"/api/quizzes/{playable.Id}/attempt",
            new RecordQuizAttemptRequest(
                Score: 2,
                Mode: "study",
                Answers:
                [
                    new QuizQuestionAnswerInput(0, 1),
                    new QuizQuestionAnswerInput(1, 1),
                ]));
        Assert.Equal(HttpStatusCode.OK, attemptRes.StatusCode);

        var updatedCurr = await client.GetFromJsonAsync<LearningCurriculumDetailDto>($"/api/learning/curriculums/{curriculumId}");
        Assert.NotNull(updatedCurr);
        var updatedTopic = updatedCurr.Modules[0].Topics[0];
        Assert.Equal(100.00m, updatedTopic.MasteryPercent);
        Assert.Equal(1, updatedTopic.QuizCount);
    }

    [Fact]
    public async Task Mcp_LearningTools_EnforceReadAndWriteScopes_AndHidePrivateNotes()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        using var memberClient = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await CreateInvitedMemberAsync(ownerClient: client, memberClient: memberClient);

        var seeded = await (await client.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest(
                "Distributed Consensus",
                Goal: "Master Raft and Paxos",
                Modules:
                [
                    new CreateCurriculumModuleInput(
                        "Protocols",
                        Topics:
                        [
                            new CreateCurriculumTopicInput("Raft Leader Election"),
                            new CreateCurriculumTopicInput("Private Paxos Draft"),
                        ]),
                ])))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(seeded);
        var mod = seeded.Modules[0];
        var publicTopic = mod.Topics[0];
        var privateTopic = mod.Topics[1];

        var publicNote = await (await client.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest(
                "Raft Summary",
                null,
                "Randomized timeouts break symmetry.",
                AllowAgentRead: true,
                LearningTopicId: publicTopic.Id)))
            .Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(publicNote);

        var privateNote = await (await client.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest(
                "Secret Paxos Diary",
                null,
                "Personal private reflections.",
                AllowAgentRead: false,
                LearningTopicId: privateTopic.Id)))
            .Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(privateNote);

        await UploadTextArtifactAsync(client, "raft-spec.txt", "Raft paper summary.", learningTopicId: publicTopic.Id, allowAgentRead: true);
        await UploadTextArtifactAsync(client, "raft-private-draft.txt", "Hidden draft.", learningTopicId: publicTopic.Id, allowAgentRead: false);
        await UploadTextArtifactAsync(client, "paxos-notes.txt", "Slides on private topic.", learningTopicId: privateTopic.Id, allowAgentRead: true);

        // Seed an assessed quiz on publicTopic so get_review_recommendations returns an entry
        using (var scope = factory.Services.CreateScope())
        {
            var writeSvc = scope.ServiceProvider.GetRequiredService<KnowledgeWriteService>();
            var masterySvc = scope.ServiceProvider.GetRequiredService<MasteryService>();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var humanPrincipal = new ClaimsPrincipal(new ClaimsIdentity(
                [new Claim("sub", owner.User.Id.ToString()), new Claim(AuthConstants.AuthTypeClaim, AuthConstants.JwtAuthType)],
                AuthConstants.JwtScheme));
            var quizRes = await writeSvc.CreateQuizAsync(
                humanPrincipal,
                false,
                null,
                null,
                "Raft Quick Check",
                null,
                [new QuizQuestionDto("What prevents split votes?", ["Timeouts", "Static ID"], 0, "Random timeouts.", Concepts: ["Split Vote"])],
                CancellationToken.None,
                learningTopicId: publicTopic.Id);
            Assert.True(quizRes.IsSuccess);
            var quizEntity = await db.UniversityQuizzes.SingleAsync(q => q.Id == quizRes.Value!.Id);
            var attemptRes = await masterySvc.RecordQuizAttemptAsync(
                owner.User.Id,
                quizEntity,
                new RecordQuizAttemptRequest(0, "study", Answers: [new QuizQuestionAnswerInput(0, 1)]),
                CancellationToken.None);
            Assert.True(attemptRes.IsSuccess);
        }

        // 1. learning:read-only PAT: reads succeed, notes hidden (no notes:read), writes return forbidden error
        var readOnlyPat = await CreatePatAsync(client, "LearningReadOnly", "learning:read");

        var (listErr, listJson) = await CallMcpToolAsync(client, readOnlyPat, "list_curriculums", new { });
        Assert.False(listErr, listJson);
        var listed = JsonSerializer.Deserialize<List<LearningCurriculumSummaryDto>>(listJson, JsonOptions);
        Assert.NotNull(listed);
        var listedCurr = Assert.Single(listed);
        Assert.Equal(0, listedCurr.NoteCount);
        Assert.Equal(1, listedCurr.ArtifactCount);

        var (getErr, getJson) = await CallMcpToolAsync(client, readOnlyPat, "get_curriculum", new { curriculumId = seeded.Id });
        Assert.False(getErr, getJson);
        var gotCurr = JsonSerializer.Deserialize<LearningCurriculumDetailDto>(getJson, JsonOptions);
        Assert.NotNull(gotCurr);
        Assert.Equal(0, gotCurr.NoteCount);
        Assert.Equal(1, gotCurr.ArtifactCount);
        Assert.Equal(0, gotCurr.Modules[0].Topics.Single(t => t.Id == privateTopic.Id).NoteCount);
        Assert.Equal(0, gotCurr.Modules[0].Topics.Single(t => t.Id == privateTopic.Id).ArtifactCount);
        Assert.Equal(0, gotCurr.Modules[0].Topics.Single(t => t.Id == publicTopic.Id).NoteCount);
        Assert.Equal(1, gotCurr.Modules[0].Topics.Single(t => t.Id == publicTopic.Id).ArtifactCount);

        var (recErr, recJson) = await CallMcpToolAsync(client, readOnlyPat, "get_review_recommendations", new { limit = 10 });
        Assert.False(recErr, recJson);
        var recs = JsonSerializer.Deserialize<List<ReviewRecommendationDto>>(recJson, JsonOptions);
        Assert.NotNull(recs);
        var rec = Assert.Single(recs);
        Assert.Equal(publicTopic.Id, rec.TargetId);

        var (roCreateErr, roCreateText) = await CallMcpToolAsync(client, readOnlyPat, "create_curriculum", new { title = "Blocked" });
        Assert.True(roCreateErr);
        Assert.Contains("learning:write", roCreateText, StringComparison.Ordinal);

        var (roUpdErr, roUpdText) = await CallMcpToolAsync(
            client,
            readOnlyPat,
            "update_curriculum_structure",
            new { curriculumId = seeded.Id, title = "Blocked Rename" });
        Assert.True(roUpdErr);
        Assert.Contains("learning:write", roUpdText, StringComparison.Ordinal);

        // 2. learning:read + notes:read PAT: sees ONLY public note, never AllowAgentRead == false note or its topic's artifacts
        var readWithNotesPat = await CreatePatAsync(client, "LearningAndNotesRead", "learning:read", "notes:read");
        var (getWithNotesErr, getWithNotesJson) = await CallMcpToolAsync(
            client,
            readWithNotesPat,
            "get_curriculum",
            new { curriculumId = seeded.Id });
        Assert.False(getWithNotesErr, getWithNotesJson);
        var gotWithNotes = JsonSerializer.Deserialize<LearningCurriculumDetailDto>(getWithNotesJson, JsonOptions);
        Assert.NotNull(gotWithNotes);
        Assert.Equal(1, gotWithNotes.NoteCount);
        Assert.Equal(1, gotWithNotes.ArtifactCount);
        Assert.Equal(1, gotWithNotes.Modules[0].Topics.Single(t => t.Id == publicTopic.Id).NoteCount);
        Assert.Equal(0, gotWithNotes.Modules[0].Topics.Single(t => t.Id == privateTopic.Id).NoteCount);
        Assert.Equal(0, gotWithNotes.Modules[0].Topics.Single(t => t.Id == privateTopic.Id).ArtifactCount);
        Assert.DoesNotContain("Secret Paxos Diary", getWithNotesJson, StringComparison.Ordinal);

        var (treeErr, treeJson) = await CallMcpToolAsync(client, readWithNotesPat, "list_notes_tree", new { });
        Assert.False(treeErr, treeJson);
        Assert.Contains("Raft Summary", treeJson, StringComparison.Ordinal);
        Assert.DoesNotContain("Secret Paxos Diary", treeJson, StringComparison.Ordinal);

        var (privReadErr, _) = await CallMcpToolAsync(client, readWithNotesPat, "read_note", new { noteId = privateNote.Id });
        Assert.True(privReadErr);

        // 3. learning:read + learning:write PAT: create_curriculum & update_curriculum_structure succeed, cycles rejected atomically
        var writePat = await CreatePatAsync(client, "LearningReadWrite", "learning:read", "learning:write");
        var (createErr, createJson) = await CallMcpToolAsync(client, writePat, "create_curriculum", new
        {
            title = "Category Theory",
            goal = "Understand adjunctions",
            modules = new object[]
            {
                new
                {
                    title = "Basics",
                    topics = new object[]
                    {
                        new { title = "Categories", tempKey = "cat" },
                        new { title = "Functors", tempKey = "func", prerequisiteTempKeys = CatPrereq },
                    },
                },
            },
        });
        Assert.False(createErr, createJson);
        var created = JsonSerializer.Deserialize<LearningCurriculumDetailDto>(createJson, JsonOptions);
        Assert.NotNull(created);
        Assert.Equal(1, created.ModuleCount);
        Assert.Equal(2, created.TopicCount);
        var catTopic = created.Modules[0].Topics[0];
        var funcTopic = created.Modules[0].Topics[1];
        Assert.Equal([catTopic.Id], funcTopic.PrerequisiteTopicIds);

        // Expand curriculum with new module + new topic in existing module + updated topic
        var (updErr, updJson) = await CallMcpToolAsync(client, writePat, "update_curriculum_structure", new
        {
            curriculumId = created.Id,
            addModules = new object[]
            {
                new
                {
                    title = "Advanced",
                    topics = new object[]
                    {
                        new { title = "Adjunctions", tempKey = "adj", prerequisiteTempKeys = NatPrereq },
                    },
                },
            },
            addTopics = new object[]
            {
                new
                {
                    moduleId = created.Modules[0].Id,
                    title = "Natural Transformations",
                    tempKey = "nat",
                    prerequisiteTopicIds = new[] { funcTopic.Id },
                },
            },
            updateTopics = new object[]
            {
                new
                {
                    topicId = catTopic.Id,
                    title = "Categories & Morphisms",
                    description = "Objects, arrows, and composition",
                },
            },
        });
        Assert.False(updErr, updJson);
        var updated = JsonSerializer.Deserialize<LearningCurriculumDetailDto>(updJson, JsonOptions);
        Assert.NotNull(updated);
        Assert.Equal(2, updated.ModuleCount);
        Assert.Equal(4, updated.TopicCount);
        Assert.Equal("Categories & Morphisms", updated.Modules[0].Topics[0].Title);
        var natTopic = updated.Modules[0].Topics.Single(t => t.Title == "Natural Transformations");
        var adjTopic = updated.Modules[1].Topics.Single(t => t.Title == "Adjunctions");
        Assert.Equal([funcTopic.Id], natTopic.PrerequisiteTopicIds);
        Assert.Equal([natTopic.Id], adjTopic.PrerequisiteTopicIds);

        // Atomic rejection when update introduces a cycle AND adds a new module in the same call
        var (cycleErr, cycleText) = await CallMcpToolAsync(client, writePat, "update_curriculum_structure", new
        {
            curriculumId = created.Id,
            addModules = new object[] { new { title = "Should Roll Back" } },
            updateTopics = new object[]
            {
                new
                {
                    topicId = catTopic.Id,
                    prerequisiteTopicIds = new[] { adjTopic.Id },
                },
            },
        });
        Assert.True(cycleErr);
        Assert.Contains("cycle", cycleText, StringComparison.OrdinalIgnoreCase);

        var afterFailedUpdate = await client.GetFromJsonAsync<LearningCurriculumDetailDto>($"/api/learning/curriculums/{created.Id}");
        Assert.NotNull(afterFailedUpdate);
        Assert.Equal(2, afterFailedUpdate.ModuleCount);
        Assert.Empty(afterFailedUpdate.Modules[0].Topics.Single(t => t.Id == catTopic.Id).PrerequisiteTopicIds);

        // 4. Cross-user isolation on /mcp
        var memberPat = await CreatePatAsync(memberClient, "MemberLearning", "learning:read", "learning:write");
        var (memGetErr, _) = await CallMcpToolAsync(memberClient, memberPat, "get_curriculum", new { curriculumId = created.Id });
        Assert.True(memGetErr);
        var (memUpdErr, _) = await CallMcpToolAsync(memberClient, memberPat, "update_curriculum_structure", new
        {
            curriculumId = created.Id,
            title = "Hijack",
        });
        Assert.True(memUpdErr);
    }

    [Fact]
    public async Task Chat_CourseScopedAndReadOnly_EnforceToolIsolation()
    {
        Guid seededCurriculumId = Guid.Empty;
        Guid seededTopicId = Guid.Empty;

        using var handler = new FakeOpenAiHandler((_, body, round) =>
        {
            if (round == 0)
            {
                // In course-scoped mode, curriculum tools must NOT be advertised
                using var payloadDoc = JsonDocument.Parse(body);
                var toolNames = payloadDoc.RootElement
                    .GetProperty("tools")
                    .EnumerateArray()
                    .Select(t => t.GetProperty("function").GetProperty("name").GetString())
                    .ToHashSet(StringComparer.Ordinal);
                Assert.DoesNotContain("list_curriculums", toolNames);
                Assert.DoesNotContain("get_curriculum", toolNames);
                Assert.DoesNotContain("create_curriculum", toolNames);
                Assert.DoesNotContain("update_curriculum_structure", toolNames);
                Assert.DoesNotContain("get_review_recommendations", toolNames);

                // Even if model hallucinates calling create_curriculum and create_quiz with learningTopicId, both must fail
                return SseResponse(
                    """{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","type":"function","function":{"name":"create_curriculum","arguments":"{\"title\":\"Leak\"}"}}]}}]}""",
                    $"{{\"choices\":[{{\"delta\":{{\"tool_calls\":[{{\"index\":1,\"id\":\"q1\",\"type\":\"function\",\"function\":{{\"name\":\"create_quiz\",\"arguments\":\"{{\\\"title\\\":\\\"Cross\\\",\\\"learningTopicId\\\":\\\"{seededTopicId}\\\",\\\"questions\\\":[{{\\\"prompt\\\":\\\"Q?\\\",\\\"options\\\":[\\\"A\\\",\\\"B\\\"],\\\"correctIndex\\\":0,\\\"explanation\\\":\\\"A\\\"}}]}}\"}}}}]}}}}]}}");
            }

            if (round == 1)
            {
                return SseResponse("""{"choices":[{"delta":{"content":"Scoped properly."}}]}""");
            }

            // Round 2 (second chat request: AllowWriteTools = false in unscoped chat)
            using (var payloadDoc2 = JsonDocument.Parse(body))
            {
                var toolNames2 = payloadDoc2.RootElement
                    .GetProperty("tools")
                    .EnumerateArray()
                    .Select(t => t.GetProperty("function").GetProperty("name").GetString())
                    .ToHashSet(StringComparer.Ordinal);
                Assert.Contains("list_curriculums", toolNames2);
                Assert.Contains("get_curriculum", toolNames2);
                Assert.Contains("get_review_recommendations", toolNames2);
                Assert.DoesNotContain("create_curriculum", toolNames2);
                Assert.DoesNotContain("update_curriculum_structure", toolNames2);
            }

            return SseResponse("""{"choices":[{"delta":{"content":"Read-only response."}}]}""");
        });

        await using var baseFactory = new TestAppFactory();
        using var client = CreateChatClient(baseFactory, handler);
        await SetupOwnerAsync(client);
        await ConfigureAiAsync(client);

        var course = await (await client.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest("Operating Systems", "CS320")))
            .Content.ReadFromJsonAsync<UniversityCourseDto>();
        Assert.NotNull(course);

        var curr = await (await client.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest(
                "Piano Practice",
                Modules: [new CreateCurriculumModuleInput("Scales", Topics: [new CreateCurriculumTopicInput("Major Scales")])])))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(curr);
        seededCurriculumId = curr.Id;
        seededTopicId = curr.Modules[0].Topics[0].Id;

        var scopedRes = await client.PostAsJsonAsync(
            "/api/chat/stream",
            new ChatStreamRequest([new ChatMessageInput("user", "Try accessing piano curriculum")], CourseId: course.Id));
        Assert.Equal(HttpStatusCode.OK, scopedRes.StatusCode);
        var scopedSse = await scopedRes.Content.ReadAsStringAsync();
        Assert.Contains("Scoped properly.", scopedSse, StringComparison.Ordinal);
        Assert.DoesNotContain("\"type\":\"mutation\"", scopedSse, StringComparison.Ordinal);

        Assert.Contains("Tool is not available in course-scoped chat.", handler.RecordedBodies[1], StringComparison.Ordinal);
        Assert.Contains("Access denied", handler.RecordedBodies[1], StringComparison.Ordinal);

        var currsAfter = await client.GetFromJsonAsync<List<LearningCurriculumSummaryDto>>("/api/learning/curriculums");
        Assert.NotNull(currsAfter);
        Assert.Single(currsAfter);
        Assert.Equal(seededCurriculumId, currsAfter[0].Id);
        Assert.Empty((await client.GetFromJsonAsync<List<UniversityQuizSummaryDto>>($"/api/quizzes?topicId={seededTopicId}"))!);

        // Unscoped read-only chat keeps read curriculum tools and hides write curriculum tools
        var roRes = await client.PostAsJsonAsync(
            "/api/chat/stream",
            new ChatStreamRequest([new ChatMessageInput("user", "Check my curriculums")], AllowWriteTools: false));
        Assert.Equal(HttpStatusCode.OK, roRes.StatusCode);
        Assert.Contains("Read-only response.", await roRes.Content.ReadAsStringAsync(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task KnowledgeWriteService_GeneralizedQuizAndFlashcards_ValidateParentsScopesAndTargets()
    {
        using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        using var memberClient = factory.CreateClient();
        var owner = await SetupOwnerAsync(ownerClient);
        var member = await CreateInvitedMemberAsync(ownerClient, memberClient);

        var curr = await (await ownerClient.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest(
                "Linear Algebra",
                Modules: [new CreateCurriculumModuleInput("M1", Topics: [new CreateCurriculumTopicInput("Eigenvalues")])])))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(curr);
        var ownerTopicId = curr.Modules[0].Topics[0].Id;

        var memberCurr = await (await memberClient.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest(
                "Member Curr",
                Modules: [new CreateCurriculumModuleInput("M1", Topics: [new CreateCurriculumTopicInput("Foreign Topic")])])))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(memberCurr);
        var foreignTopicId = memberCurr.Modules[0].Topics[0].Id;

        var course = await (await ownerClient.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest("Algorithms", "CS201")))
            .Content.ReadFromJsonAsync<UniversityCourseDto>();
        Assert.NotNull(course);

        using var scope = factory.Services.CreateScope();
        var writeService = scope.ServiceProvider.GetRequiredService<KnowledgeWriteService>();

        var ownerUniOnlyPat = BuildPatPrincipal(owner.User.Id, "university:write");
        var ownerLearnWritePat = BuildPatPrincipal(owner.User.Id, "learning:write");
        var validQuestions = new[]
        {
            new QuizQuestionDto("What is $Av = \\lambda v$?", ["Eigenvector equation", "Dot product"], 0, "Definition.", Concepts: ["Eigenvalues"], TargetKind: "learning_topic", TargetId: ownerTopicId),
        };
        var validCards = new[] { new FlashcardItemDto("Eigenvalue", "Scalar $\\lambda$ satisfying $Av = \\lambda v$.") };

        // 1. Scope separation: university:write PAT cannot create quiz/flashcards for learningTopicId
        var forbiddenQuiz = await writeService.CreateQuizAsync(
            ownerUniOnlyPat, true, null, null, "Topic Quiz", null, validQuestions, CancellationToken.None, learningTopicId: ownerTopicId);
        Assert.Equal(403, forbiddenQuiz.StatusCode);

        var forbiddenDeck = await writeService.CreateFlashcardDeckAsync(
            ownerUniOnlyPat, true, null, null, "Topic Deck", null, validCards, CancellationToken.None, learningTopicId: ownerTopicId);
        Assert.Equal(403, forbiddenDeck.StatusCode);

        // 2. Mixed university + learning parent rejected
        var mixedRes = await writeService.CreateQuizAsync(
            ownerLearnWritePat, true, course.Id, null, "Mixed", null, validQuestions, CancellationToken.None, learningTopicId: ownerTopicId);
        Assert.Equal(400, mixedRes.StatusCode);

        // 3. Missing parent without learnSessionId rejected; standalone WITH learnSessionId succeeds
        var orphanRes = await writeService.CreateQuizAsync(
            ownerLearnWritePat, true, null, null, "Orphan", null, validQuestions, CancellationToken.None);
        Assert.Equal(400, orphanRes.StatusCode);

        var sessionId = Guid.NewGuid();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var threadId = Guid.NewGuid();
        var now = DateTimeOffset.UtcNow;
        db.ChatThreads.Add(new ChatThread
        {
            Id = threadId,
            UserId = owner.User.Id,
            Title = "Session Thread",
            CreatedAt = now,
            UpdatedAt = now,
        });
        db.LearnSessions.Add(new LearnSession
        {
            Id = sessionId,
            UserId = owner.User.Id,
            ChatThreadId = threadId,
            Title = "Session Thread",
            CreatedAt = now,
            UpdatedAt = now,
        });
        await db.SaveChangesAsync();

        var standaloneRes = await writeService.CreateQuizAsync(
            ownerLearnWritePat, true, null, null, "Session Quiz", null,
            [new QuizQuestionDto("Q1", ["A", "B"], 0, "Exp")],
            CancellationToken.None,
            learnSessionId: sessionId,
            purpose: "verification");
        Assert.True(standaloneRes.IsSuccess);
        Assert.Equal(sessionId, standaloneRes.Value!.LearnSessionId);
        Assert.Equal("verification", standaloneRes.Value.Purpose);

        var standaloneDeckRes = await writeService.CreateFlashcardDeckAsync(
            ownerLearnWritePat, true, null, null, "Session Deck", null, validCards, CancellationToken.None, learnSessionId: sessionId);
        Assert.True(standaloneDeckRes.IsSuccess);
        Assert.Equal(sessionId, standaloneDeckRes.Value!.LearnSessionId);

        // 4. Foreign topic & foreign per-question target rejected with 404
        var foreignTopicQuiz = await writeService.CreateQuizAsync(
            ownerLearnWritePat, true, null, null, "Foreign", null,
            [new QuizQuestionDto("Q1", ["A", "B"], 0, "Exp")],
            CancellationToken.None,
            learningTopicId: foreignTopicId);
        Assert.Equal(404, foreignTopicQuiz.StatusCode);

        var foreignTargetQuiz = await writeService.CreateQuizAsync(
            ownerLearnWritePat, true, null, null, "Foreign Q Target", null,
            [new QuizQuestionDto("Q1", ["A", "B"], 0, "Exp", TargetKind: "learning_topic", TargetId: foreignTopicId)],
            CancellationToken.None,
            learningTopicId: ownerTopicId);
        Assert.Equal(404, foreignTargetQuiz.StatusCode);

        // 5. Invalid purpose & invalid targetKind rejected with 400
        var badPurpose = await writeService.CreateQuizAsync(
            ownerLearnWritePat, true, null, null, "Bad Purpose", null, validQuestions, CancellationToken.None, learningTopicId: ownerTopicId, purpose: "pop_quiz");
        Assert.Equal(400, badPurpose.StatusCode);

        var badTargetKind = await writeService.CreateQuizAsync(
            ownerLearnWritePat, true, null, null, "Bad Kind", null,
            [new QuizQuestionDto("Q1", ["A", "B"], 0, "Exp", TargetKind: "note", TargetId: ownerTopicId)],
            CancellationToken.None,
            learningTopicId: ownerTopicId);
        Assert.Equal(400, badTargetKind.StatusCode);

        // 6. Valid learningTopicId quiz + flashcards succeed with learning:write
        var okQuiz = await writeService.CreateQuizAsync(
            ownerLearnWritePat, true, null, null, "Eigen Quiz", null, validQuestions, CancellationToken.None, learningTopicId: ownerTopicId);
        Assert.True(okQuiz.IsSuccess);
        Assert.Equal(curr.Id, okQuiz.Value!.LearningCurriculumId);
        Assert.Equal(ownerTopicId, okQuiz.Value.LearningTopicId);

        var okDeck = await writeService.CreateFlashcardDeckAsync(
            ownerLearnWritePat, true, null, null, "Eigen Deck", null, validCards, CancellationToken.None, learningTopicId: ownerTopicId);
        Assert.True(okDeck.IsSuccess);
        Assert.Equal(curr.Id, okDeck.Value!.LearningCurriculumId);
        Assert.Equal(ownerTopicId, okDeck.Value.LearningTopicId);
    }

    [Fact]
    public async Task Chat_UnscopedTools_SupportUpdateCurriculumReadToolsAndTopicFlashcards()
    {
        Guid curriculumId = Guid.Empty;
        Guid moduleId = Guid.Empty;
        Guid topicId = Guid.Empty;

        using var handler = new FakeOpenAiHandler((_, _, round) =>
        {
            if (round == 0)
            {
                var updArgs = JsonSerializer.Serialize(new
                {
                    curriculumId,
                    addTopics = new object[]
                    {
                        new { moduleId, title = "Integrals", prerequisiteTopicIds = new[] { topicId } },
                    },
                    updateTopics = new object[]
                    {
                        new { topicId, title = "Derivatives & Rates", description = "Limits and tangent slopes" },
                    },
                });
                var fcArgs = JsonSerializer.Serialize(new
                {
                    title = "Calculus Key Cards",
                    learningTopicId = topicId,
                    cards = new object[]
                    {
                        new { front = "Derivative", back = "Instantaneous rate of change.", category = "Concept" },
                    },
                });
                var callJson = JsonSerializer.Serialize(new
                {
                    choices = new[]
                    {
                        new
                        {
                            delta = new
                            {
                                tool_calls = new object[]
                                {
                                    new { index = 0, id = "u1", type = "function", function = new { name = "update_curriculum_structure", arguments = updArgs } },
                                    new { index = 1, id = "f1", type = "function", function = new { name = "create_flashcards", arguments = fcArgs } },
                                    new { index = 2, id = "l1", type = "function", function = new { name = "list_curriculums", arguments = "{}" } },
                                    new { index = 3, id = "g1", type = "function", function = new { name = "get_curriculum", arguments = JsonSerializer.Serialize(new { curriculumId }) } },
                                    new { index = 4, id = "r1", type = "function", function = new { name = "get_review_recommendations", arguments = "{\"limit\":5}" } },
                                },
                            },
                        },
                    },
                });
                return SseResponse(callJson);
            }

            return SseResponse("""{"choices":[{"delta":{"content":"Updated roadmap and created flashcards!"}}]}""");
        });

        await using var baseFactory = new TestAppFactory();
        using var client = CreateChatClient(baseFactory, handler);
        await SetupOwnerAsync(client);
        await ConfigureAiAsync(client);

        var curr = await (await client.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest(
                "Calculus",
                Modules: [new CreateCurriculumModuleInput("Differential", Topics: [new CreateCurriculumTopicInput("Derivatives")])])))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(curr);
        curriculumId = curr.Id;
        moduleId = curr.Modules[0].Id;
        topicId = curr.Modules[0].Topics[0].Id;

        var res = await client.PostAsJsonAsync(
            "/api/chat/stream",
            new ChatStreamRequest([new ChatMessageInput("user", "Expand my calculus curriculum and add flashcards")]));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        var sse = await res.Content.ReadAsStringAsync();
        Assert.Contains("Updating learning curriculum", sse, StringComparison.Ordinal);
        Assert.Contains("Checking learning curriculums", sse, StringComparison.Ordinal);
        Assert.Contains("Reading curriculum roadmap", sse, StringComparison.Ordinal);
        Assert.Contains("Checking review recommendations", sse, StringComparison.Ordinal);
        Assert.Contains("\"domain\":\"learning\"", sse, StringComparison.Ordinal);

        Assert.Equal(2, handler.RecordedBodies.Count);
        using var round1Doc = JsonDocument.Parse(handler.RecordedBodies[1]);
        var toolOutputs = round1Doc.RootElement
            .GetProperty("messages")
            .EnumerateArray()
            .Where(m => m.GetProperty("role").GetString() == "tool")
            .Select(m => m.GetProperty("content").GetString() ?? string.Empty)
            .ToList();
        Assert.Equal(5, toolOutputs.Count);
        var toolUpdCurr = JsonSerializer.Deserialize<LearningCurriculumDetailDto>(toolOutputs[0], JsonOptions);
        var toolDeck = JsonSerializer.Deserialize<UniversityFlashcardDeckDetailDto>(toolOutputs[1], JsonOptions);
        var toolListed = JsonSerializer.Deserialize<List<LearningCurriculumSummaryDto>>(toolOutputs[2], JsonOptions);
        var toolGotCurr = JsonSerializer.Deserialize<LearningCurriculumDetailDto>(toolOutputs[3], JsonOptions);
        Assert.NotNull(toolUpdCurr);
        Assert.NotNull(toolDeck);
        Assert.NotNull(toolListed);
        Assert.NotNull(toolGotCurr);
        Assert.Equal("Derivatives & Rates", toolUpdCurr.Modules[0].Topics[0].Title);
        Assert.Equal("Calculus Key Cards", toolDeck.Title);
        var listedItem = Assert.Single(toolListed);
        Assert.Equal("Calculus", listedItem.Title);
        Assert.Equal(2, listedItem.TopicCount);
        Assert.Equal("Derivatives & Rates", toolGotCurr.Modules[0].Topics[0].Title);
        Assert.Equal("Integrals", toolGotCurr.Modules[0].Topics[1].Title);
        Assert.Equal("[]", toolOutputs[4]);

        var updatedCurr = await client.GetFromJsonAsync<LearningCurriculumDetailDto>($"/api/learning/curriculums/{curriculumId}");
        Assert.NotNull(updatedCurr);
        Assert.Equal(2, updatedCurr.TopicCount);
        Assert.Equal("Derivatives & Rates", updatedCurr.Modules[0].Topics[0].Title);
        Assert.Equal("Integrals", updatedCurr.Modules[0].Topics[1].Title);
        Assert.Equal([topicId], updatedCurr.Modules[0].Topics[1].PrerequisiteTopicIds);
        Assert.Equal(1, updatedCurr.Modules[0].Topics[0].FlashcardCount);

        var decks = await client.GetFromJsonAsync<List<UniversityFlashcardDeckSummaryDto>>($"/api/flashcards?topicId={topicId}");
        Assert.NotNull(decks);
        var deck = Assert.Single(decks);
        Assert.Null(deck.CourseId);
        Assert.Equal(curriculumId, deck.LearningCurriculumId);
        Assert.Equal(topicId, deck.LearningTopicId);
    }

    [Fact]
    public async Task Recommendations_LearningReadOnlyPat_OmitsUniItems_OnHttpAndMcp_UntilUniversityReadGranted()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);

        var course = await (await client.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest(
                "Operating Systems",
                Code: "CS320",
                Activities: [new CreateActivityRequest("lecture", "Lectures")])))
            .Content.ReadFromJsonAsync<UniversityCourseDto>();
        Assert.NotNull(course);
        var lectureActivity = Assert.Single(course.Activities);
        var lectureItem = await (await client.PostAsJsonAsync(
            $"/api/university/activities/{lectureActivity.Id}/items",
            new CreateActivityItemRequest("Virtual Memory")))
            .Content.ReadFromJsonAsync<UniversityActivityItemDto>();
        Assert.NotNull(lectureItem);

        var curr = await (await client.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest(
                "Rust Systems",
                Modules: [new CreateCurriculumModuleInput("Foundations", Topics: [new CreateCurriculumTopicInput("Ownership")])])))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(curr);
        var topic = curr.Modules[0].Topics[0];

        using (var scope = factory.Services.CreateScope())
        {
            var writeSvc = scope.ServiceProvider.GetRequiredService<KnowledgeWriteService>();
            var masterySvc = scope.ServiceProvider.GetRequiredService<MasteryService>();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var humanPrincipal = new ClaimsPrincipal(new ClaimsIdentity(
                [new Claim("sub", owner.User.Id.ToString()), new Claim(AuthConstants.AuthTypeClaim, AuthConstants.JwtAuthType)],
                AuthConstants.JwtScheme));

            // Uni item scored 0% -> higher PriorityScore than learning topic scored 50%
            var uniQuizRes = await writeSvc.CreateQuizAsync(
                humanPrincipal,
                false,
                course.Id,
                lectureItem.Id,
                "VM Quiz",
                null,
                [
                    new QuizQuestionDto("Q1", ["A", "B"], 0, "Exp", Concepts: ["Page Tables"]),
                    new QuizQuestionDto("Q2", ["A", "B"], 0, "Exp", Concepts: ["TLB"]),
                ],
                CancellationToken.None);
            Assert.True(uniQuizRes.IsSuccess);
            var uniQuiz = await db.UniversityQuizzes.SingleAsync(q => q.Id == uniQuizRes.Value!.Id);
            Assert.True((await masterySvc.RecordQuizAttemptAsync(
                owner.User.Id,
                uniQuiz,
                new RecordQuizAttemptRequest(0, "study", Answers: [new QuizQuestionAnswerInput(0, 1), new QuizQuestionAnswerInput(1, 1)]),
                CancellationToken.None)).IsSuccess);

            var topicQuizRes = await writeSvc.CreateQuizAsync(
                humanPrincipal,
                false,
                null,
                null,
                "Ownership Quiz",
                null,
                [
                    new QuizQuestionDto("Q1", ["A", "B"], 0, "Exp"),
                    new QuizQuestionDto("Q2", ["A", "B"], 0, "Exp"),
                ],
                CancellationToken.None,
                learningTopicId: topic.Id);
            Assert.True(topicQuizRes.IsSuccess);
            var topicQuiz = await db.UniversityQuizzes.SingleAsync(q => q.Id == topicQuizRes.Value!.Id);
            Assert.True((await masterySvc.RecordQuizAttemptAsync(
                owner.User.Id,
                topicQuiz,
                new RecordQuizAttemptRequest(1, "study", Answers: [new QuizQuestionAnswerInput(0, 0), new QuizQuestionAnswerInput(1, 1)]),
                CancellationToken.None)).IsSuccess);
        }

        // Human JWT sees both, with uni_item ranked first due to 0% vs 50% mastery
        var humanRecs = await client.GetFromJsonAsync<List<ReviewRecommendationDto>>("/api/learning/recommendations");
        Assert.NotNull(humanRecs);
        Assert.Equal(2, humanRecs.Count);
        Assert.Equal(LearningConstants.MasteryTargetUniItem, humanRecs[0].TargetKind);
        Assert.Equal(lectureItem.Id, humanRecs[0].TargetId);
        Assert.Equal(LearningConstants.MasteryTargetLearningTopic, humanRecs[1].TargetKind);
        Assert.Equal(topic.Id, humanRecs[1].TargetId);

        // learning:read-only PAT omits uni_item on BOTH HTTP and MCP (even when limit=1 and uni_item ranks higher)
        var learnOnlyPat = await CreatePatAsync(client, "LearnOnlyRecs", "learning:read");
        using var learnOnlyClient = factory.CreateClient();
        learnOnlyClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", learnOnlyPat);

        var httpLearnOnly = await learnOnlyClient.GetFromJsonAsync<List<ReviewRecommendationDto>>("/api/learning/recommendations");
        Assert.NotNull(httpLearnOnly);
        var singleHttpLearnOnly = Assert.Single(httpLearnOnly);
        Assert.Equal(LearningConstants.MasteryTargetLearningTopic, singleHttpLearnOnly.TargetKind);
        Assert.Equal(topic.Id, singleHttpLearnOnly.TargetId);

        var httpLearnOnlyLimit1 = await learnOnlyClient.GetFromJsonAsync<List<ReviewRecommendationDto>>("/api/learning/recommendations?limit=1");
        Assert.NotNull(httpLearnOnlyLimit1);
        Assert.Equal(topic.Id, Assert.Single(httpLearnOnlyLimit1).TargetId);

        var (mcpLearnErr, mcpLearnJson) = await CallMcpToolAsync(client, learnOnlyPat, "get_review_recommendations", new { limit = 20 });
        Assert.False(mcpLearnErr, mcpLearnJson);
        var mcpLearnRecs = JsonSerializer.Deserialize<List<ReviewRecommendationDto>>(mcpLearnJson, JsonOptions);
        Assert.NotNull(mcpLearnRecs);
        var singleMcpLearn = Assert.Single(mcpLearnRecs);
        Assert.Equal(LearningConstants.MasteryTargetLearningTopic, singleMcpLearn.TargetKind);
        Assert.Equal(topic.Id, singleMcpLearn.TargetId);

        var (mcpLearnLimErr, mcpLearnLimJson) = await CallMcpToolAsync(client, learnOnlyPat, "get_review_recommendations", new { limit = 1 });
        Assert.False(mcpLearnLimErr, mcpLearnLimJson);
        var mcpLearnLimRecs = JsonSerializer.Deserialize<List<ReviewRecommendationDto>>(mcpLearnLimJson, JsonOptions);
        Assert.NotNull(mcpLearnLimRecs);
        Assert.Equal(topic.Id, Assert.Single(mcpLearnLimRecs).TargetId);

        // PAT with both learning:read + university:read receives uni_item entries on BOTH HTTP and MCP
        var learnAndUniPat = await CreatePatAsync(client, "LearnAndUniRecs", "learning:read", "university:read");
        using var learnAndUniClient = factory.CreateClient();
        learnAndUniClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", learnAndUniPat);

        var httpBoth = await learnAndUniClient.GetFromJsonAsync<List<ReviewRecommendationDto>>("/api/learning/recommendations");
        Assert.NotNull(httpBoth);
        Assert.Equal(2, httpBoth.Count);
        Assert.Contains(httpBoth, r => r.TargetKind == LearningConstants.MasteryTargetUniItem && r.TargetId == lectureItem.Id);
        Assert.Contains(httpBoth, r => r.TargetKind == LearningConstants.MasteryTargetLearningTopic && r.TargetId == topic.Id);

        var (mcpBothErr, mcpBothJson) = await CallMcpToolAsync(client, learnAndUniPat, "get_review_recommendations", new { limit = 20 });
        Assert.False(mcpBothErr, mcpBothJson);
        var mcpBothRecs = JsonSerializer.Deserialize<List<ReviewRecommendationDto>>(mcpBothJson, JsonOptions);
        Assert.NotNull(mcpBothRecs);
        Assert.Equal(2, mcpBothRecs.Count);
        Assert.Contains(mcpBothRecs, r => r.TargetKind == LearningConstants.MasteryTargetUniItem && r.TargetId == lectureItem.Id);
        Assert.Contains(mcpBothRecs, r => r.TargetKind == LearningConstants.MasteryTargetLearningTopic && r.TargetId == topic.Id);
    }

    [Fact]
    public async Task ListArtifacts_ChatAndMcp_SupportLearningCurriculumAndTopic_AndEnforceScopeAndPrivacy()
    {
        Guid curriculumId = Guid.Empty;
        Guid publicTopicId = Guid.Empty;

        using var handler = new FakeOpenAiHandler((_, _, round) =>
        {
            if (round == 0)
            {
                var callJson = JsonSerializer.Serialize(new
                {
                    choices = new[]
                    {
                        new
                        {
                            delta = new
                            {
                                tool_calls = new object[]
                                {
                                    new
                                    {
                                        index = 0,
                                        id = "la_curr",
                                        type = "function",
                                        function = new
                                        {
                                            name = "list_artifacts",
                                            arguments = JsonSerializer.Serialize(new { learningCurriculumId = curriculumId }),
                                        },
                                    },
                                    new
                                    {
                                        index = 1,
                                        id = "la_topic",
                                        type = "function",
                                        function = new
                                        {
                                            name = "list_artifacts",
                                            arguments = JsonSerializer.Serialize(new { learningTopicId = publicTopicId }),
                                        },
                                    },
                                },
                            },
                        },
                    },
                });
                return SseResponse(callJson);
            }

            if (round == 1)
            {
                return SseResponse("""{"choices":[{"delta":{"content":"Listed learning artifacts."}}]}""");
            }

            if (round == 2)
            {
                var callJson = JsonSerializer.Serialize(new
                {
                    choices = new[]
                    {
                        new
                        {
                            delta = new
                            {
                                tool_calls = new object[]
                                {
                                    new
                                    {
                                        index = 0,
                                        id = "la_scoped_curr",
                                        type = "function",
                                        function = new
                                        {
                                            name = "list_artifacts",
                                            arguments = JsonSerializer.Serialize(new { learningCurriculumId = curriculumId }),
                                        },
                                    },
                                    new
                                    {
                                        index = 1,
                                        id = "la_scoped_topic",
                                        type = "function",
                                        function = new
                                        {
                                            name = "list_artifacts",
                                            arguments = JsonSerializer.Serialize(new { learningTopicId = publicTopicId }),
                                        },
                                    },
                                },
                            },
                        },
                    },
                });
                return SseResponse(callJson);
            }

            return SseResponse("""{"choices":[{"delta":{"content":"Blocked out-of-scope artifacts."}}]}""");
        });

        await using var baseFactory = new TestAppFactory();
        using var client = CreateChatClient(baseFactory, handler);
        await SetupOwnerAsync(client);
        await ConfigureAiAsync(client);

        var course = await (await client.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest("Physics", "PHY101")))
            .Content.ReadFromJsonAsync<UniversityCourseDto>();
        Assert.NotNull(course);

        var curr = await (await client.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest(
                "Linear Algebra",
                Modules:
                [
                    new CreateCurriculumModuleInput(
                        "Foundations",
                        Topics:
                        [
                            new CreateCurriculumTopicInput("Eigenvalues"),
                            new CreateCurriculumTopicInput("Private Topic"),
                        ]),
                ])))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(curr);
        curriculumId = curr.Id;
        publicTopicId = curr.Modules[0].Topics[0].Id;
        var privateTopicId = curr.Modules[0].Topics[1].Id;

        // Private note on privateTopic hides its artifacts from agents
        var privateNoteRes = await client.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest("Private Reflection", null, "Secret", AllowAgentRead: false, LearningTopicId: privateTopicId));
        Assert.Equal(HttpStatusCode.Created, privateNoteRes.StatusCode);

        var currVisible = await UploadTextArtifactAsync(client, "curr-overview.txt", "Curriculum syllabus.", learningCurriculumId: curriculumId, allowAgentRead: true);
        var currHidden = await UploadTextArtifactAsync(client, "curr-secret.txt", "Hidden curriculum file.", learningCurriculumId: curriculumId, allowAgentRead: false);
        var topicVisible = await UploadTextArtifactAsync(client, "topic-public.txt", "Eigenvalues notes.", learningTopicId: publicTopicId, allowAgentRead: true);
        var topicHidden = await UploadTextArtifactAsync(client, "topic-secret.txt", "Hidden topic file.", learningTopicId: publicTopicId, allowAgentRead: false);
        var privateTopicArt = await UploadTextArtifactAsync(client, "topic-private-note.txt", "Under hidden note topic.", learningTopicId: privateTopicId, allowAgentRead: true);

        // 1. MCP scope & AllowAgentRead privacy checks
        var uniOnlyPat = await CreatePatAsync(client, "UniOnlyArtifacts", "university:read");
        var (uniCurrErr, uniCurrText) = await CallMcpToolAsync(client, uniOnlyPat, "list_artifacts", new { learningCurriculumId = curriculumId });
        Assert.True(uniCurrErr);
        Assert.Contains("learning:read", uniCurrText, StringComparison.Ordinal);

        var (uniTopicErr, uniTopicText) = await CallMcpToolAsync(client, uniOnlyPat, "list_artifacts", new { learningTopicId = publicTopicId });
        Assert.True(uniTopicErr);
        Assert.Contains("learning:read", uniTopicText, StringComparison.Ordinal);

        var learnPat = await CreatePatAsync(client, "LearnArtifacts", "learning:read");
        var (mcpCurrErr, mcpCurrJson) = await CallMcpToolAsync(client, learnPat, "list_artifacts", new { learningCurriculumId = curriculumId });
        Assert.False(mcpCurrErr, mcpCurrJson);
        var mcpCurrList = JsonSerializer.Deserialize<List<AttachmentDto>>(mcpCurrJson, JsonOptions);
        Assert.NotNull(mcpCurrList);
        Assert.Equal(currVisible.Id, Assert.Single(mcpCurrList).Id);
        Assert.DoesNotContain(mcpCurrList, a => a.Id == currHidden.Id || a.Id == topicVisible.Id);

        var (mcpTopicErr, mcpTopicJson) = await CallMcpToolAsync(client, learnPat, "list_artifacts", new { learningTopicId = publicTopicId });
        Assert.False(mcpTopicErr, mcpTopicJson);
        var mcpTopicList = JsonSerializer.Deserialize<List<AttachmentDto>>(mcpTopicJson, JsonOptions);
        Assert.NotNull(mcpTopicList);
        Assert.Equal(topicVisible.Id, Assert.Single(mcpTopicList).Id);
        Assert.DoesNotContain(mcpTopicList, a => a.Id == topicHidden.Id);

        var (mcpPrivErr, mcpPrivJson) = await CallMcpToolAsync(client, learnPat, "list_artifacts", new { learningTopicId = privateTopicId });
        Assert.False(mcpPrivErr, mcpPrivJson);
        var mcpPrivList = JsonSerializer.Deserialize<List<AttachmentDto>>(mcpPrivJson, JsonOptions);
        Assert.NotNull(mcpPrivList);
        Assert.Empty(mcpPrivList);
        Assert.DoesNotContain(mcpPrivList, a => a.Id == privateTopicArt.Id);

        // 2. Unscoped AI chat advertises & executes learningCurriculumId and learningTopicId
        var unscopedRes = await client.PostAsJsonAsync(
            "/api/chat/stream",
            new ChatStreamRequest([new ChatMessageInput("user", "List my curriculum and topic artifacts")]));
        Assert.Equal(HttpStatusCode.OK, unscopedRes.StatusCode);
        Assert.Contains("Listed learning artifacts.", await unscopedRes.Content.ReadAsStringAsync(), StringComparison.Ordinal);

        using (var unscopedReqDoc = JsonDocument.Parse(handler.RecordedBodies[0]))
        {
            var listArtifactsProps = unscopedReqDoc.RootElement
                .GetProperty("tools")
                .EnumerateArray()
                .Single(t => t.GetProperty("function").GetProperty("name").GetString() == "list_artifacts")
                .GetProperty("function")
                .GetProperty("parameters")
                .GetProperty("properties");
            Assert.True(listArtifactsProps.TryGetProperty("learningCurriculumId", out _));
            Assert.True(listArtifactsProps.TryGetProperty("learningTopicId", out _));
        }

        using (var unscopedToolDoc = JsonDocument.Parse(handler.RecordedBodies[1]))
        {
            var toolOutputs = unscopedToolDoc.RootElement
                .GetProperty("messages")
                .EnumerateArray()
                .Where(m => m.GetProperty("role").GetString() == "tool")
                .Select(m => m.GetProperty("content").GetString() ?? string.Empty)
                .ToList();
            Assert.Equal(2, toolOutputs.Count);
            var chatCurrArtifacts = JsonSerializer.Deserialize<List<AttachmentDto>>(toolOutputs[0], JsonOptions);
            Assert.NotNull(chatCurrArtifacts);
            Assert.Contains(chatCurrArtifacts, a => a.Id == currVisible.Id);
            Assert.DoesNotContain(chatCurrArtifacts, a => a.Id == topicVisible.Id);

            var chatTopicArtifacts = JsonSerializer.Deserialize<List<AttachmentDto>>(toolOutputs[1], JsonOptions);
            Assert.NotNull(chatTopicArtifacts);
            Assert.Contains(chatTopicArtifacts, a => a.Id == topicVisible.Id);
        }

        // 3. Course-scoped AI chat hides learningCurriculumId/learningTopicId from schema & rejects them at execution
        var scopedRes = await client.PostAsJsonAsync(
            "/api/chat/stream",
            new ChatStreamRequest([new ChatMessageInput("user", "List learning artifacts from course chat")], CourseId: course.Id));
        Assert.Equal(HttpStatusCode.OK, scopedRes.StatusCode);
        Assert.Contains("Blocked out-of-scope artifacts.", await scopedRes.Content.ReadAsStringAsync(), StringComparison.Ordinal);

        using (var scopedReqDoc = JsonDocument.Parse(handler.RecordedBodies[2]))
        {
            var listArtifactsProps = scopedReqDoc.RootElement
                .GetProperty("tools")
                .EnumerateArray()
                .Single(t => t.GetProperty("function").GetProperty("name").GetString() == "list_artifacts")
                .GetProperty("function")
                .GetProperty("parameters")
                .GetProperty("properties");
            Assert.False(listArtifactsProps.TryGetProperty("learningCurriculumId", out _));
            Assert.False(listArtifactsProps.TryGetProperty("learningTopicId", out _));
        }

        using (var scopedToolDoc = JsonDocument.Parse(handler.RecordedBodies[3]))
        {
            var toolOutputs = scopedToolDoc.RootElement
                .GetProperty("messages")
                .EnumerateArray()
                .Where(m => m.GetProperty("role").GetString() == "tool")
                .Select(m => m.GetProperty("content").GetString() ?? string.Empty)
                .ToList();
            Assert.Equal(2, toolOutputs.Count);
            Assert.All(toolOutputs, o => Assert.Contains("Access denied", o, StringComparison.Ordinal));
        }
    }
}

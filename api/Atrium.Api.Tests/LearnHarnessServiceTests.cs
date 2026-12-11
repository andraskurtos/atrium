using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Chat;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Learning;
using Atrium.Api.Notes;
using Atrium.Api.University;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class LearnHarnessServiceTests
{
    private const string OwnerPassword = "Atrium-Owner-Pass-2026!";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private static readonly string[] QueueStackOptions = ["Queue", "Stack"];
    private static readonly string[] BfsConcepts = ["BFS"];
    private static readonly string[] DfsConcepts = ["DFS"];
    private static readonly string[] BfsComplexityOptions = ["O(V+E)", "O(V^2)"];
    private static readonly string[] BfsComplexityConcepts = ["BFS Complexity"];
    private static readonly string[] DummyQuizOptions = ["A", "B"];
    private static readonly int[] ZeroPrereqs = [0];
    private static readonly int[] OnePrereqs = [1];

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

    private static HttpClient CreateAiClient(TestAppFactory baseFactory, FakeOpenAiHandler handler)
    {
        var configured = baseFactory.WithWebHostBuilder(builder =>
        {
            builder.ConfigureServices(services =>
            {
                services.AddHttpClient(OpenAiChatService.HttpClientName)
                    .ConfigurePrimaryHttpMessageHandler(() => handler);
            });
        });
        return configured.CreateClient();
    }

    private static HttpResponseMessage SseToolCall(string callId, string toolName, object args)
    {
        var argsJson = JsonSerializer.Serialize(args, JsonOptions);
        var chunkObj = new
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
                                id = callId,
                                function = new
                                {
                                    name = toolName,
                                    arguments = argsJson,
                                },
                            },
                        },
                    },
                },
            },
        };
        return SseRaw(JsonSerializer.Serialize(chunkObj, JsonOptions));
    }

    private static HttpResponseMessage SseText(string text)
    {
        var chunkObj = new
        {
            choices = new[]
            {
                new
                {
                    delta = new
                    {
                        content = text,
                    },
                },
            },
        };
        return SseRaw(JsonSerializer.Serialize(chunkObj, JsonOptions));
    }

    private static HttpResponseMessage SseRaw(params string[] dataLines)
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

    private static async Task<AuthSessionResponse> SetupOwnerAndAiAsync(HttpClient client)
    {
        var res = await client.PostAsJsonAsync(
            "/api/auth/setup",
            new SetupRequest("andras", "andras@atrium.local", "András", OwnerPassword));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var session = await res.Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);

        var prefRes = await client.PutAsJsonAsync(
            "/api/account/preferences",
            new UpdatePreferencesRequest(
                "system",
                "monday",
                "24h",
                true,
                true,
                true,
                "https://fake-llm.local/v1",
                "gpt-4o-mini",
                "sk-test-123",
                false));
        Assert.Equal(HttpStatusCode.OK, prefRes.StatusCode);
        return session;
    }

    private static async Task<(UniversityCourseDto Course, UniversityActivityItemDto Lecture)> CreateCourseWithLectureAsync(
        HttpClient client,
        string name,
        string code,
        string lectureTitle)
    {
        var course = await (await client.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest(name, code))).Content.ReadFromJsonAsync<UniversityCourseDto>();
        Assert.NotNull(course);

        var act = await (await client.PostAsJsonAsync(
            $"/api/university/courses/{course.Id}/activities",
            new CreateActivityRequest("lecture", "Lectures"))).Content.ReadFromJsonAsync<UniversityCourseActivityDto>();
        Assert.NotNull(act);

        var item = await (await client.PostAsJsonAsync(
            $"/api/university/activities/{act.Id}/items",
            new CreateActivityItemRequest(lectureTitle, Theme: lectureTitle))).Content.ReadFromJsonAsync<UniversityActivityItemDto>();
        Assert.NotNull(item);

        return (course, item);
    }

    private static List<JsonElement> ParseSseEvents(string sseText)
    {
        var events = new List<JsonElement>();
        foreach (var rawLine in sseText.Split('\n'))
        {
            var line = rawLine.Trim();
            if (!line.StartsWith("data:", StringComparison.Ordinal)) continue;
            var payload = line["data:".Length..].Trim();
            if (payload.Length == 0 || payload == "[DONE]") continue;
            using var doc = JsonDocument.Parse(payload);
            events.Add(doc.RootElement.Clone());
        }

        return events;
    }

    private static string ExtractLastToolOutput(string requestBody)
    {
        using var doc = JsonDocument.Parse(requestBody);
        var messages = doc.RootElement.GetProperty("messages");
        string? lastTool = null;
        foreach (var msg in messages.EnumerateArray())
        {
            if (msg.TryGetProperty("role", out var roleEl) && roleEl.GetString() == "tool")
            {
                lastTool = msg.GetProperty("content").GetString();
            }
        }

        return lastTool ?? string.Empty;
    }

    [Fact]
    public async Task RecallMcqFlow_Intake_DiagnosticQuiz_Callback_Plan_Teach_Verify_SaveNote_Complete()
    {
        Guid lectureId = Guid.Empty;
        Guid diagnosticQuizId = Guid.Empty;
        Guid verificationQuizId = Guid.Empty;

        using var handler = new FakeOpenAiHandler((_, _, round) => round switch
        {
            // Turn 1: Intake -> set_learn_profile(recall, mcq, 85) -> diagnostic -> create_learn_quiz(diagnostic) -> text pause
            0 => SseToolCall("c1", "set_learn_profile", new { goalKind = "recall", examFormat = "mcq", targetMasteryPercent = 85 }),
            1 => SseToolCall("c2", "create_learn_quiz", new
            {
                title = "Diagnostic: Graph Traversal",
                description = "Baseline check",
                questions = new[]
                {
                    new
                    {
                        prompt = "Which structure does BFS use?",
                        options = QueueStackOptions,
                        correctIndex = 0,
                        explanation = "BFS explores level by level using a FIFO queue.",
                        concepts = BfsConcepts,
                        targetKind = "uni_item",
                        targetId = lectureId.ToString(),
                    },
                    new
                    {
                        prompt = "Which structure does DFS use?",
                        options = QueueStackOptions,
                        correctIndex = 1,
                        explanation = "DFS explores depth-first using a stack or recursion.",
                        concepts = DfsConcepts,
                        targetKind = "uni_item",
                        targetId = lectureId.ToString(),
                    },
                },
            }),
            2 => SseText("Take the diagnostic quiz above so we can target your gaps!"),

            // Turn 2 (via /quiz-result): record_diagnostic_summary -> save_study_plan (2 pages) -> text
            3 => SseToolCall("c3", "record_diagnostic_summary", new { summary = "Solid on BFS; missed DFS stack behavior." }),
            4 => SseToolCall("c4", "save_study_plan", new
            {
                pages = new object[]
                {
                    new { title = "BFS Foundations", objective = "Understand FIFO level-order traversal.", prerequisitePageIndices = Array.Empty<int>() },
                    new { title = "DFS & Recursion", objective = "Master call-stack traversal and backtracking.", prerequisitePageIndices = ZeroPrereqs },
                },
            }),
            5 => SseText("I've built a 2-page study plan. Ready for Page 1?"),

            // Turn 3: publish_textbook_page(0) -> text
            6 => SseToolCall("c5", "publish_textbook_page", new
            {
                pageIndex = 0,
                markdownContent = "# BFS Foundations\n\nBFS uses a FIFO queue $\\mathcal{O}(V+E)$.",
                checkInPrompt = "Why is BFS guaranteed to find shortest unweighted paths?",
            }),
            7 => SseText("Here is Page 1 on BFS Foundations!"),

            // Turn 4: complete_teaching_phase -> create_learn_quiz(verification) -> text
            8 => SseToolCall("c6", "complete_teaching_phase", new { }),
            9 => SseToolCall("c7", "create_learn_quiz", new
            {
                title = "Verification: Graph Traversal",
                questions = new[]
                {
                    new
                    {
                        prompt = "Time complexity of BFS on adjacency lists?",
                        options = BfsComplexityOptions,
                        correctIndex = 0,
                        explanation = "Each vertex and edge is visited once.",
                        concepts = BfsComplexityConcepts,
                        targetKind = "uni_item",
                        targetId = lectureId.ToString(),
                    },
                },
            }),
            10 => SseText("Let's verify your mastery with this final check!"),

            // Turn 5 (via verification /quiz-result): save_reference_note -> complete_learn_session -> text
            11 => SseToolCall("c8", "save_reference_note", new
            {
                title = "Graph Traversal Reference",
                content = "# Graph Traversal\n\n- BFS: Queue, $O(V+E)$\n- DFS: Stack, backtracking",
                universityActivityItemId = lectureId.ToString(),
            }),
            12 => SseToolCall("c9", "complete_learn_session", new { summary = "Achieved 100% target mastery!" }),
            _ => SseText("Session complete and reference note saved!"),
        });

        using var factory = new TestAppFactory();
        using var client = CreateAiClient(factory, handler);
        await SetupOwnerAndAiAsync(client);

        var (course, lecture) = await CreateCourseWithLectureAsync(client, "Algorithms", "CS201", "Graph Traversal");
        lectureId = lecture.Id;

        var createRes = await client.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(new LearnScopeDto([], [lecture.Id], [], [], AllowWebSearch: false)));
        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
        var session = await createRes.Content.ReadFromJsonAsync<LearnSessionDetailDto>();
        Assert.NotNull(session);

        // Turn 1: intake -> diagnostic quiz
        var t1Res = await client.PostAsJsonAsync(
            $"/api/learn/sessions/{session.Id}/stream",
            new StreamLearnTurnRequest("Help me prepare for an MCQ exam with 85% mastery."));
        Assert.Equal(HttpStatusCode.OK, t1Res.StatusCode);
        var t1Events = ParseSseEvents(await t1Res.Content.ReadAsStringAsync());

        var quizReady1 = t1Events.First(e => e.GetProperty("type").GetString() == "learn_quiz_ready");
        Assert.Equal("diagnostic", quizReady1.GetProperty("purpose").GetString());
        diagnosticQuizId = Guid.Parse(quizReady1.GetProperty("quizId").GetString()!);

        var state1 = await client.GetFromJsonAsync<LearnSessionDetailDto>($"/api/learn/sessions/{session.Id}");
        Assert.NotNull(state1);
        Assert.Equal(LearnConstants.StageDiagnostic, state1.Stage);
        Assert.Equal(LearnConstants.GoalRecall, state1.GoalKind);
        Assert.Equal(LearnConstants.ExamFormatMcq, state1.ExamFormat);
        Assert.Equal(85, state1.TargetMasteryPercent);
        Assert.Equal(diagnosticQuizId, state1.DiagnosticQuizId);

        // Submit diagnostic quiz attempt (1/2 correct) -> trigger /quiz-result
        var attempt1Res = await client.PostAsJsonAsync(
            $"/api/quizzes/{diagnosticQuizId}/attempt",
            new RecordQuizAttemptRequest(1, "exam", 25, [new QuizQuestionAnswerInput(0, 0), new QuizQuestionAnswerInput(1, 0)], session.Id));
        Assert.Equal(HttpStatusCode.OK, attempt1Res.StatusCode);
        var attempt1 = await attempt1Res.Content.ReadFromJsonAsync<QuizAttemptDetailDto>();
        Assert.NotNull(attempt1);

        var t2Res = await client.PostAsJsonAsync(
            $"/api/learn/sessions/{session.Id}/quiz-result",
            new LearnQuizResultStreamRequest(diagnosticQuizId, attempt1.Id));
        Assert.Equal(HttpStatusCode.OK, t2Res.StatusCode);
        _ = await t2Res.Content.ReadAsStringAsync();

        var state2 = await client.GetFromJsonAsync<LearnSessionDetailDto>($"/api/learn/sessions/{session.Id}");
        Assert.NotNull(state2);
        Assert.Equal(LearnConstants.StageTeaching, state2.Stage);
        Assert.Equal("Solid on BFS; missed DFS stack behavior.", state2.DiagnosticSummary);
        Assert.Equal(2, state2.Pages.Count);
        Assert.Equal("BFS Foundations", state2.Pages[0].Title);

        // Turn 3: publish Page 0
        var t3Res = await client.PostAsJsonAsync(
            $"/api/learn/sessions/{session.Id}/stream",
            new StreamLearnTurnRequest("Start Page 1", PageIndex: 0));
        Assert.Equal(HttpStatusCode.OK, t3Res.StatusCode);
        var t3Events = ParseSseEvents(await t3Res.Content.ReadAsStringAsync());
        Assert.Contains(t3Events, e => e.GetProperty("type").GetString() == "learn_state");

        var state3 = await client.GetFromJsonAsync<LearnSessionDetailDto>($"/api/learn/sessions/{session.Id}");
        Assert.NotNull(state3);
        Assert.Contains("BFS uses a FIFO queue", state3.Pages[0].MarkdownContent);
        Assert.Equal("Why is BFS guaranteed to find shortest unweighted paths?", state3.Pages[0].CheckInPrompt);

        // Turn 4: complete teaching -> verification quiz
        var t4Res = await client.PostAsJsonAsync(
            $"/api/learn/sessions/{session.Id}/stream",
            new StreamLearnTurnRequest("Ready for verification!", PageIndex: 0));
        Assert.Equal(HttpStatusCode.OK, t4Res.StatusCode);
        var t4Events = ParseSseEvents(await t4Res.Content.ReadAsStringAsync());
        var quizReady2 = t4Events.First(e => e.GetProperty("type").GetString() == "learn_quiz_ready");
        Assert.Equal("verification", quizReady2.GetProperty("purpose").GetString());
        verificationQuizId = Guid.Parse(quizReady2.GetProperty("quizId").GetString()!);

        // Submit verification quiz attempt (1/1) -> trigger /quiz-result -> save note + complete
        var attempt2Res = await client.PostAsJsonAsync(
            $"/api/quizzes/{verificationQuizId}/attempt",
            new RecordQuizAttemptRequest(1, "exam", 15, [new QuizQuestionAnswerInput(0, 0)], session.Id));
        Assert.Equal(HttpStatusCode.OK, attempt2Res.StatusCode);
        var attempt2 = await attempt2Res.Content.ReadFromJsonAsync<QuizAttemptDetailDto>();
        Assert.NotNull(attempt2);

        var t5Res = await client.PostAsJsonAsync(
            $"/api/learn/sessions/{session.Id}/quiz-result",
            new LearnQuizResultStreamRequest(verificationQuizId, attempt2.Id));
        Assert.Equal(HttpStatusCode.OK, t5Res.StatusCode);
        _ = await t5Res.Content.ReadAsStringAsync();

        var finalState = await client.GetFromJsonAsync<LearnSessionDetailDto>($"/api/learn/sessions/{session.Id}");
        Assert.NotNull(finalState);
        Assert.Equal(LearnConstants.StageCompleted, finalState.Stage);
        Assert.NotNull(finalState.SavedReferenceNoteId);
        Assert.Equal(verificationQuizId, finalState.VerificationQuizId);

        var savedNote = await client.GetFromJsonAsync<NoteDetailDto>($"/api/notes/{finalState.SavedReferenceNoteId}");
        Assert.NotNull(savedNote);
        Assert.Equal("Graph Traversal Reference", savedNote.Title);
        Assert.Equal(lecture.Id, savedNote.UniversityActivityItemId);
        Assert.Equal(course.Id, savedNote.UniversityCourseId);
    }

    [Fact]
    public async Task DeepenFlow_SkipsDiagnostic_AndRejectsOutOfStageTools()
    {
        using var handler = new FakeOpenAiHandler((_, _, round) => round switch
        {
            // Turn 1: try calling create_learn_quiz in intake (must fail!), then call set_learn_profile("deepen", "mcq", 90)
            0 => SseToolCall("bad1", "create_learn_quiz", new { title = "Too Early", questions = new[] { new { prompt = "Q", options = DummyQuizOptions, correctIndex = 0, explanation = "E" } } }),
            1 => SseToolCall("ok1", "set_learn_profile", new { goalKind = "deepen", examFormat = "mcq", targetMasteryPercent = 90 }),
            // Now in planning: try calling create_learn_quiz in planning (must fail!)
            2 => SseToolCall("bad2", "create_learn_quiz", new { title = "Still Planning", questions = new[] { new { prompt = "Q", options = DummyQuizOptions, correctIndex = 0, explanation = "E" } } }),
            _ => SseText("Skipped diagnostic! Ready to design your plan."),
        });

        using var factory = new TestAppFactory();
        using var client = CreateAiClient(factory, handler);
        await SetupOwnerAndAiAsync(client);

        var createRes = await client.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(new LearnScopeDto([], [], [], [], "Rust Lifetimes")));
        var session = await createRes.Content.ReadFromJsonAsync<LearnSessionDetailDto>();
        Assert.NotNull(session);

        var res = await client.PostAsJsonAsync(
            $"/api/learn/sessions/{session.Id}/stream",
            new StreamLearnTurnRequest("I just want to deeply understand Rust lifetimes, no exams."));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        _ = await res.Content.ReadAsStringAsync();

        var after = await client.GetFromJsonAsync<LearnSessionDetailDto>($"/api/learn/sessions/{session.Id}");
        Assert.NotNull(after);
        Assert.Equal(LearnConstants.StagePlanning, after.Stage);
        Assert.Equal(LearnConstants.GoalDeepen, after.GoalKind);
        Assert.Null(after.ExamFormat);
        Assert.Null(after.TargetMasteryPercent);

        // Verify both out-of-stage create_learn_quiz tool calls returned clean errors
        Assert.Contains("error", ExtractLastToolOutput(handler.RecordedBodies[1]), StringComparison.OrdinalIgnoreCase);
        Assert.Contains("error", ExtractLastToolOutput(handler.RecordedBodies[3]), StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task MultiSourceScopeFilter_BlocksUnselectedCoursesLecturesAndPrivateNotes()
    {
        Guid inScopeNote1Id = Guid.Empty;
        Guid outOfScopeLec2NoteId = Guid.Empty;
        Guid outOfScopeCourseCNoteId = Guid.Empty;
        Guid inScopeTopicPrivateNoteId = Guid.Empty;
        Guid outOfScopeLec2Id = Guid.Empty;
        Guid outOfScopeCourseCId = Guid.Empty;
        Guid outOfScopeLec2ArtifactId = Guid.Empty;
        Guid inScopeLec1ArtifactId = Guid.Empty;

        using var handler = new FakeOpenAiHandler((_, _, round) => round switch
        {
            0 => SseToolCall("r1", "read_note", new { noteId = outOfScopeLec2NoteId.ToString() }),
            1 => SseToolCall("r2", "read_note", new { noteId = outOfScopeCourseCNoteId.ToString() }),
            2 => SseToolCall("r3", "read_note", new { noteId = inScopeTopicPrivateNoteId.ToString() }),
            3 => SseToolCall("r4", "read_note", new { noteId = inScopeNote1Id.ToString() }),
            4 => SseToolCall("r5", "search_knowledge", new { query = "ScopeToken", scope = "all" }),
            5 => SseToolCall("r6", "list_artifacts", new { universityActivityItemId = outOfScopeLec2Id.ToString() }),
            6 => SseToolCall("r7", "list_artifacts", new { universityCourseId = outOfScopeCourseCId.ToString() }),
            7 => SseToolCall("r8", "read_artifact_text", new { attachmentId = outOfScopeLec2ArtifactId.ToString() }),
            8 => SseToolCall("r9", "read_artifact_text", new { attachmentId = inScopeLec1ArtifactId.ToString() }),
            _ => SseText("Checked scoped materials."),
        });

        using var factory = new TestAppFactory();
        using var client = CreateAiClient(factory, handler);
        var owner = await SetupOwnerAndAiAsync(client);

        var (courseA, lecture1) = await CreateCourseWithLectureAsync(client, "Course A", "CSA", "Lecture 1");
        var actAId = lecture1.ActivityId;
        var lecture2 = await (await client.PostAsJsonAsync(
            $"/api/university/activities/{actAId}/items",
            new CreateActivityItemRequest("Lecture 2", Theme: "Forbidden Lec2"))).Content.ReadFromJsonAsync<UniversityActivityItemDto>();
        Assert.NotNull(lecture2);
        outOfScopeLec2Id = lecture2.Id;

        var (courseC, lectureC) = await CreateCourseWithLectureAsync(client, "Course C", "CSC", "Forbidden CourseC");
        outOfScopeCourseCId = courseC.Id;

        var currB = await (await client.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest(
                "Curriculum B",
                Modules: [new CreateCurriculumModuleInput("Mod B", Topics: [new CreateCurriculumTopicInput("Topic 1")])])))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(currB);
        var topic1Id = currB.Modules[0].Topics[0].Id;

        // Create notes: in-scope Lecture 1, in-scope Topic 1 (public + private), out-of-scope Lecture 2, out-of-scope Course C
        var n1 = await (await client.PostAsJsonAsync("/api/notes", new CreateNoteRequest("Lec1 Note", null, "ScopeToken Allowed Lecture1", UniversityCourseId: courseA.Id, UniversityActivityItemId: lecture1.Id, AllowAgentRead: true))).Content.ReadFromJsonAsync<NoteDetailDto>();
        var nTopicPub = await (await client.PostAsJsonAsync("/api/notes", new CreateNoteRequest("Topic1 Public", null, "ScopeToken Allowed Topic1", LearningTopicId: topic1Id, AllowAgentRead: true))).Content.ReadFromJsonAsync<NoteDetailDto>();
        var nTopicPriv = await (await client.PostAsJsonAsync("/api/notes", new CreateNoteRequest("Topic1 Private", null, "ScopeToken Secret Private", LearningTopicId: topic1Id, AllowAgentRead: false))).Content.ReadFromJsonAsync<NoteDetailDto>();
        var nLec2 = await (await client.PostAsJsonAsync("/api/notes", new CreateNoteRequest("Lec2 Note", null, "ScopeToken Forbidden Lecture2", UniversityCourseId: courseA.Id, UniversityActivityItemId: lecture2.Id, AllowAgentRead: true))).Content.ReadFromJsonAsync<NoteDetailDto>();
        var nCourseC = await (await client.PostAsJsonAsync("/api/notes", new CreateNoteRequest("CourseC Note", null, "ScopeToken Forbidden CourseC", UniversityCourseId: courseC.Id, UniversityActivityItemId: lectureC.Id, AllowAgentRead: true))).Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(n1);
        Assert.NotNull(nTopicPub);
        Assert.NotNull(nTopicPriv);
        Assert.NotNull(nLec2);
        Assert.NotNull(nCourseC);

        inScopeNote1Id = n1.Id;
        inScopeTopicPrivateNoteId = nTopicPriv.Id;
        outOfScopeLec2NoteId = nLec2.Id;
        outOfScopeCourseCNoteId = nCourseC.Id;

        // Upload artifacts for Lecture 1 (in-scope) and Lecture 2 (out-of-scope)
        async Task<Guid> UploadArtifact(Guid itemId, string name, string body)
        {
            using var form = new MultipartFormDataContent();
            var content = new ByteArrayContent(Encoding.UTF8.GetBytes(body));
            content.Headers.ContentType = new MediaTypeHeaderValue("text/plain");
            form.Add(content, "file", name);
            form.Add(new StringContent("artifact"), "kind");
            form.Add(new StringContent(itemId.ToString()), "universityActivityItemId");
            var up = await client.PostAsync("/api/attachments", form);
            Assert.Equal(HttpStatusCode.Created, up.StatusCode);
            var dto = await up.Content.ReadFromJsonAsync<AttachmentSummaryDtoFallback>();
            return dto!.Id;
        }

        inScopeLec1ArtifactId = await UploadArtifact(lecture1.Id, "lec1.txt", "ScopeToken InScopePdfText");
        outOfScopeLec2ArtifactId = await UploadArtifact(lecture2.Id, "lec2.txt", "ScopeToken ForbiddenPdfText");

        // Create session strictly scoped to Lecture 1 + Topic 1, advance to planning so read tools are active
        var session = await (await client.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(new LearnScopeDto([], [lecture1.Id], [], [topic1Id], AllowWebSearch: false))))
            .Content.ReadFromJsonAsync<LearnSessionDetailDto>();
        Assert.NotNull(session);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var s = await db.LearnSessions.FirstAsync(x => x.Id == session.Id);
            s.Stage = LearnConstants.StagePlanning;
            await db.SaveChangesAsync();
        }

        var streamRes = await client.PostAsJsonAsync(
            $"/api/learn/sessions/{session.Id}/stream",
            new StreamLearnTurnRequest("Check all sources."));
        Assert.Equal(HttpStatusCode.OK, streamRes.StatusCode);
        _ = await streamRes.Content.ReadAsStringAsync();

        // Check every recorded tool output:
        // body[1] = output of read_note(Lec2) -> Access denied
        Assert.Contains("Access denied", ExtractLastToolOutput(handler.RecordedBodies[1]), StringComparison.OrdinalIgnoreCase);
        // body[2] = output of read_note(CourseC) -> Access denied
        Assert.Contains("Access denied", ExtractLastToolOutput(handler.RecordedBodies[2]), StringComparison.OrdinalIgnoreCase);
        // body[3] = output of read_note(Topic1 Private) -> Access denied
        Assert.Contains("Access denied", ExtractLastToolOutput(handler.RecordedBodies[3]), StringComparison.OrdinalIgnoreCase);
        // body[4] = output of read_note(Lec1) -> allowed content
        Assert.Contains("Allowed Lecture1", ExtractLastToolOutput(handler.RecordedBodies[4]), StringComparison.Ordinal);
        // body[5] = output of search_knowledge("ScopeToken") -> ONLY Allowed Lecture1, Allowed Topic1, InScopePdfText; NEVER Forbidden or Secret
        var searchOut = ExtractLastToolOutput(handler.RecordedBodies[5]);
        Assert.Contains("Allowed Lecture1", searchOut, StringComparison.Ordinal);
        Assert.Contains("Allowed Topic1", searchOut, StringComparison.Ordinal);
        Assert.DoesNotContain("Forbidden", searchOut, StringComparison.Ordinal);
        Assert.DoesNotContain("Secret Private", searchOut, StringComparison.Ordinal);
        // body[6], body[7] = list_artifacts for out-of-scope Lec2 & Course C -> Access denied
        Assert.Contains("Access denied", ExtractLastToolOutput(handler.RecordedBodies[6]), StringComparison.OrdinalIgnoreCase);
        Assert.Contains("Access denied", ExtractLastToolOutput(handler.RecordedBodies[7]), StringComparison.OrdinalIgnoreCase);
        // body[8] = read_artifact_text(Lec2 artifact) -> Access denied
        Assert.Contains("Access denied", ExtractLastToolOutput(handler.RecordedBodies[8]), StringComparison.OrdinalIgnoreCase);
        // body[9] = read_artifact_text(Lec1 artifact) -> InScopePdfText
        Assert.Contains("InScopePdfText", ExtractLastToolOutput(handler.RecordedBodies[9]), StringComparison.Ordinal);
    }

    private sealed record AttachmentSummaryDtoFallback(Guid Id);

    [Fact]
    public async Task StudyPlan_RejectsCyclicPrerequisites_AndAllowsMidSessionAdaptation()
    {
        using var handler = new FakeOpenAiHandler((_, _, round) => round switch
        {
            // Turn 1: cyclic study plan (0 -> 1 -> 0) rejected, then valid acyclic 2-page plan saved
            0 => SseToolCall("cyc", "save_study_plan", new
            {
                pages = new object[]
                {
                    new { title = "Page A", objective = "Obj A", prerequisitePageIndices = OnePrereqs },
                    new { title = "Page B", objective = "Obj B", prerequisitePageIndices = ZeroPrereqs },
                },
            }),
            1 => SseToolCall("valid", "save_study_plan", new
            {
                pages = new object[]
                {
                    new { title = "Foundations", objective = "Base concepts", prerequisitePageIndices = Array.Empty<int>() },
                    new { title = "Applications", objective = "Apply concepts", prerequisitePageIndices = ZeroPrereqs },
                },
            }),
            2 => SseToolCall("pub0", "publish_textbook_page", new
            {
                pageIndex = 0,
                markdownContent = "# Foundations\nPublished page 0.",
            }),
            3 => SseText("Published Page 0."),
            // Turn 2: adapt study plan mid-session by adding remedial page without wiping Page 0
            4 => SseToolCall("upd", "update_study_plan", new
            {
                addPages = new object[]
                {
                    new { title = "Remedial Deep Dive", objective = "Clarify surprise gap", prerequisitePageIndices = ZeroPrereqs },
                },
            }),
            _ => SseText("Added remedial page!"),
        });

        using var factory = new TestAppFactory();
        using var client = CreateAiClient(factory, handler);
        await SetupOwnerAndAiAsync(client);

        var session = await (await client.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(new LearnScopeDto([], [], [], [], "Linear Maps"))))
            .Content.ReadFromJsonAsync<LearnSessionDetailDto>();
        Assert.NotNull(session);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var s = await db.LearnSessions.FirstAsync(x => x.Id == session.Id);
            s.Stage = LearnConstants.StagePlanning;
            s.GoalKind = LearnConstants.GoalDeepen;
            await db.SaveChangesAsync();
        }

        // Turn 1: cyclic plan rejected, valid plan saved, Page 0 published
        var res1 = await client.PostAsJsonAsync(
            $"/api/learn/sessions/{session.Id}/stream",
            new StreamLearnTurnRequest("Plan and start!"));
        Assert.Equal(HttpStatusCode.OK, res1.StatusCode);
        _ = await res1.Content.ReadAsStringAsync();

        Assert.Contains("cyclic", ExtractLastToolOutput(handler.RecordedBodies[1]), StringComparison.OrdinalIgnoreCase);

        // Turn 2: update_study_plan appends remedial page while preserving Page 0 markdown
        var res2 = await client.PostAsJsonAsync(
            $"/api/learn/sessions/{session.Id}/stream",
            new StreamLearnTurnRequest("Wait, I'm confused about matrix rank, add a remedial page.", PageIndex: 0));
        Assert.Equal(HttpStatusCode.OK, res2.StatusCode);
        _ = await res2.Content.ReadAsStringAsync();

        var detail = await client.GetFromJsonAsync<LearnSessionDetailDto>($"/api/learn/sessions/{session.Id}");
        Assert.NotNull(detail);
        Assert.Equal(3, detail.Pages.Count);
        Assert.Equal("# Foundations\nPublished page 0.", detail.Pages[0].MarkdownContent);
        Assert.Equal("Remedial Deep Dive", detail.Pages[2].Title);
        Assert.Equal([0], detail.Pages[2].PrerequisitePageIndices);
    }

    [Fact]
    public async Task PassiveCompletion_CapsMasteryAt60_AndNeverDowngradesHigherVerifiedMastery()
    {
        using var handler = new FakeOpenAiHandler((_, _, round) => round switch
        {
            0 => SseToolCall("done", "complete_learn_session", new { summary = "Deep-understanding session finished." }),
            _ => SseText("Completed without quiz verification."),
        });

        using var factory = new TestAppFactory();
        using var client = CreateAiClient(factory, handler);
        var owner = await SetupOwnerAndAiAsync(client);

        var (course, lecture1) = await CreateCourseWithLectureAsync(client, "Physics", "PHYS101", "Kinematics");
        var lecture2 = await (await client.PostAsJsonAsync(
            $"/api/university/activities/{lecture1.ActivityId}/items",
            new CreateActivityItemRequest("Dynamics", Theme: "Newton's Laws"))).Content.ReadFromJsonAsync<UniversityActivityItemDto>();
        Assert.NotNull(lecture2);

        // Pre-seed Lecture 2 with 90% quiz-verified mastery
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;
            db.TopicMasteryStates.Add(new TopicMasteryState
            {
                Id = Guid.NewGuid(),
                UserId = owner.User.Id,
                TargetKind = LearningConstants.MasteryTargetUniItem,
                TargetId = lecture2.Id,
                MasteryPercent = 90m,
                AttemptCount = 2,
                LastAssessedAt = now.AddDays(-1),
                NextReviewAt = now.AddDays(6),
                IntervalDays = 7m,
                EaseFactor = 2.50m,
                WeakConceptsJson = "[]",
                UpdatedAt = now,
            });
            await db.SaveChangesAsync();
        }

        // Session 1: passive completion on Lecture 1 & Lecture 2 -> Lecture 1 = 40%, Lecture 2 stays 90%
        var s1 = await (await client.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(new LearnScopeDto([], [lecture1.Id, lecture2.Id], [], []))))
            .Content.ReadFromJsonAsync<LearnSessionDetailDto>();
        Assert.NotNull(s1);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var entity = await db.LearnSessions.FirstAsync(x => x.Id == s1.Id);
            entity.Stage = LearnConstants.StageVerifying;
            entity.GoalKind = LearnConstants.GoalDeepen;
            await db.SaveChangesAsync();
        }

        var r1 = await client.PostAsJsonAsync(
            $"/api/learn/sessions/{s1.Id}/stream",
            new StreamLearnTurnRequest("Wrap up session."));
        Assert.Equal(HttpStatusCode.OK, r1.StatusCode);
        _ = await r1.Content.ReadAsStringAsync();

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var m1 = await db.TopicMasteryStates.FirstOrDefaultAsync(x => x.UserId == owner.User.Id && x.TargetId == lecture1.Id);
            var m2 = await db.TopicMasteryStates.FirstOrDefaultAsync(x => x.UserId == owner.User.Id && x.TargetId == lecture2.Id);
            Assert.NotNull(m1);
            Assert.Equal(40m, m1.MasteryPercent);
            Assert.NotNull(m1.NextReviewAt);
            Assert.NotNull(m2);
            Assert.Equal(90m, m2.MasteryPercent);
        }

        // Even after a second and third passive completion on Lecture 1, mastery never exceeds 60%
        using (var scope = factory.Services.CreateScope())
        {
            var mastery = scope.ServiceProvider.GetRequiredService<MasteryService>();
            await mastery.RecordPassiveLearnCompletionAsync(owner.User.Id, [(LearningConstants.MasteryTargetUniItem, lecture1.Id)], CancellationToken.None);
            await mastery.RecordPassiveLearnCompletionAsync(owner.User.Id, [(LearningConstants.MasteryTargetUniItem, lecture1.Id)], CancellationToken.None);
        }

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var m1 = await db.TopicMasteryStates.FirstAsync(x => x.UserId == owner.User.Id && x.TargetId == lecture1.Id);
            Assert.Equal(60m, m1.MasteryPercent);
        }
    }
}

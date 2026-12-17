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

        // Per ADR-0002: passive Learn completion without a verification quiz must NOT seed or modify mastery/FSRS state
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var m1 = await db.TopicMasteryStates.FirstOrDefaultAsync(x => x.UserId == owner.User.Id && x.TargetId == lecture1.Id);
            var m2 = await db.TopicMasteryStates.FirstOrDefaultAsync(x => x.UserId == owner.User.Id && x.TargetId == lecture2.Id);
            Assert.Null(m1);
            Assert.NotNull(m2);
            Assert.Equal(90m, m2.MasteryPercent);
            Assert.Empty(await db.FsrsReviewLogs.Where(r => r.UserId == owner.User.Id && r.TargetId == lecture1.Id).ToListAsync());
        }

        // Schedule Lecture 1, Lecture 2, and an upcoming Midterm 1 in 5 days, plus a Lecture 1 quiz
        var examActRes = await client.PostAsJsonAsync(
            $"/api/university/courses/{course.Id}/activities",
            new CreateActivityRequest("midterm", "Midterm"));
        Assert.Equal(HttpStatusCode.Created, examActRes.StatusCode);
        var examAct = await examActRes.Content.ReadFromJsonAsync<UniversityCourseActivityDto>();
        Assert.NotNull(examAct);

        var baseNow = DateTimeOffset.UtcNow;
        Assert.Equal(HttpStatusCode.OK, (await client.PutAsJsonAsync(
            $"/api/university/items/{lecture1.Id}",
            new UpdateActivityItemRequest(lecture1.Title, Schedule: new ActivityItemScheduleInput(baseNow.AddDays(-2), baseNow.AddDays(-2).AddHours(1))))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.PutAsJsonAsync(
            $"/api/university/items/{lecture2.Id}",
            new UpdateActivityItemRequest(lecture2.Title, Schedule: new ActivityItemScheduleInput(baseNow.AddDays(-1), baseNow.AddDays(-1).AddHours(1))))).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await client.PostAsJsonAsync(
            $"/api/university/activities/{examAct.Id}/items",
            new CreateActivityItemRequest("Midterm 1", Schedule: new ActivityItemScheduleInput(baseNow.AddDays(5), baseNow.AddDays(5).AddHours(2))))).StatusCode);

        Guid seededExamQuizId;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var quiz = new UniversityQuiz
            {
                Id = Guid.NewGuid(),
                UserId = owner.User.Id,
                CourseId = course.Id,
                UniversityActivityItemId = lecture1.Id,
                Title = "Kinematics Check",
                QuestionCount = 1,
                QuestionsJson = JsonSerializer.Serialize(new[]
                {
                    new QuizQuestionDto("v = dx/dt?", DummyQuizOptions, 0, "Velocity is time derivative of position.", Concepts: ["Kinematics"], TargetKind: LearningConstants.MasteryTargetUniItem, TargetId: lecture1.Id),
                }, JsonOptions),
                CreatedAt = baseNow,
                UpdatedAt = baseNow,
            };
            db.UniversityQuizzes.Add(quiz);
            seededExamQuizId = quiz.Id;
            await db.SaveChangesAsync();
        }

        // Before the graded quiz: passive-only Learn completion left Lecture 1 unassessed and below 80% target
        using (var scope = factory.Services.CreateScope())
        {
            var mastery = scope.ServiceProvider.GetRequiredService<MasteryService>();
            var beforeReadiness = await mastery.GetCourseExamReadinessAsync(owner.User.Id, course.Id, CancellationToken.None);
            Assert.NotNull(beforeReadiness);
            Assert.Equal(1, beforeReadiness.BelowTargetCount);
            Assert.Contains(beforeReadiness.WeakItems, w => w.ItemId == lecture1.Id && !w.IsAssessed);
        }

        // Submit 100% graded quiz -> MasteryPercent must jump directly to 100m, AttemptCount = 1, and readiness clears
        var attemptRes = await client.PostAsJsonAsync(
            $"/api/quizzes/{seededExamQuizId}/attempt",
            new RecordQuizAttemptRequest(1, "exam", 10, [new QuizQuestionAnswerInput(0, 0)]));
        Assert.Equal(HttpStatusCode.OK, attemptRes.StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var m1 = await db.TopicMasteryStates.FirstAsync(x => x.UserId == owner.User.Id && x.TargetId == lecture1.Id);
            Assert.Equal(100m, m1.MasteryPercent);
            Assert.Equal(1, m1.AttemptCount);

            var mastery = scope.ServiceProvider.GetRequiredService<MasteryService>();
            var afterReadiness = await mastery.GetCourseExamReadinessAsync(owner.User.Id, course.Id, CancellationToken.None);
            Assert.NotNull(afterReadiness);
            Assert.Equal(0, afterReadiness.BelowTargetCount);
            Assert.Empty(afterReadiness.WeakItems);
        }
    }

    [Fact]
    public async Task LearnTools_HidePrivateNotesAndArtifactsFromGetCourseAndReadNote()
    {
        Guid courseId = Guid.Empty;
        Guid readableNoteId = Guid.Empty;
        Guid privateNoteId = Guid.Empty;

        using var handler = new FakeOpenAiHandler((_, _, round) => round switch
        {
            0 => SseToolCall("gc", "get_course", new { courseId }),
            1 => SseToolCall("rn_pub", "read_note", new { noteId = readableNoteId }),
            2 => SseToolCall("rn_priv", "read_note", new { noteId = privateNoteId }),
            _ => SseText("Checked course and notes cleanly."),
        });

        using var factory = new TestAppFactory();
        using var client = CreateAiClient(factory, handler);
        await SetupOwnerAndAiAsync(client);

        var (course, lecture1) = await CreateCourseWithLectureAsync(client, "Cryptography", "CS440", "Public Key Crypto");
        courseId = course.Id;

        var lecture2 = await (await client.PostAsJsonAsync(
            $"/api/university/activities/{lecture1.ActivityId}/items",
            new CreateActivityItemRequest("Symmetric Ciphers", Theme: "AES"))).Content.ReadFromJsonAsync<UniversityActivityItemDto>();
        Assert.NotNull(lecture2);

        // Public & private course notes + private lecture1 note + readable lecture2 note
        var pubCourseNote = await (await client.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest("Public Course Note", null, "Course overview visible", UniversityCourseId: course.Id, AllowAgentRead: true)))
            .Content.ReadFromJsonAsync<NoteDetailDto>();
        var privCourseNote = await (await client.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest("Secret Course Note", null, "Top secret course notes", UniversityCourseId: course.Id, AllowAgentRead: false)))
            .Content.ReadFromJsonAsync<NoteDetailDto>();
        var privLec1Note = await (await client.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest("Secret Lec1 Note", null, "Private lecture thoughts", UniversityCourseId: course.Id, UniversityActivityItemId: lecture1.Id, AllowAgentRead: false)))
            .Content.ReadFromJsonAsync<NoteDetailDto>();
        var pubLec2Note = await (await client.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest("Readable Lec2 Note", null, "AES round structure", UniversityCourseId: course.Id, UniversityActivityItemId: lecture2.Id, AllowAgentRead: true)))
            .Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(pubCourseNote);
        Assert.NotNull(privCourseNote);
        Assert.NotNull(privLec1Note);
        Assert.NotNull(pubLec2Note);

        readableNoteId = pubLec2Note.Id;
        privateNoteId = privCourseNote.Id;

        async Task<Guid> UploadArtifactAsync(string fileName, bool allowAgentRead, Guid? targetCourseId = null, Guid? targetItemId = null, Guid? targetNoteId = null)
        {
            using var form = new MultipartFormDataContent();
            var content = new ByteArrayContent(Encoding.UTF8.GetBytes("sample content for " + fileName));
            content.Headers.ContentType = new MediaTypeHeaderValue("text/plain");
            form.Add(content, "file", fileName);
            form.Add(new StringContent("artifact"), "kind");
            form.Add(new StringContent(allowAgentRead ? "true" : "false"), "allowAgentRead");
            if (targetCourseId.HasValue) form.Add(new StringContent(targetCourseId.Value.ToString()), "universityCourseId");
            if (targetItemId.HasValue) form.Add(new StringContent(targetItemId.Value.ToString()), "universityActivityItemId");
            if (targetNoteId.HasValue) form.Add(new StringContent(targetNoteId.Value.ToString()), "noteId");
            var res = await client.PostAsync("/api/attachments", form);
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            var dto = await res.Content.ReadFromJsonAsync<AttachmentSummaryDtoFallback>();
            Assert.NotNull(dto);
            return dto.Id;
        }

        var pubCourseArtId = await UploadArtifactAsync("public-syllabus.txt", allowAgentRead: true, targetCourseId: course.Id);
        var privCourseArtId = await UploadArtifactAsync("private-course-secret.txt", allowAgentRead: false, targetCourseId: course.Id);
        _ = await UploadArtifactAsync("private-lec1-secret.txt", allowAgentRead: false, targetItemId: lecture1.Id);
        var pubNoteArtId = await UploadArtifactAsync("readable-note-ref.txt", allowAgentRead: true, targetNoteId: readableNoteId);
        var privNoteArtId = await UploadArtifactAsync("private-note-secret.txt", allowAgentRead: false, targetNoteId: readableNoteId);

        var session = await (await client.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(new LearnScopeDto([course.Id], [], [], [], AllowWebSearch: false))))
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
            new StreamLearnTurnRequest("Inspect course and notes."));
        Assert.Equal(HttpStatusCode.OK, streamRes.StatusCode);
        _ = await streamRes.Content.ReadAsStringAsync();

        // body[1] = get_course output: must exclude private course note, private course artifact, private lec1 noteId/count
        var courseOut = ExtractLastToolOutput(handler.RecordedBodies[1]);
        Assert.Contains(pubCourseNote.Id.ToString(), courseOut, StringComparison.OrdinalIgnoreCase);
        Assert.Contains(pubCourseArtId.ToString(), courseOut, StringComparison.OrdinalIgnoreCase);
        Assert.Contains(pubLec2Note.Id.ToString(), courseOut, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain(privCourseNote.Id.ToString(), courseOut, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain(privCourseArtId.ToString(), courseOut, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("private-course-secret.txt", courseOut, StringComparison.Ordinal);
        Assert.DoesNotContain(privLec1Note.Id.ToString(), courseOut, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("Secret Course Note", courseOut, StringComparison.Ordinal);

        using (var courseJson = JsonDocument.Parse(courseOut))
        {
            var root = courseJson.RootElement;
            Assert.Equal(1, root.GetProperty("course").GetProperty("noteCount").GetInt32());
            Assert.Equal(1, root.GetProperty("course").GetProperty("artifactCount").GetInt32());
            var items = root.GetProperty("course").GetProperty("activities")[0].GetProperty("items").EnumerateArray().ToList();
            var lec1Json = items.Single(x => x.GetProperty("id").GetGuid() == lecture1.Id);
            Assert.Equal(JsonValueKind.Null, lec1Json.GetProperty("linkedNoteId").ValueKind);
            Assert.Equal(0, lec1Json.GetProperty("artifactCount").GetInt32());
        }

        // body[2] = read_note(readableNoteId): must include public attachment and omit AllowAgentRead==false attachment
        var readPubOut = ExtractLastToolOutput(handler.RecordedBodies[2]);
        Assert.Contains(pubNoteArtId.ToString(), readPubOut, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain(privNoteArtId.ToString(), readPubOut, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("private-note-secret.txt", readPubOut, StringComparison.Ordinal);

        // body[3] = read_note(privateNoteId): rejected
        Assert.Contains("Access denied", ExtractLastToolOutput(handler.RecordedBodies[3]), StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task TeachingStage_ExposesSaveStudyPlanBeforeFirstPagePublished_AndOmitsAfter()
    {
        using var handler = new FakeOpenAiHandler((_, _, round) => round switch
        {
            // Turn 1 (StageTeaching, no published pages): call save_study_plan, then publish page 0
            0 => SseToolCall("replan", "save_study_plan", new
            {
                pages = new object[]
                {
                    new { title = "Revised Foundations", objective = "Revised base concepts", prerequisitePageIndices = Array.Empty<int>() },
                },
            }),
            1 => SseToolCall("pub0", "publish_textbook_page", new
            {
                pageIndex = 0,
                markdownContent = "# Revised Foundations\nPublished page 0 content.",
            }),
            2 => SseText("Page 1 is ready."),
            // Turn 2 (StageTeaching, page 0 now published): inspect request tools & reply cleanly
            _ => SseText("Happy to help with Page 1!"),
        });

        using var factory = new TestAppFactory();
        using var client = CreateAiClient(factory, handler);
        await SetupOwnerAndAiAsync(client);

        var (_, lecture) = await CreateCourseWithLectureAsync(client, "Linear Algebra", "MATH102", "Eigenvalues");
        var session = await (await client.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(new LearnScopeDto([], [lecture.Id], [], [], AllowWebSearch: false))))
            .Content.ReadFromJsonAsync<LearnSessionDetailDto>();
        Assert.NotNull(session);

        // Seed teaching stage with unpublished Page 0
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;
            var s = await db.LearnSessions.Include(x => x.Pages).FirstAsync(x => x.Id == session.Id);
            s.Stage = LearnConstants.StageTeaching;
            s.GoalKind = LearnConstants.GoalDeepen;
            db.LearnPages.Add(new LearnPage
            {
                Id = Guid.NewGuid(),
                LearnSessionId = s.Id,
                PageIndex = 0,
                Title = "Draft Page",
                Objective = "Initial objective",
                Status = LearnConstants.PageStatusActive,
                UpdatedAt = now,
            });
            await db.SaveChangesAsync();
        }

        // Turn 1: save_study_plan must be exposed in tools and succeed in teaching before any page is published
        var res1 = await client.PostAsJsonAsync(
            $"/api/learn/sessions/{session.Id}/stream",
            new StreamLearnTurnRequest("Revise the plan and start Page 1."));
        Assert.Equal(HttpStatusCode.OK, res1.StatusCode);
        _ = await res1.Content.ReadAsStringAsync();

        var turn1ToolNames = ExtractToolNames(handler.RecordedBodies[0]);
        Assert.Contains("save_study_plan", turn1ToolNames);
        Assert.Contains("\"ok\":true", ExtractLastToolOutput(handler.RecordedBodies[1]), StringComparison.Ordinal);

        // Turn 2: once Page 0 has markdownContent, save_study_plan must be omitted while update_study_plan remains
        var res2 = await client.PostAsJsonAsync(
            $"/api/learn/sessions/{session.Id}/stream",
            new StreamLearnTurnRequest("Explain why eigenvectors matter.", PageIndex: 0));
        Assert.Equal(HttpStatusCode.OK, res2.StatusCode);
        _ = await res2.Content.ReadAsStringAsync();

        var turn2ToolNames = ExtractToolNames(handler.RecordedBodies[3]);
        Assert.DoesNotContain("save_study_plan", turn2ToolNames);
        Assert.Contains("update_study_plan", turn2ToolNames);
    }

    [Fact]
    public async Task LearnStream_InternetSession_StripsHallucinatedAndEmptyNotes_RepairsLinks_CitesWebPages_AndSavesReadAloudScript()
    {
        var emptyNoteId = Guid.Empty;
        var hallucinatedNoteId = Guid.Parse("99999999-9999-9999-9999-999999999999");

        var handler = new FakeOpenAiHandler((_, _, callIdx) => callIdx switch
        {
            0 => SseToolCall("sk0", "search_knowledge", new { query = "Fourier Transform" }),
            1 => SseToolCall("rn0", "read_note", new { noteId = emptyNoteId.ToString() }),
            2 => SseToolCall("pub0", "publish_textbook_page", new
            {
                pageIndex = 0,
                markdownContent =
                    "## Core Intuition\n\n" +
                    "Decompose signals [MIT OCW](atrium://web?url=https://ocw.mit.edu/18-03&title=MIT OCW 18.03&quote=linear superposition). " +
                    "Also see \\[asd\\](https://asd.com) and [Example] (https://example.org/guide).\n\n" +
                    $"Bad note cites: [Fourier Transform Notes](atrium://note/{emptyNoteId}?section=Intro) and [Fake Note](atrium://note/{hallucinatedNoteId}?section=Waves).",
                readAloudScript = "Welcome to Core Intuition. A signal decomposes into frequencies.",
                checkInPrompt = "How does scaling time affect frequency?",
            }),
            3 => SseText("Published Page 1 from web references! See [MIT OCW](https://ocw.mit.edu/18-03)."),
            4 => SseToolCall("ref0", "save_reference_note", new
            {
                title = "Fourier Reference Note",
                content =
                    "# Fourier Reference\n\n" +
                    $"See [MIT OCW](atrium://web?url=https://ocw.mit.edu/18-03&title=MIT OCW 18.03) and [Fake](atrium://note/{hallucinatedNoteId}).",
                readAloudScript = "Fourier reference note spoken summary.",
            }),
            _ => SseText("Saved your reference note."),
        });

        using var factory = new TestAppFactory();
        using var client = CreateAiClient(factory, handler);
        await SetupOwnerAndAiAsync(client);

        // Create an empty note that matches the topic title
        var emptyNoteRes = await client.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest(Title: "Fourier Transform Notes", Content: "   "));
        Assert.Equal(HttpStatusCode.Created, emptyNoteRes.StatusCode);
        var emptyNote = await emptyNoteRes.Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(emptyNote);
        emptyNoteId = emptyNote.Id;

        // Also verify direct Notes API persists & clears ReadAloudScript
        var scriptedNoteRes = await client.PostAsJsonAsync(
            "/api/notes",
            new CreateNoteRequest(
                Title: "Scripted Study Note",
                Content: "# Heading\n\n$E=mc^2$",
                ReadAloudScript: "Energy equals m c squared."));
        Assert.Equal(HttpStatusCode.Created, scriptedNoteRes.StatusCode);
        var scriptedNote = await scriptedNoteRes.Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(scriptedNote);
        Assert.Equal("Energy equals m c squared.", scriptedNote.ReadAloudScript);

        var session = await (await client.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(new LearnScopeDto([], [], [], [], FreeformTopic: "Fourier Transform", AllowWebSearch: true))))
            .Content.ReadFromJsonAsync<LearnSessionDetailDto>();
        Assert.NotNull(session);

        // Put session in teaching stage with Page 0 ready
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;
            var s = await db.LearnSessions.Include(x => x.Pages).FirstAsync(x => x.Id == session.Id);
            s.Stage = LearnConstants.StageTeaching;
            s.GoalKind = LearnConstants.GoalDeepen;
            db.LearnPages.Add(new LearnPage
            {
                Id = Guid.NewGuid(),
                LearnSessionId = s.Id,
                PageIndex = 0,
                Title = "From Time to Frequency",
                Objective = "Understand Fourier decomposition.",
                Status = LearnConstants.PageStatusActive,
                UpdatedAt = now,
            });
            await db.SaveChangesAsync();
        }

        // Turn 1: publish textbook page with broken links + empty/hallucinated note cites + readAloudScript
        var res1 = await client.PostAsJsonAsync(
            $"/api/learn/sessions/{session.Id}/stream",
            new StreamLearnTurnRequest("Write Page 1 from the internet.", PageIndex: 0));
        Assert.Equal(HttpStatusCode.OK, res1.StatusCode);
        _ = await res1.Content.ReadAsStringAsync();

        var detail = await client.GetFromJsonAsync<LearnSessionDetailDto>($"/api/learn/sessions/{session.Id}");
        Assert.NotNull(detail);
        var page0 = Assert.Single(detail.Pages);

        // #26: broken links repaired on stored textbook page
        Assert.NotNull(page0.MarkdownContent);
        Assert.Contains(
            "[MIT OCW](atrium://web?url=https://ocw.mit.edu/18-03&title=MIT%20OCW%2018.03&quote=linear%20superposition)",
            page0.MarkdownContent,
            StringComparison.Ordinal);
        Assert.Contains("[asd](https://asd.com)", page0.MarkdownContent, StringComparison.Ordinal);
        Assert.Contains("[Example](https://example.org/guide)", page0.MarkdownContent, StringComparison.Ordinal);

        // #27: empty note and hallucinated note stripped from markdown AND absent from page & message citations
        Assert.DoesNotContain(emptyNoteId.ToString(), page0.MarkdownContent, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain(hallucinatedNoteId.ToString(), page0.MarkdownContent, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain(page0.Citations, c => c.SourceType == "note");
        Assert.Contains(page0.Citations, c => c.SourceType == "web" && c.Url == "https://ocw.mit.edu/18-03");
        Assert.Contains(page0.Citations, c => c.SourceType == "web" && c.Url == "https://asd.com/");

        var assistantMsg = detail.Messages.Last(m => m.Role == "assistant");
        Assert.DoesNotContain(assistantMsg.Citations, c => c.SourceType == "note");
        Assert.Contains(assistantMsg.Citations, c => c.SourceType == "web" && c.Url == "https://ocw.mit.edu/18-03");

        // #32: readAloudScript persisted on LearnPageDto
        Assert.Equal("Welcome to Core Intuition. A signal decomposes into frequencies.", page0.ReadAloudScript);

        // Move to verifying stage and test save_reference_note strips hallucinated note & saves readAloudScript
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var s = await db.LearnSessions.FirstAsync(x => x.Id == session.Id);
            s.Stage = LearnConstants.StageVerifying;
            await db.SaveChangesAsync();
        }

        var res2 = await client.PostAsJsonAsync(
            $"/api/learn/sessions/{session.Id}/stream",
            new StreamLearnTurnRequest("Save a reference note."));
        Assert.Equal(HttpStatusCode.OK, res2.StatusCode);
        _ = await res2.Content.ReadAsStringAsync();

        var afterRef = await client.GetFromJsonAsync<LearnSessionDetailDto>($"/api/learn/sessions/{session.Id}");
        Assert.NotNull(afterRef?.SavedReferenceNoteId);
        var savedNote = await client.GetFromJsonAsync<NoteDetailDto>($"/api/notes/{afterRef.SavedReferenceNoteId}");
        Assert.NotNull(savedNote);
        Assert.DoesNotContain(hallucinatedNoteId.ToString(), savedNote.Content, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("title=MIT%20OCW%2018.03", savedNote.Content, StringComparison.Ordinal);
        Assert.Equal("Fourier reference note spoken summary.", savedNote.ReadAloudScript);
    }

    [Fact]
    public async Task LearnStream_PageGenerationTurn_PreservesActivePage_WhileNormalAdvanceStillAdvancesAndCompletes()
    {
        using var handler = new FakeOpenAiHandler((_, _, round) => round switch
        {
            0 => SseToolCall("pg1", "publish_textbook_page", new
            {
                pageIndex = 1,
                markdownContent = "# Page 2\nSilently generated content.",
            }),
            1 => SseText("Page 2 is ready."),
            2 => SseToolCall("pg2", "publish_textbook_page", new
            {
                pageIndex = 2,
                markdownContent = "# Page 3\nNormal advance content.",
            }),
            _ => SseText("Page 3 is ready."),
        });

        using var factory = new TestAppFactory();
        using var client = CreateAiClient(factory, handler);
        await SetupOwnerAndAiAsync(client);

        var session = await (await client.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(new LearnScopeDto([], [], [], [], "Silent Page Generation", AllowWebSearch: false))))
            .Content.ReadFromJsonAsync<LearnSessionDetailDto>();
        Assert.NotNull(session);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;
            var s = await db.LearnSessions.Include(x => x.Pages).FirstAsync(x => x.Id == session.Id);
            s.Stage = LearnConstants.StageTeaching;
            s.GoalKind = LearnConstants.GoalDeepen;
            s.CurrentPageIndex = 0;
            db.LearnPages.AddRange(
                new LearnPage
                {
                    Id = Guid.NewGuid(),
                    LearnSessionId = s.Id,
                    PageIndex = 0,
                    Title = "Page One",
                    Objective = "Read page one.",
                    Status = LearnConstants.PageStatusActive,
                    MarkdownContent = "# Page 1\nAlready published.",
                    UpdatedAt = now,
                },
                new LearnPage
                {
                    Id = Guid.NewGuid(),
                    LearnSessionId = s.Id,
                    PageIndex = 1,
                    Title = "Page Two",
                    Objective = "Generate page two.",
                    Status = LearnConstants.PageStatusPending,
                    UpdatedAt = now,
                },
                new LearnPage
                {
                    Id = Guid.NewGuid(),
                    LearnSessionId = s.Id,
                    PageIndex = 2,
                    Title = "Page Three",
                    Objective = "Teach page three.",
                    Status = LearnConstants.PageStatusPending,
                    UpdatedAt = now,
                });
            await db.SaveChangesAsync();
        }

        // Silent page_generation turn publishes Page 2 without moving the active Page
        // or completing the Page the learner is currently reading.
        var silentRes = await client.PostAsJsonAsync(
            $"/api/learn/sessions/{session.Id}/stream",
            new StreamLearnTurnRequest(
                "Generate Page 2.",
                PageIndex: 1,
                EventKind: LearnConstants.EventPageGeneration));
        Assert.Equal(HttpStatusCode.OK, silentRes.StatusCode);
        _ = await silentRes.Content.ReadAsStringAsync();

        var afterSilent = await client.GetFromJsonAsync<LearnSessionDetailDto>($"/api/learn/sessions/{session.Id}");
        Assert.NotNull(afterSilent);
        Assert.Equal(0, afterSilent.CurrentPageIndex);
        var page0AfterSilent = afterSilent.Pages.Single(p => p.PageIndex == 0);
        var page1AfterSilent = afterSilent.Pages.Single(p => p.PageIndex == 1);
        Assert.Equal(LearnConstants.PageStatusActive, page0AfterSilent.Status);
        Assert.NotNull(page1AfterSilent.MarkdownContent);
        Assert.NotEqual(LearnConstants.PageStatusCompleted, page1AfterSilent.Status);

        // A normal teaching advance turn still advances CurrentPageIndex and
        // completes the previously active published Page.
        var advanceRes = await client.PostAsJsonAsync(
            $"/api/learn/sessions/{session.Id}/stream",
            new StreamLearnTurnRequest(
                "Please teach Page 3 now.",
                PageIndex: 1,
                AdvanceToPageIndex: 2));
        Assert.Equal(HttpStatusCode.OK, advanceRes.StatusCode);
        _ = await advanceRes.Content.ReadAsStringAsync();

        var afterAdvance = await client.GetFromJsonAsync<LearnSessionDetailDto>($"/api/learn/sessions/{session.Id}");
        Assert.NotNull(afterAdvance);
        Assert.Equal(2, afterAdvance.CurrentPageIndex);
        var page0AfterAdvance = afterAdvance.Pages.Single(p => p.PageIndex == 0);
        var page2AfterAdvance = afterAdvance.Pages.Single(p => p.PageIndex == 2);
        Assert.Equal(LearnConstants.PageStatusCompleted, page0AfterAdvance.Status);
        Assert.Equal(LearnConstants.PageStatusActive, page2AfterAdvance.Status);
        Assert.NotNull(page2AfterAdvance.MarkdownContent);
    }

    [Fact]
    public async Task LearnStream_PageGenerationEventKind_PersistsOnUserAndAssistant_AndRejectsUnknownKinds()
    {
        using var handler = new FakeOpenAiHandler((_, _, _) => SseText("Published page text."));
        using var factory = new TestAppFactory();
        using var client = CreateAiClient(factory, handler);
        await SetupOwnerAndAiAsync(client);

        var createRes = await client.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(new LearnScopeDto([], [], [], [], "Page Generation", AllowWebSearch: false)));
        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
        var session = await createRes.Content.ReadFromJsonAsync<LearnSessionDetailDto>();
        Assert.NotNull(session);

        var unknownRes = await client.PostAsJsonAsync(
            $"/api/learn/sessions/{session.Id}/stream",
            new StreamLearnTurnRequest("Rejected turn.", EventKind: "not_a_kind"));
        Assert.Equal(HttpStatusCode.BadRequest, unknownRes.StatusCode);

        var pageGenRes = await client.PostAsJsonAsync(
            $"/api/learn/sessions/{session.Id}/stream",
            new StreamLearnTurnRequest("Generate Page 1.", EventKind: LearnConstants.EventPageGeneration));
        Assert.Equal(HttpStatusCode.OK, pageGenRes.StatusCode);
        _ = await pageGenRes.Content.ReadAsStringAsync();

        var sideQuestionRes = await client.PostAsJsonAsync(
            $"/api/learn/sessions/{session.Id}/stream",
            new StreamLearnTurnRequest("Why does this work?", EventKind: LearnConstants.EventSideQuestion));
        Assert.Equal(HttpStatusCode.OK, sideQuestionRes.StatusCode);
        _ = await sideQuestionRes.Content.ReadAsStringAsync();

        var detail = await client.GetFromJsonAsync<LearnSessionDetailDto>($"/api/learn/sessions/{session.Id}");
        Assert.NotNull(detail);
        Assert.Equal(4, detail.Messages.Count);
        Assert.DoesNotContain(detail.Messages, m => m.Content == "Rejected turn.");

        var pageGenUser = detail.Messages.Single(m => m.Role == "user" && m.Content == "Generate Page 1.");
        Assert.Equal(LearnConstants.EventPageGeneration, pageGenUser.LearnEventKind);
        var sideQuestionUser = detail.Messages.Single(m => m.Role == "user" && m.Content == "Why does this work?");
        Assert.Equal(LearnConstants.EventSideQuestion, sideQuestionUser.LearnEventKind);

        var assistantMessages = detail.Messages.Where(m => m.Role == "assistant").ToList();
        Assert.Equal(2, assistantMessages.Count);
        Assert.Single(assistantMessages, m => m.LearnEventKind == LearnConstants.EventPageGeneration);
        Assert.Single(assistantMessages, m => m.LearnEventKind == LearnConstants.EventSideQuestion);
    }

    private static List<string> ExtractToolNames(string openAiRequestBody)
    {
        using var doc = JsonDocument.Parse(openAiRequestBody);
        if (!doc.RootElement.TryGetProperty("tools", out var toolsEl) || toolsEl.ValueKind != JsonValueKind.Array)
        {
            return [];
        }

        var names = new List<string>();
        foreach (var tool in toolsEl.EnumerateArray())
        {
            if (tool.TryGetProperty("function", out var fn) && fn.TryGetProperty("name", out var nameEl))
            {
                var name = nameEl.GetString();
                if (!string.IsNullOrWhiteSpace(name))
                {
                    names.Add(name);
                }
            }
        }

        return names;
    }
}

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
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class KnowledgeGraphExtractionTests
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

    private sealed class FakeTimeProvider : TimeProvider
    {
        private DateTimeOffset _now = new(2026, 12, 11, 12, 0, 0, TimeSpan.Zero);

        public override DateTimeOffset GetUtcNow() => _now;

        public void Advance(TimeSpan delta) => _now += delta;
    }

    private static HttpResponseMessage JsonChatCompletion(string content) =>
        new(HttpStatusCode.OK)
        {
            Content = new StringContent(
                JsonSerializer.Serialize(new { choices = new[] { new { message = new { content } } } }, JsonOptions),
                Encoding.UTF8,
                "application/json"),
        };

    private static HttpResponseMessage Error(int statusCode) =>
        new((HttpStatusCode)statusCode) { Content = new StringContent("boom", Encoding.UTF8, "text/plain") };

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

    private static async Task<Guid> SeedAiConfigAsync(WebApplicationFactory<Program> factory, Guid userId)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = DateTimeOffset.UtcNow;
        var provider = new AiProvider { Id = Guid.NewGuid(), UserId = userId, Name = "P", BaseUrl = "https://p.example.test/v1", CreatedAt = now, UpdatedAt = now };
        var pro = new AiModel { Id = Guid.NewGuid(), UserId = userId, ProviderId = provider.Id, ModelId = "pro", DisplayName = "Pro", CreatedAt = now, UpdatedAt = now };
        var mini = new AiModel { Id = Guid.NewGuid(), UserId = userId, ProviderId = provider.Id, ModelId = "mini", DisplayName = "Mini", CreatedAt = now, UpdatedAt = now };
        db.AiProviders.Add(provider);
        db.AiModels.AddRange(pro, mini);
        var prefs = await db.UserPreferences.FirstAsync(p => p.UserId == userId);
        prefs.DefaultAiModelId = pro.Id;
        prefs.DefaultFastModelId = mini.Id;
        await db.SaveChangesAsync();
        return mini.Id;
    }

    [Fact]
    public async Task ExtractFromLearnSessionAndQuiz_UsesFastModel_UpsertsConceptsEdgesAndMastery()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion("""
            {
              "concepts": [
                { "name": "Chain Rule", "domain": "Calculus", "summary": "Derivative composition" },
                { "name": "Backpropagation", "domain": "Deep Learning", "summary": "Gradient via chain rule" }
              ],
              "edges": [
                { "source": "Chain Rule", "target": "Backpropagation", "relationType": "prerequisite", "rationale": "foundation" }
              ],
              "masterySignals": [
                { "concept": "Chain Rule", "scorePercent": 85, "source": "quiz" },
                { "concept": "Backpropagation", "scorePercent": 40, "source": "learn" }
              ]
            }
            """));
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            builder.ConfigureServices(services =>
                services.AddHttpClient(OpenAiChatService.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => handler)));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);

        Guid sessionId, attemptId;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;
            var thread = new ChatThread { Id = Guid.NewGuid(), UserId = owner.User.Id, Title = "Calc", CreatedAt = now, UpdatedAt = now };
            db.ChatThreads.Add(thread);
            sessionId = Guid.NewGuid();
            var session = new LearnSession { Id = sessionId, UserId = owner.User.Id, ChatThreadId = thread.Id, Title = "Calc", Stage = "teaching", CreatedAt = now, UpdatedAt = now };
            session.Pages.Add(new LearnPage { Id = Guid.NewGuid(), LearnSessionId = sessionId, PageIndex = 0, Title = "Derivatives", MarkdownContent = "The chain rule composes derivatives.", Status = "completed", UpdatedAt = now });
            db.LearnSessions.Add(session);

            var quiz = new UniversityQuiz { Id = Guid.NewGuid(), UserId = owner.User.Id, Title = "Calc Quiz", QuestionsJson = "[]", CreatedAt = now, UpdatedAt = now };
            db.UniversityQuizzes.Add(quiz);
            attemptId = Guid.NewGuid();
            db.QuizAttempts.Add(new QuizAttempt { Id = attemptId, UserId = owner.User.Id, QuizId = quiz.Id, Score = 4, TotalQuestions = 5, Percent = 80m, CompletedAt = now });

            var graph = scope.ServiceProvider.GetRequiredService<KnowledgeGraphService>();
            await graph.EnqueueExtractionJobAsync(owner.User.Id, KnowledgeGraphConstants.ExtractionSourceLearnSession, sessionId, "hash-learn", CancellationToken.None);
            await graph.EnqueueExtractionJobAsync(owner.User.Id, KnowledgeGraphConstants.ExtractionSourceQuizAttempt, attemptId, "hash-quiz", CancellationToken.None);
        }

        using (var scope = factory.Services.CreateScope())
        {
            var extractor = scope.ServiceProvider.GetRequiredService<KnowledgeGraphExtractor>();
            Assert.Equal(2, await extractor.ProcessNextPendingJobsAsync(10, CancellationToken.None));
        }

        Assert.Equal(2, handler.RecordedBodies.Count);
        foreach (var body in handler.RecordedBodies)
        {
            Assert.Contains("\"model\":\"mini\"", body, StringComparison.Ordinal);
            Assert.DoesNotContain("\"model\":\"pro\"", body, StringComparison.Ordinal);
        }

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var chainRule = await db.KnowledgeConcepts.FirstAsync(c => c.Slug == "chain-rule");
            var backprop = await db.KnowledgeConcepts.FirstAsync(c => c.Slug == "backpropagation");
            Assert.True(chainRule.MasteryScore >= 80m);
            Assert.NotNull(chainRule.NextReviewAt);
            Assert.True(backprop.MasteryScore <= 60m);
            Assert.True(await db.KnowledgeEdges.AnyAsync(e => e.SourceConceptId == chainRule.Id && e.TargetConceptId == backprop.Id));
            Assert.True(await db.KnowledgeSourceLinks.AnyAsync(l => l.SourceKind == "learn_session" && l.SourceId == sessionId));
            Assert.True(await db.KnowledgeSourceLinks.AnyAsync(l => l.SourceKind == "quiz_attempt" && l.SourceId == attemptId));
        }
    }

    [Fact]
    public async Task Extraction_RespectsTombstones_SuppressedEdges_MergedAliases_AndManualLocks()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion("""
            {
              "concepts": [
                { "name": "Deleted Idea", "domain": "X", "summary": "gone" },
                { "name": "Old Name", "domain": "Y", "summary": "merged" },
                { "name": "Locked", "domain": "Z", "summary": "protected" }
              ],
              "edges": [
                { "source": "Locked", "target": "Old Name", "relationType": "related", "rationale": "r" }
              ]
            }
            """));
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            builder.ConfigureServices(services =>
                services.AddHttpClient(OpenAiChatService.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => handler)));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;

            db.KnowledgeConceptTombstones.Add(new KnowledgeConceptTombstone { Id = Guid.NewGuid(), UserId = owner.User.Id, Slug = "deleted-idea", CanonicalName = "Deleted Idea", DeletedAt = now });

            var b = new KnowledgeConcept { Id = Guid.NewGuid(), UserId = owner.User.Id, CanonicalName = "Survivor", Slug = "survivor", AliasesJson = "[\"old-name\"]", CreatedAt = now, UpdatedAt = now };
            var c = new KnowledgeConcept { Id = Guid.NewGuid(), UserId = owner.User.Id, CanonicalName = "Locked", Slug = "locked", IsManuallyEdited = true, MasteryOverride = 92m, Summary = "original summary", CreatedAt = now, UpdatedAt = now };
            db.KnowledgeConcepts.AddRange(b, c);

            // Suppressed AI edge A -> B (locked -> survivor, but suppressed).
            var suppressed = new KnowledgeConcept { Id = Guid.NewGuid(), UserId = owner.User.Id, CanonicalName = "A", Slug = "a", CreatedAt = now, UpdatedAt = now };
            db.KnowledgeConcepts.Add(suppressed);
            db.KnowledgeEdges.Add(new KnowledgeEdge { Id = Guid.NewGuid(), UserId = owner.User.Id, SourceConceptId = suppressed.Id, TargetConceptId = b.Id, RelationType = "related", IsSuppressed = true, CreatedAt = now, UpdatedAt = now });

            // Seed a note for the job source (note extraction path) and enqueue against it.
            var noteId = Guid.NewGuid();
            db.Notes.Add(new Note { Id = noteId, UserId = owner.User.Id, Title = "Note", Content = "content", ContentHash = "h", SyncToKnowledgeGraph = true, CreatedAt = now, UpdatedAt = now });
            await db.SaveChangesAsync();

            var graph = scope.ServiceProvider.GetRequiredService<KnowledgeGraphService>();
            await graph.EnqueueExtractionJobAsync(owner.User.Id, KnowledgeGraphConstants.ExtractionSourceNote, noteId, "h", CancellationToken.None);
        }

        using (var scope = factory.Services.CreateScope())
        {
            var extractor = scope.ServiceProvider.GetRequiredService<KnowledgeGraphExtractor>();
            await extractor.ProcessNextPendingJobsAsync(10, CancellationToken.None);
        }

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(await db.KnowledgeConcepts.AnyAsync(c => c.Slug == "deleted-idea"));
            Assert.False(await db.KnowledgeConcepts.AnyAsync(c => c.Slug == "old-name"));
            Assert.Single(await db.KnowledgeConcepts.Where(c => c.Slug == "survivor").ToListAsync());

            var locked = await db.KnowledgeConcepts.FirstAsync(c => c.Slug == "locked");
            Assert.Equal("Locked", locked.CanonicalName);
            Assert.Equal(92m, locked.MasteryOverride);
            Assert.Equal("original summary", locked.Summary);
        }
    }

    [Fact]
    public async Task NoteExtraction_ParsesWikilinksZeroToken_AndSkipsPrivateNoteIfRevokedBeforeRun()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion("""{"concepts":[],"edges":[],"masterySignals":[]}"""));
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            builder.ConfigureServices(services =>
                services.AddHttpClient(OpenAiChatService.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => handler)));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);

        // Zero-token wikilink extraction.
        var targets = KnowledgeGraphExtractor.ExtractWikilinkTargets(
            "See [[Target Note|alias]] and [[Other#heading]]. Ignore `[[InlineCode]]`.\n```\n[[Fenced]]\n```");
        Assert.Equal(["Target Note", "Other"], targets);

        // Private note revoked before run -> no LLM call, no concepts.
        var folderRes = await client.PostAsJsonAsync("/api/notes/folders", new CreateNoteFolderRequest("F", null, true, true));
        var folder = await folderRes.Content.ReadFromJsonAsync<NoteFolderDto>();
        var noteRes = await client.PostAsJsonAsync("/api/notes", new CreateNoteRequest(Title: "Opted", FolderId: folder!.Id, Content: "[[Alpha]] body", AllowAgentRead: true));
        var note = await noteRes.Content.ReadFromJsonAsync<NoteDetailDto>();

        // Revoke: flip AllowAgentRead to false before running.
        var revokeRes = await client.PutAsJsonAsync($"/api/notes/{note!.Id}", new UpdateNoteRequest(AllowAgentRead: false));
        Assert.Equal(HttpStatusCode.OK, revokeRes.StatusCode);

        var callsBefore = handler.RecordedBodies.Count;
        using (var scope = factory.Services.CreateScope())
        {
            var extractor = scope.ServiceProvider.GetRequiredService<KnowledgeGraphExtractor>();
            await extractor.ProcessNextPendingJobsAsync(10, CancellationToken.None);
        }

        Assert.Equal(callsBefore, handler.RecordedBodies.Count);
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(await db.KnowledgeConcepts.AnyAsync(c => c.UserId == owner.User.Id));
        }
    }

    [Fact]
    public async Task Extraction_RetriesWithBackoff_AndMarksFailedAfterThreeAttempts()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => Error(503));
        var fakeTime = new FakeTimeProvider();
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            builder.ConfigureServices(services =>
            {
                services.AddHttpClient(OpenAiChatService.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => handler);
                services.RemoveAll<TimeProvider>();
                services.AddSingleton<TimeProvider>(fakeTime);
            }));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = fakeTime.GetUtcNow();
            var noteId = Guid.NewGuid();
            db.Notes.Add(new Note { Id = noteId, UserId = owner.User.Id, Title = "N", Content = "c", ContentHash = "h", SyncToKnowledgeGraph = true, CreatedAt = now, UpdatedAt = now });
            await db.SaveChangesAsync();
            var graph = scope.ServiceProvider.GetRequiredService<KnowledgeGraphService>();
            await graph.EnqueueExtractionJobAsync(owner.User.Id, KnowledgeGraphConstants.ExtractionSourceNote, noteId, "h", CancellationToken.None);
        }

        async Task<(int Attempts, string Status, string? Error)> SnapshotAsync()
        {
            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var job = await db.KnowledgeExtractionJobs.FirstAsync(j => j.UserId == owner.User.Id);
            return (job.Attempts, job.Status, job.LastError);
        }

        using (var scope = factory.Services.CreateScope())
        {
            var extractor = scope.ServiceProvider.GetRequiredService<KnowledgeGraphExtractor>();
            await extractor.ProcessNextPendingJobsAsync(10, CancellationToken.None);
        }
        var after1 = await SnapshotAsync();
        Assert.Equal(1, after1.Attempts);
        Assert.Equal("pending", after1.Status);

        fakeTime.Advance(TimeSpan.FromSeconds(30));
        using (var scope = factory.Services.CreateScope())
        {
            var extractor = scope.ServiceProvider.GetRequiredService<KnowledgeGraphExtractor>();
            await extractor.ProcessNextPendingJobsAsync(10, CancellationToken.None);
        }
        var after2 = await SnapshotAsync();
        Assert.Equal(2, after2.Attempts);
        Assert.Equal("pending", after2.Status);

        fakeTime.Advance(TimeSpan.FromSeconds(90));
        using (var scope = factory.Services.CreateScope())
        {
            var extractor = scope.ServiceProvider.GetRequiredService<KnowledgeGraphExtractor>();
            await extractor.ProcessNextPendingJobsAsync(10, CancellationToken.None);
        }
        var after3 = await SnapshotAsync();
        Assert.Equal(3, after3.Attempts);
        Assert.Equal("failed", after3.Status);
        Assert.False(string.IsNullOrWhiteSpace(after3.Error));
    }

    [Fact]
    public async Task Extraction_OnlyLinksTouchedConcepts_AndUsesRealNoteTitleAsSourceLabel()
    {
        var handler = new FakeOpenAiHandler((_, _, idx) => idx == 0
            ? JsonChatCompletion("""{"concepts":[{"name":"Concept A","domain":"Physics","summary":"a"}],"edges":[],"masterySignals":[]}""")
            : JsonChatCompletion("""{"concepts":[{"name":"Concept B","domain":"Math","summary":"b"}],"edges":[],"masterySignals":[]}"""));
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            builder.ConfigureServices(services =>
                services.AddHttpClient(OpenAiChatService.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => handler)));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);

        var note1Res = await client.PostAsJsonAsync("/api/notes", new CreateNoteRequest(Title: "Note One", Content: "alpha", AllowAgentRead: true, SyncToKnowledgeGraph: true));
        var note1 = await note1Res.Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(note1);

        var note2Res = await client.PostAsJsonAsync("/api/notes", new CreateNoteRequest(Title: "Note Two", Content: "beta", AllowAgentRead: true, SyncToKnowledgeGraph: true));
        var note2 = await note2Res.Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(note2);

        using (var scope = factory.Services.CreateScope())
        {
            var extractor = scope.ServiceProvider.GetRequiredService<KnowledgeGraphExtractor>();
            Assert.Equal(2, await extractor.ProcessNextPendingJobsAsync(10, CancellationToken.None));
        }

        Guid conceptAId;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var conceptA = await db.KnowledgeConcepts.SingleAsync(c => c.Slug == "concept-a");
            var conceptB = await db.KnowledgeConcepts.SingleAsync(c => c.Slug == "concept-b");
            conceptAId = conceptA.Id;

            Assert.True(await db.KnowledgeSourceLinks.AnyAsync(l => l.ConceptId == conceptA.Id && l.SourceId == note1.Id));
            Assert.True(await db.KnowledgeSourceLinks.AnyAsync(l => l.ConceptId == conceptB.Id && l.SourceId == note2.Id));
            Assert.False(await db.KnowledgeSourceLinks.AnyAsync(l => l.ConceptId == conceptA.Id && l.SourceId == note2.Id));

            var linkB = await db.KnowledgeSourceLinks.SingleAsync(l => l.ConceptId == conceptB.Id && l.SourceId == note2.Id);
            Assert.Equal("Note Two", linkB.SourceLabel);
        }

        // Revoking Note 1 prunes orphaned non-manual Concept A but keeps Concept B.
        var revokeRes = await client.PutAsJsonAsync($"/api/notes/{note1.Id}", new UpdateNoteRequest(SyncToKnowledgeGraph: false));
        Assert.Equal(HttpStatusCode.OK, revokeRes.StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(await db.KnowledgeConcepts.AnyAsync(c => c.Id == conceptAId));
            Assert.True(await db.KnowledgeConcepts.AnyAsync(c => c.Slug == "concept-b"));
        }
    }

    [Fact]
    public async Task DuplicateContentHash_IsDedupedWithoutSecondLlmCall()
    {
        var handler = new FakeOpenAiHandler((_, _, _) => JsonChatCompletion("""{"concepts":[],"edges":[],"masterySignals":[]}"""));
        await using var factory = new TestAppFactory().WithWebHostBuilder(builder =>
            builder.ConfigureServices(services =>
                services.AddHttpClient(OpenAiChatService.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => handler)));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);
        await SeedAiConfigAsync(factory, owner.User.Id);

        var noteRes = await client.PostAsJsonAsync("/api/notes", new CreateNoteRequest(Title: "Dedup", Content: "same content", AllowAgentRead: true, SyncToKnowledgeGraph: true));
        var note = await noteRes.Content.ReadFromJsonAsync<NoteDetailDto>();
        Assert.NotNull(note);

        using (var scope = factory.Services.CreateScope())
        {
            var extractor = scope.ServiceProvider.GetRequiredService<KnowledgeGraphExtractor>();
            await extractor.ProcessNextPendingJobsAsync(10, CancellationToken.None);
        }

        // Update with identical content -> same ContentHash -> deduped, no new job, no new LLM call.
        var updateRes = await client.PutAsJsonAsync($"/api/notes/{note.Id}", new UpdateNoteRequest(Content: "same content"));
        Assert.Equal(HttpStatusCode.OK, updateRes.StatusCode);

        var callsAfterUpdate = handler.RecordedBodies.Count;
        using (var scope = factory.Services.CreateScope())
        {
            var extractor = scope.ServiceProvider.GetRequiredService<KnowledgeGraphExtractor>();
            await extractor.ProcessNextPendingJobsAsync(10, CancellationToken.None);
        }

        Assert.Equal(1, callsAfterUpdate);
        Assert.Equal(callsAfterUpdate, handler.RecordedBodies.Count);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(1, await db.KnowledgeExtractionJobs.CountAsync(j => j.UserId == owner.User.Id));
        }
    }
}

using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using Atrium.Api.Auth;
using Atrium.Api.Chat;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Learning;
using Atrium.Api.University;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class FlashcardTests
{
    private const string OwnerPassword = "Atrium-Owner-Pass-2026!";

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

    private static HttpResponseMessage SseResponse(params string[] dataLines)
    {
        var sb = new StringBuilder();
        foreach (var line in dataLines) sb.Append("data: ").Append(line).Append("\n\n");
        sb.Append("data: [DONE]\n\n");
        return new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent(sb.ToString(), Encoding.UTF8, "text/event-stream"),
        };
    }

    [Fact]
    public async Task Flashcards_CreateViaChatTool_RecordAttempts_AndDelete()
    {
        var handler = new FakeOpenAiHandler((_, _, idx) =>
        {
            if (idx == 0)
            {
                return SseResponse(
                    """{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"fc1","type":"function","function":{"name":"create_flashcards","arguments":"{\"title\":\"Algorithms Glossary\",\"description\":\"Key terms & Big-O\",\"cards\":[{\"front\":\"Amortized Analysis\",\"back\":\"Averaging the cost of operations over a worst-case sequence.\",\"hint\":\"Think dynamic array resizing\",\"category\":\"Glossary\",\"sourceReference\":\"Slide 4\"},{\"front\":\"Master Theorem\",\"back\":\"Solves recurrences of the form $T(n) = aT(n/b) + f(n)$.\",\"category\":\"Theorem\"}]}"}}]}}]}""");
            }

            return SseResponse("""{"choices":[{"delta":{"content":"Flashcard deck created!"}}]}""");
        });

        await using var baseFactory = new TestAppFactory();
        using var client = baseFactory.WithWebHostBuilder(b =>
            b.ConfigureServices(s =>
                s.AddHttpClient(OpenAiChatService.HttpClientName)
                    .ConfigurePrimaryHttpMessageHandler(() => handler)))
            .CreateClient();

        var session = await (await client.PostAsJsonAsync(
            "/api/auth/setup",
            new SetupRequest("andras", "andras@atrium.local", "András", OwnerPassword)))
            .Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);

        var p = await (await client.PostAsJsonAsync(
            "/api/ai/providers",
            new CreateAiProviderRequest("P", "https://text.example.test/v1", "sk-1")))
            .Content.ReadFromJsonAsync<AiProviderDto>();
        Assert.NotNull(p);
        await client.PostAsJsonAsync(
            "/api/ai/models",
            new CreateAiModelRequest(p.Id, "m1", "M1", SupportsVision: false));

        var course = await (await client.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest("Algorithms", "CS201", "2026 Fall", null, null, 5, "#3b6ea5", "active", null,
                [new CreateActivityRequest("lecture", "Lectures")])))
            .Content.ReadFromJsonAsync<UniversityCourseDto>();
        Assert.NotNull(course);

        var streamRes = await client.PostAsJsonAsync(
            "/api/chat/stream",
            new ChatStreamRequest([new ChatMessageInput("user", "Generate flashcards")], CourseId: course.Id));
        Assert.Equal(HttpStatusCode.OK, streamRes.StatusCode);
        var sse = await streamRes.Content.ReadAsStringAsync();
        Assert.Contains("\"type\":\"mutation\"", sse, StringComparison.Ordinal);

        var list = await client.GetFromJsonAsync<List<UniversityFlashcardDeckSummaryDto>>($"/api/university/courses/{course.Id}/flashcards");
        Assert.NotNull(list);
        Assert.Single(list);
        Assert.Equal("Algorithms Glossary", list[0].Title);
        Assert.Equal(2, list[0].CardCount);
        Assert.Null(list[0].BestMasteredCount);

        var detail = await client.GetFromJsonAsync<UniversityFlashcardDeckDetailDto>($"/api/university/flashcards/{list[0].Id}");
        Assert.NotNull(detail);
        Assert.Equal(2, detail.Cards.Count);
        Assert.Equal("Glossary", detail.Cards[0].Category);
        Assert.Equal("Think dynamic array resizing", detail.Cards[0].Hint);

        var a1 = await (await client.PostAsJsonAsync($"/api/university/flashcards/{detail.Id}/attempt", new RecordFlashcardAttemptRequest(1)))
            .Content.ReadFromJsonAsync<UniversityFlashcardDeckSummaryDto>();
        Assert.NotNull(a1);
        Assert.Equal(1, a1.AttemptCount);
        Assert.Equal(1, a1.BestMasteredCount);

        var a2 = await (await client.PostAsJsonAsync($"/api/university/flashcards/{detail.Id}/attempt", new RecordFlashcardAttemptRequest(2)))
            .Content.ReadFromJsonAsync<UniversityFlashcardDeckSummaryDto>();
        Assert.NotNull(a2);
        Assert.Equal(2, a2.AttemptCount);
        Assert.Equal(2, a2.BestMasteredCount);
        Assert.Equal(2, a2.LastMasteredCount);

        // Lower subsequent score updates LastMasteredCount while preserving BestMasteredCount
        var a3 = await (await client.PostAsJsonAsync($"/api/university/flashcards/{detail.Id}/attempt", new RecordFlashcardAttemptRequest(1)))
            .Content.ReadFromJsonAsync<UniversityFlashcardDeckSummaryDto>();
        Assert.NotNull(a3);
        Assert.Equal(3, a3.AttemptCount);
        Assert.Equal(2, a3.BestMasteredCount);
        Assert.Equal(1, a3.LastMasteredCount);

        var badAttempt = await client.PostAsJsonAsync($"/api/university/flashcards/{detail.Id}/attempt", new RecordFlashcardAttemptRequest(5));
        Assert.Equal(HttpStatusCode.BadRequest, badAttempt.StatusCode);

        var negAttempt = await client.PostAsJsonAsync($"/api/university/flashcards/{detail.Id}/attempt", new RecordFlashcardAttemptRequest(-1));
        Assert.Equal(HttpStatusCode.BadRequest, negAttempt.StatusCode);

        // Cross-user isolation: another user gets 404 on list, detail, attempt, and delete
        var inviteRes = await client.PostAsJsonAsync("/api/account/invites", new CreateInviteRequest("Partner", 7));
        Assert.Equal(HttpStatusCode.Created, inviteRes.StatusCode);
        var invite = await inviteRes.Content.ReadFromJsonAsync<CreateInviteResponse>();
        Assert.NotNull(invite);

        using var otherClient = baseFactory.CreateClient();
        var regRes = await otherClient.PostAsJsonAsync(
            "/api/auth/register",
            new RegisterWithInviteRequest(invite.Code, "partner", "partner@atrium.local", "Partner", "Atrium-Partner-Pass-2026!"));
        Assert.Equal(HttpStatusCode.OK, regRes.StatusCode);
        var otherSession = await regRes.Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(otherSession);
        otherClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", otherSession.AccessToken);

        Assert.Equal(HttpStatusCode.NotFound, (await otherClient.GetAsync($"/api/university/courses/{course.Id}/flashcards")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await otherClient.GetAsync($"/api/university/flashcards/{detail.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await otherClient.PostAsJsonAsync($"/api/university/flashcards/{detail.Id}/attempt", new RecordFlashcardAttemptRequest(1))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await otherClient.DeleteAsync($"/api/university/flashcards/{detail.Id}")).StatusCode);

        // Agent PAT cannot access human-only flashcard REST endpoints
        var patRes = await client.PostAsJsonAsync("/api/account/tokens", new CreateAgentTokenRequest("Read Agent", ["university:read"]));
        Assert.Equal(HttpStatusCode.Created, patRes.StatusCode);
        var pat = await patRes.Content.ReadFromJsonAsync<CreateAgentTokenResponse>();
        Assert.NotNull(pat);

        using var agentClient = baseFactory.CreateClient();
        agentClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", pat.Secret);
        Assert.Equal(HttpStatusCode.Unauthorized, (await agentClient.GetAsync($"/api/university/flashcards/{detail.Id}")).StatusCode);

        var del = await client.DeleteAsync($"/api/university/flashcards/{detail.Id}");
        Assert.Equal(HttpStatusCode.NoContent, del.StatusCode);

        var afterDel = await client.GetFromJsonAsync<List<UniversityFlashcardDeckSummaryDto>>($"/api/university/courses/{course.Id}/flashcards");
        Assert.NotNull(afterDel);
        Assert.Empty(afterDel);
    }

    [Fact]
    public async Task FlashcardAttempt_LinkedToUniItem_MapsAllFourFsrsScoreBands_UpdatesMasteryAndLogsReview()
    {
        var now = DateTimeOffset.UtcNow;
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();

        var session = await (await client.PostAsJsonAsync(
            "/api/auth/setup",
            new SetupRequest("andras", "andras@atrium.local", "András", OwnerPassword)))
            .Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);

        var course = await (await client.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest("Algorithms", "CS201", "2026 Fall", null, null, 5, "#3b6ea5", "active", null,
                [new CreateActivityRequest("lecture", "Lectures")])))
            .Content.ReadFromJsonAsync<UniversityCourseDto>();
        Assert.NotNull(course);
        var activityId = course.Activities[0].Id;

        var bands = new (string Label, int MasteredCount, FsrsRating ExpectedRating)[]
        {
            ("AgainBand", 5, FsrsRating.Again), // 50% < 60%
            ("HardBand", 7, FsrsRating.Hard),   // 70% in 60-79%
            ("GoodBand", 8, FsrsRating.Good),   // 80% in 80-94%
            ("EasyBand", 10, FsrsRating.Easy),  // 100% >= 95%
        };

        var nextReviewTimes = new Dictionary<FsrsRating, DateTimeOffset>();

        foreach (var (label, masteredCount, expectedRating) in bands)
        {
            var item = await (await client.PostAsJsonAsync(
                $"/api/university/activities/{activityId}/items",
                new CreateActivityItemRequest(label, null, null, null, null, null)))
                .Content.ReadFromJsonAsync<UniversityActivityItemDto>();
            Assert.NotNull(item);

            Guid deckId;
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var deck = new UniversityFlashcardDeck
                {
                    Id = Guid.NewGuid(),
                    UserId = session.User.Id,
                    CourseId = course.Id,
                    UniversityActivityItemId = item.Id,
                    Title = $"Deck {label}",
                    CardsJson = "[]",
                    CardCount = 10,
                    CreatedAt = now,
                    UpdatedAt = now,
                };
                db.UniversityFlashcardDecks.Add(deck);
                await db.SaveChangesAsync();
                deckId = deck.Id;
            }

            var res = await client.PostAsJsonAsync(
                $"/api/flashcards/{deckId}/attempt",
                new RecordFlashcardAttemptRequest(masteredCount));
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);

            var updated = await res.Content.ReadFromJsonAsync<UniversityFlashcardDeckSummaryDto>();
            Assert.NotNull(updated);
            Assert.Equal(1, updated.AttemptCount);
            Assert.Equal(masteredCount, updated.LastMasteredCount);
            Assert.NotNull(updated.MasteryUpdate);
            Assert.Equal(LearningConstants.MasteryTargetUniItem, updated.MasteryUpdate!.TargetKind);
            Assert.Equal(item.Id, updated.MasteryUpdate.TargetId);
            Assert.Equal(expectedRating.ToString(), updated.MasteryUpdate.Rating);
            Assert.True(updated.MasteryUpdate.MasteryPercent > 0m);
            Assert.NotNull(updated.MasteryUpdate.NextReviewAt);
            nextReviewTimes[expectedRating] = updated.MasteryUpdate.NextReviewAt!.Value;

            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var state = await db.TopicMasteryStates.SingleAsync(s =>
                    s.UserId == session.User.Id
                    && s.TargetKind == LearningConstants.MasteryTargetUniItem
                    && s.TargetId == item.Id);
                Assert.True(state.FsrsStability > 0d);
                Assert.Equal(1, state.FsrsReps);
                Assert.Equal(updated.MasteryUpdate.NextReviewAt, state.NextReviewAt);

                var log = await db.FsrsReviewLogs.SingleAsync(l =>
                    l.UserId == session.User.Id
                    && l.TargetKind == LearningConstants.MasteryTargetUniItem
                    && l.TargetId == item.Id);
                Assert.Equal("flashcard_deck", log.SourceKind);
                Assert.Equal(deckId, log.SourceId);
                Assert.Equal((int)expectedRating, log.Rating);
            }
        }

        Assert.True(nextReviewTimes[FsrsRating.Again] < nextReviewTimes[FsrsRating.Hard]);
        Assert.True(nextReviewTimes[FsrsRating.Hard] < nextReviewTimes[FsrsRating.Good]);
        Assert.True(nextReviewTimes[FsrsRating.Good] < nextReviewTimes[FsrsRating.Easy]);
    }

    [Fact]
    public async Task FlashcardAttempt_LinkedToLearningTopic_UpdatesFsrsMasteryAndLogsReview()
    {
        var now = DateTimeOffset.UtcNow;
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();

        var session = await (await client.PostAsJsonAsync(
            "/api/auth/setup",
            new SetupRequest("andras", "andras@atrium.local", "András", OwnerPassword)))
            .Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);

        var curriculum = await (await client.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest("Rust Mastery", Modules: [new CreateCurriculumModuleInput("Basics")])))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(curriculum);
        var moduleId = curriculum.Modules[0].Id;

        var topic = await (await client.PostAsJsonAsync(
            $"/api/learning/modules/{moduleId}/topics",
            new CreateLearningTopicRequest("Ownership & Borrowing")))
            .Content.ReadFromJsonAsync<LearningTopicDto>();
        Assert.NotNull(topic);

        Guid deckId;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var deck = new UniversityFlashcardDeck
            {
                Id = Guid.NewGuid(),
                UserId = session.User.Id,
                LearningCurriculumId = curriculum.Id,
                LearningTopicId = topic.Id,
                Title = "Ownership Deck",
                CardsJson = "[]",
                CardCount = 10,
                CreatedAt = now,
                UpdatedAt = now,
            };
            db.UniversityFlashcardDecks.Add(deck);
            await db.SaveChangesAsync();
            deckId = deck.Id;
        }

        var res = await client.PostAsJsonAsync(
            $"/api/flashcards/{deckId}/attempt",
            new RecordFlashcardAttemptRequest(8));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        var updated = await res.Content.ReadFromJsonAsync<UniversityFlashcardDeckSummaryDto>();
        Assert.NotNull(updated);
        Assert.NotNull(updated.MasteryUpdate);
        Assert.Equal(LearningConstants.MasteryTargetLearningTopic, updated.MasteryUpdate!.TargetKind);
        Assert.Equal(topic.Id, updated.MasteryUpdate.TargetId);
        Assert.Equal(nameof(FsrsRating.Good), updated.MasteryUpdate.Rating);
        Assert.NotNull(updated.MasteryUpdate.NextReviewAt);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var log = await db.FsrsReviewLogs.SingleAsync(l =>
                l.UserId == session.User.Id
                && l.TargetKind == LearningConstants.MasteryTargetLearningTopic
                && l.TargetId == topic.Id);
            Assert.Equal("flashcard_deck", log.SourceKind);
            Assert.Equal(deckId, log.SourceId);
            Assert.Equal((int)FsrsRating.Good, log.Rating);
        }
    }

    [Fact]
    public async Task FlashcardAttempt_UnlinkedDeck_RecordsStatsWithoutOrphanMasteryOrLogs()
    {
        var now = DateTimeOffset.UtcNow;
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();

        var session = await (await client.PostAsJsonAsync(
            "/api/auth/setup",
            new SetupRequest("andras", "andras@atrium.local", "András", OwnerPassword)))
            .Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(session);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);

        Guid deckId;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var deck = new UniversityFlashcardDeck
            {
                Id = Guid.NewGuid(),
                UserId = session.User.Id,
                Title = "Standalone Deck",
                CardsJson = "[]",
                CardCount = 5,
                CreatedAt = now,
                UpdatedAt = now,
            };
            db.UniversityFlashcardDecks.Add(deck);
            await db.SaveChangesAsync();
            deckId = deck.Id;
        }

        var res = await client.PostAsJsonAsync(
            $"/api/flashcards/{deckId}/attempt",
            new RecordFlashcardAttemptRequest(4));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        var updated = await res.Content.ReadFromJsonAsync<UniversityFlashcardDeckSummaryDto>();
        Assert.NotNull(updated);
        Assert.Equal(1, updated.AttemptCount);
        Assert.Equal(4, updated.LastMasteredCount);
        Assert.Equal(4, updated.BestMasteredCount);
        Assert.Null(updated.MasteryUpdate);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(0, await db.TopicMasteryStates.CountAsync(s => s.UserId == session.User.Id));
            Assert.Equal(0, await db.FsrsReviewLogs.CountAsync(l => l.UserId == session.User.Id));
        }
    }
}

using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Chat;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Knowledge;
using Atrium.Api.Learning;
using Atrium.Api.Notes;
using Atrium.Api.Storage;
using Atrium.Api.University;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class LearnSessionEndpointsTests
{
    private const string OwnerPassword = "Atrium-Owner-Pass-2026!";
    private const string MemberPassword = "Atrium-Member-Pass-2026!";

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

    private static ClaimsPrincipal BuildPatPrincipal(Guid userId, params string[] scopes)
    {
        var claims = new List<Claim>
        {
            new("sub", userId.ToString()),
            new(AuthConstants.AuthTypeClaim, AuthConstants.PatAuthType),
        };
        foreach (var s in scopes)
        {
            claims.Add(new Claim(AuthConstants.ScopeClaim, s));
        }

        return new ClaimsPrincipal(new ClaimsIdentity(claims, AuthConstants.PatScheme));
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

    [Fact]
    public async Task CreateListGetSwitchPage_ValidatesMultiSourceScope_AndEnforcesUserIsolation()
    {
        using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        using var memberClient = factory.CreateClient();
        await SetupOwnerAsync(ownerClient);
        await CreateInvitedMemberAsync(ownerClient, memberClient);

        var (courseA, lecture1) = await CreateCourseWithLectureAsync(ownerClient, "Algorithms", "CS201", "Dynamic Programming");
        var (memberCourse, _) = await CreateCourseWithLectureAsync(memberClient, "Biology", "BIO101", "Cell Division");

        var curr = await (await ownerClient.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest(
                "Systems Rust",
                Modules: [new CreateCurriculumModuleInput("Ownership", Topics: [new CreateCurriculumTopicInput("Borrow Checker")])])))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(curr);
        var topicId = curr.Modules[0].Topics[0].Id;

        var memberCurr = await (await memberClient.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest(
                "Member Curr",
                Modules: [new CreateCurriculumModuleInput("M1", Topics: [new CreateCurriculumTopicInput("Member Topic")])])))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(memberCurr);
        var foreignTopicId = memberCurr.Modules[0].Topics[0].Id;

        // Empty scope rejected
        var emptyRes = await ownerClient.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(new LearnScopeDto([], [], [], [], null, AllowWebSearch: true)));
        Assert.Equal(HttpStatusCode.BadRequest, emptyRes.StatusCode);

        // Foreign course/topic rejected with 404
        var foreignCourseRes = await ownerClient.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(new LearnScopeDto([memberCourse.Id], [], [], [])));
        Assert.Equal(HttpStatusCode.NotFound, foreignCourseRes.StatusCode);

        var foreignTopicRes = await ownerClient.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(new LearnScopeDto([], [], [], [foreignTopicId])));
        Assert.Equal(HttpStatusCode.NotFound, foreignTopicRes.StatusCode);

        // Create multi-source session with deduplication
        var createRes = await ownerClient.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(
                new LearnScopeDto(
                    [courseA.Id, courseA.Id],
                    [lecture1.Id],
                    [],
                    [topicId],
                    AllowWebSearch: true)));
        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
        var created = await createRes.Content.ReadFromJsonAsync<LearnSessionDetailDto>();
        Assert.NotNull(created);
        Assert.Equal(LearnConstants.StageIntake, created.Stage);
        Assert.Single(created.Scope.CourseIds);
        Assert.Single(created.Scope.ActivityItemIds);
        Assert.Single(created.Scope.TopicIds);
        Assert.True(created.Scope.AllowWebSearch);
        Assert.Equal(3, created.SourceLabels.Count);
        Assert.Contains(created.SourceLabels, l => l.Kind == "course" && l.Id == courseA.Id && l.Label == "CS201 · Algorithms");
        Assert.Contains(created.SourceLabels, l => l.Kind == "activity_item" && l.Id == lecture1.Id && l.Label == "CS201 · Dynamic Programming");
        Assert.Contains(created.SourceLabels, l => l.Kind == "topic" && l.Id == topicId && l.Label == "Systems Rust · Borrow Checker");
        Assert.Empty(created.Pages);

        // List filters by courseId, activityItemId, and topicId
        var byCourse = await ownerClient.GetFromJsonAsync<List<LearnSessionSummaryDto>>($"/api/learn/sessions?courseId={courseA.Id}");
        Assert.NotNull(byCourse);
        Assert.Single(byCourse);
        Assert.Equal(created.Id, byCourse[0].Id);

        var byLecture = await ownerClient.GetFromJsonAsync<List<LearnSessionSummaryDto>>($"/api/learn/sessions?activityItemId={lecture1.Id}");
        Assert.NotNull(byLecture);
        Assert.Single(byLecture);

        var byTopic = await ownerClient.GetFromJsonAsync<List<LearnSessionSummaryDto>>($"/api/learn/sessions?topicId={topicId}");
        Assert.NotNull(byTopic);
        Assert.Single(byTopic);

        var byOtherCurriculum = await ownerClient.GetFromJsonAsync<List<LearnSessionSummaryDto>>($"/api/learn/sessions?curriculumId={Guid.NewGuid()}");
        Assert.NotNull(byOtherCurriculum);
        Assert.Empty(byOtherCurriculum);

        // Seed 2 pages and switch page
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;
            db.LearnPages.AddRange(
                new LearnPage { Id = Guid.NewGuid(), LearnSessionId = created.Id, PageIndex = 0, Title = "Page 1", Objective = "Obj 1", Status = "active", UpdatedAt = now },
                new LearnPage { Id = Guid.NewGuid(), LearnSessionId = created.Id, PageIndex = 1, Title = "Page 2", Objective = "Obj 2", Status = "pending", UpdatedAt = now });
            await db.SaveChangesAsync();
        }

        var patchRes = await ownerClient.PatchAsJsonAsync(
            $"/api/learn/sessions/{created.Id}/page",
            new UpdateLearnActivePageRequest(1));
        Assert.Equal(HttpStatusCode.OK, patchRes.StatusCode);
        var switched = await patchRes.Content.ReadFromJsonAsync<LearnSessionDetailDto>();
        Assert.NotNull(switched);
        Assert.Equal(1, switched.CurrentPageIndex);

        var badPatchRes = await ownerClient.PatchAsJsonAsync(
            $"/api/learn/sessions/{created.Id}/page",
            new UpdateLearnActivePageRequest(5));
        Assert.Equal(HttpStatusCode.BadRequest, badPatchRes.StatusCode);

        // User 2 isolation
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.GetAsync($"/api/learn/sessions/{created.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.PatchAsJsonAsync($"/api/learn/sessions/{created.Id}/page", new UpdateLearnActivePageRequest(0))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.DeleteAsync($"/api/learn/sessions/{created.Id}")).StatusCode);
    }

    [Fact]
    public async Task ChatThreads_HideLearnSessions_AndRefuseDirectDeleteWith409()
    {
        using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        var owner = await SetupOwnerAsync(ownerClient);

        Guid regularThreadId = Guid.NewGuid();
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;
            db.ChatThreads.Add(new ChatThread
            {
                Id = regularThreadId,
                UserId = owner.User.Id,
                Title = "Regular Chat",
                CreatedAt = now,
                UpdatedAt = now,
            });
            await db.SaveChangesAsync();
        }

        var createLearnRes = await ownerClient.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(new LearnScopeDto([], [], [], [], "Category Theory", AllowWebSearch: true)));
        Assert.Equal(HttpStatusCode.Created, createLearnRes.StatusCode);
        var learnSession = await createLearnRes.Content.ReadFromJsonAsync<LearnSessionDetailDto>();
        Assert.NotNull(learnSession);

        var threads = await ownerClient.GetFromJsonAsync<List<ChatThreadSummaryDto>>("/api/chat/threads");
        Assert.NotNull(threads);
        Assert.Single(threads);
        Assert.Equal(regularThreadId, threads[0].Id);
        Assert.DoesNotContain(threads, t => t.Id == learnSession.ChatThreadId);

        var deleteThreadRes = await ownerClient.DeleteAsync($"/api/chat/threads/{learnSession.ChatThreadId}");
        Assert.Equal(HttpStatusCode.Conflict, deleteThreadRes.StatusCode);

        // Verify LearnSession still exists intact
        var getLearnRes = await ownerClient.GetAsync($"/api/learn/sessions/{learnSession.Id}");
        Assert.Equal(HttpStatusCode.OK, getLearnRes.StatusCode);
    }

    [Fact]
    public async Task DeleteLearnSession_CascadesThreadAndPages_PreservesReferenceNoteAndQuizzes()
    {
        using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        var owner = await SetupOwnerAsync(ownerClient);

        var learnRes = await ownerClient.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(new LearnScopeDto([], [], [], [], "Fourier Series", AllowWebSearch: true)));
        Assert.Equal(HttpStatusCode.Created, learnRes.StatusCode);
        var session = await learnRes.Content.ReadFromJsonAsync<LearnSessionDetailDto>();
        Assert.NotNull(session);

        // Upload a chat attachment and bind it to the Learn session thread
        using var form = new MultipartFormDataContent();
        var fileBytes = new ByteArrayContent(Encoding.UTF8.GetBytes("Fourier notes text"));
        fileBytes.Headers.ContentType = new MediaTypeHeaderValue("text/plain");
        form.Add(fileBytes, "file", "fourier.txt");
        var uploadRes = await ownerClient.PostAsync("/api/chat/attachments", form);
        Assert.Equal(HttpStatusCode.Created, uploadRes.StatusCode);
        var chatAtt = await uploadRes.Content.ReadFromJsonAsync<ChatAttachmentDto>();
        Assert.NotNull(chatAtt);

        Guid noteId;
        Guid quizId;
        Guid deckId;
        string attStorageKey;

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var writeService = scope.ServiceProvider.GetRequiredService<KnowledgeWriteService>();
            var now = DateTimeOffset.UtcNow;

            var note = new Note
            {
                Id = Guid.NewGuid(),
                UserId = owner.User.Id,
                Title = "Fourier Reference Note",
                Content = "# Fourier Series\nSaved reference.",
                ContentHash = "hash-fourier",
                CreatedAt = now,
                UpdatedAt = now,
            };
            db.Notes.Add(note);
            noteId = note.Id;

            db.LearnPages.Add(new LearnPage
            {
                Id = Guid.NewGuid(),
                LearnSessionId = session.Id,
                PageIndex = 0,
                Title = "Periodic Functions",
                Objective = "Understand basis orthogonality.",
                Status = "completed",
                MarkdownContent = "# Periodic Functions",
                UpdatedAt = now,
            });

            var msg = new ChatMessageEntity
            {
                Id = Guid.NewGuid(),
                ThreadId = session.ChatThreadId,
                UserId = owner.User.Id,
                Role = "user",
                Content = "Explain orthogonality",
                LearnPageIndex = 0,
                LearnEventKind = LearnConstants.EventSideQuestion,
                CreatedAt = now,
            };
            db.ChatMessages.Add(msg);

            var attEntity = await db.ChatAttachments.FirstAsync(a => a.Id == chatAtt.Id);
            attEntity.ThreadId = session.ChatThreadId;
            attEntity.MessageId = msg.Id;
            attStorageKey = attEntity.StorageKey;

            var sessionEntity = await db.LearnSessions.FirstAsync(s => s.Id == session.Id);
            sessionEntity.SavedReferenceNoteId = noteId;
            await db.SaveChangesAsync();

            var ownerPrincipal = BuildPatPrincipal(owner.User.Id, "learning:write");
            var quizRes = await writeService.CreateQuizAsync(
                ownerPrincipal,
                true,
                null,
                null,
                "Fourier Verification",
                null,
                [new QuizQuestionDto("Q1", ["Yes", "No"], 0, "Exp")],
                CancellationToken.None,
                learnSessionId: session.Id,
                purpose: "verification");
            Assert.True(quizRes.IsSuccess);
            quizId = quizRes.Value!.Id;

            var deckRes = await writeService.CreateFlashcardDeckAsync(
                ownerPrincipal,
                true,
                null,
                null,
                "Fourier Flashcards",
                null,
                [new FlashcardItemDto("Orthogonality", "Inner product is zero.")],
                CancellationToken.None,
                learnSessionId: session.Id);
            Assert.True(deckRes.IsSuccess);
            deckId = deckRes.Value!.Id;
        }

        var delRes = await ownerClient.DeleteAsync($"/api/learn/sessions/{session.Id}?removeGraphLinks=false");
        Assert.Equal(HttpStatusCode.NoContent, delRes.StatusCode);

        // Session, pages, thread, messages, and chat attachment storage files are gone
        Assert.Equal(HttpStatusCode.NotFound, (await ownerClient.GetAsync($"/api/learn/sessions/{session.Id}")).StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var storage = scope.ServiceProvider.GetRequiredService<IAttachmentStorage>();
            Assert.Empty(await db.LearnPages.Where(p => p.LearnSessionId == session.Id).ToListAsync());
            Assert.Null(await db.ChatThreads.FirstOrDefaultAsync(t => t.Id == session.ChatThreadId));
            Assert.Empty(await db.ChatMessages.Where(m => m.ThreadId == session.ChatThreadId).ToListAsync());
            Assert.Empty(await db.ChatAttachments.Where(a => a.Id == chatAtt.Id).ToListAsync());
            Assert.Null(await storage.OpenReadAsync(attStorageKey, CancellationToken.None));
        }

        // Saved Reference Note, Quiz, and Flashcards are preserved with LearnSessionId == null
        var preservedNoteRes = await ownerClient.GetAsync($"/api/notes/{noteId}");
        Assert.Equal(HttpStatusCode.OK, preservedNoteRes.StatusCode);

        var preservedQuiz = await ownerClient.GetFromJsonAsync<UniversityQuizDetailDto>($"/api/quizzes/{quizId}");
        Assert.NotNull(preservedQuiz);
        Assert.Null(preservedQuiz.LearnSessionId);

        var preservedDeck = await ownerClient.GetFromJsonAsync<UniversityFlashcardDeckDetailDto>($"/api/flashcards/{deckId}");
        Assert.NotNull(preservedDeck);
        Assert.Null(preservedDeck.LearnSessionId);
    }

    [Fact]
    public async Task PatListGetSessions_EnforcesLearningRead_AndShowsOnlyCompletedSessions()
    {
        using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        var owner = await SetupOwnerAsync(ownerClient);

        var activeRes = await ownerClient.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(new LearnScopeDto([], [], [], [], "Active Topic")));
        Assert.Equal(HttpStatusCode.Created, activeRes.StatusCode);
        var activeSession = await activeRes.Content.ReadFromJsonAsync<LearnSessionDetailDto>();
        Assert.NotNull(activeSession);

        var completedPublicRes = await ownerClient.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(new LearnScopeDto([], [], [], [], "Completed Public Topic")));
        Assert.Equal(HttpStatusCode.Created, completedPublicRes.StatusCode);
        var completedPublic = await completedPublicRes.Content.ReadFromJsonAsync<LearnSessionDetailDto>();
        Assert.NotNull(completedPublic);

        var completedPrivateRes = await ownerClient.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(new LearnScopeDto([], [], [], [], "Completed Private Topic")));
        Assert.Equal(HttpStatusCode.Created, completedPrivateRes.StatusCode);
        var completedPrivate = await completedPrivateRes.Content.ReadFromJsonAsync<LearnSessionDetailDto>();
        Assert.NotNull(completedPrivate);

        Guid publicNoteId;
        Guid privateNoteId;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTimeOffset.UtcNow;

            var pubNote = new Note
            {
                Id = Guid.NewGuid(),
                UserId = owner.User.Id,
                Title = "Public Reference",
                Content = "# Public",
                ContentHash = "pub",
                AllowAgentRead = true,
                CreatedAt = now,
                UpdatedAt = now,
            };
            var privNote = new Note
            {
                Id = Guid.NewGuid(),
                UserId = owner.User.Id,
                Title = "Private Reference",
                Content = "# Secret",
                ContentHash = "priv",
                AllowAgentRead = false,
                CreatedAt = now,
                UpdatedAt = now,
            };
            db.Notes.AddRange(pubNote, privNote);
            publicNoteId = pubNote.Id;
            privateNoteId = privNote.Id;

            var sPub = await db.LearnSessions.FirstAsync(s => s.Id == completedPublic.Id);
            sPub.Stage = LearnConstants.StageCompleted;
            sPub.SavedReferenceNoteId = publicNoteId;

            var sPriv = await db.LearnSessions.FirstAsync(s => s.Id == completedPrivate.Id);
            sPriv.Stage = LearnConstants.StageCompleted;
            sPriv.SavedReferenceNoteId = privateNoteId;

            await db.SaveChangesAsync();
        }

        // Create PAT without learning:read and PAT with learning:read
        var noScopeTok = await (await ownerClient.PostAsJsonAsync(
            "/api/account/tokens",
            new CreateAgentTokenRequest("No Learn Read", ["notes:read"])))
            .Content.ReadFromJsonAsync<CreateAgentTokenResponse>();
        Assert.NotNull(noScopeTok);

        var learnReadTok = await (await ownerClient.PostAsJsonAsync(
            "/api/account/tokens",
            new CreateAgentTokenRequest("Learn Reader", ["learning:read"])))
            .Content.ReadFromJsonAsync<CreateAgentTokenResponse>();
        Assert.NotNull(learnReadTok);

        using var patNoScopeClient = factory.CreateClient();
        patNoScopeClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", noScopeTok.Secret);
        Assert.Equal(HttpStatusCode.Forbidden, (await patNoScopeClient.GetAsync("/api/learn/sessions")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await patNoScopeClient.GetAsync($"/api/learn/sessions/{completedPublic.Id}")).StatusCode);

        using var patLearnClient = factory.CreateClient();
        patLearnClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", learnReadTok.Secret);

        // PAT cannot hit interactive write endpoints (HumanJwtOnlyPolicy)
        var patPostRes = await patLearnClient.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(new LearnScopeDto([], [], [], [], "Blocked")));
        Assert.Equal(HttpStatusCode.Unauthorized, patPostRes.StatusCode);

        var patList = await patLearnClient.GetFromJsonAsync<List<LearnSessionSummaryDto>>("/api/learn/sessions");
        Assert.NotNull(patList);
        Assert.Equal(2, patList.Count);
        Assert.DoesNotContain(patList, s => s.Id == activeSession.Id);

        var pubSummary = Assert.Single(patList, s => s.Id == completedPublic.Id);
        Assert.Equal(publicNoteId, pubSummary.SavedReferenceNoteId);

        var privSummary = Assert.Single(patList, s => s.Id == completedPrivate.Id);
        Assert.Null(privSummary.SavedReferenceNoteId);

        // Active session detail returns 404 to PAT; completed detail masks private note ID
        Assert.Equal(HttpStatusCode.NotFound, (await patLearnClient.GetAsync($"/api/learn/sessions/{activeSession.Id}")).StatusCode);

        var privDetail = await patLearnClient.GetFromJsonAsync<LearnSessionDetailDto>($"/api/learn/sessions/{completedPrivate.Id}");
        Assert.NotNull(privDetail);
        Assert.Null(privDetail.SavedReferenceNoteId);
    }

    [Fact]
    public async Task KnowledgeWriteService_RejectsForeignLearnSessionId_OnQuizAndFlashcardCreation()
    {
        using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        using var memberClient = factory.CreateClient();
        var owner = await SetupOwnerAsync(ownerClient);
        var member = await CreateInvitedMemberAsync(ownerClient, memberClient);

        var memberSessionRes = await memberClient.PostAsJsonAsync(
            "/api/learn/sessions",
            new CreateLearnSessionRequest(new LearnScopeDto([], [], [], [], "Member Session")));
        Assert.Equal(HttpStatusCode.Created, memberSessionRes.StatusCode);
        var memberSession = await memberSessionRes.Content.ReadFromJsonAsync<LearnSessionDetailDto>();
        Assert.NotNull(memberSession);

        using var scope = factory.Services.CreateScope();
        var writeService = scope.ServiceProvider.GetRequiredService<KnowledgeWriteService>();
        var ownerPrincipal = BuildPatPrincipal(owner.User.Id, "learning:write");

        var quizRes = await writeService.CreateQuizAsync(
            ownerPrincipal,
            true,
            null,
            null,
            "Hijack Quiz",
            null,
            [new QuizQuestionDto("Q1", ["A", "B"], 0, "Exp")],
            CancellationToken.None,
            learnSessionId: memberSession.Id);
        Assert.Equal(404, quizRes.StatusCode);

        var deckRes = await writeService.CreateFlashcardDeckAsync(
            ownerPrincipal,
            true,
            null,
            null,
            "Hijack Deck",
            null,
            [new FlashcardItemDto("Front", "Back")],
            CancellationToken.None,
            learnSessionId: memberSession.Id);
        Assert.Equal(404, deckRes.StatusCode);
    }
}

using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Learning;
using Atrium.Api.University;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class StudyNextEndpointsTests
{
    private const string OwnerPassword = "Atrium-Owner-Pass-2026!";
    private static readonly JsonSerializerOptions TestJsonOptions = new(JsonSerializerDefaults.Web);

    private sealed class MutableTimeProvider(DateTimeOffset initialUtc) : TimeProvider
    {
        private DateTimeOffset _utcNow = initialUtc;
        public override DateTimeOffset GetUtcNow() => _utcNow;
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

    private static async Task<UniversityActivityItemDto> CreateItemAsync(
        HttpClient client,
        Guid activityId,
        string title,
        DateTimeOffset? startAt = null,
        string? attendanceStatus = null)
    {
        var schedule = startAt.HasValue
            ? new ActivityItemScheduleInput(startAt.Value, startAt.Value.AddHours(1))
            : null;
        var res = await client.PostAsJsonAsync(
            $"/api/university/activities/{activityId}/items",
            new CreateActivityItemRequest(title, AttendanceStatus: attendanceStatus, Schedule: schedule));
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        var item = await res.Content.ReadFromJsonAsync<UniversityActivityItemDto>();
        Assert.NotNull(item);
        return item;
    }

    [Fact]
    public async Task StudyNext_ReturnsUpcomingExams_Deadlines_AndRoutingMetadata_AcrossAllFourStates()
    {
        var now = new DateTimeOffset(2026, 4, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        await using var baseFactory = new TestAppFactory();
        using var factory = baseFactory.WithWebHostBuilder(builder =>
        {
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<TimeProvider>();
                services.AddSingleton<TimeProvider>(clock);
            });
        });
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);

        // Create active course
        var courseRes = await client.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest("Algorithms", Code: "CS201", Color: "#3b82f6", Semester: "2026-Spring", TargetMasteryPercent: 80));
        Assert.Equal(HttpStatusCode.Created, courseRes.StatusCode);
        var course = await courseRes.Content.ReadFromJsonAsync<UniversityCourseDto>();
        Assert.NotNull(course);

        var lectureAct = (await (await client.PostAsJsonAsync(
            $"/api/university/courses/{course.Id}/activities",
            new CreateActivityRequest("lecture", "Lectures")))
            .Content.ReadFromJsonAsync<UniversityCourseActivityDto>())!;
        var midtermAct = (await (await client.PostAsJsonAsync(
            $"/api/university/courses/{course.Id}/activities",
            new CreateActivityRequest("midterm", "Midterm")))
            .Content.ReadFromJsonAsync<UniversityCourseActivityDto>())!;
        var hwAct = (await (await client.PostAsJsonAsync(
            $"/api/university/courses/{course.Id}/activities",
            new CreateActivityRequest("homework_assignment", "Homework")))
            .Content.ReadFromJsonAsync<UniversityCourseActivityDto>())!;

        // 4 past lectures covering all 4 routing branches
        var lec1Quiz = await CreateItemAsync(client, lectureAct.Id, "L1: Sorting", now.AddDays(-5), "attended");
        var lec2Empty = await CreateItemAsync(client, lectureAct.Id, "L2: Graphs", now.AddDays(-4), "attended");
        var lec3NoteOnly = await CreateItemAsync(client, lectureAct.Id, "L3: Trees", now.AddDays(-3), "attended");
        var lec4LearnDone = await CreateItemAsync(client, lectureAct.Id, "L4: Dynamic Programming", now.AddDays(-2), "attended");

        // Imminent midterm in 3 days (surfaces in UpcomingExams + Whole-Exam Practice)
        var midterm = await CreateItemAsync(client, midtermAct.Id, "Midterm 1", now.AddDays(3));

        // Upcoming homework deadline in 2 days
        var hw = await CreateItemAsync(client, hwAct.Id, "HW 1: Divide & Conquer", now.AddDays(2));

        // Seed quiz on L1, linked note on L3, attachment + prior LearnSession on L4
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

            db.UniversityQuizzes.Add(new UniversityQuiz
            {
                Id = Guid.NewGuid(),
                UserId = owner.User.Id,
                CourseId = course.Id,
                UniversityActivityItemId = lec1Quiz.Id,
                Title = "Sorting Quiz",
                QuestionsJson = "[]",
                QuestionCount = 1,
                CreatedAt = now.AddDays(-1),
                UpdatedAt = now.AddDays(-1),
            });

            db.Notes.Add(new Note
            {
                Id = Guid.NewGuid(),
                UserId = owner.User.Id,
                UniversityCourseId = course.Id,
                UniversityActivityItemId = lec3NoteOnly.Id,
                Title = "Trees Lecture Notes",
                Content = "# Binary Trees",
                ContentHash = "hash-trees",
                CreatedAt = now.AddDays(-2),
                UpdatedAt = now.AddDays(-2),
            });

            db.Attachments.Add(new Attachment
            {
                Id = Guid.NewGuid(),
                UserId = owner.User.Id,
                UniversityCourseId = course.Id,
                UniversityActivityItemId = lec4LearnDone.Id,
                FileName = "dp-slides.pdf",
                ContentType = "application/pdf",
                SizeBytes = 1024,
                StorageKey = "test/dp-slides.pdf",
                Sha256 = "abc123",
                CreatedAt = now.AddDays(-1),
            });

            var threadId = Guid.NewGuid();
            db.ChatThreads.Add(new ChatThread
            {
                Id = threadId,
                UserId = owner.User.Id,
                Title = "Learn DP",
                CreatedAt = now.AddDays(-1),
                UpdatedAt = now.AddDays(-1),
            });

            db.LearnSessions.Add(new LearnSession
            {
                Id = Guid.NewGuid(),
                UserId = owner.User.Id,
                ChatThreadId = threadId,
                Title = "Learn DP",
                Stage = "completed",
                ScopeJson = JsonSerializer.Serialize(
                    new LearnScopeDto([course.Id], [lec4LearnDone.Id], [], []),
                    TestJsonOptions),
                CreatedAt = now.AddDays(-1),
                UpdatedAt = now.AddDays(-1),
            });

            await db.SaveChangesAsync();
        }

        // Fetch Study Next payload
        var res = await client.GetAsync("/api/learning/study-next?limit=10");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var payload = await res.Content.ReadFromJsonAsync<StudyNextResponseDto>();
        Assert.NotNull(payload);

        // 1. Upcoming Exams
        var exam = Assert.Single(payload.UpcomingExams);
        Assert.Equal(midterm.Id, exam.ExamItemId);
        Assert.Equal(course.Id, exam.CourseId);
        Assert.Equal(3, exam.DaysRemaining);
        Assert.Equal(80, exam.TargetMasteryPercent);
        Assert.Equal(4, exam.CoveredItemCount);
        Assert.Equal(4, exam.UnassessedCount);

        // 2. Upcoming Deadlines
        var deadline = Assert.Single(payload.UpcomingDeadlines);
        Assert.Equal(hw.Id, deadline.ItemId);
        Assert.False(deadline.EffectiveIsCompleted);

        // 3. Routing metadata across all 4 lecture states + whole-exam practice
        var rec1 = Assert.Single(payload.Recommendations, r => r.TargetId == lec1Quiz.Id);
        Assert.NotNull(rec1.QuizId);

        var rec2 = Assert.Single(payload.Recommendations, r => r.TargetId == lec2Empty.Id);
        Assert.Null(rec2.QuizId);
        Assert.Null(rec2.FlashcardDeckId);
        Assert.False(rec2.HasStudyMaterials);
        Assert.False(rec2.HasPriorLearnSession);

        var rec3 = Assert.Single(payload.Recommendations, r => r.TargetId == lec3NoteOnly.Id);
        Assert.Null(rec3.QuizId);
        Assert.Null(rec3.FlashcardDeckId);
        Assert.True(rec3.HasStudyMaterials);
        Assert.False(rec3.HasPriorLearnSession);

        var rec4 = Assert.Single(payload.Recommendations, r => r.TargetId == lec4LearnDone.Id);
        Assert.Null(rec4.QuizId);
        Assert.Null(rec4.FlashcardDeckId);
        Assert.True(rec4.HasStudyMaterials);
        Assert.True(rec4.HasPriorLearnSession);

        var wholeExam = Assert.Single(payload.Recommendations, r => r.IsWholeExamPractice && r.TargetId == midterm.Id);
        Assert.True(wholeExam.HasStudyMaterials);
        Assert.False(wholeExam.HasPriorLearnSession);

        // 4. Inline deadline completion removes it from Study Next
        var completeRes = await client.PatchAsJsonAsync(
            $"/api/university/items/{hw.Id}/completion",
            new { isCompleted = true });
        Assert.Equal(HttpStatusCode.OK, completeRes.StatusCode);

        var afterComplete = await client.GetFromJsonAsync<StudyNextResponseDto>("/api/learning/study-next?limit=10");
        Assert.NotNull(afterComplete);
        Assert.Empty(afterComplete.UpcomingDeadlines);
    }

    [Fact]
    public async Task StudyNext_IsStrictlyScopedToAuthenticatedUser()
    {
        var now = new DateTimeOffset(2026, 4, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        await using var baseFactory = new TestAppFactory();
        using var factory = baseFactory.WithWebHostBuilder(builder =>
        {
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<TimeProvider>();
                services.AddSingleton<TimeProvider>(clock);
            });
        });

        using var ownerClient = factory.CreateClient();
        await SetupOwnerAsync(ownerClient);

        // Owner creates course with lecture, midterm, and homework
        var course = (await (await ownerClient.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest("Physics", Code: "PHYS101", Color: "#ef4444", Semester: "2026-Spring")))
            .Content.ReadFromJsonAsync<UniversityCourseDto>())!;
        var lecAct = (await (await ownerClient.PostAsJsonAsync(
            $"/api/university/courses/{course.Id}/activities",
            new CreateActivityRequest("lecture", "Lectures")))
            .Content.ReadFromJsonAsync<UniversityCourseActivityDto>())!;
        var examAct = (await (await ownerClient.PostAsJsonAsync(
            $"/api/university/courses/{course.Id}/activities",
            new CreateActivityRequest("midterm", "Midterm")))
            .Content.ReadFromJsonAsync<UniversityCourseActivityDto>())!;
        var hwAct = (await (await ownerClient.PostAsJsonAsync(
            $"/api/university/courses/{course.Id}/activities",
            new CreateActivityRequest("homework_assignment", "Homework")))
            .Content.ReadFromJsonAsync<UniversityCourseActivityDto>())!;

        await CreateItemAsync(ownerClient, lecAct.Id, "Kinematics", now.AddDays(-2), "attended");
        await CreateItemAsync(ownerClient, examAct.Id, "Midterm 1", now.AddDays(4));
        await CreateItemAsync(ownerClient, hwAct.Id, "Problem Set 1", now.AddDays(2));

        // Invite and register a second household user
        var inviteRes = await ownerClient.PostAsJsonAsync("/api/account/invites", new CreateInviteRequest("member", 7));
        Assert.Equal(HttpStatusCode.Created, inviteRes.StatusCode);
        var invite = await inviteRes.Content.ReadFromJsonAsync<CreateInviteResponse>();
        Assert.NotNull(invite);

        using var memberClient = factory.CreateClient();
        var regRes = await memberClient.PostAsJsonAsync(
            "/api/auth/register",
            new RegisterWithInviteRequest(invite.Code, "member1", "member1@atrium.local", "Member One", "Member-Pass-2026!"));
        Assert.Equal(HttpStatusCode.OK, regRes.StatusCode);
        var memberSession = await regRes.Content.ReadFromJsonAsync<AuthSessionResponse>();
        Assert.NotNull(memberSession);
        memberClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", memberSession.AccessToken);

        var memberStudyNext = await memberClient.GetFromJsonAsync<StudyNextResponseDto>("/api/learning/study-next?limit=10");
        Assert.NotNull(memberStudyNext);
        Assert.Empty(memberStudyNext.UpcomingExams);
        Assert.Empty(memberStudyNext.UpcomingDeadlines);
        Assert.Empty(memberStudyNext.Recommendations);
    }

    [Fact]
    public async Task StudyNext_IncludesZeroScopeUpcomingExam_AndDoesNotFallbackCourseQuizToIndividualLecture()
    {
        var now = new DateTimeOffset(2026, 4, 10, 10, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(now);
        await using var baseFactory = new TestAppFactory();
        using var factory = baseFactory.WithWebHostBuilder(builder =>
        {
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<TimeProvider>();
                services.AddSingleton<TimeProvider>(clock);
            });
        });

        using var client = factory.CreateClient();
        await SetupOwnerAsync(client);

        // Course 1: Upcoming exam with 0 scope items (no lectures/practices/labs)
        var emptyExamCourse = (await (await client.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest("History", Code: "HIST101", Color: "#f59e0b", Semester: "2026-Spring")))
            .Content.ReadFromJsonAsync<UniversityCourseDto>())!;
        var emptyExamAct = (await (await client.PostAsJsonAsync(
            $"/api/university/courses/{emptyExamCourse.Id}/activities",
            new CreateActivityRequest("midterm", "Midterm")))
            .Content.ReadFromJsonAsync<UniversityCourseActivityDto>())!;
        var zeroScopeExam = await CreateItemAsync(client, emptyExamAct.Id, "History Midterm", now.AddDays(5));

        // Course 2: Course-level quiz + unassessed past lecture (no item-level quiz)
        var course = (await (await client.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest("Biology", Code: "BIO101", Color: "#10b981", Semester: "2026-Spring")))
            .Content.ReadFromJsonAsync<UniversityCourseDto>())!;
        var lecAct = (await (await client.PostAsJsonAsync(
            $"/api/university/courses/{course.Id}/activities",
            new CreateActivityRequest("lecture", "Lectures")))
            .Content.ReadFromJsonAsync<UniversityCourseActivityDto>())!;
        var lecture = await CreateItemAsync(client, lecAct.Id, "Cell Structure", now.AddDays(-2), "attended");

        // Create a course-level quiz (not linked to the lecture item)
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var userId = db.Users.Select(u => u.Id).First();
            db.UniversityQuizzes.Add(new UniversityQuiz
            {
                Id = Guid.NewGuid(),
                UserId = userId,
                CourseId = course.Id,
                UniversityActivityItemId = null,
                Title = "Biology Course Quiz",
                QuestionsJson = "[]",
                CreatedAt = now,
                UpdatedAt = now,
            });
            await db.SaveChangesAsync();
        }

        var studyNext = await client.GetFromJsonAsync<StudyNextResponseDto>("/api/learning/study-next?limit=10");
        Assert.NotNull(studyNext);

        // 0-scope upcoming exam must still appear in UpcomingExams
        var examDto = Assert.Single(studyNext.UpcomingExams, e => e.ExamItemId == zeroScopeExam.Id);
        Assert.Equal(0, examDto.CoveredItemCount);
        Assert.Equal(0m, examDto.CurrentAverageMasteryPercent);
        Assert.Equal(0m, examDto.ProjectedAverageMasteryPercent);

        // Course-level quiz must NOT hijack individual lecture recommendation's QuizId
        var lectureRec = Assert.Single(studyNext.Recommendations, r => r.TargetId == lecture.Id);
        Assert.Null(lectureRec.QuizId);
        Assert.Null(lectureRec.FlashcardDeckId);
    }
}

using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Learning;
using Atrium.Api.University;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class ReviewQueueAndWholeExamTests
{
    private const string OwnerPassword = "Atrium-Owner-Pass-2026!";
    private static readonly JsonSerializerOptions TestJsonOptions = new(JsonSerializerDefaults.Web);

    private sealed class MutableTimeProvider(DateTimeOffset initialUtc) : TimeProvider
    {
        private DateTimeOffset _utcNow = initialUtc;
        public override DateTimeOffset GetUtcNow() => _utcNow;
        public void Advance(TimeSpan delta) => _utcNow = _utcNow.Add(delta);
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

    private static async Task<UniversityQuiz> SeedQuizAsync(
        IServiceProvider services,
        Guid userId,
        string title,
        QuizQuestionDto[] questions,
        Guid courseId,
        Guid universityActivityItemId)
    {
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = DateTimeOffset.UtcNow;
        var quiz = new UniversityQuiz
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            CourseId = courseId,
            UniversityActivityItemId = universityActivityItemId,
            Title = title,
            QuestionsJson = JsonSerializer.Serialize(questions, TestJsonOptions),
            QuestionCount = questions.Length,
            CreatedAt = now,
            UpdatedAt = now,
        };
        db.UniversityQuizzes.Add(quiz);
        await db.SaveChangesAsync();
        return quiz;
    }

    private static async Task<UniversityFlashcardDeck> SeedFlashcardDeckAsync(
        IServiceProvider services,
        Guid userId,
        string title,
        FlashcardItemDto[] cards,
        Guid courseId,
        Guid universityActivityItemId)
    {
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = DateTimeOffset.UtcNow;
        var deck = new UniversityFlashcardDeck
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            CourseId = courseId,
            UniversityActivityItemId = universityActivityItemId,
            Title = title,
            CardsJson = JsonSerializer.Serialize(cards, TestJsonOptions),
            CardCount = cards.Length,
            CreatedAt = now,
            UpdatedAt = now,
        };
        db.UniversityFlashcardDecks.Add(deck);
        await db.SaveChangesAsync();
        return deck;
    }

    [Fact]
    public async Task PastAndAttendedSessionsInActiveCourses_AppearAsNew_WhileCompletedArchivedAndFutureUnattendedAreExcluded()
    {
        var clock = new MutableTimeProvider(new DateTimeOffset(2026, 5, 10, 10, 0, 0, TimeSpan.Zero));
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

        // Active course
        var activeCourse = await (await client.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest("Operating Systems", Code: "OS-301"))).Content.ReadFromJsonAsync<UniversityCourseDto>();
        Assert.NotNull(activeCourse);

        var lecAct = await (await client.PostAsJsonAsync(
            $"/api/university/courses/{activeCourse.Id}/activities",
            new CreateActivityRequest("lecture"))).Content.ReadFromJsonAsync<UniversityCourseActivityDto>();
        var pracAct = await (await client.PostAsJsonAsync(
            $"/api/university/courses/{activeCourse.Id}/activities",
            new CreateActivityRequest("practice"))).Content.ReadFromJsonAsync<UniversityCourseActivityDto>();
        var labAct = await (await client.PostAsJsonAsync(
            $"/api/university/courses/{activeCourse.Id}/activities",
            new CreateActivityRequest("laboratory"))).Content.ReadFromJsonAsync<UniversityCourseActivityDto>();
        var hwAct = await (await client.PostAsJsonAsync(
            $"/api/university/courses/{activeCourse.Id}/activities",
            new CreateActivityRequest("homework_assignment"))).Content.ReadFromJsonAsync<UniversityCourseActivityDto>();

        var now = clock.GetUtcNow();
        var pastLecture = await CreateItemAsync(client, lecAct!.Id, "Lecture 1: Processes", now.AddDays(-2));
        var attendedFuturePractice = await CreateItemAsync(client, pracAct!.Id, "Practice 1: Threads", now.AddDays(3), attendanceStatus: "attended");
        var futureUnattendedLab = await CreateItemAsync(client, labAct!.Id, "Lab 1: Scheduling", now.AddDays(5));
        var pastHomework = await CreateItemAsync(client, hwAct!.Id, "HW 1: Shell", now.AddDays(-1));

        // Completed course with past lecture
        var completedCourse = await (await client.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest("Intro CS", Code: "CS-101"))).Content.ReadFromJsonAsync<UniversityCourseDto>();
        var completedLecAct = await (await client.PostAsJsonAsync(
            $"/api/university/courses/{completedCourse!.Id}/activities",
            new CreateActivityRequest("lecture"))).Content.ReadFromJsonAsync<UniversityCourseActivityDto>();
        var completedLecture = await CreateItemAsync(client, completedLecAct!.Id, "Old Lecture", now.AddDays(-10), attendanceStatus: "attended");
        var completeRes = await client.PutAsJsonAsync(
            $"/api/university/courses/{completedCourse.Id}",
            new UpdateCourseRequest("Intro CS", Code: "CS-101", Status: "completed"));
        Assert.Equal(HttpStatusCode.OK, completeRes.StatusCode);

        // Archived course with past lecture
        var archivedCourse = await (await client.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest("Discrete Math", Code: "MATH-101"))).Content.ReadFromJsonAsync<UniversityCourseDto>();
        var archivedLecAct = await (await client.PostAsJsonAsync(
            $"/api/university/courses/{archivedCourse!.Id}/activities",
            new CreateActivityRequest("lecture"))).Content.ReadFromJsonAsync<UniversityCourseActivityDto>();
        var archivedLecture = await CreateItemAsync(client, archivedLecAct!.Id, "Archived Lecture", now.AddDays(-10), attendanceStatus: "attended");
        var archiveRes = await client.PutAsJsonAsync(
            $"/api/university/courses/{archivedCourse.Id}",
            new UpdateCourseRequest("Discrete Math", Code: "MATH-101", Status: "archived"));
        Assert.Equal(HttpStatusCode.OK, archiveRes.StatusCode);

        var recs = await client.GetFromJsonAsync<List<ReviewRecommendationDto>>("/api/learning/recommendations");
        Assert.NotNull(recs);

        var pastRec = Assert.Single(recs, r => r.TargetId == pastLecture.Id);
        Assert.True(pastRec.IsNew);
        Assert.True(pastRec.IsDue);
        Assert.Equal(0m, pastRec.EffectiveMasteryPercent);
        Assert.Equal(0, pastRec.AttemptCount);

        var attendedRec = Assert.Single(recs, r => r.TargetId == attendedFuturePractice.Id);
        Assert.True(attendedRec.IsNew);
        Assert.True(attendedRec.IsDue);
        Assert.Equal(0m, attendedRec.EffectiveMasteryPercent);

        Assert.DoesNotContain(recs, r => r.TargetId == futureUnattendedLab.Id);
        Assert.DoesNotContain(recs, r => r.TargetId == pastHomework.Id);
        Assert.DoesNotContain(recs, r => r.TargetId == completedLecture.Id);
        Assert.DoesNotContain(recs, r => r.TargetId == archivedLecture.Id);
    }

    [Fact]
    public async Task ExamScopePullForward_PullsItemsBelowProjectedTargetAheadOfNextReviewAt_AndDropsBoostAfterExamPasses()
    {
        var clock = new MutableTimeProvider(new DateTimeOffset(2026, 5, 1, 10, 0, 0, TimeSpan.Zero));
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
        var session = await SetupOwnerAsync(client);

        var course = await (await client.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest("Algorithms", Code: "ALG-201", TargetMasteryPercent: 80)))
            .Content.ReadFromJsonAsync<UniversityCourseDto>();
        Assert.NotNull(course);

        var lecAct = await (await client.PostAsJsonAsync(
            $"/api/university/courses/{course.Id}/activities",
            new CreateActivityRequest("lecture"))).Content.ReadFromJsonAsync<UniversityCourseActivityDto>();
        var midAct = await (await client.PostAsJsonAsync(
            $"/api/university/courses/{course.Id}/activities",
            new CreateActivityRequest("midterm"))).Content.ReadFromJsonAsync<UniversityCourseActivityDto>();

        var now = clock.GetUtcNow();
        var lec1 = await CreateItemAsync(client, lecAct!.Id, "Lecture 1: Graphs", now.AddDays(-1));
        var midterm = await CreateItemAsync(client, midAct!.Id, "Midterm 1", now.AddDays(10));

        // Take a quiz on Lecture 1 with 80% ("Good") so NextReviewAt is in the future (not due today),
        // but Projected Mastery on Midterm 1 (+10d) decays below 80%.
        var quiz = await SeedQuizAsync(
            factory.Services,
            session.User.Id,
            "Lecture 1 Quiz",
            [
                new QuizQuestionDto("Q1", ["A", "B"], 0, "E"),
                new QuizQuestionDto("Q2", ["A", "B"], 0, "E"),
                new QuizQuestionDto("Q3", ["A", "B"], 0, "E"),
                new QuizQuestionDto("Q4", ["A", "B"], 0, "E"),
                new QuizQuestionDto("Q5", ["A", "B"], 0, "E"),
            ],
            course.Id,
            lec1.Id);

        var attemptRes = await client.PostAsJsonAsync(
            $"/api/university/quizzes/{quiz.Id}/attempt",
            new RecordQuizAttemptRequest(4, Mode: "study"));
        Assert.Equal(HttpStatusCode.OK, attemptRes.StatusCode);

        // Immediately after quiz: NextReviewAt is in the future, yet Midterm 1 is in 10 days -> pulled forward!
        var recsBeforeExam = await client.GetFromJsonAsync<List<ReviewRecommendationDto>>("/api/learning/recommendations");
        Assert.NotNull(recsBeforeExam);

        var lecRec = Assert.Single(recsBeforeExam, r => r.TargetId == lec1.Id && !r.IsWholeExamPractice);
        Assert.False(lecRec.IsDue);
        Assert.True(lecRec.HasUpcomingExam);
        Assert.True(lecRec.IsExamPullForward);
        Assert.Equal(midterm.Id, lecRec.UpcomingExamItemId);
        Assert.Equal(80, lecRec.UpcomingExamTargetMasteryPercent);
        Assert.NotNull(lecRec.ProjectedMasteryPercent);
        Assert.True(lecRec.ProjectedMasteryPercent < 80m);

        // Whole-Exam Practice should also surface since 1/1 scope items are covered!
        var wholeExamRec = Assert.Single(recsBeforeExam, r => r.IsWholeExamPractice && r.TargetId == midterm.Id);
        Assert.Equal(midterm.Id, wholeExamRec.UpcomingExamItemId);

        // Advance time past Midterm 1 (+11 days): exam boost and whole-exam practice must disappear.
        clock.Advance(TimeSpan.FromDays(11));
        var recsAfterExam = await client.GetFromJsonAsync<List<ReviewRecommendationDto>>("/api/learning/recommendations");
        Assert.NotNull(recsAfterExam);

        var lecRecAfter = Assert.Single(recsAfterExam, r => r.TargetId == lec1.Id);
        Assert.False(lecRecAfter.HasUpcomingExam);
        Assert.False(lecRecAfter.IsExamPullForward);
        Assert.Null(lecRecAfter.UpcomingExamItemId);
        Assert.DoesNotContain(recsAfterExam, r => r.IsWholeExamPractice);
    }

    [Fact]
    public async Task WholeExamPractice_UpdatesTaggedTargetsIndividually_AndDistributesUntaggedAcrossExamScope()
    {
        var clock = new MutableTimeProvider(new DateTimeOffset(2026, 5, 1, 10, 0, 0, TimeSpan.Zero));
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
        var session = await SetupOwnerAsync(client);

        var course = await (await client.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest("Databases", Code: "DB-301")))
            .Content.ReadFromJsonAsync<UniversityCourseDto>();
        Assert.NotNull(course);

        var lecAct = await (await client.PostAsJsonAsync(
            $"/api/university/courses/{course.Id}/activities",
            new CreateActivityRequest("lecture"))).Content.ReadFromJsonAsync<UniversityCourseActivityDto>();
        var midAct = await (await client.PostAsJsonAsync(
            $"/api/university/courses/{course.Id}/activities",
            new CreateActivityRequest("midterm"))).Content.ReadFromJsonAsync<UniversityCourseActivityDto>();

        var now = clock.GetUtcNow();
        var lec1 = await CreateItemAsync(client, lecAct!.Id, "Lecture 1: Indexing", now.AddDays(-5));
        var lec2 = await CreateItemAsync(client, lecAct.Id, "Lecture 2: Transactions", now.AddDays(-3));
        var midterm = await CreateItemAsync(client, midAct!.Id, "Midterm 1", now.AddDays(4));

        // 1. Untagged whole-exam quiz linked to Midterm 1 -> distributes 100% (Easy) across both lec1 and lec2
        var untaggedQuiz = await SeedQuizAsync(
            factory.Services,
            session.User.Id,
            "Midterm 1 Practice Exam",
            [
                new QuizQuestionDto("Q1", ["A", "B"], 0, "E"),
                new QuizQuestionDto("Q2", ["A", "B"], 0, "E"),
            ],
            course.Id,
            midterm.Id);

        var untaggedRes = await client.PostAsJsonAsync(
            $"/api/university/quizzes/{untaggedQuiz.Id}/attempt",
            new RecordQuizAttemptRequest(2, Mode: "exam"));
        Assert.Equal(HttpStatusCode.OK, untaggedRes.StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var states = await db.TopicMasteryStates
                .Where(s => s.UserId == session.User.Id && s.TargetKind == LearningConstants.MasteryTargetUniItem)
                .ToListAsync();
            Assert.Contains(states, s => s.TargetId == lec1.Id && s.AttemptCount == 1);
            Assert.Contains(states, s => s.TargetId == lec2.Id && s.AttemptCount == 1);
            Assert.DoesNotContain(states, s => s.TargetId == midterm.Id);

            var logs = await db.FsrsReviewLogs
                .Where(l => l.UserId == session.User.Id && l.SourceKind == "quiz_attempt")
                .ToListAsync();
            Assert.Equal(2, logs.Count);
            Assert.All(logs, l => Assert.Equal((int)FsrsRating.Easy, l.Rating));
        }

        // 2. Tagged whole-exam quiz: Q1 tagged to lec1 (correct), Q2 tagged to lec2 (wrong)
        var taggedQuiz = await SeedQuizAsync(
            factory.Services,
            session.User.Id,
            "Midterm 1 Tagged Exam",
            [
                new QuizQuestionDto("Q1", ["A", "B"], 0, "E", TargetKind: LearningConstants.MasteryTargetUniItem, TargetId: lec1.Id),
                new QuizQuestionDto("Q2", ["A", "B"], 0, "E", TargetKind: LearningConstants.MasteryTargetUniItem, TargetId: lec2.Id),
            ],
            course.Id,
            midterm.Id);

        var taggedRes = await client.PostAsJsonAsync(
            $"/api/university/quizzes/{taggedQuiz.Id}/attempt",
            new RecordQuizAttemptRequest(
                1,
                Mode: "exam",
                Answers:
                [
                    new QuizQuestionAnswerInput(0, 0),
                    new QuizQuestionAnswerInput(1, 1),
                ]));
        Assert.Equal(HttpStatusCode.OK, taggedRes.StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var lec1Logs = (await db.FsrsReviewLogs
                .Where(l => l.UserId == session.User.Id && l.TargetId == lec1.Id)
                .ToListAsync())
                .OrderBy(l => l.ReviewedAt)
                .ToList();
            var lec2Logs = (await db.FsrsReviewLogs
                .Where(l => l.UserId == session.User.Id && l.TargetId == lec2.Id)
                .ToListAsync())
                .OrderBy(l => l.ReviewedAt)
                .ToList();
            Assert.Equal(2, lec1Logs.Count);
            Assert.Equal(2, lec2Logs.Count);
            Assert.Equal((int)FsrsRating.Easy, lec1Logs[^1].Rating);
            Assert.Equal((int)FsrsRating.Again, lec2Logs[^1].Rating);
        }

        // 3. Untagged whole-exam flashcard deck linked to Midterm 1 -> distributes across lec1 and lec2
        var examDeck = await SeedFlashcardDeckAsync(
            factory.Services,
            session.User.Id,
            "Midterm 1 Flashcards",
            [
                new FlashcardItemDto("B-Tree", "Balanced tree index"),
                new FlashcardItemDto("ACID", "Atomicity, Consistency, Isolation, Durability"),
            ],
            course.Id,
            midterm.Id);

        var deckRes = await client.PostAsJsonAsync(
            $"/api/university/flashcards/{examDeck.Id}/attempt",
            new RecordFlashcardAttemptRequest(2));
        Assert.Equal(HttpStatusCode.OK, deckRes.StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var deckLogs = await db.FsrsReviewLogs
                .Where(l => l.UserId == session.User.Id && l.SourceKind == "flashcard_deck" && l.SourceId == examDeck.Id)
                .ToListAsync();
            Assert.Equal(2, deckLogs.Count);
            Assert.Contains(deckLogs, l => l.TargetId == lec1.Id && l.Rating == (int)FsrsRating.Easy);
            Assert.Contains(deckLogs, l => l.TargetId == lec2.Id && l.Rating == (int)FsrsRating.Easy);
        }
    }

    [Fact]
    public async Task QueueRanking_PrioritizesWorstProjectedMasteryGapForImminentExam_AndSurfacesWholeExamWithinFiveDays()
    {
        var clock = new MutableTimeProvider(new DateTimeOffset(2026, 5, 1, 10, 0, 0, TimeSpan.Zero));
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
        var session = await SetupOwnerAsync(client);

        var course = await (await client.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest("Physics", Code: "PHY-201", TargetMasteryPercent: 85)))
            .Content.ReadFromJsonAsync<UniversityCourseDto>();
        Assert.NotNull(course);

        var lecAct = await (await client.PostAsJsonAsync(
            $"/api/university/courses/{course.Id}/activities",
            new CreateActivityRequest("lecture"))).Content.ReadFromJsonAsync<UniversityCourseActivityDto>();
        var midAct = await (await client.PostAsJsonAsync(
            $"/api/university/courses/{course.Id}/activities",
            new CreateActivityRequest("midterm"))).Content.ReadFromJsonAsync<UniversityCourseActivityDto>();

        var now = clock.GetUtcNow();
        var weakLec = await CreateItemAsync(client, lecAct!.Id, "Lecture 1: Quantum", now.AddDays(-5));
        var strongLec = await CreateItemAsync(client, lecAct.Id, "Lecture 2: Optics", now.AddDays(-4));
        var midterm = await CreateItemAsync(client, midAct!.Id, "Midterm 1", now.AddDays(3));

        // Strong lecture gets 100% (Easy); weak lecture gets 0% (Again)
        var weakQuiz = await SeedQuizAsync(
            factory.Services,
            session.User.Id,
            "Quantum Quiz",
            [new QuizQuestionDto("Q1", ["A", "B"], 0, "E")],
            course.Id,
            weakLec.Id);
        var strongQuiz = await SeedQuizAsync(
            factory.Services,
            session.User.Id,
            "Optics Quiz",
            [new QuizQuestionDto("Q1", ["A", "B"], 0, "E")],
            course.Id,
            strongLec.Id);

        Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync(
            $"/api/university/quizzes/{weakQuiz.Id}/attempt",
            new RecordQuizAttemptRequest(0, Mode: "study"))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync(
            $"/api/university/quizzes/{strongQuiz.Id}/attempt",
            new RecordQuizAttemptRequest(1, Mode: "study"))).StatusCode);

        var recs = await client.GetFromJsonAsync<List<ReviewRecommendationDto>>("/api/learning/recommendations");
        Assert.NotNull(recs);

        var weakIdx = recs.FindIndex(r => r.TargetId == weakLec.Id);
        var strongIdx = recs.FindIndex(r => r.TargetId == strongLec.Id);
        Assert.True(weakIdx >= 0 && strongIdx >= 0);
        Assert.True(weakIdx < strongIdx, "Worst Projected Mastery gap should rank ahead of stronger item for the same imminent exam.");
        Assert.Contains(recs, r => r.IsWholeExamPractice && r.UpcomingExamItemId == midterm.Id);
    }
}

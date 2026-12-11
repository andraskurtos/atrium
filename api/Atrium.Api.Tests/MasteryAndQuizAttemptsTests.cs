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

public sealed class MasteryAndQuizAttemptsTests
{
    private const string OwnerPassword = "Atrium-Owner-Pass-2026!";
    private const string MemberPassword = "Atrium-Member-Pass-2026!";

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

    private static async Task<UniversityQuiz> SeedQuizAsync(
        IServiceProvider services,
        Guid userId,
        string title,
        QuizQuestionDto[] questions,
        Guid? courseId = null,
        Guid? universityActivityItemId = null,
        Guid? learningCurriculumId = null,
        Guid? learningTopicId = null,
        string purpose = "practice")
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
            LearningCurriculumId = learningCurriculumId,
            LearningTopicId = learningTopicId,
            Purpose = purpose,
            Title = title,
            Description = "Test quiz",
            QuestionsJson = JsonSerializer.Serialize(questions, TestJsonOptions),
            QuestionCount = questions.Length,
            AttemptCount = 0,
            CreatedAt = now,
            UpdatedAt = now,
        };
        db.UniversityQuizzes.Add(quiz);
        await db.SaveChangesAsync();
        return quiz;
    }

    [Fact]
    public async Task RecordAttempt_LegacyScoreOnlyPayload_StillWorks_AndRecordsAttemptRow()
    {
        using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);

        var course = await (await client.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest("Databases", "CS301")))
            .Content.ReadFromJsonAsync<UniversityCourseDto>();
        Assert.NotNull(course);

        var quiz = await SeedQuizAsync(
            factory.Services,
            owner.User.Id,
            "Legacy Course Check",
            [
                new QuizQuestionDto("Q1", ["A", "B"], 0, "A is right"),
                new QuizQuestionDto("Q2", ["A", "B"], 1, "B is right"),
                new QuizQuestionDto("Q3", ["A", "B"], 0, "A is right"),
            ],
            courseId: course.Id);

        var res = await client.PostAsJsonAsync(
            $"/api/university/quizzes/{quiz.Id}/attempt",
            new RecordQuizAttemptRequest(2));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        var summary = await res.Content.ReadFromJsonAsync<UniversityQuizSummaryDto>();
        Assert.NotNull(summary);
        Assert.Equal(1, summary.AttemptCount);
        Assert.Equal(2, summary.LastScore);
        Assert.Equal(2, summary.BestScore);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var attempt = await db.QuizAttempts
                .AsNoTracking()
                .SingleOrDefaultAsync(a => a.QuizId == quiz.Id && a.UserId == owner.User.Id);
            Assert.NotNull(attempt);
            Assert.Equal(2, attempt.Score);
            Assert.Equal(3, attempt.TotalQuestions);
            Assert.Equal("study", attempt.Mode);
            Assert.Equal(66.67m, attempt.Percent);

            // Untargeted course quiz legacy attempt must not synthesize mastery states
            Assert.Empty(await db.TopicMasteryStates.Where(m => m.UserId == owner.User.Id).ToListAsync());
        }

        var attempts = await client.GetFromJsonAsync<List<QuizAttemptDetailDto>>($"/api/quizzes/{quiz.Id}/attempts");
        Assert.NotNull(attempts);
        var singleAttempt = Assert.Single(attempts);
        Assert.Equal(2, singleAttempt.Score);
        Assert.Equal(3, singleAttempt.TotalQuestions);
    }

    [Fact]
    public async Task RecordAttempt_PerQuestionTargets_UpdatesEachLectureIndependently_WithoutCorruptingUntargeted()
    {
        using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        using var memberClient = factory.CreateClient();
        var owner = await SetupOwnerAsync(ownerClient);
        await CreateInvitedMemberAsync(ownerClient, memberClient);

        var course = await (await ownerClient.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest(
                "Operating Systems",
                Activities: [new CreateActivityRequest("lecture", "Lectures")])))
            .Content.ReadFromJsonAsync<UniversityCourseDto>();
        Assert.NotNull(course);
        var lectureActivity = Assert.Single(course.Activities);

        var lecture1 = await (await ownerClient.PostAsJsonAsync(
            $"/api/university/activities/{lectureActivity.Id}/items",
            new CreateActivityItemRequest("Lecture 1")))
            .Content.ReadFromJsonAsync<UniversityActivityItemDto>();
        var lecture2 = await (await ownerClient.PostAsJsonAsync(
            $"/api/university/activities/{lectureActivity.Id}/items",
            new CreateActivityItemRequest("Lecture 2")))
            .Content.ReadFromJsonAsync<UniversityActivityItemDto>();
        var lecture3 = await (await ownerClient.PostAsJsonAsync(
            $"/api/university/activities/{lectureActivity.Id}/items",
            new CreateActivityItemRequest("Lecture 3")))
            .Content.ReadFromJsonAsync<UniversityActivityItemDto>();
        Assert.NotNull(lecture1);
        Assert.NotNull(lecture2);
        Assert.NotNull(lecture3);

        // Create a foreign item for member to ensure cross-user targetIds are never updated
        var memberCourse = await (await memberClient.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest("Foreign", Activities: [new CreateActivityRequest("lecture")])))
            .Content.ReadFromJsonAsync<UniversityCourseDto>();
        Assert.NotNull(memberCourse);
        var memberLecture = await (await memberClient.PostAsJsonAsync(
            $"/api/university/activities/{memberCourse.Activities[0].Id}/items",
            new CreateActivityItemRequest("Foreign Lecture")))
            .Content.ReadFromJsonAsync<UniversityActivityItemDto>();
        Assert.NotNull(memberLecture);

        var quiz = await SeedQuizAsync(
            factory.Services,
            owner.User.Id,
            "Midterm Review Quiz",
            [
                new QuizQuestionDto("L1 Q1", ["A", "B"], 0, "A", Concepts: ["Scheduling"], TargetKind: "uni_item", TargetId: lecture1.Id),
                new QuizQuestionDto("L1 Q2", ["A", "B"], 1, "B", Concepts: ["Context Switch"], TargetKind: "uni_item", TargetId: lecture1.Id),
                new QuizQuestionDto("L2 Q1", ["A", "B"], 0, "A", Concepts: ["Deadlocks"], TargetKind: "uni_item", TargetId: lecture2.Id),
                new QuizQuestionDto("L2 Q2", ["A", "B"], 1, "B", Concepts: ["Banker Algorithm"], TargetKind: "uni_item", TargetId: lecture2.Id),
                new QuizQuestionDto("General Q5", ["A", "B"], 0, "A"),
            ],
            courseId: course.Id);

        var attemptRes = await ownerClient.PostAsJsonAsync(
            $"/api/quizzes/{quiz.Id}/attempt",
            new RecordQuizAttemptRequest(
                Score: 3,
                Mode: "exam",
                DurationSeconds: 120,
                Answers:
                [
                    new QuizQuestionAnswerInput(0, 0), // L1 correct
                    new QuizQuestionAnswerInput(1, 1), // L1 correct
                    new QuizQuestionAnswerInput(2, 1), // L2 wrong
                    new QuizQuestionAnswerInput(3, 0), // L2 wrong
                    new QuizQuestionAnswerInput(4, 0), // untagged correct
                ]));
        Assert.Equal(HttpStatusCode.OK, attemptRes.StatusCode);
        var attemptDetail = await attemptRes.Content.ReadFromJsonAsync<QuizAttemptDetailDto>();
        Assert.NotNull(attemptDetail);
        Assert.Equal("exam", attemptDetail.Mode);
        Assert.Equal(3, attemptDetail.Score);
        Assert.Equal(5, attemptDetail.TotalQuestions);
        Assert.Equal(60.00m, attemptDetail.Percent);
        Assert.Equal(5, attemptDetail.Questions.Count);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var l1State = await db.TopicMasteryStates.AsNoTracking()
                .FirstOrDefaultAsync(m => m.UserId == owner.User.Id && m.TargetKind == "uni_item" && m.TargetId == lecture1.Id);
            var l2State = await db.TopicMasteryStates.AsNoTracking()
                .FirstOrDefaultAsync(m => m.UserId == owner.User.Id && m.TargetKind == "uni_item" && m.TargetId == lecture2.Id);
            var l3State = await db.TopicMasteryStates.AsNoTracking()
                .FirstOrDefaultAsync(m => m.UserId == owner.User.Id && m.TargetKind == "uni_item" && m.TargetId == lecture3.Id);

            Assert.NotNull(l1State);
            Assert.Equal(100.00m, l1State.MasteryPercent);
            Assert.Equal(1, l1State.AttemptCount);
            Assert.Equal(3.00m, l1State.IntervalDays);

            Assert.NotNull(l2State);
            Assert.Equal(0.00m, l2State.MasteryPercent);
            Assert.Equal(1, l2State.AttemptCount);
            Assert.Equal(1.00m, l2State.IntervalDays);
            Assert.Contains("Deadlocks", l2State.WeakConceptsJson, StringComparison.Ordinal);

            Assert.Null(l3State);
        }

        // Second attempt: L1 100% (interval expands 3d -> 7d), L2 50% (EWMA = 0.65 * 50 + 0.35 * 0 = 32.50%)
        var secondAttemptRes = await ownerClient.PostAsJsonAsync(
            $"/api/quizzes/{quiz.Id}/attempt",
            new RecordQuizAttemptRequest(
                Score: 4,
                Mode: "study",
                Answers:
                [
                    new QuizQuestionAnswerInput(0, 0), // L1 correct
                    new QuizQuestionAnswerInput(1, 1), // L1 correct
                    new QuizQuestionAnswerInput(2, 0), // L2 correct
                    new QuizQuestionAnswerInput(3, 0), // L2 wrong
                    new QuizQuestionAnswerInput(4, 0), // untagged correct
                ]));
        Assert.Equal(HttpStatusCode.OK, secondAttemptRes.StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var l1State = await db.TopicMasteryStates.AsNoTracking()
                .SingleAsync(m => m.UserId == owner.User.Id && m.TargetKind == "uni_item" && m.TargetId == lecture1.Id);
            var l2State = await db.TopicMasteryStates.AsNoTracking()
                .SingleAsync(m => m.UserId == owner.User.Id && m.TargetKind == "uni_item" && m.TargetId == lecture2.Id);

            Assert.Equal(100.00m, l1State.MasteryPercent);
            Assert.Equal(2, l1State.AttemptCount);
            Assert.Equal(7.00m, l1State.IntervalDays);

            Assert.Equal(32.50m, l2State.MasteryPercent);
            Assert.Equal(2, l2State.AttemptCount);
        }

        // Foreign target attribution must be ignored and never create TopicMasteryState for another user's item
        var foreignTargetQuiz = await SeedQuizAsync(
            factory.Services,
            owner.User.Id,
            "Foreign Target Quiz",
            [new QuizQuestionDto("Q0", ["A", "B"], 0, "A", TargetKind: "uni_item", TargetId: memberLecture.Id)],
            courseId: null);
        Assert.Equal(
            HttpStatusCode.OK,
            (await ownerClient.PostAsJsonAsync(
                $"/api/quizzes/{foreignTargetQuiz.Id}/attempt",
                new RecordQuizAttemptRequest(1, Answers: [new QuizQuestionAnswerInput(0, 0)]))).StatusCode);
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(await db.TopicMasteryStates.AnyAsync(m => m.TargetId == memberLecture.Id));
        }

        // Verify generalized GET /api/quizzes and member isolation
        var courseQuizzes = await ownerClient.GetFromJsonAsync<List<UniversityQuizSummaryDto>>($"/api/quizzes?courseId={course.Id}");
        Assert.NotNull(courseQuizzes);
        Assert.Single(courseQuizzes);
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.GetAsync($"/api/quizzes/{quiz.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.GetAsync($"/api/quizzes/{quiz.Id}/attempts")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.DeleteAsync($"/api/quizzes/{quiz.Id}")).StatusCode);
    }

    [Fact]
    public async Task PreExamReadiness_UsesMidtermDateWindow_IncludesUnassessed_WhileReviewQueueExcludesUnassessed()
    {
        var fixedNow = new DateTimeOffset(2026, 12, 10, 12, 0, 0, TimeSpan.Zero);
        var timeProvider = new MutableTimeProvider(fixedNow);

        await using var baseFactory = new TestAppFactory();
        using var factory = baseFactory.WithWebHostBuilder(b =>
            b.ConfigureServices(s =>
            {
                s.RemoveAll<TimeProvider>();
                s.AddSingleton<TimeProvider>(timeProvider);
            }));
        using var ownerClient = factory.CreateClient();
        using var memberClient = factory.CreateClient();
        var owner = await SetupOwnerAsync(ownerClient);
        await CreateInvitedMemberAsync(ownerClient, memberClient);

        var course = await (await ownerClient.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest(
                "Computer Networks",
                Code: "NET-201",
                Activities:
                [
                    new CreateActivityRequest("lecture", "Lectures"),
                    new CreateActivityRequest("laboratory", "Labs"),
                    new CreateActivityRequest("homework_assignment", "Homework"),
                    new CreateActivityRequest("midterm", "Midterms"),
                ])))
            .Content.ReadFromJsonAsync<UniversityCourseDto>();
        Assert.NotNull(course);

        var lecturesAct = course.Activities.Single(a => a.ActivityType == "lecture");
        var labsAct = course.Activities.Single(a => a.ActivityType == "laboratory");
        var hwAct = course.Activities.Single(a => a.ActivityType == "homework_assignment");
        var midtermAct = course.Activities.Single(a => a.ActivityType == "midterm");

        async Task<UniversityActivityItemDto> AddItemAsync(Guid activityId, string title, int dayOffset)
        {
            var start = fixedNow.AddDays(dayOffset);
            var res = await ownerClient.PostAsJsonAsync(
                $"/api/university/activities/{activityId}/items",
                new CreateActivityItemRequest(
                    title,
                    Schedule: new ActivityItemScheduleInput(start, start.AddHours(1))));
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            var dto = await res.Content.ReadFromJsonAsync<UniversityActivityItemDto>();
            Assert.NotNull(dto);
            return dto;
        }

        // Before Midterm 1 (day -10)
        var lec1 = await AddItemAsync(lecturesAct.Id, "Lecture 1", -20);
        var lec2 = await AddItemAsync(lecturesAct.Id, "Lecture 2", -15);
        await AddItemAsync(midtermAct.Id, "Midterm 1", -10);

        // Between Midterm 1 and Midterm 2 (day +5)
        var lec3 = await AddItemAsync(lecturesAct.Id, "Lecture 3", -5);
        var lec4 = await AddItemAsync(lecturesAct.Id, "Lecture 4", -2);
        var lab1 = await AddItemAsync(labsAct.Id, "Lab 1", -1);
        var hw1 = await AddItemAsync(hwAct.Id, "Homework 1", +2);

        // Midterm 2 (day +5) and future Lecture 5 (day +12)
        await AddItemAsync(midtermAct.Id, "Midterm 2", +5);
        var lec5 = await AddItemAsync(lecturesAct.Id, "Lecture 5", +12);

        // Assess ONLY Lecture 3 at 90% (9/10)
        var lec3Questions = Enumerable.Range(0, 10)
            .Select(i => new QuizQuestionDto($"Q{i}", ["A", "B"], 0, "Exp"))
            .ToArray();
        var lec3Quiz = await SeedQuizAsync(
            factory.Services,
            owner.User.Id,
            "Lecture 3 Quiz",
            lec3Questions,
            courseId: course.Id,
            universityActivityItemId: lec3.Id);

        var lec3Answers = Enumerable.Range(0, 10)
            .Select(i => new QuizQuestionAnswerInput(i, i < 9 ? 0 : 1))
            .ToList();
        var lec3AttemptRes = await ownerClient.PostAsJsonAsync(
            $"/api/quizzes/{lec3Quiz.Id}/attempt",
            new RecordQuizAttemptRequest(9, Answers: lec3Answers));
        Assert.Equal(HttpStatusCode.OK, lec3AttemptRes.StatusCode);

        // 1. Pre-Exam Readiness evaluates Lecture 3, Lecture 4, Lab 1 -> reports 2 weak/unassessed (Lecture 4 & Lab 1)
        var readiness = await ownerClient.GetFromJsonAsync<CourseExamReadinessDto>(
            $"/api/university/courses/{course.Id}/exam-readiness");
        Assert.NotNull(readiness);
        Assert.True(readiness.HasUpcomingExam);
        Assert.Equal("Midterm 2", readiness.NextExamTitle);
        Assert.Equal(5, readiness.DaysUntilExam);
        Assert.Equal(80, readiness.TargetMasteryPercent);
        Assert.Equal(3, readiness.TotalWindowItemCount);
        Assert.Equal(2, readiness.BelowTargetCount);
        Assert.Equal(2, readiness.UnassessedCount);
        Assert.Equal(2, readiness.WeakItems.Count);
        Assert.Contains(readiness.WeakItems, w => w.ItemId == lec4.Id && !w.IsAssessed);
        Assert.Contains(readiness.WeakItems, w => w.ItemId == lab1.Id && !w.IsAssessed);
        Assert.DoesNotContain(readiness.WeakItems, w => w.ItemId == lec1.Id || w.ItemId == lec2.Id || w.ItemId == lec3.Id || w.ItemId == lec5.Id || w.ItemId == hw1.Id);

        // 2. Review Queue strictly excludes unassessed items
        var recommendations = await ownerClient.GetFromJsonAsync<List<ReviewRecommendationDto>>("/api/learning/recommendations");
        Assert.NotNull(recommendations);
        Assert.All(recommendations, r =>
        {
            Assert.True(r.AttemptCount > 0 || r.LastAssessedAt.HasValue);
        });
        Assert.DoesNotContain(recommendations, r => r.TargetId == lec4.Id || r.TargetId == lab1.Id || r.TargetId == lec1.Id || r.TargetId == lec2.Id || r.TargetId == lec5.Id);

        // 3. Updating TargetMasteryPercent on course to 95 flags Lecture 3 (90%) as weak too
        var updCourseRes = await ownerClient.PutAsJsonAsync(
            $"/api/university/courses/{course.Id}",
            new UpdateCourseRequest("Computer Networks", Code: "NET-201", TargetMasteryPercent: 95));
        Assert.Equal(HttpStatusCode.OK, updCourseRes.StatusCode);
        var updatedCourse = await updCourseRes.Content.ReadFromJsonAsync<UniversityCourseDto>();
        Assert.Equal(95, updatedCourse?.TargetMasteryPercent);

        var updatedReadiness = await ownerClient.GetFromJsonAsync<CourseExamReadinessDto>(
            $"/api/university/courses/{course.Id}/exam-readiness");
        Assert.NotNull(updatedReadiness);
        Assert.Equal(95, updatedReadiness.TargetMasteryPercent);
        Assert.Equal(3, updatedReadiness.BelowTargetCount);
        Assert.Equal(2, updatedReadiness.UnassessedCount);
        Assert.Contains(updatedReadiness.WeakItems, w => w.ItemId == lec3.Id && w.IsAssessed);

        // 4. Isolation & PAT scope checks
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.GetAsync($"/api/university/courses/{course.Id}/exam-readiness")).StatusCode);
        var memberRecs = await memberClient.GetFromJsonAsync<List<ReviewRecommendationDto>>("/api/learning/recommendations");
        Assert.NotNull(memberRecs);
        Assert.Empty(memberRecs);

        var learnPat = await (await ownerClient.PostAsJsonAsync(
            "/api/account/tokens",
            new CreateAgentTokenRequest("Learn Agent", ["learning:read"])))
            .Content.ReadFromJsonAsync<CreateAgentTokenResponse>();
        Assert.NotNull(learnPat);
        using var learnPatClient = factory.CreateClient();
        learnPatClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", learnPat.Secret);

        var learnPatRecsRes = await learnPatClient.GetAsync("/api/learning/recommendations");
        Assert.Equal(HttpStatusCode.OK, learnPatRecsRes.StatusCode);
        var learnPatRecs = await learnPatRecsRes.Content.ReadFromJsonAsync<List<ReviewRecommendationDto>>();
        Assert.NotNull(learnPatRecs);
        Assert.Empty(learnPatRecs);
        Assert.Equal(HttpStatusCode.Forbidden, (await learnPatClient.GetAsync($"/api/university/courses/{course.Id}/exam-readiness")).StatusCode);

        var learnAndUniPat = await (await ownerClient.PostAsJsonAsync(
            "/api/account/tokens",
            new CreateAgentTokenRequest("Learn & Uni Agent", ["learning:read", "university:read"])))
            .Content.ReadFromJsonAsync<CreateAgentTokenResponse>();
        Assert.NotNull(learnAndUniPat);
        using var learnAndUniPatClient = factory.CreateClient();
        learnAndUniPatClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", learnAndUniPat.Secret);

        var learnAndUniRecs = await learnAndUniPatClient.GetFromJsonAsync<List<ReviewRecommendationDto>>("/api/learning/recommendations");
        Assert.NotNull(learnAndUniRecs);
        Assert.Contains(learnAndUniRecs, r => r.TargetKind == LearningConstants.MasteryTargetUniItem && r.TargetId == lec3.Id);

        var uniPat = await (await ownerClient.PostAsJsonAsync(
            "/api/account/tokens",
            new CreateAgentTokenRequest("Uni Agent", ["university:read"])))
            .Content.ReadFromJsonAsync<CreateAgentTokenResponse>();
        Assert.NotNull(uniPat);
        using var uniPatClient = factory.CreateClient();
        uniPatClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", uniPat.Secret);

        Assert.Equal(HttpStatusCode.Forbidden, (await uniPatClient.GetAsync("/api/learning/recommendations")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await uniPatClient.GetAsync($"/api/university/courses/{course.Id}/exam-readiness")).StatusCode);
    }

    [Fact]
    public async Task CreateFlashcardsFromMissedAttempt_CreatesDeckWithOnlyMissedQuestions()
    {
        using var factory = new TestAppFactory();
        using var ownerClient = factory.CreateClient();
        using var memberClient = factory.CreateClient();
        var owner = await SetupOwnerAsync(ownerClient);
        await CreateInvitedMemberAsync(ownerClient, memberClient);

        var curr = await (await ownerClient.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest("Probability")))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(curr);
        var mod = await (await ownerClient.PostAsJsonAsync(
            $"/api/learning/curriculums/{curr.Id}/modules",
            new CreateLearningModuleRequest("Conditionals")))
            .Content.ReadFromJsonAsync<LearningModuleDto>();
        Assert.NotNull(mod);
        var topic = await (await ownerClient.PostAsJsonAsync(
            $"/api/learning/modules/{mod.Id}/topics",
            new CreateLearningTopicRequest("Bayes Theorem")))
            .Content.ReadFromJsonAsync<LearningTopicDto>();
        Assert.NotNull(topic);

        var quiz = await SeedQuizAsync(
            factory.Services,
            owner.User.Id,
            "Bayes Practice",
            [
                new QuizQuestionDto("What is P(A|B) denominator?", ["P(A)", "P(B)", "P(A and B)"], 1, "Law of total probability puts P(B) in the denominator.", "Notes p.1", ["Bayes Rule"]),
                new QuizQuestionDto("If events are independent, P(A|B) = ?", ["P(A)", "P(B)", "0"], 0, "Independence means B gives no information about A.", "Notes p.2", ["Independence"]),
                new QuizQuestionDto("Prior probability represents?", ["Posterior", "Initial belief", "Likelihood"], 1, "Prior is the initial belief before observing evidence.", "Notes p.3", ["Bayesian Priors"]),
                new QuizQuestionDto("Sum of posterior probabilities over partition?", ["0", "0.5", "1"], 2, "Probabilities over a complete partition sum to 1.", "Notes p.4", ["Normalization"]),
            ],
            learningCurriculumId: curr.Id,
            learningTopicId: topic.Id);

        // Miss Q0 and Q2 (2 of 4)
        var attemptRes = await ownerClient.PostAsJsonAsync(
            $"/api/quizzes/{quiz.Id}/attempt",
            new RecordQuizAttemptRequest(
                Score: 2,
                Mode: "study",
                Answers:
                [
                    new QuizQuestionAnswerInput(0, 0), // wrong
                    new QuizQuestionAnswerInput(1, 0), // correct
                    new QuizQuestionAnswerInput(2, 2), // wrong
                    new QuizQuestionAnswerInput(3, 2), // correct
                ]));
        Assert.Equal(HttpStatusCode.OK, attemptRes.StatusCode);
        var attempt = await attemptRes.Content.ReadFromJsonAsync<QuizAttemptDetailDto>();
        Assert.NotNull(attempt);

        var missRes = await ownerClient.PostAsync(
            $"/api/quizzes/{quiz.Id}/attempts/{attempt.Id}/flashcards-from-misses",
            content: null);
        Assert.True(missRes.IsSuccessStatusCode);
        var deck = await missRes.Content.ReadFromJsonAsync<UniversityFlashcardDeckDetailDto>();
        Assert.NotNull(deck);
        Assert.Equal(curr.Id, deck.LearningCurriculumId);
        Assert.Equal(topic.Id, deck.LearningTopicId);
        Assert.Equal(2, deck.CardCount);
        Assert.Equal(2, deck.Cards.Count);

        Assert.Equal("What is P(A|B) denominator?", deck.Cards[0].Front);
        Assert.Contains("**Answer:** P(B)", deck.Cards[0].Back, StringComparison.Ordinal);
        Assert.Contains("Law of total probability puts P(B) in the denominator.", deck.Cards[0].Back, StringComparison.Ordinal);
        Assert.Equal("Bayes Rule", deck.Cards[0].Category);

        Assert.Equal("Prior probability represents?", deck.Cards[1].Front);
        Assert.Contains("**Answer:** Initial belief", deck.Cards[1].Back, StringComparison.Ordinal);
        Assert.Contains("Prior is the initial belief before observing evidence.", deck.Cards[1].Back, StringComparison.Ordinal);
        Assert.Equal("Bayesian Priors", deck.Cards[1].Category);

        // Playable via generalized GET /api/flashcards/{deckId} and filterable by topicId
        var playable = await ownerClient.GetFromJsonAsync<UniversityFlashcardDeckDetailDto>($"/api/flashcards/{deck.Id}");
        Assert.NotNull(playable);
        Assert.Equal(2, playable.Cards.Count);

        var topicDecks = await ownerClient.GetFromJsonAsync<List<UniversityFlashcardDeckSummaryDto>>($"/api/flashcards?topicId={topic.Id}");
        Assert.NotNull(topicDecks);
        Assert.Single(topicDecks);

        var playAttempt = await ownerClient.PostAsJsonAsync($"/api/flashcards/{deck.Id}/attempt", new RecordFlashcardAttemptRequest(2));
        Assert.Equal(HttpStatusCode.OK, playAttempt.StatusCode);
        var playedSummary = await playAttempt.Content.ReadFromJsonAsync<UniversityFlashcardDeckSummaryDto>();
        Assert.Equal(2, playedSummary?.BestMasteredCount);

        // Cross-user isolation
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.GetAsync($"/api/flashcards/{deck.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await memberClient.PostAsync($"/api/quizzes/{quiz.Id}/attempts/{attempt.Id}/flashcards-from-misses", null)).StatusCode);
    }

    [Fact]
    public async Task MasteryDecay_DropsEffectiveMasteryAfterNextReviewAt()
    {
        var t0 = new DateTimeOffset(2026, 12, 1, 12, 0, 0, TimeSpan.Zero);
        var timeProvider = new MutableTimeProvider(t0);

        await using var baseFactory = new TestAppFactory();
        using var factory = baseFactory.WithWebHostBuilder(b =>
            b.ConfigureServices(s =>
            {
                s.RemoveAll<TimeProvider>();
                s.AddSingleton<TimeProvider>(timeProvider);
            }));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);

        var curr = await (await client.PostAsJsonAsync(
            "/api/learning/curriculums",
            new CreateCurriculumRequest(
                "Analysis",
                Modules:
                [
                    new CreateCurriculumModuleInput(
                        "Limits & Series",
                        Topics:
                        [
                            new CreateCurriculumTopicInput("Sequences"),
                            new CreateCurriculumTopicInput("Power Series"),
                        ]),
                ])))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(curr);
        var topicA = curr.Modules[0].Topics[0];
        var topicB = curr.Modules[0].Topics[1];

        // Topic A assessed at T0 with 90% (9/10) -> NextReviewAt = T0 + 3d
        var questionsA = Enumerable.Range(0, 10)
            .Select(i => new QuizQuestionDto($"Seq Q{i}", ["A", "B"], 0, "Exp"))
            .ToArray();
        var quizA = await SeedQuizAsync(
            factory.Services,
            owner.User.Id,
            "Sequences Quiz",
            questionsA,
            learningCurriculumId: curr.Id,
            learningTopicId: topicA.Id);
        var answersA = Enumerable.Range(0, 10)
            .Select(i => new QuizQuestionAnswerInput(i, i < 9 ? 0 : 1))
            .ToList();
        Assert.Equal(
            HttpStatusCode.OK,
            (await client.PostAsJsonAsync($"/api/quizzes/{quizA.Id}/attempt", new RecordQuizAttemptRequest(9, Answers: answersA))).StatusCode);

        // Advance 12 days (now = T0 + 12d; Topic A is 9 days overdue), assess Topic B at 75% (3/4) -> NextReviewAt = T0 + 14d
        timeProvider.Advance(TimeSpan.FromDays(12));
        var questionsB = Enumerable.Range(0, 4)
            .Select(i => new QuizQuestionDto($"Series Q{i}", ["A", "B"], 0, "Exp"))
            .ToArray();
        var quizB = await SeedQuizAsync(
            factory.Services,
            owner.User.Id,
            "Power Series Quiz",
            questionsB,
            learningCurriculumId: curr.Id,
            learningTopicId: topicB.Id);
        var answersB = Enumerable.Range(0, 4)
            .Select(i => new QuizQuestionAnswerInput(i, i < 3 ? 0 : 1))
            .ToList();
        Assert.Equal(
            HttpStatusCode.OK,
            (await client.PostAsJsonAsync($"/api/quizzes/{quizB.Id}/attempt", new RecordQuizAttemptRequest(3, Answers: answersB))).StatusCode);

        // Advance 1 more day (now = T0 + 13d = 10 days past Topic A's NextReviewAt; Topic B still 1 day before its NextReviewAt)
        timeProvider.Advance(TimeSpan.FromDays(1));

        var recs = await client.GetFromJsonAsync<List<ReviewRecommendationDto>>("/api/learning/recommendations");
        Assert.NotNull(recs);
        Assert.Equal(2, recs.Count);

        var recA = recs.Single(r => r.TargetId == topicA.Id);
        Assert.Equal(90.00m, recA.MasteryPercent);
        Assert.True(recA.EffectiveMasteryPercent < recA.MasteryPercent);
        var expectedDecayed = Math.Round(90.00m * (decimal)Math.Exp(-0.4), 2, MidpointRounding.AwayFromZero);
        Assert.Equal(expectedDecayed, recA.EffectiveMasteryPercent);
        Assert.True(recA.IsDue);
        Assert.Equal(10, Math.Round(recA.DaysOverdue));

        // Overdue decayed Topic A must rise to the very top of recommendations
        Assert.Equal(topicA.Id, recs[0].TargetId);
    }

    [Fact]
    public async Task EdgeCases_Sm2Intervals_ExamPriorityBoost_AndValidation_Work()
    {
        var t0 = new DateTimeOffset(2026, 12, 10, 9, 0, 0, TimeSpan.Zero);
        var timeProvider = new MutableTimeProvider(t0);

        await using var baseFactory = new TestAppFactory();
        using var factory = baseFactory.WithWebHostBuilder(b =>
            b.ConfigureServices(s =>
            {
                s.RemoveAll<TimeProvider>();
                s.AddSingleton<TimeProvider>(timeProvider);
            }));
        using var client = factory.CreateClient();
        var owner = await SetupOwnerAsync(client);

        // Course target mastery validation & clearing
        Assert.Equal(
            HttpStatusCode.BadRequest,
            (await client.PostAsJsonAsync("/api/university/courses", new CreateCourseRequest("Bad", TargetMasteryPercent: 101))).StatusCode);

        var course = await (await client.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest(
                "Physics",
                TargetMasteryPercent: 85,
                Activities:
                [
                    new CreateActivityRequest("practice", "Practice"),
                    new CreateActivityRequest("semester_assignment", "Project"),
                    new CreateActivityRequest("exam", "Final Exam"),
                ])))
            .Content.ReadFromJsonAsync<UniversityCourseDto>();
        Assert.NotNull(course);
        Assert.Equal(85, course.TargetMasteryPercent);

        var practiceAct = course.Activities.Single(a => a.ActivityType == "practice");
        var projectAct = course.Activities.Single(a => a.ActivityType == "semester_assignment");
        var examAct = course.Activities.Single(a => a.ActivityType == "exam");

        var p1 = await (await client.PostAsJsonAsync(
            $"/api/university/activities/{practiceAct.Id}/items",
            new CreateActivityItemRequest("Practice 1", Schedule: new ActivityItemScheduleInput(t0.AddDays(1), t0.AddDays(1).AddHours(1)))))
            .Content.ReadFromJsonAsync<UniversityActivityItemDto>();
        var proj1 = await (await client.PostAsJsonAsync(
            $"/api/university/activities/{projectAct.Id}/items",
            new CreateActivityItemRequest("Project 1", Schedule: new ActivityItemScheduleInput(t0.AddDays(2), t0.AddDays(2).AddHours(1)))))
            .Content.ReadFromJsonAsync<UniversityActivityItemDto>();
        await client.PostAsJsonAsync(
            $"/api/university/activities/{examAct.Id}/items",
            new CreateActivityItemRequest("Final", Schedule: new ActivityItemScheduleInput(t0.AddDays(7), t0.AddDays(7).AddHours(2))));
        Assert.NotNull(p1);
        Assert.NotNull(proj1);

        // Practice is in exam window; semester_assignment is excluded
        var readiness = await client.GetFromJsonAsync<CourseExamReadinessDto>($"/api/university/courses/{course.Id}/exam-readiness");
        Assert.NotNull(readiness);
        Assert.True(readiness.HasUpcomingExam);
        Assert.Equal(1, readiness.TotalWindowItemCount);
        Assert.Equal(p1.Id, Assert.Single(readiness.WeakItems).ItemId);

        // ClearTargetMasteryPercent reverts to null (default 80)
        var clearedCourse = await (await client.PutAsJsonAsync(
            $"/api/university/courses/{course.Id}",
            new UpdateCourseRequest("Physics", ClearTargetMasteryPercent: true)))
            .Content.ReadFromJsonAsync<UniversityCourseDto>();
        Assert.NotNull(clearedCourse);
        Assert.Null(clearedCourse.TargetMasteryPercent);
        var clearedReadiness = await client.GetFromJsonAsync<CourseExamReadinessDto>($"/api/university/courses/{course.Id}/exam-readiness");
        Assert.Equal(80, clearedReadiness?.TargetMasteryPercent);

        // Create a non-exam topic + quiz to verify SM-2 progression (3d -> 7d -> round(7*ease)) and upcoming-exam boost
        var curr = await (await client.PostAsJsonAsync("/api/learning/curriculums", new CreateCurriculumRequest("Math")))
            .Content.ReadFromJsonAsync<LearningCurriculumDetailDto>();
        Assert.NotNull(curr);
        var mod = await (await client.PostAsJsonAsync($"/api/learning/curriculums/{curr.Id}/modules", new CreateLearningModuleRequest("Algebra")))
            .Content.ReadFromJsonAsync<LearningModuleDto>();
        Assert.NotNull(mod);
        var topic = await (await client.PostAsJsonAsync($"/api/learning/modules/{mod.Id}/topics", new CreateLearningTopicRequest("Groups")))
            .Content.ReadFromJsonAsync<LearningTopicDto>();
        Assert.NotNull(topic);

        var topicQuiz = await SeedQuizAsync(
            factory.Services,
            owner.User.Id,
            "Groups Quiz",
            [
                new QuizQuestionDto("Q1", ["A", "B"], 0, "Exp"),
                new QuizQuestionDto("Q2", ["A", "B"], 0, "Exp"),
                new QuizQuestionDto("Q3", ["A", "B"], 0, "Exp"),
                new QuizQuestionDto("Q4", ["A", "B"], 0, "Exp"),
            ],
            learningCurriculumId: curr.Id,
            learningTopicId: topic.Id);

        // Validation checks on POST /api/quizzes/{id}/attempt
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync($"/api/quizzes/{topicQuiz.Id}/attempt", new RecordQuizAttemptRequest(4, Mode: "blitz"))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync($"/api/quizzes/{topicQuiz.Id}/attempt", new RecordQuizAttemptRequest(4, DurationSeconds: -5))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync($"/api/quizzes/{topicQuiz.Id}/attempt", new RecordQuizAttemptRequest(4, Answers: [new QuizQuestionAnswerInput(99, 0)]))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync($"/api/quizzes/{topicQuiz.Id}/attempt", new RecordQuizAttemptRequest(4, Answers: [new QuizQuestionAnswerInput(0, 9)]))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync($"/api/quizzes/{topicQuiz.Id}/attempt", new RecordQuizAttemptRequest(4, Answers: [new QuizQuestionAnswerInput(0, 0), new QuizQuestionAnswerInput(0, 0)]))).StatusCode);

        var allRight = new[] { new QuizQuestionAnswerInput(0, 0), new QuizQuestionAnswerInput(1, 0), new QuizQuestionAnswerInput(2, 0), new QuizQuestionAnswerInput(3, 0) };
        // Attempt 1 (100%) -> 3d, Attempt 2 (100%) -> 7d, Attempt 3 (100%) -> round(7 * ease)
        var a1 = await (await client.PostAsJsonAsync($"/api/quizzes/{topicQuiz.Id}/attempt", new RecordQuizAttemptRequest(4, Answers: allRight))).Content.ReadFromJsonAsync<QuizAttemptDetailDto>();
        Assert.NotNull(a1);
        // Zero missed questions -> flashcards-from-misses returns 400
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsync($"/api/quizzes/{topicQuiz.Id}/attempts/{a1.Id}/flashcards-from-misses", null)).StatusCode);

        Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync($"/api/quizzes/{topicQuiz.Id}/attempt", new RecordQuizAttemptRequest(4, Answers: allRight))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync($"/api/quizzes/{topicQuiz.Id}/attempt", new RecordQuizAttemptRequest(4, Answers: allRight))).StatusCode);

        // 75% (3/4) holds 2d interval
        var threeOfFour = new[] { new QuizQuestionAnswerInput(0, 0), new QuizQuestionAnswerInput(1, 0), new QuizQuestionAnswerInput(2, 0), new QuizQuestionAnswerInput(3, 1) };
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var st = await db.TopicMasteryStates.AsNoTracking().SingleAsync(m => m.TargetKind == "learning_topic" && m.TargetId == topic.Id);
            Assert.True(st.IntervalDays >= 18m); // round(7 * 2.7..2.8)
        }

        // Assess Practice 1 (tied to upcoming Final in 7 days) at 75% AND Topic at 75% -> Practice 1 ranks ahead due to upcoming exam boost
        var p1Quiz = await SeedQuizAsync(
            factory.Services,
            owner.User.Id,
            "Practice 1 Quiz",
            [
                new QuizQuestionDto("P1", ["A", "B"], 0, "Exp"),
                new QuizQuestionDto("P2", ["A", "B"], 0, "Exp"),
                new QuizQuestionDto("P3", ["A", "B"], 0, "Exp"),
                new QuizQuestionDto("P4", ["A", "B"], 0, "Exp"),
            ],
            courseId: course.Id,
            universityActivityItemId: p1.Id);
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync($"/api/quizzes/{p1Quiz.Id}/attempt", new RecordQuizAttemptRequest(3, Answers: threeOfFour))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync($"/api/quizzes/{topicQuiz.Id}/attempt", new RecordQuizAttemptRequest(3, Answers: threeOfFour))).StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var topicState = await db.TopicMasteryStates.AsNoTracking().SingleAsync(m => m.TargetKind == "learning_topic" && m.TargetId == topic.Id);
            Assert.Equal(2.00m, topicState.IntervalDays);
        }

        var recs = await client.GetFromJsonAsync<List<ReviewRecommendationDto>>("/api/learning/recommendations");
        Assert.NotNull(recs);
        Assert.Equal(2, recs.Count);
        Assert.Equal(p1.Id, recs[0].TargetId);
        Assert.True(recs[0].HasUpcomingExam);
        Assert.Equal(7, recs[0].UpcomingExamDaysRemaining);

        // Generalized filter + delete endpoints
        Assert.Single((await client.GetFromJsonAsync<List<UniversityQuizSummaryDto>>($"/api/quizzes?curriculumId={curr.Id}&topicId={topic.Id}"))!);
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/quizzes/{topicQuiz.Id}")).StatusCode);
        Assert.Empty((await client.GetFromJsonAsync<List<UniversityQuizSummaryDto>>($"/api/quizzes?topicId={topic.Id}"))!);
    }
}

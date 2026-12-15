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

public sealed class ExamScopeAndReadinessTests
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

    private static async Task<UniversityActivityItemDto> CreateItemAsync(
        HttpClient client,
        Guid activityId,
        string title,
        DateTimeOffset startAt)
    {
        var res = await client.PostAsJsonAsync(
            $"/api/university/activities/{activityId}/items",
            new CreateActivityItemRequest(title, Schedule: new ActivityItemScheduleInput(startAt, startAt.AddHours(1))));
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

    [Fact]
    public async Task ExamScope_MidtermVsFinalDefaults_CustomOverrides_ProjectedMastery_AndPostExamExpiry()
    {
        var baseNow = new DateTimeOffset(2026, 11, 10, 12, 0, 0, TimeSpan.Zero);
        var clock = new MutableTimeProvider(baseNow);

        await using var baseFactory = new TestAppFactory();
        using var factory = baseFactory.WithWebHostBuilder(b =>
            b.ConfigureServices(services =>
            {
                services.RemoveAll<TimeProvider>();
                services.AddSingleton<TimeProvider>(clock);
            }));

        using var ownerClient = factory.CreateClient();
        using var memberClient = factory.CreateClient();
        var owner = await SetupOwnerAsync(ownerClient);
        await CreateInvitedMemberAsync(ownerClient, memberClient);

        // Create course (no course target mastery -> defaults to 80%)
        var course = await (await ownerClient.PostAsJsonAsync(
            "/api/university/courses",
            new CreateCourseRequest(
                "Algorithms",
                Code: "ALG-101",
                Activities:
                [
                    new CreateActivityRequest("lecture", "Lectures"),
                    new CreateActivityRequest("practice", "Practices"),
                    new CreateActivityRequest("laboratory", "Labs"),
                    new CreateActivityRequest("homework_assignment", "Homework"),
                    new CreateActivityRequest("midterm", "Midterms"),
                    new CreateActivityRequest("exam", "Final Exam"),
                ])))
            .Content.ReadFromJsonAsync<UniversityCourseDto>();
        Assert.NotNull(course);

        var lectures = course.Activities.Single(a => a.ActivityType == "lecture");
        var practices = course.Activities.Single(a => a.ActivityType == "practice");
        var labs = course.Activities.Single(a => a.ActivityType == "laboratory");
        var homeworks = course.Activities.Single(a => a.ActivityType == "homework_assignment");
        var midterms = course.Activities.Single(a => a.ActivityType == "midterm");
        var finals = course.Activities.Single(a => a.ActivityType == "exam");

        // Timeline:
        // Day -20: Lecture 1
        // Day -15: Midterm 1 (past)
        // Day -5: Lecture 2
        // Day -2: Practice 1
        // Day -1: Homework 1 (excluded from Exam Scope)
        // Day +5: Midterm 2 (upcoming)
        // Day +10: Lab 1
        // Day +20: Final Exam (upcoming)
        var lec1 = await CreateItemAsync(ownerClient, lectures.Id, "Lecture 1", baseNow.AddDays(-20));
        var midterm1 = await CreateItemAsync(ownerClient, midterms.Id, "Midterm 1", baseNow.AddDays(-15));
        var lec2 = await CreateItemAsync(ownerClient, lectures.Id, "Lecture 2", baseNow.AddDays(-5));
        var prac1 = await CreateItemAsync(ownerClient, practices.Id, "Practice 1", baseNow.AddDays(-2));
        var hw1 = await CreateItemAsync(ownerClient, homeworks.Id, "Homework 1", baseNow.AddDays(-1));
        var midterm2 = await CreateItemAsync(ownerClient, midterms.Id, "Midterm 2", baseNow.AddDays(5));
        var lab1 = await CreateItemAsync(ownerClient, labs.Id, "Lab 1", baseNow.AddDays(10));
        var finalExam = await CreateItemAsync(ownerClient, finals.Id, "Final Exam", baseNow.AddDays(20));

        // 1. Default midterm scope: Lecture 2 + Practice 1 only (after Midterm 1, <= Midterm 2, no HW)
        var midterm2Scope = await ownerClient.GetFromJsonAsync<ExamScopeConfigDto>(
            $"/api/university/items/{midterm2.Id}/exam-scope");
        Assert.NotNull(midterm2Scope);
        Assert.False(midterm2Scope.HasCustomScope);
        Assert.False(midterm2Scope.IsPast);
        Assert.Equal(80, midterm2Scope.EffectiveTargetMasteryPercent);
        Assert.Equal(80, midterm2Scope.CourseTargetMasteryPercent);
        Assert.Null(midterm2Scope.ExamTargetMasteryPercent);
        Assert.Equal([lec2.Id, prac1.Id], midterm2Scope.ResolvedScopeItemIds);
        Assert.DoesNotContain(hw1.Id, midterm2Scope.ResolvedScopeItemIds);

        // 2. Default final exam scope: ALL preceding lecture/practice/lab items (Lecture 1, Lecture 2, Practice 1, Lab 1)
        var finalScope = await ownerClient.GetFromJsonAsync<ExamScopeConfigDto>(
            $"/api/university/items/{finalExam.Id}/exam-scope");
        Assert.NotNull(finalScope);
        Assert.False(finalScope.HasCustomScope);
        Assert.Equal([lec1.Id, lec2.Id, prac1.Id, lab1.Id], finalScope.ResolvedScopeItemIds);

        // 3. Past midterm reports IsPast = true
        var midterm1Scope = await ownerClient.GetFromJsonAsync<ExamScopeConfigDto>(
            $"/api/university/items/{midterm1.Id}/exam-scope");
        Assert.NotNull(midterm1Scope);
        Assert.True(midterm1Scope.IsPast);

        // 4. Non-exam item returns 400; another user returns 404
        Assert.Equal(
            HttpStatusCode.BadRequest,
            (await ownerClient.GetAsync($"/api/university/items/{lec1.Id}/exam-scope")).StatusCode);
        Assert.Equal(
            HttpStatusCode.NotFound,
            (await memberClient.GetAsync($"/api/university/items/{midterm2.Id}/exam-scope")).StatusCode);
        Assert.Equal(
            HttpStatusCode.NotFound,
            (await memberClient.PutAsJsonAsync(
                $"/api/university/items/{midterm2.Id}/exam-scope",
                new UpdateExamScopeRequest(TargetMasteryPercent: 90))).StatusCode);

        // 5. Assess Lecture 2 with 90% (Good -> S = 3.173 days).
        // At t=0 (now), current mastery = 100%.
        // On Midterm 2 date (t = +5 days), Projected Mastery = R(5; S=3.173) = 85.44%.
        var questions = Enumerable.Range(0, 10)
            .Select(i => new QuizQuestionDto($"Q{i}", ["A", "B"], 0, "Exp"))
            .ToArray();
        var lec2Quiz = await SeedQuizAsync(
            factory.Services, owner.User.Id, "Lecture 2 Quiz", questions, course.Id, lec2.Id);
        var answers = Enumerable.Range(0, 10)
            .Select(i => new QuizQuestionAnswerInput(i, i < 9 ? 0 : 1))
            .ToList();
        var attemptRes = await ownerClient.PostAsJsonAsync(
            $"/api/quizzes/{lec2Quiz.Id}/attempt",
            new RecordQuizAttemptRequest(9, Answers: answers));
        Assert.Equal(HttpStatusCode.OK, attemptRes.StatusCode);

        var readinessAt80 = await ownerClient.GetFromJsonAsync<CourseExamReadinessDto>(
            $"/api/university/courses/{course.Id}/exam-readiness");
        Assert.NotNull(readinessAt80);
        Assert.True(readinessAt80.HasUpcomingExam);
        Assert.Equal(midterm2.Id, readinessAt80.NextExamItemId);
        Assert.Equal(80, readinessAt80.TargetMasteryPercent);
        Assert.Equal(2, readinessAt80.TotalWindowItemCount);
        Assert.Equal(1, readinessAt80.BelowTargetCount); // only prac1 (0% < 80%); lec2 projected is 85.44% >= 80%
        Assert.Equal(1, readinessAt80.UnassessedCount);
        Assert.NotNull(readinessAt80.CoveredItems);
        var lec2Readiness = Assert.Single(readinessAt80.CoveredItems, i => i.ItemId == lec2.Id);
        Assert.Equal(100m, lec2Readiness.EffectiveMasteryPercent);
        Assert.InRange(lec2Readiness.ProjectedMasteryPercent, 85.0m, 86.0m);
        Assert.False(lec2Readiness.IsBelowTarget);

        // 6. Override Midterm 2 target Mastery to 90% and customize Exam Scope to [lec1, lec2]
        var putRes = await ownerClient.PutAsJsonAsync(
            $"/api/university/items/{midterm2.Id}/exam-scope",
            new UpdateExamScopeRequest(
                ScopeItemIds: [lec1.Id, lec2.Id],
                TargetMasteryPercent: 90));
        Assert.Equal(HttpStatusCode.OK, putRes.StatusCode);
        var updatedScope = await putRes.Content.ReadFromJsonAsync<ExamScopeConfigDto>();
        Assert.NotNull(updatedScope);
        Assert.True(updatedScope.HasCustomScope);
        Assert.Equal([lec1.Id, lec2.Id], updatedScope.ResolvedScopeItemIds);
        Assert.Equal(90, updatedScope.ExamTargetMasteryPercent);
        Assert.Equal(90, updatedScope.EffectiveTargetMasteryPercent);
        // Now BOTH lec1 (0% < 90%) and lec2 (projected 85.44% < 90%) are below target!
        Assert.Equal(2, updatedScope.BelowTargetCount);

        var readinessAt90 = await ownerClient.GetFromJsonAsync<CourseExamReadinessDto>(
            $"/api/university/courses/{course.Id}/exam-readiness");
        Assert.NotNull(readinessAt90);
        Assert.Equal(90, readinessAt90.TargetMasteryPercent);
        Assert.True(readinessAt90.HasCustomExamScope);
        Assert.Equal(90, readinessAt90.ExamTargetMasteryOverride);
        Assert.Equal(2, readinessAt90.BelowTargetCount);

        // 7. Course target inheritance: set course target to 85%, clear exam target override -> inherits 85%
        var updCourseRes = await ownerClient.PutAsJsonAsync(
            $"/api/university/courses/{course.Id}",
            new UpdateCourseRequest("Algorithms", Code: "ALG-101", TargetMasteryPercent: 85));
        Assert.Equal(HttpStatusCode.OK, updCourseRes.StatusCode);

        var clearRes = await ownerClient.PutAsJsonAsync(
            $"/api/university/items/{midterm2.Id}/exam-scope",
            new UpdateExamScopeRequest(ResetScopeToDefault: true, ClearTargetMasteryPercent: true));
        Assert.Equal(HttpStatusCode.OK, clearRes.StatusCode);
        var clearedScope = await clearRes.Content.ReadFromJsonAsync<ExamScopeConfigDto>();
        Assert.NotNull(clearedScope);
        Assert.False(clearedScope.HasCustomScope);
        Assert.Null(clearedScope.ExamTargetMasteryPercent);
        Assert.Equal(85, clearedScope.EffectiveTargetMasteryPercent);
        Assert.Equal([lec2.Id, prac1.Id], clearedScope.ResolvedScopeItemIds);

        // 8. Post-exam expiry: advance clock past Midterm 2 (+6 days) and past Final Exam (+21 days)
        clock.Advance(TimeSpan.FromDays(6));
        var afterMidterm2 = await ownerClient.GetFromJsonAsync<CourseExamReadinessDto>(
            $"/api/university/courses/{course.Id}/exam-readiness");
        Assert.NotNull(afterMidterm2);
        // Next upcoming exam is now Final Exam (14 days away), NOT Midterm 2
        Assert.True(afterMidterm2.HasUpcomingExam);
        Assert.Equal(finalExam.Id, afterMidterm2.NextExamItemId);

        clock.Advance(TimeSpan.FromDays(15)); // now at +21 days, past Final Exam
        var afterFinal = await ownerClient.GetFromJsonAsync<CourseExamReadinessDto>(
            $"/api/university/courses/{course.Id}/exam-readiness");
        Assert.NotNull(afterFinal);
        Assert.False(afterFinal.HasUpcomingExam);
        Assert.Null(afterFinal.NextExamItemId);

        // Recommendations should also have HasUpcomingExam == false once all exams have passed
        var recs = await ownerClient.GetFromJsonAsync<List<ReviewRecommendationDto>>("/api/learning/recommendations");
        Assert.NotNull(recs);
        var lec2Rec = Assert.Single(recs, r => r.TargetId == lec2.Id);
        Assert.False(lec2Rec.HasUpcomingExam);
    }
}

using Atrium.Api.Data.Entities;
using Atrium.Api.University;
using Xunit;

namespace Atrium.Api.Tests;

public sealed class UniversityGradeCalculatorTests
{
    private static UniversityCourse CreateCourse(
        string? equation = null,
        string? gradeScaleJson = null,
        string? targetGradeLabel = null) => new()
        {
            Id = Guid.NewGuid(),
            UserId = Guid.NewGuid(),
            Name = "Algorithms",
            FinalGradeEquation = equation,
            GradeScaleJson = gradeScaleJson,
            TargetGradeLabel = targetGradeLabel,
        };

    private static UniversityCourseActivity AddActivity(
        UniversityCourse course,
        string activityType,
        string? title = null,
        bool? requiredForSignature = null,
        decimal? defaultPassingGrade = null,
        int? minAttendanceCount = null,
        int? plannedTotalCount = null)
    {
        var activity = new UniversityCourseActivity
        {
            Id = Guid.NewGuid(),
            CourseId = course.Id,
            UserId = course.UserId,
            ActivityType = activityType,
            Title = title,
            RequiredForSignature = requiredForSignature ?? UniversityConstants.DefaultRequiredForSignature(activityType),
            DefaultPassingGradePercent = defaultPassingGrade,
            MinAttendanceCount = minAttendanceCount,
            PlannedTotalCount = plannedTotalCount,
            SortOrder = course.Activities.Count,
            Course = course,
        };
        course.Activities.Add(activity);
        return activity;
    }

    private static UniversityActivityItem AddItem(
        UniversityCourseActivity activity,
        string title,
        decimal? gradePercent = null,
        decimal? gradeScore = null,
        decimal? gradeMaxScore = null,
        decimal? passingGradePercent = null,
        bool? requiredForSignature = null,
        string attendanceStatus = "pending")
    {
        var item = new UniversityActivityItem
        {
            Id = Guid.NewGuid(),
            ActivityId = activity.Id,
            CourseId = activity.CourseId,
            UserId = activity.UserId,
            Title = title,
            AttendanceStatus = attendanceStatus,
            GradePercent = gradePercent,
            GradeScore = gradeScore,
            GradeMaxScore = gradeMaxScore,
            PassingGradePercent = passingGradePercent,
            RequiredForSignature = requiredForSignature,
            SequenceNumber = activity.Items.Count + 1,
            Activity = activity,
            Course = activity.Course,
        };
        activity.Items.Add(item);
        return item;
    }

    [Fact]
    public void ItemGrading_SupportsPercentageAndScoreMax_WithDefault40PercentPassing()
    {
        var course = CreateCourse();
        var labs = AddActivity(course, "laboratory");

        var pctPass = AddItem(labs, "Lab 1", gradePercent: 40m);
        var pctFail = AddItem(labs, "Lab 2", gradePercent: 39.9m);
        var scorePass = AddItem(labs, "Lab 3", gradeScore: 18m, gradeMaxScore: 25m); // 72%
        var customPassFail = AddItem(labs, "Lab 4", gradePercent: 55m, passingGradePercent: 60m);
        var ungraded = AddItem(labs, "Lab 5");

        Assert.Equal(40m, UniversityGradeCalculator.GetEffectiveGradePercent(pctPass));
        Assert.Equal(40m, UniversityGradeCalculator.GetEffectivePassingGradePercent(pctPass, labs));
        Assert.True(UniversityGradeCalculator.IsGradePassed(pctPass, labs));

        Assert.False(UniversityGradeCalculator.IsGradePassed(pctFail, labs));

        Assert.Equal(72m, UniversityGradeCalculator.GetEffectiveGradePercent(scorePass));
        Assert.True(UniversityGradeCalculator.IsGradePassed(scorePass, labs));

        Assert.Equal(60m, UniversityGradeCalculator.GetEffectivePassingGradePercent(customPassFail, labs));
        Assert.False(UniversityGradeCalculator.IsGradePassed(customPassFail, labs));

        Assert.Null(UniversityGradeCalculator.GetEffectiveGradePercent(ungraded));
        Assert.Null(UniversityGradeCalculator.IsGradePassed(ungraded, labs));
    }

    [Fact]
    public void GradeScale_DefaultsToHungarian1To5_AndSupportsCustomNames()
    {
        var defaultScale = UniversityGradeCalculator.ParseGradeScale(null);
        Assert.Equal(5, defaultScale.Count);
        Assert.Equal("1", UniversityGradeCalculator.ResolveGrade(defaultScale, 39.9m)?.Label);
        Assert.False(UniversityGradeCalculator.ResolveGrade(defaultScale, 39.9m)?.IsPassing);
        Assert.Equal("2", UniversityGradeCalculator.ResolveGrade(defaultScale, 40m)?.Label);
        Assert.Equal("3", UniversityGradeCalculator.ResolveGrade(defaultScale, 55m)?.Label);
        Assert.Equal("4", UniversityGradeCalculator.ResolveGrade(defaultScale, 70m)?.Label);
        Assert.Equal("5", UniversityGradeCalculator.ResolveGrade(defaultScale, 85m)?.Label);

        var custom = new List<GradeScaleBandDto>
        {
            new("Fail", 0m, false),
            new("Pass", 50m, true),
            new("Distinction", 85m, true),
        };
        var err = UniversityGradeCalculator.ValidateAndSerializeGradeScale(custom, out var json);
        Assert.Null(err);
        Assert.NotNull(json);

        var parsed = UniversityGradeCalculator.ParseGradeScale(json);
        Assert.Equal("Fail", UniversityGradeCalculator.ResolveGrade(parsed, 49m)?.Label);
        Assert.Equal("Pass", UniversityGradeCalculator.ResolveGrade(parsed, 70m)?.Label);
        Assert.Equal("Distinction", UniversityGradeCalculator.ResolveGrade(parsed, 92m)?.Label);
    }

    [Fact]
    public void Equation_SupportsSumBestOfXAndWeightedMidtermAndFinalExam()
    {
        var course = CreateCourse(
            equation: "sum(best 3 of 5 labs)*0.2 + 0.4*midterm + 0.4*final exam",
            targetGradeLabel: "5");

        var labs = AddActivity(course, "laboratory");
        AddItem(labs, "Lab 1", gradePercent: 100m);
        AddItem(labs, "Lab 2", gradePercent: 80m);
        AddItem(labs, "Lab 3", gradePercent: 50m);
        AddItem(labs, "Lab 4", gradePercent: 90m);
        AddItem(labs, "Lab 5", gradePercent: 60m);

        var midterm = AddActivity(course, "midterm");
        AddItem(midterm, "Midterm 1", gradeScore: 30m, gradeMaxScore: 40m); // 75%

        var exam = AddActivity(course, "exam");
        AddItem(exam, "Final Exam"); // ungraded

        var summary = UniversityGradeCalculator.CalculateCourseSummary(course);

        Assert.True(summary.HasEquation);
        Assert.Null(summary.EquationError);
        // best 3 of 5 labs = 100 + 90 + 80 = 270; 270 * 0.2 = 54; midterm = 0.4 * 75 = 30; current = 84.0
        Assert.Equal(84.0m, summary.CurrentPercent);
        Assert.Equal("4", summary.CurrentGrade?.Label);
        // max possible with Final Exam = 100 -> 84 + 40 = 124.0
        Assert.Equal(124.0m, summary.MaxPossiblePercent);
        // target 5 (85%): need 1% from 0.4 * final exam => 2.5% on Final Exam
        Assert.Equal("achievable", summary.TargetStatus);
        Assert.Equal(2.5m, summary.MinimumRequiredAveragePercent);
        Assert.Single(summary.RemainingUngradedLabels);
        Assert.Equal("Final Exam", summary.RemainingUngradedLabels[0]);
    }

    [Fact]
    public void Equation_SupportsAvgBestOfXPercentageLiteralsAndTargetSolver()
    {
        var course = CreateCourse(
            equation: "avg(best 3 of 5 labs) * 20% + 40% * midterm + 40% * final exam",
            targetGradeLabel: "4"); // 70%

        var labs = AddActivity(course, "laboratory");
        AddItem(labs, "Lab 1", gradePercent: 80m);
        AddItem(labs, "Lab 2", gradePercent: 90m);
        AddItem(labs, "Lab 3", gradePercent: 70m);
        // 2 more labs not even added yet (of 5)!

        var midterm = AddActivity(course, "midterm");
        AddItem(midterm, "Midterm", gradePercent: 60m);

        var exam = AddActivity(course, "exam");
        AddItem(exam, "Final Exam"); // ungraded

        var summary = UniversityGradeCalculator.CalculateCourseSummary(course);

        Assert.Null(summary.EquationError);
        // Current (ungraded=0): best 3 of [80, 90, 70, 0, 0] = [90, 80, 70], avg = 80 -> 80*0.2 = 16; midterm = 60*0.4 = 24 -> 40.0%
        Assert.Equal(40.0m, summary.CurrentPercent);
        Assert.Equal("2", summary.CurrentGrade?.Label);
        // Max possible (ungraded=100): best 3 of [80, 90, 70, 100, 100] = [100, 100, 90], avg=96.6667 -> 19.3333; midterm=24; exam=40 -> 83.3%
        Assert.Equal(83.3m, summary.MaxPossiblePercent);
        Assert.Equal("achievable", summary.TargetStatus);
        Assert.NotNull(summary.MinimumRequiredAveragePercent);
        Assert.InRange(summary.MinimumRequiredAveragePercent!.Value, 70m, 76m);
        Assert.Equal(3, summary.RemainingUngradedLabels.Count);
    }

    [Fact]
    public void Equation_TargetImpossibleAndAchievedStates()
    {
        var course = CreateCourse(
            equation: "0.5 * midterm + 0.5 * exam",
            targetGradeLabel: "5"); // 85%

        var midterm = AddActivity(course, "midterm");
        AddItem(midterm, "Midterm", gradePercent: 50m);
        var exam = AddActivity(course, "exam");
        AddItem(exam, "Final Exam"); // max possible = 25 + 50 = 75 < 85

        var impossibleSummary = UniversityGradeCalculator.CalculateCourseSummary(course);
        Assert.Equal("impossible", impossibleSummary.TargetStatus);
        Assert.Null(impossibleSummary.MinimumRequiredAveragePercent);

        // Lower target to "2" (40%) -> still needs 30% on final exam
        course.TargetGradeLabel = "2";
        var achievableSummary = UniversityGradeCalculator.CalculateCourseSummary(course);
        Assert.Equal("achievable", achievableSummary.TargetStatus);
        Assert.Equal(30.0m, achievableSummary.MinimumRequiredAveragePercent);

        // Grade final exam at 90% -> current = 70%, target "2" (40%) achieved
        exam.Items.First().GradePercent = 90m;
        var achievedSummary = UniversityGradeCalculator.CalculateCourseSummary(course);
        Assert.Equal("achieved", achievedSummary.TargetStatus);
        Assert.Equal(0m, achievedSummary.MinimumRequiredAveragePercent);
    }

    [Fact]
    public void SignatureRequirement_ExcludesExamByDefault_AndChecksAttendanceAndGrades()
    {
        var course = CreateCourse();

        var lecture = AddActivity(course, "lecture", minAttendanceCount: 2, plannedTotalCount: 3);
        AddItem(lecture, "Lecture 1", attendanceStatus: "attended");
        AddItem(lecture, "Lecture 2", attendanceStatus: "attended");
        AddItem(lecture, "Lecture 3", attendanceStatus: "pending");

        var labs = AddActivity(course, "laboratory");
        AddItem(labs, "Lab 1", gradePercent: 80m);
        AddItem(labs, "Lab 2", gradeScore: 10m, gradeMaxScore: 20m); // 50% >= 40%

        var midterm = AddActivity(course, "midterm");
        AddItem(midterm, "Midterm 1", gradePercent: 60m);

        var exam = AddActivity(course, "exam");
        Assert.False(exam.RequiredForSignature); // exam excluded by default!
        AddItem(exam, "Final Exam"); // ungraded exam must not block signature

        var earned = UniversityGradeCalculator.CalculateSignature(course);
        Assert.Equal("earned", earned.Status);
        Assert.Equal(4, earned.TotalCount); // 1 lecture attendance + 2 labs + 1 midterm
        Assert.Equal(4, earned.PassedCount);
        Assert.Equal(0, earned.FailedCount);
        Assert.Equal(0, earned.PendingCount);

        // Failing a lab breaks signature
        labs.Items.First().GradePercent = 30m;
        var failed = UniversityGradeCalculator.CalculateSignature(course);
        Assert.Equal("failed", failed.Status);
        Assert.Equal(1, failed.FailedCount);
    }

    [Fact]
    public void Equation_OverflowReturnsErrorWithoutThrowing()
    {
        var course = CreateCourse(equation: "9999999999999999 * 9999999999999999");
        var summary = UniversityGradeCalculator.CalculateCourseSummary(course);

        Assert.True(summary.HasEquation);
        Assert.Equal("Equation result overflowed.", summary.EquationError);
        Assert.Null(summary.CurrentPercent);
    }
}

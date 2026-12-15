using System.Text.Json;
using Atrium.Api.Data.Entities;

namespace Atrium.Api.Learning;

/// <summary>
/// Resolves default and custom Exam Scopes, per-exam Target Mastery inheritance,
/// and FSRS-5 Projected Mastery on an Exam date.
/// </summary>
public static class ExamScopeResolver
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public static readonly IReadOnlySet<string> ExamActivityTypes = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "midterm",
        "exam",
    };

    public static readonly IReadOnlySet<string> ScopeEligibleActivityTypes = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "lecture",
        "practice",
        "laboratory",
    };

    public static bool IsExamActivityType(string? activityType) =>
        !string.IsNullOrWhiteSpace(activityType) && ExamActivityTypes.Contains(activityType);

    public static bool IsScopeEligibleActivityType(string? activityType) =>
        !string.IsNullOrWhiteSpace(activityType) && ScopeEligibleActivityTypes.Contains(activityType);

    public static IReadOnlyList<Guid>? ParseCustomScopeItemIds(string? json)
    {
        if (json is null)
        {
            return null;
        }

        try
        {
            var parsed = JsonSerializer.Deserialize<List<Guid>>(json, JsonOptions);
            return parsed is null ? [] : parsed.Distinct().ToList();
        }
        catch (JsonException)
        {
            return [];
        }
    }

    public static string SerializeCustomScopeItemIds(IEnumerable<Guid> ids)
    {
        var distinct = ids.Distinct().ToList();
        return JsonSerializer.Serialize(distinct, JsonOptions);
    }

    public static int ResolveEffectiveTargetMastery(UniversityCourse course, UniversityActivityItem examItem) =>
        examItem.ExamTargetMasteryPercent
        ?? course.TargetMasteryPercent
        ?? LearningConstants.DefaultTargetMasteryPercent;

    public static decimal ComputeProjectedMasteryPercent(TopicMasteryState? state, DateTimeOffset examAt)
    {
        if (state is null || (state.AttemptCount <= 0 && !state.LastAssessedAt.HasValue))
        {
            return 0m;
        }

        return MasteryService.ComputeFsrsMasteryPercent(state, examAt);
    }

    public static List<(UniversityCourseActivity Activity, UniversityActivityItem Item, DateTimeOffset? StartAt)> GetScopeEligibleCourseItems(
        UniversityCourse course)
    {
        return course.Activities
            .Where(a => IsScopeEligibleActivityType(a.ActivityType))
            .SelectMany(a => a.Items.Select(i => (
                Activity: a,
                Item: i,
                StartAt: i.CalendarEvent is not null ? (DateTimeOffset?)i.CalendarEvent.StartAt.ToUniversalTime() : null)))
            .OrderBy(x => x.StartAt ?? DateTimeOffset.MaxValue)
            .ThenBy(x => x.Item.SequenceNumber ?? int.MaxValue)
            .ThenBy(x => x.Item.Title, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    public static List<(UniversityCourseActivity Activity, UniversityActivityItem Item, DateTimeOffset? StartAt)> ResolveDefaultScopeItems(
        UniversityCourse course,
        string examActivityType,
        DateTimeOffset? examStartAt)
    {
        if (!examStartAt.HasValue)
        {
            return [];
        }

        var examUtc = examStartAt.Value.ToUniversalTime();
        DateTimeOffset? priorMidtermAt = null;

        if (string.Equals(examActivityType, "midterm", StringComparison.OrdinalIgnoreCase))
        {
            priorMidtermAt = course.Activities
                .Where(a => string.Equals(a.ActivityType, "midterm", StringComparison.OrdinalIgnoreCase))
                .SelectMany(a => a.Items
                    .Where(i => i.CalendarEvent is not null)
                    .Select(i => i.CalendarEvent!.StartAt.ToUniversalTime()))
                .Where(startAt => startAt < examUtc)
                .OrderBy(startAt => startAt)
                .Select(startAt => (DateTimeOffset?)startAt)
                .LastOrDefault();
        }

        return course.Activities
            .Where(a => IsScopeEligibleActivityType(a.ActivityType))
            .SelectMany(a => a.Items
                .Where(i => i.CalendarEvent is not null)
                .Select(i => (Activity: a, Item: i, StartAt: (DateTimeOffset?)i.CalendarEvent!.StartAt.ToUniversalTime())))
            .Where(x => x.StartAt!.Value <= examUtc
                && (!priorMidtermAt.HasValue || x.StartAt.Value > priorMidtermAt.Value))
            .OrderBy(x => x.StartAt!.Value)
            .ThenBy(x => x.Item.SequenceNumber ?? int.MaxValue)
            .ThenBy(x => x.Item.Title, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    public static List<(UniversityCourseActivity Activity, UniversityActivityItem Item, DateTimeOffset? StartAt)> ResolveScopeItems(
        UniversityCourse course,
        UniversityActivityItem examItem,
        string examActivityType,
        DateTimeOffset? examStartAt)
    {
        var customIds = ParseCustomScopeItemIds(examItem.ExamScopeItemIdsJson);
        if (customIds is null)
        {
            return ResolveDefaultScopeItems(course, examActivityType, examStartAt);
        }

        if (customIds.Count == 0)
        {
            return [];
        }

        var customSet = customIds.ToHashSet();
        return course.Activities
            .SelectMany(a => a.Items
                .Where(i => customSet.Contains(i.Id))
                .Select(i => (
                    Activity: a,
                    Item: i,
                    StartAt: i.CalendarEvent is not null ? (DateTimeOffset?)i.CalendarEvent.StartAt.ToUniversalTime() : null)))
            .OrderBy(x => x.StartAt ?? DateTimeOffset.MaxValue)
            .ThenBy(x => x.Item.SequenceNumber ?? int.MaxValue)
            .ThenBy(x => x.Item.Title, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }
}

using System.Text.Json;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.University;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Learning;

/// <summary>
/// Builds the unified FSRS review recommendation queue, pulling in:
/// 1. Assessed Study Targets (active university courses and non-archived learning curricula).
/// 2. Past or attended lecture/practice/laboratory items in active courses as New / Needs First Review.
/// 3. Upcoming Exam Scope items whose Projected Mastery on exam day is below the Exam target (pull-forward).
/// 4. Whole-Exam Practice recommendations once most scope items are covered or the exam is within 5 days.
/// </summary>
internal static class ReviewQueueBuilder
{
    private const int WholeExamUrgencyWindowDays = 5;

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private sealed record ExamPullContext(
        Guid ExamItemId,
        string ExamTitle,
        DateTimeOffset ExamAt,
        int DaysRemaining,
        int TargetMasteryPercent,
        decimal ProjectedMasteryPercent,
        bool IsPullForward);

    private sealed record StudyAssetLookup(
        Dictionary<Guid, Guid> QuizByUniItem,
        Dictionary<Guid, Guid> QuizByCourse,
        Dictionary<Guid, Guid> QuizByTopic,
        Dictionary<Guid, Guid> QuizByCurriculum,
        Dictionary<Guid, Guid> DeckByUniItem,
        Dictionary<Guid, Guid> DeckByCourse,
        Dictionary<Guid, Guid> DeckByTopic,
        Dictionary<Guid, Guid> DeckByCurriculum,
        HashSet<Guid> UniItemsWithMaterials,
        HashSet<Guid> TopicsWithMaterials,
        HashSet<Guid> UniItemsWithPriorLearnSession,
        HashSet<Guid> TopicsWithPriorLearnSession);

    public static async Task<StudyNextResponseDto> BuildStudyNextAsync(
        AppDbContext db,
        Guid userId,
        DateTimeOffset now,
        int recommendationLimit,
        bool includeUniversityItems,
        CancellationToken ct)
    {
        var clampedRecLimit = Math.Clamp(recommendationLimit <= 0 ? 5 : recommendationLimit, 1, 50);

        var statesQuery = db.TopicMasteryStates
            .AsNoTracking()
            .Where(s => s.UserId == userId && (s.AttemptCount > 0 || s.LastAssessedAt != null));
        if (!includeUniversityItems)
        {
            statesQuery = statesQuery.Where(s => s.TargetKind != LearningConstants.MasteryTargetUniItem);
        }

        var assessedStates = await statesQuery.ToListAsync(ct);
        var stateByKey = assessedStates.ToDictionary(s => (s.TargetKind, s.TargetId));

        var activeCourses = includeUniversityItems
            ? await db.UniversityCourses
                .AsNoTracking()
                .Include(c => c.Activities)
                    .ThenInclude(a => a.Items)
                        .ThenInclude(i => i.CalendarEvent)
                .Where(c => c.UserId == userId && c.Status == "active")
                .ToListAsync(ct)
            : [];

        var topicTargetIds = assessedStates
            .Where(s => s.TargetKind == LearningConstants.MasteryTargetLearningTopic)
            .Select(s => s.TargetId)
            .Distinct()
            .ToList();

        var topicsById = await LoadNonArchivedTopicsAsync(db, userId, topicTargetIds, ct);

        if (activeCourses.Count == 0 && topicsById.Count == 0)
        {
            return new StudyNextResponseDto([], [], []);
        }

        var assets = await LoadStudyAssetLookupAsync(db, userId, ct);
        var recommendations = new List<ReviewRecommendationDto>();
        var upcomingExams = new List<UpcomingExamDto>();
        var upcomingDeadlines = new List<UpcomingDeadlineDto>();

        if (includeUniversityItems && activeCourses.Count > 0)
        {
            BuildUniversityRecommendations(
                activeCourses,
                stateByKey,
                assets,
                now,
                recommendations,
                upcomingExams);

            BuildUpcomingDeadlines(activeCourses, upcomingDeadlines);
        }

        foreach (var state in assessedStates.Where(s => s.TargetKind == LearningConstants.MasteryTargetLearningTopic))
        {
            if (!topicsById.TryGetValue(state.TargetId, out var topic))
            {
                continue;
            }

            recommendations.Add(BuildLearningTopicRecommendation(state, topic, assets, now));
        }

        var orderedExams = upcomingExams
            .OrderBy(e => e.ExamAt)
            .ThenBy(e => e.Title, StringComparer.OrdinalIgnoreCase)
            .Take(6)
            .ToList();

        var orderedDeadlines = upcomingDeadlines
            .OrderBy(d => d.DueAt)
            .ThenBy(d => d.Title, StringComparer.OrdinalIgnoreCase)
            .Take(8)
            .ToList();

        var orderedRecs = recommendations
            .OrderByDescending(r => r.PriorityScore)
            .ThenBy(r => r.ProjectedMasteryPercent ?? r.EffectiveMasteryPercent)
            .ThenBy(r => r.EffectiveMasteryPercent)
            .ThenBy(r => r.LastAssessedAt ?? DateTimeOffset.MaxValue)
            .Take(clampedRecLimit)
            .ToList();

        return new StudyNextResponseDto(orderedExams, orderedDeadlines, orderedRecs);
    }

    public static async Task<IReadOnlyList<ReviewRecommendationDto>> BuildAsync(
        AppDbContext db,
        Guid userId,
        DateTimeOffset now,
        int limit,
        bool includeUniversityItems,
        CancellationToken ct)
    {
        var clampedLimit = Math.Clamp(limit <= 0 ? 20 : limit, 1, 100);

        var statesQuery = db.TopicMasteryStates
            .AsNoTracking()
            .Where(s => s.UserId == userId && (s.AttemptCount > 0 || s.LastAssessedAt != null));
        if (!includeUniversityItems)
        {
            statesQuery = statesQuery.Where(s => s.TargetKind != LearningConstants.MasteryTargetUniItem);
        }

        var assessedStates = await statesQuery.ToListAsync(ct);
        var stateByKey = assessedStates.ToDictionary(s => (s.TargetKind, s.TargetId));

        var activeCourses = includeUniversityItems
            ? await db.UniversityCourses
                .AsNoTracking()
                .Include(c => c.Activities)
                    .ThenInclude(a => a.Items)
                        .ThenInclude(i => i.CalendarEvent)
                .Where(c => c.UserId == userId && c.Status == "active")
                .ToListAsync(ct)
            : [];

        var topicTargetIds = assessedStates
            .Where(s => s.TargetKind == LearningConstants.MasteryTargetLearningTopic)
            .Select(s => s.TargetId)
            .Distinct()
            .ToList();

        var topicsById = await LoadNonArchivedTopicsAsync(db, userId, topicTargetIds, ct);

        if (activeCourses.Count == 0 && topicsById.Count == 0)
        {
            return [];
        }

        var assets = await LoadStudyAssetLookupAsync(db, userId, ct);
        var recommendations = new List<ReviewRecommendationDto>();

        // 1. University Study Targets + Upcoming Exam Pull-Forward + Whole-Exam Practice
        if (includeUniversityItems && activeCourses.Count > 0)
        {
            BuildUniversityRecommendations(
                activeCourses,
                stateByKey,
                assets,
                now,
                recommendations);
        }

        // 2. Learning Curriculum Topics (assessed, non-archived)
        foreach (var state in assessedStates.Where(s => s.TargetKind == LearningConstants.MasteryTargetLearningTopic))
        {
            if (!topicsById.TryGetValue(state.TargetId, out var topic))
            {
                continue;
            }

            recommendations.Add(BuildLearningTopicRecommendation(state, topic, assets, now));
        }

        return recommendations
            .OrderByDescending(r => r.PriorityScore)
            .ThenBy(r => r.ProjectedMasteryPercent ?? r.EffectiveMasteryPercent)
            .ThenBy(r => r.EffectiveMasteryPercent)
            .ThenBy(r => r.LastAssessedAt ?? DateTimeOffset.MaxValue)
            .Take(clampedLimit)
            .ToList();
    }

    private static void BuildUniversityRecommendations(
        List<UniversityCourse> activeCourses,
        Dictionary<(string TargetKind, Guid TargetId), TopicMasteryState> stateByKey,
        StudyAssetLookup assets,
        DateTimeOffset now,
        List<ReviewRecommendationDto> recommendations,
        List<UpcomingExamDto>? upcomingExamSummaries = null)
    {
        foreach (var course in activeCourses)
        {
            var parentTitle = string.IsNullOrWhiteSpace(course.Code)
                ? course.Name
                : $"{course.Code} · {course.Name}";
            var courseTarget = course.TargetMasteryPercent ?? LearningConstants.DefaultTargetMasteryPercent;

            // Collect upcoming exams (strictly >= now; past exams contribute zero boost)
            var upcomingExams = course.Activities
                .Where(a => ExamScopeResolver.IsExamActivityType(a.ActivityType))
                .SelectMany(a => a.Items
                    .Where(i => i.CalendarEvent is not null && i.CalendarEvent.StartAt.ToUniversalTime() >= now)
                    .Select(i => (
                        Activity: a,
                        Item: i,
                        StartAt: i.CalendarEvent!.StartAt.ToUniversalTime())))
                .OrderBy(x => x.StartAt)
                .ToList();

            var examPullByItemId = new Dictionary<Guid, ExamPullContext>();

            foreach (var exam in upcomingExams)
            {
                var examTarget = ExamScopeResolver.ResolveEffectiveTargetMastery(course, exam.Item);
                var scopeItems = ExamScopeResolver.ResolveScopeItems(course, exam.Item, exam.Activity.ActivityType, exam.StartAt);
                if (scopeItems.Count == 0)
                {
                    continue;
                }

                var daysUntil = Math.Max(0, (int)Math.Round((exam.StartAt - now).TotalDays, MidpointRounding.AwayFromZero));

                int assessedCount = 0;
                decimal currentSum = 0m;
                decimal projectedSum = 0m;

                foreach (var scopeEntry in scopeItems)
                {
                    stateByKey.TryGetValue((LearningConstants.MasteryTargetUniItem, scopeEntry.Item.Id), out var itemState);
                    var isAssessed = itemState is not null && (itemState.AttemptCount > 0 || itemState.LastAssessedAt.HasValue);
                    var currentMastery = isAssessed ? MasteryService.ComputeFsrsMasteryPercent(itemState!, now) : 0m;
                    var projectedMastery = ExamScopeResolver.ComputeProjectedMasteryPercent(itemState, exam.StartAt);

                    if (isAssessed)
                    {
                        assessedCount++;
                    }

                    currentSum += currentMastery;
                    projectedSum += projectedMastery;

                    var isPullForward = projectedMastery < examTarget;
                    var candidate = new ExamPullContext(
                        exam.Item.Id,
                        exam.Item.Title,
                        exam.StartAt,
                        daysUntil,
                        examTarget,
                        projectedMastery,
                        isPullForward);

                    if (!examPullByItemId.TryGetValue(scopeEntry.Item.Id, out var existing)
                        || IsMoreUrgentExamContext(candidate, existing))
                    {
                        examPullByItemId[scopeEntry.Item.Id] = candidate;
                    }
                }

                var avgCurrentForExam = Math.Round(currentSum / scopeItems.Count, 2, MidpointRounding.AwayFromZero);
                var avgProjectedForExam = Math.Round(projectedSum / scopeItems.Count, 2, MidpointRounding.AwayFromZero);
                var belowTargetCount = scopeItems.Count(entry =>
                {
                    var hasState = stateByKey.TryGetValue((LearningConstants.MasteryTargetUniItem, entry.Item.Id), out var st);
                    var proj = hasState ? MasteryService.ComputeFsrsMasteryPercent(st!, exam.StartAt) : 0m;
                    return proj < examTarget;
                });

                upcomingExamSummaries?.Add(new UpcomingExamDto(
                    ExamItemId: exam.Item.Id,
                    CourseId: course.Id,
                    CourseName: course.Name,
                    CourseCode: course.Code,
                    CourseColor: course.Color,
                    Title: exam.Item.Title,
                    ActivityType: exam.Activity.ActivityType,
                    ExamAt: exam.StartAt,
                    DaysRemaining: daysUntil,
                    TargetMasteryPercent: examTarget,
                    CurrentAverageMasteryPercent: avgCurrentForExam,
                    ProjectedAverageMasteryPercent: avgProjectedForExam,
                    CoveredItemCount: scopeItems.Count,
                    BelowTargetCount: belowTargetCount,
                    UnassessedCount: scopeItems.Count - assessedCount));

                // Surface Whole-Exam Practice recommendation when most items are covered or exam is within ~3-5 days
                var mostlyCovered = assessedCount > 0 && assessedCount * 2 >= scopeItems.Count;
                var isImminent = daysUntil <= WholeExamUrgencyWindowDays;
                if (mostlyCovered || isImminent)
                {
                    var avgCurrent = avgCurrentForExam;
                    var avgProjected = avgProjectedForExam;
                    var deficit = Math.Max(0m, examTarget - avgProjected);
                    var urgencyBoost = 45m + Math.Max(0m, (14m - Math.Min(14, daysUntil)) * 2.5m);
                    var coverageBonus = mostlyCovered ? 12m : 0m;
                    var priorityScore = Math.Round(
                        urgencyBoost + deficit * 0.9m + coverageBonus,
                        2,
                        MidpointRounding.AwayFromZero);

                    var reason = isImminent
                        ? $"Whole-exam practice for {exam.Item.Title} ({daysUntil}d left)"
                        : $"Whole-exam practice for {exam.Item.Title} ({assessedCount}/{scopeItems.Count} topics covered)";

                    var examQuizId = assets.QuizByUniItem.TryGetValue(exam.Item.Id, out var directExamQuiz)
                        ? directExamQuiz
                        : (assets.QuizByCourse.TryGetValue(course.Id, out var courseQuiz) ? courseQuiz : (Guid?)null);
                    var examDeckId = assets.DeckByUniItem.TryGetValue(exam.Item.Id, out var directExamDeck)
                        ? directExamDeck
                        : (assets.DeckByCourse.TryGetValue(course.Id, out var courseDeck) ? courseDeck : (Guid?)null);
                    var examHasMaterials = assets.UniItemsWithMaterials.Contains(exam.Item.Id)
                        || scopeItems.Any(s => assets.UniItemsWithMaterials.Contains(s.Item.Id));
                    var examHasPriorLearn = assets.UniItemsWithPriorLearnSession.Contains(exam.Item.Id);

                    recommendations.Add(new ReviewRecommendationDto(
                        TargetKind: LearningConstants.MasteryTargetUniItem,
                        TargetId: exam.Item.Id,
                        Title: $"Whole-Exam Practice: {exam.Item.Title}",
                        ParentTitle: parentTitle,
                        CourseId: course.Id,
                        CurriculumId: null,
                        MasteryPercent: avgCurrent,
                        EffectiveMasteryPercent: avgCurrent,
                        TargetMasteryPercent: examTarget,
                        AttemptCount: assessedCount,
                        LastAssessedAt: null,
                        NextReviewAt: null,
                        DaysOverdue: 0d,
                        IsDue: true,
                        HasUpcomingExam: true,
                        UpcomingExamDaysRemaining: daysUntil,
                        UpcomingExamTitle: exam.Item.Title,
                        QuizId: examQuizId,
                        WeakConcepts: [],
                        PriorityScore: priorityScore,
                        IsNew: false,
                        ProjectedMasteryPercent: avgProjected,
                        UpcomingExamTargetMasteryPercent: examTarget,
                        UpcomingExamItemId: exam.Item.Id,
                        UpcomingExamAt: exam.StartAt,
                        IsExamPullForward: avgProjected < examTarget,
                        IsWholeExamPractice: true,
                        Reason: reason,
                        FlashcardDeckId: examDeckId,
                        HasStudyMaterials: examHasMaterials,
                        HasPriorLearnSession: examHasPriorLearn));
                }
            }

            // Evaluate every scope-eligible item (lecture, practice, laboratory) in this active course
            foreach (var activity in course.Activities)
            {
                if (UniversityConstants.IsDeadlineActivityType(activity.ActivityType)
                    || ExamScopeResolver.IsExamActivityType(activity.ActivityType))
                {
                    continue;
                }

                var isScopeEligible = ExamScopeResolver.IsScopeEligibleActivityType(activity.ActivityType);

                foreach (var item in activity.Items)
                {
                    stateByKey.TryGetValue((LearningConstants.MasteryTargetUniItem, item.Id), out var state);
                    var isAssessed = state is not null && (state.AttemptCount > 0 || state.LastAssessedAt.HasValue);
                    examPullByItemId.TryGetValue(item.Id, out var examCtx);

                    var isPast = item.CalendarEvent is not null && item.CalendarEvent.StartAt.ToUniversalTime() <= now;
                    var isAttended = string.Equals(item.AttendanceStatus, "attended", StringComparison.OrdinalIgnoreCase);
                    var isNewSession = !isAssessed && isScopeEligible && (isPast || isAttended);
                    var isExamPullForward = examCtx is not null && examCtx.IsPullForward;

                    // Include if: already assessed, OR past/attended new session, OR pulled forward by an upcoming Exam Scope
                    if (!isAssessed && !isNewSession && !isExamPullForward)
                    {
                        continue;
                    }

                    var effectiveTarget = examCtx?.TargetMasteryPercent ?? courseTarget;
                    var effectiveMastery = isAssessed ? MasteryService.ComputeFsrsMasteryPercent(state!, now) : 0m;
                    var isDue = isNewSession || (isAssessed && state!.NextReviewAt.HasValue && state.NextReviewAt.Value <= now);
                    var daysOverdue = isAssessed && state!.NextReviewAt.HasValue && state.NextReviewAt.Value <= now
                        ? Math.Round(Math.Max(0d, (now - state.NextReviewAt.Value).TotalDays), 2)
                        : 0d;

                    var currentDeficit = Math.Max(0m, effectiveTarget - effectiveMastery);
                    var projectedDeficit = examCtx is not null
                        ? Math.Max(0m, examCtx.TargetMasteryPercent - examCtx.ProjectedMasteryPercent)
                        : 0m;
                    var deficit = Math.Max(currentDeficit, projectedDeficit);

                    var overdueBoost = isAssessed && isDue
                        ? 25m + Math.Min(40m, (decimal)daysOverdue * 3m)
                        : 0m;
                    var newBoost = !isAssessed ? 20m : 0m;
                    var examBoost = 0m;
                    if (examCtx is not null)
                    {
                        var proximity = Math.Max(0m, 30m - Math.Min(30, examCtx.DaysRemaining));
                        examBoost = isExamPullForward
                            ? 40m + proximity * 2m + projectedDeficit * 0.5m
                            : 15m + proximity * 0.75m;
                    }

                    var lowMasteryTieBreaker = (100m - effectiveMastery) * 0.25m;
                    var priorityScore = Math.Round(
                        deficit + overdueBoost + newBoost + examBoost + lowMasteryTieBreaker,
                        2,
                        MidpointRounding.AwayFromZero);

                    var reason = BuildReason(
                        isNew: !isAssessed,
                        examCtx: examCtx,
                        isDue: isDue,
                        daysOverdue: daysOverdue);

                    var quizId = assets.QuizByUniItem.TryGetValue(item.Id, out var directQuiz)
                        ? directQuiz
                        : (assets.QuizByCourse.TryGetValue(course.Id, out var cQuiz) ? cQuiz : (Guid?)null);
                    var deckId = assets.DeckByUniItem.TryGetValue(item.Id, out var directDeck)
                        ? directDeck
                        : (assets.DeckByCourse.TryGetValue(course.Id, out var cDeck) ? cDeck : (Guid?)null);

                    recommendations.Add(new ReviewRecommendationDto(
                        TargetKind: LearningConstants.MasteryTargetUniItem,
                        TargetId: item.Id,
                        Title: item.Title,
                        ParentTitle: parentTitle,
                        CourseId: course.Id,
                        CurriculumId: null,
                        MasteryPercent: effectiveMastery,
                        EffectiveMasteryPercent: effectiveMastery,
                        TargetMasteryPercent: effectiveTarget,
                        AttemptCount: state?.AttemptCount ?? 0,
                        LastAssessedAt: state?.LastAssessedAt,
                        NextReviewAt: state?.NextReviewAt,
                        DaysOverdue: daysOverdue,
                        IsDue: isDue,
                        HasUpcomingExam: examCtx is not null,
                        UpcomingExamDaysRemaining: examCtx?.DaysRemaining,
                        UpcomingExamTitle: examCtx?.ExamTitle,
                        QuizId: quizId,
                        WeakConcepts: state is not null ? DeserializeStringList(state.WeakConceptsJson) : [],
                        PriorityScore: priorityScore,
                        IsNew: !isAssessed,
                        ProjectedMasteryPercent: examCtx?.ProjectedMasteryPercent,
                        UpcomingExamTargetMasteryPercent: examCtx?.TargetMasteryPercent,
                        UpcomingExamItemId: examCtx?.ExamItemId,
                        UpcomingExamAt: examCtx?.ExamAt,
                        IsExamPullForward: isExamPullForward,
                        IsWholeExamPractice: false,
                        Reason: reason,
                        FlashcardDeckId: deckId,
                        HasStudyMaterials: assets.UniItemsWithMaterials.Contains(item.Id),
                        HasPriorLearnSession: assets.UniItemsWithPriorLearnSession.Contains(item.Id)));
                }
            }
        }
    }

    private static ReviewRecommendationDto BuildLearningTopicRecommendation(
        TopicMasteryState state,
        LearningTopic topic,
        StudyAssetLookup assets,
        DateTimeOffset now)
    {
        var effectiveMastery = MasteryService.ComputeFsrsMasteryPercent(state, now);
        var isDue = state.NextReviewAt.HasValue && state.NextReviewAt.Value <= now;
        var daysOverdue = isDue
            ? Math.Round(Math.Max(0d, (now - state.NextReviewAt!.Value).TotalDays), 2)
            : 0d;

        var deficit = Math.Max(0m, topic.TargetMasteryPercent - effectiveMastery);
        var overdueBoost = isDue ? 25m + Math.Min(40m, (decimal)daysOverdue * 3m) : 0m;
        var lowMasteryTieBreaker = (100m - effectiveMastery) * 0.25m;
        var priorityScore = Math.Round(
            deficit + overdueBoost + lowMasteryTieBreaker,
            2,
            MidpointRounding.AwayFromZero);

        var quizId = assets.QuizByTopic.TryGetValue(topic.Id, out var directQuiz)
            ? directQuiz
            : (assets.QuizByCurriculum.TryGetValue(topic.CurriculumId, out var currQuiz) ? currQuiz : (Guid?)null);
        var deckId = assets.DeckByTopic.TryGetValue(topic.Id, out var directDeck)
            ? directDeck
            : (assets.DeckByCurriculum.TryGetValue(topic.CurriculumId, out var currDeck) ? currDeck : (Guid?)null);

        return new ReviewRecommendationDto(
            TargetKind: state.TargetKind,
            TargetId: state.TargetId,
            Title: topic.Title,
            ParentTitle: $"{topic.Curriculum.Title} / {topic.Module.Title}",
            CourseId: null,
            CurriculumId: topic.CurriculumId,
            MasteryPercent: effectiveMastery,
            EffectiveMasteryPercent: effectiveMastery,
            TargetMasteryPercent: topic.TargetMasteryPercent,
            AttemptCount: state.AttemptCount,
            LastAssessedAt: state.LastAssessedAt,
            NextReviewAt: state.NextReviewAt,
            DaysOverdue: daysOverdue,
            IsDue: isDue,
            HasUpcomingExam: false,
            UpcomingExamDaysRemaining: null,
            UpcomingExamTitle: null,
            QuizId: quizId,
            WeakConcepts: DeserializeStringList(state.WeakConceptsJson),
            PriorityScore: priorityScore,
            IsNew: false,
            ProjectedMasteryPercent: null,
            UpcomingExamTargetMasteryPercent: null,
            UpcomingExamItemId: null,
            UpcomingExamAt: null,
            IsExamPullForward: false,
            IsWholeExamPractice: false,
            Reason: isDue ? $"Overdue by {daysOverdue:0.#}d" : null,
            FlashcardDeckId: deckId,
            HasStudyMaterials: assets.TopicsWithMaterials.Contains(topic.Id),
            HasPriorLearnSession: assets.TopicsWithPriorLearnSession.Contains(topic.Id));
    }

    private static void BuildUpcomingDeadlines(
        List<UniversityCourse> activeCourses,
        List<UpcomingDeadlineDto> upcomingDeadlines)
    {
        foreach (var course in activeCourses)
        {
            foreach (var activity in course.Activities)
            {
                if (!UniversityConstants.IsDeadlineActivityType(activity.ActivityType))
                {
                    continue;
                }

                foreach (var item in activity.Items)
                {
                    if (item.CalendarEvent is null)
                    {
                        continue;
                    }

                    var effectiveGradePercent = UniversityGradeCalculator.GetEffectiveGradePercent(item);
                    var effectiveIsCompleted = item.IsCompleted || effectiveGradePercent.HasValue;
                    if (effectiveIsCompleted)
                    {
                        continue;
                    }

                    upcomingDeadlines.Add(new UpcomingDeadlineDto(
                        item.Id,
                        item.ActivityId,
                        item.CourseId,
                        course.Name,
                        course.Code,
                        course.Color,
                        activity.ActivityType,
                        item.Title,
                        item.Theme,
                        item.CalendarEvent.StartAt.ToUniversalTime(),
                        item.CalendarEvent.IsAllDay,
                        item.IsCompleted,
                        effectiveIsCompleted,
                        effectiveGradePercent));
                }
            }
        }
    }

    private static bool IsMoreUrgentExamContext(ExamPullContext candidate, ExamPullContext existing)
    {
        if (candidate.IsPullForward != existing.IsPullForward)
        {
            return candidate.IsPullForward;
        }

        if (candidate.DaysRemaining != existing.DaysRemaining)
        {
            return candidate.DaysRemaining < existing.DaysRemaining;
        }

        var candidateDeficit = Math.Max(0m, candidate.TargetMasteryPercent - candidate.ProjectedMasteryPercent);
        var existingDeficit = Math.Max(0m, existing.TargetMasteryPercent - existing.ProjectedMasteryPercent);
        return candidateDeficit > existingDeficit;
    }

    private static string? BuildReason(
        bool isNew,
        ExamPullContext? examCtx,
        bool isDue,
        double daysOverdue)
    {
        if (examCtx is not null && examCtx.IsPullForward)
        {
            var projectedRounded = Math.Round(examCtx.ProjectedMasteryPercent, 0, MidpointRounding.AwayFromZero);
            return isNew
                ? $"New · Needed for {examCtx.ExamTitle} (target {examCtx.TargetMasteryPercent}%)"
                : $"Projected {projectedRounded:0}% on {examCtx.ExamTitle} (target {examCtx.TargetMasteryPercent}%)";
        }

        if (isNew)
        {
            return "New / Needs First Review";
        }

        if (isDue)
        {
            return daysOverdue >= 1d ? $"Overdue by {daysOverdue:0.#}d" : "Due for review";
        }

        return null;
    }

    private static async Task<Dictionary<Guid, LearningTopic>> LoadNonArchivedTopicsAsync(
        AppDbContext db,
        Guid userId,
        List<Guid> topicTargetIds,
        CancellationToken ct)
    {
        if (topicTargetIds.Count == 0)
        {
            return [];
        }

        var topics = await db.LearningTopics
            .AsNoTracking()
            .Include(t => t.Curriculum)
            .Include(t => t.Module)
            .Where(t => t.UserId == userId && topicTargetIds.Contains(t.Id))
            .ToListAsync(ct);

        return topics
            .Where(t => !string.Equals(t.Curriculum.Status, "archived", StringComparison.OrdinalIgnoreCase))
            .ToDictionary(t => t.Id);
    }

    private static async Task<StudyAssetLookup> LoadStudyAssetLookupAsync(
        AppDbContext db,
        Guid userId,
        CancellationToken ct)
    {
        var quizzes = (await db.UniversityQuizzes
            .AsNoTracking()
            .Where(q => q.UserId == userId)
            .Select(q => new
            {
                q.Id,
                q.CourseId,
                q.UniversityActivityItemId,
                q.LearningCurriculumId,
                q.LearningTopicId,
                q.CreatedAt,
            })
            .ToListAsync(ct))
            .OrderByDescending(q => q.CreatedAt)
            .ToList();

        var quizByUniItem = new Dictionary<Guid, Guid>();
        var quizByCourse = new Dictionary<Guid, Guid>();
        var quizByTopic = new Dictionary<Guid, Guid>();
        var quizByCurriculum = new Dictionary<Guid, Guid>();

        foreach (var q in quizzes)
        {
            if (q.UniversityActivityItemId.HasValue) quizByUniItem.TryAdd(q.UniversityActivityItemId.Value, q.Id);
            else if (q.CourseId.HasValue) quizByCourse.TryAdd(q.CourseId.Value, q.Id);

            if (q.LearningTopicId.HasValue) quizByTopic.TryAdd(q.LearningTopicId.Value, q.Id);
            else if (q.LearningCurriculumId.HasValue) quizByCurriculum.TryAdd(q.LearningCurriculumId.Value, q.Id);
        }

        var decks = (await db.UniversityFlashcardDecks
            .AsNoTracking()
            .Where(d => d.UserId == userId)
            .Select(d => new
            {
                d.Id,
                d.CourseId,
                d.UniversityActivityItemId,
                d.LearningCurriculumId,
                d.LearningTopicId,
                d.CreatedAt,
            })
            .ToListAsync(ct))
            .OrderByDescending(d => d.CreatedAt)
            .ToList();

        var deckByUniItem = new Dictionary<Guid, Guid>();
        var deckByCourse = new Dictionary<Guid, Guid>();
        var deckByTopic = new Dictionary<Guid, Guid>();
        var deckByCurriculum = new Dictionary<Guid, Guid>();

        foreach (var d in decks)
        {
            if (d.UniversityActivityItemId.HasValue) deckByUniItem.TryAdd(d.UniversityActivityItemId.Value, d.Id);
            else if (d.CourseId.HasValue) deckByCourse.TryAdd(d.CourseId.Value, d.Id);

            if (d.LearningTopicId.HasValue) deckByTopic.TryAdd(d.LearningTopicId.Value, d.Id);
            else if (d.LearningCurriculumId.HasValue) deckByCurriculum.TryAdd(d.LearningCurriculumId.Value, d.Id);
        }

        var attachments = await db.Attachments
            .AsNoTracking()
            .Where(a => a.UserId == userId
                && (a.UniversityActivityItemId != null || a.LearningTopicId != null))
            .Select(a => new { a.UniversityActivityItemId, a.LearningTopicId })
            .ToListAsync(ct);

        var notes = await db.Notes
            .AsNoTracking()
            .Where(n => n.UserId == userId
                && n.DeletedAt == null
                && (n.UniversityActivityItemId != null || n.LearningTopicId != null))
            .Select(n => new { n.UniversityActivityItemId, n.LearningTopicId })
            .ToListAsync(ct);

        var uniItemsWithMaterials = new HashSet<Guid>();
        var topicsWithMaterials = new HashSet<Guid>();
        foreach (var a in attachments)
        {
            if (a.UniversityActivityItemId.HasValue) uniItemsWithMaterials.Add(a.UniversityActivityItemId.Value);
            if (a.LearningTopicId.HasValue) topicsWithMaterials.Add(a.LearningTopicId.Value);
        }
        foreach (var n in notes)
        {
            if (n.UniversityActivityItemId.HasValue) uniItemsWithMaterials.Add(n.UniversityActivityItemId.Value);
            if (n.LearningTopicId.HasValue) topicsWithMaterials.Add(n.LearningTopicId.Value);
        }

        var learnScopeJsons = await db.LearnSessions
            .AsNoTracking()
            .Where(s => s.UserId == userId)
            .Select(s => s.ScopeJson)
            .ToListAsync(ct);

        var uniItemsWithPriorLearn = new HashSet<Guid>();
        var topicsWithPriorLearn = new HashSet<Guid>();
        foreach (var scopeJson in learnScopeJsons)
        {
            var scope = LearnSessionService.DeserializeScope(scopeJson);
            foreach (var itemId in scope.ActivityItemIds) uniItemsWithPriorLearn.Add(itemId);
            foreach (var topicId in scope.TopicIds) topicsWithPriorLearn.Add(topicId);
        }

        return new StudyAssetLookup(
            quizByUniItem,
            quizByCourse,
            quizByTopic,
            quizByCurriculum,
            deckByUniItem,
            deckByCourse,
            deckByTopic,
            deckByCurriculum,
            uniItemsWithMaterials,
            topicsWithMaterials,
            uniItemsWithPriorLearn,
            topicsWithPriorLearn);
    }

    private static List<string> DeserializeStringList(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
        {
            return [];
        }

        try
        {
            return JsonSerializer.Deserialize<List<string>>(json, JsonOptions) ?? [];
        }
        catch (JsonException)
        {
            return [];
        }
    }
}

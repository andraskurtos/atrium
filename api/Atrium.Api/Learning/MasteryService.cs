using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Endpoints;
using Atrium.Api.Knowledge;
using Atrium.Api.University;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Learning;

public sealed class MasteryService(
    AppDbContext db,
    KnowledgeGraphService graphService,
    TimeProvider? timeProvider = null)
{
    private const int ExamWindowDays = 14;
    private const int MaxStoredWeakConcepts = 20;

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    private readonly TimeProvider _timeProvider = timeProvider ?? TimeProvider.System;

    public async Task<KnowledgeResult<QuizAttemptDetailDto>> RecordQuizAttemptAsync(
        Guid userId,
        UniversityQuiz quiz,
        RecordQuizAttemptRequest request,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(quiz);
        ArgumentNullException.ThrowIfNull(request);

        var mode = string.IsNullOrWhiteSpace(request.Mode)
            ? "study"
            : request.Mode.Trim().ToLowerInvariant();
        if (!LearningConstants.ValidQuizAttemptModes.Contains(mode))
        {
            return KnowledgeResult.BadRequest<QuizAttemptDetailDto>("Quiz attempt mode must be study or exam.");
        }

        if (request.DurationSeconds is < 0)
        {
            return KnowledgeResult.BadRequest<QuizAttemptDetailDto>("DurationSeconds cannot be negative.");
        }

        var questions = DeserializeQuestions(quiz.QuestionsJson);
        var totalQuestions = quiz.QuestionCount > 0 ? quiz.QuestionCount : questions.Count;

        if (request.Score < 0 || request.Score > totalQuestions)
        {
            return KnowledgeResult.BadRequest<QuizAttemptDetailDto>($"Score must be between 0 and {totalQuestions}.");
        }

        var hasAnswers = request.Answers is { Count: > 0 };
        var answerValidationErr = ValidateAndSortAnswers(
            hasAnswers ? request.Answers! : null,
            questions,
            out var orderedAnswers);
        if (answerValidationErr is not null)
        {
            return KnowledgeResult.BadRequest<QuizAttemptDetailDto>(answerValidationErr);
        }

        var (ownedUniItemIds, ownedTopicIds) = await LoadOwnedAttributionTargetsAsync(
            userId,
            quiz,
            questions,
            orderedAnswers,
            ct);

        var now = _timeProvider.GetUtcNow();
        var attemptId = Guid.NewGuid();
        var (questionAttempts, resultQuestions) = BuildQuestionAttempts(
            attemptId,
            quiz,
            questions,
            orderedAnswers,
            ownedUniItemIds,
            ownedTopicIds);

        var score = hasAnswers
            ? questionAttempts.Count(q => q.IsCorrect)
            : request.Score;
        var percent = totalQuestions > 0
            ? Math.Round((decimal)score / totalQuestions * 100m, 2, MidpointRounding.AwayFromZero)
            : 0m;

        var attempt = new QuizAttempt
        {
            Id = attemptId,
            UserId = userId,
            QuizId = quiz.Id,
            LearnSessionId = request.LearnSessionId ?? quiz.LearnSessionId,
            Mode = mode,
            Score = score,
            TotalQuestions = totalQuestions,
            Percent = percent,
            DurationSeconds = request.DurationSeconds,
            CompletedAt = now,
        };

        foreach (var qa in questionAttempts)
        {
            attempt.QuestionAttempts.Add(qa);
        }

        quiz.AttemptCount += 1;
        quiz.LastScore = score;
        quiz.BestScore = quiz.BestScore.HasValue ? Math.Max(quiz.BestScore.Value, score) : score;
        quiz.LastPlayedAt = now;
        quiz.UpdatedAt = now;

        db.QuizAttempts.Add(attempt);

        await UpdateTargetMasteryStatesAsync(
            userId,
            quiz,
            attempt.Id,
            questionAttempts,
            percent,
            ownedUniItemIds,
            ownedTopicIds,
            now,
            ct);

        await db.SaveChangesAsync(ct);

        var attemptHash = Convert.ToHexString(SHA256.HashData(
            Encoding.UTF8.GetBytes($"{attempt.QuizId}:{attempt.Score}:{attempt.Percent}:{attempt.TotalQuestions}")));
        await graphService.EnqueueExtractionJobAsync(
            userId,
            KnowledgeGraphConstants.ExtractionSourceQuizAttempt,
            attempt.Id,
            attemptHash,
            ct);

        return KnowledgeResult.Ok(new QuizAttemptDetailDto(
            attempt.Id,
            attempt.QuizId,
            attempt.Mode,
            attempt.Score,
            attempt.TotalQuestions,
            attempt.Percent,
            attempt.CompletedAt,
            resultQuestions,
            attempt.DurationSeconds,
            attempt.LearnSessionId));
    }

    public static decimal ComputeFsrsMasteryPercent(TopicMasteryState state, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(state);

        var lastReviewAt = state.FsrsLastReviewAt ?? state.LastAssessedAt;
        if (!lastReviewAt.HasValue)
        {
            return 0m;
        }

        var stability = state.FsrsStability;
        if (stability <= 0d && (state.AttemptCount > 0 || state.LastAssessedAt.HasValue))
        {
            stability = FsrsScheduler.SeedFromLegacySm2(state.IntervalDays, state.EaseFactor).Stability;
        }

        return FsrsScheduler.ComputeCurrentMasteryPercent(stability, lastReviewAt, now);
    }

    public async Task<IReadOnlyList<TopicMasteryState>> RecordActiveRecallReviewsAsync(
        Guid userId,
        IReadOnlyList<(string TargetKind, Guid TargetId, decimal ScorePercent)> reviews,
        string sourceKind,
        Guid? sourceId,
        CancellationToken ct)
    {
        if (reviews is null || reviews.Count == 0)
        {
            return [];
        }

        var normalized = reviews
            .Where(r => !string.IsNullOrWhiteSpace(r.TargetKind))
            .Select(r => (TargetKind: r.TargetKind.Trim().ToLowerInvariant(), r.TargetId, r.ScorePercent))
            .Where(r => r.TargetKind is LearningConstants.MasteryTargetUniItem or LearningConstants.MasteryTargetLearningTopic)
            .ToList();

        if (normalized.Count == 0)
        {
            return [];
        }

        var targetIds = normalized.Select(r => r.TargetId).Distinct().ToList();
        var existingStates = (await db.TopicMasteryStates
            .Where(s => s.UserId == userId && targetIds.Contains(s.TargetId))
            .ToListAsync(ct))
            .ToDictionary(s => (s.TargetKind, s.TargetId));

        var now = _timeProvider.GetUtcNow();
        var updatedStates = new List<TopicMasteryState>(normalized.Count);
        foreach (var (targetKind, targetId, scorePercent) in normalized)
        {
            if (!existingStates.TryGetValue((targetKind, targetId), out var state))
            {
                state = new TopicMasteryState
                {
                    Id = Guid.NewGuid(),
                    UserId = userId,
                    TargetKind = targetKind,
                    TargetId = targetId,
                    MasteryPercent = 0m,
                    AttemptCount = 0,
                    IntervalDays = 0m,
                    EaseFactor = 2.50m,
                    FsrsStability = 0d,
                    FsrsDifficulty = 0d,
                    FsrsState = FsrsCardStatus.New,
                    FsrsReps = 0,
                    FsrsLapses = 0,
                    WeakConceptsJson = "[]",
                    UpdatedAt = now,
                };
                db.TopicMasteryStates.Add(state);
                existingStates[(targetKind, targetId)] = state;
            }

            var log = ApplyFsrsMasteryUpdate(state, scorePercent, sourceKind, sourceId, [], [], now);
            db.FsrsReviewLogs.Add(log);
            updatedStates.Add(state);
        }

        await db.SaveChangesAsync(ct);
        return updatedStates;
    }

    public async Task<KnowledgeResult<IReadOnlyList<ReviewRecommendationDto>>> GetRecommendationsAsync(
        ClaimsPrincipal principal,
        bool enforceAgentPrivacy,
        int limit,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<IReadOnlyList<ReviewRecommendationDto>>();

        var enforceScopes = enforceAgentPrivacy || IsPatPrincipal(principal);
        if (enforceScopes && !HasScope(principal, "learning:read"))
        {
            return KnowledgeResult.Forbidden<IReadOnlyList<ReviewRecommendationDto>>("Missing required scope: learning:read");
        }

        var includeUniversityItems = !enforceScopes || HasScope(principal, "university:read");
        var items = await GetRecommendationsAsync(userId.Value, limit, ct, includeUniversityItems);
        return KnowledgeResult.Ok(items);
    }

    public async Task<IReadOnlyList<ReviewRecommendationDto>> GetRecommendationsAsync(
        Guid userId,
        int limit,
        CancellationToken ct,
        bool includeUniversityItems = true)
    {
        var clampedLimit = Math.Clamp(limit <= 0 ? 20 : limit, 1, 100);
        var now = _timeProvider.GetUtcNow();

        // Strictly exclude unassessed items (AttemptCount == 0 && LastAssessedAt == null)
        var statesQuery = db.TopicMasteryStates
            .AsNoTracking()
            .Where(s => s.UserId == userId && (s.AttemptCount > 0 || s.LastAssessedAt != null));
        if (!includeUniversityItems)
        {
            statesQuery = statesQuery.Where(s => s.TargetKind != LearningConstants.MasteryTargetUniItem);
        }

        var assessedStates = await statesQuery.ToListAsync(ct);

        if (assessedStates.Count == 0)
        {
            return [];
        }

        var uniTargetIds = includeUniversityItems
            ? assessedStates
                .Where(s => s.TargetKind == LearningConstants.MasteryTargetUniItem)
                .Select(s => s.TargetId)
                .Distinct()
                .ToList()
            : [];

        var topicTargetIds = assessedStates
            .Where(s => s.TargetKind == LearningConstants.MasteryTargetLearningTopic)
            .Select(s => s.TargetId)
            .Distinct()
            .ToList();

        var uniItemsById = await LoadNonArchivedUniItemsAsync(userId, uniTargetIds, ct);
        var topicsById = await LoadNonArchivedTopicsAsync(userId, topicTargetIds, ct);
        var (windowItemExamLookup, courseExamLookup) = await LoadUpcomingExamLookupsAsync(
            userId,
            uniItemsById.Values.Select(i => i.CourseId).Distinct().ToList(),
            now,
            ct);
        var quizLookup = await LoadLatestQuizLookupAsync(userId, ct);

        var recommendations = new List<ReviewRecommendationDto>();
        foreach (var state in assessedStates)
        {
            var recommendation = BuildRecommendationDto(
                state,
                uniItemsById,
                topicsById,
                windowItemExamLookup,
                courseExamLookup,
                quizLookup,
                now,
                includeUniversityItems);
            if (recommendation is not null)
            {
                recommendations.Add(recommendation);
            }
        }

        return recommendations
            .OrderByDescending(r => r.PriorityScore)
            .ThenBy(r => r.EffectiveMasteryPercent)
            .ThenBy(r => r.LastAssessedAt ?? DateTimeOffset.MaxValue)
            .Take(clampedLimit)
            .ToList();
    }

    public async Task<KnowledgeResult<ExamScopeConfigDto>> GetExamScopeConfigAsync(
        Guid userId,
        Guid examItemId,
        CancellationToken ct)
    {
        var item = await db.UniversityActivityItems
            .AsNoTracking()
            .Include(i => i.Activity)
            .Include(i => i.CalendarEvent)
            .FirstOrDefaultAsync(i => i.Id == examItemId && i.UserId == userId, ct);

        if (item is null)
        {
            return KnowledgeResult.NotFound<ExamScopeConfigDto>("Exam item not found.");
        }

        if (!ExamScopeResolver.IsExamActivityType(item.Activity.ActivityType))
        {
            return KnowledgeResult.BadRequest<ExamScopeConfigDto>(
                "Exam scope configuration is only supported for midterm and exam items.");
        }

        var course = await db.UniversityCourses
            .AsNoTracking()
            .Include(c => c.Activities)
                .ThenInclude(a => a.Items)
                    .ThenInclude(i => i.CalendarEvent)
            .FirstOrDefaultAsync(c => c.Id == item.CourseId && c.UserId == userId, ct);

        if (course is null)
        {
            return KnowledgeResult.NotFound<ExamScopeConfigDto>("Course not found.");
        }

        var dto = await BuildExamScopeConfigDtoAsync(userId, course, item, item.Activity.ActivityType, ct);
        return KnowledgeResult.Ok(dto);
    }

    public async Task<KnowledgeResult<ExamScopeConfigDto>> UpdateExamScopeConfigAsync(
        Guid userId,
        Guid examItemId,
        UpdateExamScopeRequest request,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(request);

        var item = await db.UniversityActivityItems
            .Include(i => i.Activity)
            .Include(i => i.CalendarEvent)
            .FirstOrDefaultAsync(i => i.Id == examItemId && i.UserId == userId, ct);

        if (item is null)
        {
            return KnowledgeResult.NotFound<ExamScopeConfigDto>("Exam item not found.");
        }

        if (!ExamScopeResolver.IsExamActivityType(item.Activity.ActivityType))
        {
            return KnowledgeResult.BadRequest<ExamScopeConfigDto>(
                "Exam scope configuration is only supported for midterm and exam items.");
        }

        if (request.TargetMasteryPercent.HasValue && (request.TargetMasteryPercent.Value < 1 || request.TargetMasteryPercent.Value > 100))
        {
            return KnowledgeResult.BadRequest<ExamScopeConfigDto>(
                "Target mastery percent must be between 1 and 100.");
        }

        var course = await db.UniversityCourses
            .AsNoTracking()
            .Include(c => c.Activities)
                .ThenInclude(a => a.Items)
                    .ThenInclude(i => i.CalendarEvent)
            .FirstOrDefaultAsync(c => c.Id == item.CourseId && c.UserId == userId, ct);

        if (course is null)
        {
            return KnowledgeResult.NotFound<ExamScopeConfigDto>("Course not found.");
        }

        if (request.ResetScopeToDefault)
        {
            item.ExamScopeItemIdsJson = null;
        }
        else if (request.ScopeItemIds is not null)
        {
            var validCourseItemIds = course.Activities
                .SelectMany(a => a.Items)
                .Select(i => i.Id)
                .ToHashSet();

            var invalidIds = request.ScopeItemIds.Where(id => !validCourseItemIds.Contains(id)).ToList();
            if (invalidIds.Count > 0)
            {
                return KnowledgeResult.BadRequest<ExamScopeConfigDto>(
                    "All exam scope item IDs must belong to the same course.");
            }

            item.ExamScopeItemIdsJson = ExamScopeResolver.SerializeCustomScopeItemIds(request.ScopeItemIds);
        }

        if (request.ClearTargetMasteryPercent)
        {
            item.ExamTargetMasteryPercent = null;
        }
        else if (request.TargetMasteryPercent.HasValue)
        {
            item.ExamTargetMasteryPercent = request.TargetMasteryPercent.Value;
        }

        item.UpdatedAt = _timeProvider.GetUtcNow();
        await db.SaveChangesAsync(ct);

        var dto = await BuildExamScopeConfigDtoAsync(userId, course, item, item.Activity.ActivityType, ct);
        return KnowledgeResult.Ok(dto);
    }

    private async Task<ExamScopeConfigDto> BuildExamScopeConfigDtoAsync(
        Guid userId,
        UniversityCourse course,
        UniversityActivityItem examItem,
        string examActivityType,
        CancellationToken ct)
    {
        var now = _timeProvider.GetUtcNow();
        DateTimeOffset? examAt = examItem.CalendarEvent is not null
            ? examItem.CalendarEvent.StartAt.ToUniversalTime()
            : null;
        var isPast = examAt.HasValue && examAt.Value < now;

        var courseTarget = course.TargetMasteryPercent ?? LearningConstants.DefaultTargetMasteryPercent;
        var effectiveTarget = ExamScopeResolver.ResolveEffectiveTargetMastery(course, examItem);
        var customIds = ExamScopeResolver.ParseCustomScopeItemIds(examItem.ExamScopeItemIdsJson);
        var defaultItems = ExamScopeResolver.ResolveDefaultScopeItems(course, examActivityType, examAt);
        var resolvedItems = ExamScopeResolver.ResolveScopeItems(course, examItem, examActivityType, examAt);

        var defaultIdSet = defaultItems.Select(x => x.Item.Id).ToHashSet();
        var resolvedIdSet = resolvedItems.Select(x => x.Item.Id).ToHashSet();

        var availableItems = ExamScopeResolver.GetScopeEligibleCourseItems(course)
            .Select(x => new ExamScopeCandidateItemDto(
                x.Item.Id,
                x.Activity.Id,
                x.Activity.ActivityType,
                x.Item.Title,
                x.Item.Theme,
                x.StartAt,
                defaultIdSet.Contains(x.Item.Id),
                resolvedIdSet.Contains(x.Item.Id)))
            .ToList();

        var projectionAt = examAt ?? now;
        var (coveredItems, _, unassessedCount, currentAvg, projectedAvg) = await EvaluateExamReadinessItemsAsync(
            userId,
            resolvedItems,
            effectiveTarget,
            now,
            projectionAt,
            ct);

        var belowTargetCount = coveredItems.Count(i => i.IsBelowTarget);

        return new ExamScopeConfigDto(
            examItem.Id,
            course.Id,
            examItem.Title,
            examActivityType,
            examAt,
            isPast,
            HasCustomScope: customIds is not null,
            CustomScopeItemIds: customIds,
            ResolvedScopeItemIds: resolvedItems.Select(x => x.Item.Id).ToList(),
            ExamTargetMasteryPercent: examItem.ExamTargetMasteryPercent,
            CourseTargetMasteryPercent: courseTarget,
            EffectiveTargetMasteryPercent: effectiveTarget,
            CurrentAverageMasteryPercent: currentAvg,
            ProjectedAverageMasteryPercent: projectedAvg,
            CoveredItemCount: coveredItems.Count,
            BelowTargetCount: belowTargetCount,
            UnassessedCount: unassessedCount,
            AvailableItems: availableItems,
            CoveredItems: coveredItems);
    }

    private async Task<(
        List<ExamReadinessItemDto> CoveredItems,
        List<ExamReadinessItemDto> WeakItems,
        int UnassessedCount,
        decimal? CurrentAverageMasteryPercent,
        decimal? ProjectedAverageMasteryPercent)> EvaluateExamReadinessItemsAsync(
        Guid userId,
        List<(UniversityCourseActivity Activity, UniversityActivityItem Item, DateTimeOffset? StartAt)> scopeItems,
        int targetMastery,
        DateTimeOffset now,
        DateTimeOffset projectionAt,
        CancellationToken ct)
    {
        var itemIds = scopeItems.Select(w => w.Item.Id).ToList();
        Dictionary<Guid, TopicMasteryState> masteryByItemId = [];
        if (itemIds.Count > 0)
        {
            masteryByItemId = (await db.TopicMasteryStates
                .AsNoTracking()
                .Where(s => s.UserId == userId
                    && s.TargetKind == LearningConstants.MasteryTargetUniItem
                    && itemIds.Contains(s.TargetId))
                .ToListAsync(ct))
                .ToDictionary(s => s.TargetId);
        }

        var coveredItems = new List<ExamReadinessItemDto>(scopeItems.Count);
        var weakItems = new List<ExamReadinessItemDto>();
        var unassessedCount = 0;
        decimal currentSum = 0m;
        decimal projectedSum = 0m;

        foreach (var (activity, item, startAt) in scopeItems)
        {
            masteryByItemId.TryGetValue(item.Id, out var state);
            var isAssessed = state is not null && (state.AttemptCount > 0 || state.LastAssessedAt.HasValue);

            decimal? rawMastery = null;
            decimal? effectiveMastery = null;
            decimal projectedMastery;

            if (isAssessed)
            {
                effectiveMastery = ComputeFsrsMasteryPercent(state!, now);
                rawMastery = effectiveMastery;
                projectedMastery = ExamScopeResolver.ComputeProjectedMasteryPercent(state, projectionAt);
                currentSum += effectiveMastery.Value;
            }
            else
            {
                unassessedCount++;
                projectedMastery = 0m;
            }

            projectedSum += projectedMastery;
            var isBelowTarget = projectedMastery < targetMastery;

            var dto = new ExamReadinessItemDto(
                item.Id,
                activity.Id,
                activity.ActivityType,
                item.Title,
                item.Theme,
                startAt,
                rawMastery,
                effectiveMastery,
                isAssessed,
                isBelowTarget,
                projectedMastery);

            coveredItems.Add(dto);
            if (isBelowTarget)
            {
                weakItems.Add(dto);
            }
        }

        decimal? currentAvg = scopeItems.Count > 0
            ? Math.Round(currentSum / scopeItems.Count, 2, MidpointRounding.AwayFromZero)
            : null;
        decimal? projectedAvg = scopeItems.Count > 0
            ? Math.Round(projectedSum / scopeItems.Count, 2, MidpointRounding.AwayFromZero)
            : null;

        return (coveredItems, weakItems, unassessedCount, currentAvg, projectedAvg);
    }

    public async Task<CourseExamReadinessDto?> GetCourseExamReadinessAsync(
        Guid userId,
        Guid courseId,
        CancellationToken ct)
    {
        var course = await db.UniversityCourses
            .AsNoTracking()
            .Include(c => c.Activities)
                .ThenInclude(a => a.Items)
                    .ThenInclude(i => i.CalendarEvent)
            .FirstOrDefaultAsync(c => c.Id == courseId && c.UserId == userId, ct);

        if (course is null)
        {
            return null;
        }

        var courseTargetMastery = course.TargetMasteryPercent ?? LearningConstants.DefaultTargetMasteryPercent;
        var now = _timeProvider.GetUtcNow();
        var examWindow = ResolveUpcomingExamWindow(course, now, maxDaysAhead: null);

        if (examWindow is null)
        {
            return new CourseExamReadinessDto(
                course.Id,
                course.Name,
                courseTargetMastery,
                HasUpcomingExam: false,
                NextExamItemId: null,
                NextExamTitle: null,
                NextExamActivityType: null,
                NextExamAt: null,
                DaysUntilExam: null,
                TotalWindowItemCount: 0,
                BelowTargetCount: 0,
                UnassessedCount: 0,
                WeakItems: []);
        }

        var targetMastery = ExamScopeResolver.ResolveEffectiveTargetMastery(course, examWindow.NextExamItem);
        var (coveredItems, weakItems, unassessedCount, currentAvg, projectedAvg) = await EvaluateExamReadinessItemsAsync(
            userId,
            examWindow.WindowItems,
            targetMastery,
            now,
            examWindow.NextExamAt,
            ct);

        return new CourseExamReadinessDto(
            course.Id,
            course.Name,
            targetMastery,
            HasUpcomingExam: true,
            NextExamItemId: examWindow.NextExamItem.Id,
            NextExamTitle: examWindow.NextExamItem.Title,
            NextExamActivityType: examWindow.NextExamActivityType,
            NextExamAt: examWindow.NextExamAt,
            DaysUntilExam: examWindow.DaysUntilExam,
            TotalWindowItemCount: coveredItems.Count,
            BelowTargetCount: weakItems.Count,
            UnassessedCount: unassessedCount,
            WeakItems: weakItems,
            CurrentAverageMasteryPercent: currentAvg,
            ProjectedAverageMasteryPercent: projectedAvg,
            HasCustomExamScope: examWindow.NextExamItem.ExamScopeItemIdsJson is not null,
            ExamTargetMasteryOverride: examWindow.NextExamItem.ExamTargetMasteryPercent,
            CoveredItems: coveredItems);
    }

    public async Task<KnowledgeResult<UniversityFlashcardDeckDetailDto>> CreateFlashcardsFromMissedAttemptAsync(
        Guid userId,
        Guid quizId,
        Guid attemptId,
        CancellationToken ct)
    {
        var quiz = await db.UniversityQuizzes
            .AsNoTracking()
            .FirstOrDefaultAsync(q => q.Id == quizId && q.UserId == userId, ct);
        if (quiz is null)
        {
            return KnowledgeResult.NotFound<UniversityFlashcardDeckDetailDto>("Quiz not found.");
        }

        var attempt = await db.QuizAttempts
            .AsNoTracking()
            .Include(a => a.QuestionAttempts)
            .FirstOrDefaultAsync(a => a.Id == attemptId && a.QuizId == quizId && a.UserId == userId, ct);
        if (attempt is null)
        {
            return KnowledgeResult.NotFound<UniversityFlashcardDeckDetailDto>("Quiz attempt not found.");
        }

        var missedAttempts = attempt.QuestionAttempts
            .Where(qa => !qa.IsCorrect)
            .OrderBy(qa => qa.QuestionIndex)
            .ToList();

        if (missedAttempts.Count == 0)
        {
            return KnowledgeResult.BadRequest<UniversityFlashcardDeckDetailDto>(
                "No missed questions were recorded in this attempt.");
        }

        var questions = DeserializeQuestions(quiz.QuestionsJson);
        var cards = BuildMissedQuestionFlashcards(missedAttempts, questions);

        if (cards.Count == 0)
        {
            return KnowledgeResult.BadRequest<UniversityFlashcardDeckDetailDto>(
                "Unable to build flashcards from the missed questions in this attempt.");
        }

        var now = _timeProvider.GetUtcNow();
        var title = Truncate($"{quiz.Title} — Missed Questions", 200);
        var description = Truncate(
            $"Review deck generated from {cards.Count} missed {(cards.Count == 1 ? "question" : "questions")}.",
            500);

        var deck = new UniversityFlashcardDeck
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            CourseId = quiz.CourseId,
            UniversityActivityItemId = quiz.UniversityActivityItemId,
            LearningCurriculumId = quiz.LearningCurriculumId,
            LearningTopicId = quiz.LearningTopicId,
            LearnSessionId = attempt.LearnSessionId ?? quiz.LearnSessionId,
            Title = title,
            Description = description,
            CardsJson = JsonSerializer.Serialize(cards, JsonOptions),
            CardCount = cards.Count,
            AttemptCount = 0,
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.UniversityFlashcardDecks.Add(deck);
        await db.SaveChangesAsync(ct);

        return new KnowledgeResult<UniversityFlashcardDeckDetailDto>(
            FlashcardEndpoints.ToDetailDto(deck),
            null,
            StatusCodes.Status201Created);
    }

    public static QuizAttemptDetailDto ToAttemptDetailDto(QuizAttempt attempt)
    {
        ArgumentNullException.ThrowIfNull(attempt);

        var questions = attempt.QuestionAttempts
            .OrderBy(q => q.QuestionIndex)
            .Select(q => new QuizQuestionAttemptResultDto(
                q.QuestionIndex,
                q.SelectedOptionIndex,
                q.CorrectOptionIndex,
                q.IsCorrect,
                DeserializeStringList(q.ConceptLabelsJson),
                q.TargetKind,
                q.TargetId))
            .ToList();

        return new QuizAttemptDetailDto(
            attempt.Id,
            attempt.QuizId,
            attempt.Mode,
            attempt.Score,
            attempt.TotalQuestions,
            attempt.Percent,
            attempt.CompletedAt,
            questions,
            attempt.DurationSeconds,
            attempt.LearnSessionId);
    }

    // -------------------------------------------------------------------------
    // Private Helpers: Attempt Attribution & Mastery Updates
    // -------------------------------------------------------------------------

    private static string? ValidateAndSortAnswers(
        IReadOnlyList<QuizQuestionAnswerInput>? answers,
        List<QuizQuestionDto> questions,
        out List<QuizQuestionAnswerInput> orderedAnswers)
    {
        orderedAnswers = [];
        if (answers is null || answers.Count == 0)
        {
            return null;
        }

        if (questions.Count == 0)
        {
            return "Quiz has no questions to record answers against.";
        }

        var seenIndices = new HashSet<int>();
        foreach (var answer in answers)
        {
            if (answer is null)
            {
                return "Answer entry cannot be null.";
            }

            if (answer.QuestionIndex < 0 || answer.QuestionIndex >= questions.Count)
            {
                return $"QuestionIndex {answer.QuestionIndex} is out of range (0..{questions.Count - 1}).";
            }

            if (!seenIndices.Add(answer.QuestionIndex))
            {
                return $"Duplicate answer for QuestionIndex {answer.QuestionIndex}.";
            }

            var q = questions[answer.QuestionIndex];
            if (answer.SelectedOptionIndex < 0 || answer.SelectedOptionIndex >= q.Options.Count)
            {
                return $"SelectedOptionIndex {answer.SelectedOptionIndex} is out of range for question #{answer.QuestionIndex + 1}.";
            }

            orderedAnswers.Add(answer);
        }

        orderedAnswers.Sort((a, b) => a.QuestionIndex.CompareTo(b.QuestionIndex));
        return null;
    }

    private async Task<(HashSet<Guid> UniItemIds, HashSet<Guid> TopicIds)> LoadOwnedAttributionTargetsAsync(
        Guid userId,
        UniversityQuiz quiz,
        List<QuizQuestionDto> questions,
        List<QuizQuestionAnswerInput> orderedAnswers,
        CancellationToken ct)
    {
        var candidateUniItemIds = new HashSet<Guid>();
        var candidateTopicIds = new HashSet<Guid>();

        if (quiz.UniversityActivityItemId.HasValue)
        {
            candidateUniItemIds.Add(quiz.UniversityActivityItemId.Value);
        }

        if (quiz.LearningTopicId.HasValue)
        {
            candidateTopicIds.Add(quiz.LearningTopicId.Value);
        }

        foreach (var ans in orderedAnswers)
        {
            var (kind, id) = ResolveQuestionTarget(questions[ans.QuestionIndex], quiz);
            if (kind == LearningConstants.MasteryTargetUniItem && id.HasValue)
            {
                candidateUniItemIds.Add(id.Value);
            }
            else if (kind == LearningConstants.MasteryTargetLearningTopic && id.HasValue)
            {
                candidateTopicIds.Add(id.Value);
            }
        }

        var ownedUniItemIds = candidateUniItemIds.Count > 0
            ? (await db.UniversityActivityItems
                .AsNoTracking()
                .Where(i => i.UserId == userId && candidateUniItemIds.Contains(i.Id))
                .Select(i => i.Id)
                .ToListAsync(ct)).ToHashSet()
            : [];

        var ownedTopicIds = candidateTopicIds.Count > 0
            ? (await db.LearningTopics
                .AsNoTracking()
                .Where(t => t.UserId == userId && candidateTopicIds.Contains(t.Id))
                .Select(t => t.Id)
                .ToListAsync(ct)).ToHashSet()
            : [];

        return (ownedUniItemIds, ownedTopicIds);
    }

    private static (List<QuizQuestionAttempt> Entities, List<QuizQuestionAttemptResultDto> Results) BuildQuestionAttempts(
        Guid attemptId,
        UniversityQuiz quiz,
        List<QuizQuestionDto> questions,
        List<QuizQuestionAnswerInput> orderedAnswers,
        HashSet<Guid> ownedUniItemIds,
        HashSet<Guid> ownedTopicIds)
    {
        var questionAttempts = new List<QuizQuestionAttempt>(orderedAnswers.Count);
        var resultQuestions = new List<QuizQuestionAttemptResultDto>(orderedAnswers.Count);

        foreach (var ans in orderedAnswers)
        {
            var q = questions[ans.QuestionIndex];
            var (rawKind, rawId) = ResolveQuestionTarget(q, quiz);
            var isOwned = rawKind switch
            {
                LearningConstants.MasteryTargetUniItem => rawId.HasValue && ownedUniItemIds.Contains(rawId.Value),
                LearningConstants.MasteryTargetLearningTopic => rawId.HasValue && ownedTopicIds.Contains(rawId.Value),
                _ => false,
            };

            var (targetKind, targetId) = isOwned ? (rawKind, rawId) : ((string?)null, (Guid?)null);
            var concepts = NormalizeConcepts(q.Concepts);
            var isCorrect = ans.SelectedOptionIndex == q.CorrectIndex;

            questionAttempts.Add(new QuizQuestionAttempt
            {
                Id = Guid.NewGuid(),
                QuizAttemptId = attemptId,
                QuestionIndex = ans.QuestionIndex,
                SelectedOptionIndex = ans.SelectedOptionIndex,
                CorrectOptionIndex = q.CorrectIndex,
                IsCorrect = isCorrect,
                ConceptLabelsJson = JsonSerializer.Serialize(concepts, JsonOptions),
                TargetKind = targetKind,
                TargetId = targetId,
            });

            resultQuestions.Add(new QuizQuestionAttemptResultDto(
                ans.QuestionIndex,
                ans.SelectedOptionIndex,
                q.CorrectIndex,
                isCorrect,
                concepts,
                targetKind,
                targetId));
        }

        return (questionAttempts, resultQuestions);
    }

    private async Task UpdateTargetMasteryStatesAsync(
        Guid userId,
        UniversityQuiz quiz,
        Guid quizAttemptId,
        List<QuizQuestionAttempt> questionAttempts,
        decimal attemptPercent,
        HashSet<Guid> ownedUniItemIds,
        HashSet<Guid> ownedTopicIds,
        DateTimeOffset now,
        CancellationToken ct)
    {
        var targetUpdates = new List<(string TargetKind, Guid TargetId, decimal LatestPercent, HashSet<string> Missed, HashSet<string> MasteredOnly)>();
        if (questionAttempts.Count > 0)
        {
            var grouped = questionAttempts
                .Where(q => q.TargetKind is not null && q.TargetId.HasValue)
                .GroupBy(q => (TargetKind: q.TargetKind!, TargetId: q.TargetId!.Value));

            foreach (var group in grouped)
            {
                var items = group.ToList();
                var correctCount = items.Count(x => x.IsCorrect);
                var subPercent = Math.Round((decimal)correctCount / items.Count * 100m, 2, MidpointRounding.AwayFromZero);

                var missed = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                var correctConcepts = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (var item in items)
                {
                    foreach (var concept in DeserializeStringList(item.ConceptLabelsJson))
                    {
                        if (item.IsCorrect)
                        {
                            correctConcepts.Add(concept);
                        }
                        else
                        {
                            missed.Add(concept);
                        }
                    }
                }

                correctConcepts.ExceptWith(missed);
                targetUpdates.Add((group.Key.TargetKind, group.Key.TargetId, subPercent, missed, correctConcepts));
            }
        }
        else if (quiz.UniversityActivityItemId.HasValue && ownedUniItemIds.Contains(quiz.UniversityActivityItemId.Value))
        {
            targetUpdates.Add((LearningConstants.MasteryTargetUniItem, quiz.UniversityActivityItemId.Value, attemptPercent, [], []));
        }
        else if (quiz.LearningTopicId.HasValue && ownedTopicIds.Contains(quiz.LearningTopicId.Value))
        {
            targetUpdates.Add((LearningConstants.MasteryTargetLearningTopic, quiz.LearningTopicId.Value, attemptPercent, [], []));
        }

        if (targetUpdates.Count == 0)
        {
            return;
        }

        var targetIds = targetUpdates.Select(u => u.TargetId).Distinct().ToList();
        var existingStates = (await db.TopicMasteryStates
            .Where(s => s.UserId == userId && targetIds.Contains(s.TargetId))
            .ToListAsync(ct))
            .ToDictionary(s => (s.TargetKind, s.TargetId));

        foreach (var (targetKind, targetId, latestPercent, missed, masteredOnly) in targetUpdates)
        {
            if (!existingStates.TryGetValue((targetKind, targetId), out var state))
            {
                state = new TopicMasteryState
                {
                    Id = Guid.NewGuid(),
                    UserId = userId,
                    TargetKind = targetKind,
                    TargetId = targetId,
                    MasteryPercent = 0m,
                    AttemptCount = 0,
                    IntervalDays = 0m,
                    EaseFactor = 2.50m,
                    FsrsStability = 0d,
                    FsrsDifficulty = 0d,
                    FsrsState = FsrsCardStatus.New,
                    FsrsReps = 0,
                    FsrsLapses = 0,
                    WeakConceptsJson = "[]",
                    UpdatedAt = now,
                };
                db.TopicMasteryStates.Add(state);
                existingStates[(targetKind, targetId)] = state;
            }

            var log = ApplyFsrsMasteryUpdate(
                state,
                latestPercent,
                "quiz_attempt",
                quizAttemptId,
                missed,
                masteredOnly,
                now);
            db.FsrsReviewLogs.Add(log);
        }
    }

    // -------------------------------------------------------------------------
    // Private Helpers: Recommendations & Exam Readiness
    // -------------------------------------------------------------------------

    private sealed record QuizTargetLookup(
        Dictionary<Guid, Guid> ByUniItem,
        Dictionary<Guid, Guid> ByCourse,
        Dictionary<Guid, Guid> ByTopic,
        Dictionary<Guid, Guid> ByCurriculum);

    private async Task<Dictionary<Guid, UniversityActivityItem>> LoadNonArchivedUniItemsAsync(
        Guid userId,
        List<Guid> uniTargetIds,
        CancellationToken ct)
    {
        if (uniTargetIds.Count == 0)
        {
            return [];
        }

        var items = await db.UniversityActivityItems
            .AsNoTracking()
            .Include(i => i.Course)
            .Include(i => i.Activity)
            .Include(i => i.CalendarEvent)
            .Where(i => i.UserId == userId && uniTargetIds.Contains(i.Id))
            .ToListAsync(ct);

        return items
            .Where(i => !string.Equals(i.Course.Status, "archived", StringComparison.OrdinalIgnoreCase)
                && !UniversityConstants.IsDeadlineActivityType(i.Activity.ActivityType))
            .ToDictionary(i => i.Id);
    }

    private async Task<Dictionary<Guid, LearningTopic>> LoadNonArchivedTopicsAsync(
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

    private async Task<(Dictionary<Guid, (string ExamTitle, int DaysRemaining)> WindowItems, Dictionary<Guid, (string ExamTitle, int DaysRemaining)> Courses)> LoadUpcomingExamLookupsAsync(
        Guid userId,
        List<Guid> courseIds,
        DateTimeOffset now,
        CancellationToken ct)
    {
        var windowItemExamLookup = new Dictionary<Guid, (string ExamTitle, int DaysRemaining)>();
        var courseExamLookup = new Dictionary<Guid, (string ExamTitle, int DaysRemaining)>();

        if (courseIds.Count == 0)
        {
            return (windowItemExamLookup, courseExamLookup);
        }

        var courses = await db.UniversityCourses
            .AsNoTracking()
            .Include(c => c.Activities)
                .ThenInclude(a => a.Items)
                    .ThenInclude(i => i.CalendarEvent)
            .Where(c => c.UserId == userId && courseIds.Contains(c.Id))
            .ToListAsync(ct);

        foreach (var course in courses)
        {
            var examWindow = ResolveUpcomingExamWindow(course, now, maxDaysAhead: ExamWindowDays);
            if (examWindow is null)
            {
                continue;
            }

            courseExamLookup[course.Id] = (examWindow.NextExamItem.Title, examWindow.DaysUntilExam);
            foreach (var winItem in examWindow.WindowItems)
            {
                windowItemExamLookup[winItem.Item.Id] = (examWindow.NextExamItem.Title, examWindow.DaysUntilExam);
            }
        }

        return (windowItemExamLookup, courseExamLookup);
    }

    private async Task<QuizTargetLookup> LoadLatestQuizLookupAsync(Guid userId, CancellationToken ct)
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
            if (q.UniversityActivityItemId.HasValue)
            {
                quizByUniItem.TryAdd(q.UniversityActivityItemId.Value, q.Id);
            }
            else if (q.CourseId.HasValue)
            {
                quizByCourse.TryAdd(q.CourseId.Value, q.Id);
            }

            if (q.LearningTopicId.HasValue)
            {
                quizByTopic.TryAdd(q.LearningTopicId.Value, q.Id);
            }
            else if (q.LearningCurriculumId.HasValue)
            {
                quizByCurriculum.TryAdd(q.LearningCurriculumId.Value, q.Id);
            }
        }

        return new QuizTargetLookup(quizByUniItem, quizByCourse, quizByTopic, quizByCurriculum);
    }

    private static ReviewRecommendationDto? BuildRecommendationDto(
        TopicMasteryState state,
        Dictionary<Guid, UniversityActivityItem> uniItemsById,
        Dictionary<Guid, LearningTopic> topicsById,
        Dictionary<Guid, (string ExamTitle, int DaysRemaining)> windowItemExamLookup,
        Dictionary<Guid, (string ExamTitle, int DaysRemaining)> courseExamLookup,
        QuizTargetLookup quizLookup,
        DateTimeOffset now,
        bool includeUniversityItems)
    {
        string title;
        string? parentTitle;
        Guid? courseId = null;
        Guid? curriculumId = null;
        int targetMastery;
        bool hasUpcomingExam = false;
        int? upcomingExamDays = null;
        string? upcomingExamTitle = null;
        Guid? quizId = null;

        if (state.TargetKind == LearningConstants.MasteryTargetUniItem)
        {
            if (!includeUniversityItems || !uniItemsById.TryGetValue(state.TargetId, out var item))
            {
                return null;
            }

            title = item.Title;
            parentTitle = string.IsNullOrWhiteSpace(item.Course.Code)
                ? item.Course.Name
                : $"{item.Course.Code} · {item.Course.Name}";
            courseId = item.CourseId;
            targetMastery = item.Course.TargetMasteryPercent ?? LearningConstants.DefaultTargetMasteryPercent;

            if (windowItemExamLookup.TryGetValue(item.Id, out var windowExam))
            {
                hasUpcomingExam = true;
                upcomingExamTitle = windowExam.ExamTitle;
                upcomingExamDays = windowExam.DaysRemaining;
            }
            else if (item.CalendarEvent is null && courseExamLookup.TryGetValue(item.CourseId, out var courseExam))
            {
                hasUpcomingExam = true;
                upcomingExamTitle = courseExam.ExamTitle;
                upcomingExamDays = courseExam.DaysRemaining;
            }

            quizId = quizLookup.ByUniItem.TryGetValue(item.Id, out var directQuiz)
                ? directQuiz
                : (quizLookup.ByCourse.TryGetValue(item.CourseId, out var courseQuiz) ? courseQuiz : null);
        }
        else if (state.TargetKind == LearningConstants.MasteryTargetLearningTopic)
        {
            if (!topicsById.TryGetValue(state.TargetId, out var topic))
            {
                return null;
            }

            title = topic.Title;
            parentTitle = $"{topic.Curriculum.Title} / {topic.Module.Title}";
            curriculumId = topic.CurriculumId;
            targetMastery = topic.TargetMasteryPercent;
            quizId = quizLookup.ByTopic.TryGetValue(topic.Id, out var directQuiz)
                ? directQuiz
                : (quizLookup.ByCurriculum.TryGetValue(topic.CurriculumId, out var currQuiz) ? currQuiz : null);
        }
        else
        {
            return null;
        }

        var effectiveMastery = ComputeFsrsMasteryPercent(state, now);
        var rawMastery = effectiveMastery;
        var isDue = state.NextReviewAt.HasValue && state.NextReviewAt.Value <= now;
        var daysOverdue = isDue
            ? Math.Round(Math.Max(0d, (now - state.NextReviewAt!.Value).TotalDays), 2)
            : 0d;

        var deficit = Math.Max(0m, targetMastery - effectiveMastery);
        var overdueBoost = isDue ? 25m + Math.Min(40m, (decimal)daysOverdue * 3m) : 0m;
        var examBoost = hasUpcomingExam ? 30m + Math.Max(0, ExamWindowDays - upcomingExamDays!.Value) * 1.5m : 0m;
        var lowMasteryTieBreaker = (100m - effectiveMastery) * 0.25m;
        var priorityScore = Math.Round(
            deficit + overdueBoost + examBoost + lowMasteryTieBreaker,
            2,
            MidpointRounding.AwayFromZero);

        return new ReviewRecommendationDto(
            state.TargetKind,
            state.TargetId,
            title,
            parentTitle,
            courseId,
            curriculumId,
            rawMastery,
            effectiveMastery,
            targetMastery,
            state.AttemptCount,
            state.LastAssessedAt,
            state.NextReviewAt,
            daysOverdue,
            isDue,
            hasUpcomingExam,
            upcomingExamDays,
            upcomingExamTitle,
            quizId,
            DeserializeStringList(state.WeakConceptsJson),
            priorityScore);
    }

    private sealed record ExamWindowResult(
        UniversityActivityItem NextExamItem,
        string NextExamActivityType,
        DateTimeOffset NextExamAt,
        int DaysUntilExam,
        List<(UniversityCourseActivity Activity, UniversityActivityItem Item, DateTimeOffset? StartAt)> WindowItems);

    private static ExamWindowResult? ResolveUpcomingExamWindow(
        UniversityCourse course,
        DateTimeOffset now,
        int? maxDaysAhead)
    {
        if (!string.Equals(course.Status, "active", StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        DateTimeOffset? windowEnd = maxDaysAhead.HasValue ? now.AddDays(maxDaysAhead.Value) : null;
        var datedExams = course.Activities
            .Where(a => ExamScopeResolver.IsExamActivityType(a.ActivityType))
            .SelectMany(a => a.Items
                .Where(i => i.CalendarEvent is not null)
                .Select(i => (Activity: a, Item: i, StartAt: i.CalendarEvent!.StartAt.ToUniversalTime())))
            .OrderBy(x => x.StartAt)
            .ToList();

        var nextExam = datedExams.FirstOrDefault(x =>
            x.StartAt >= now && (!windowEnd.HasValue || x.StartAt <= windowEnd.Value));
        if (nextExam.Item is null)
        {
            return null;
        }

        var windowItems = ExamScopeResolver.ResolveScopeItems(
            course,
            nextExam.Item,
            nextExam.Activity.ActivityType,
            nextExam.StartAt);

        var daysUntil = Math.Max(
            0,
            (int)Math.Round((nextExam.StartAt - now).TotalDays, MidpointRounding.AwayFromZero));

        return new ExamWindowResult(
            nextExam.Item,
            nextExam.Activity.ActivityType,
            nextExam.StartAt,
            daysUntil,
            windowItems);
    }

    private static FsrsReviewLog ApplyFsrsMasteryUpdate(
        TopicMasteryState state,
        decimal latestPercent,
        string sourceKind,
        Guid? sourceId,
        HashSet<string> missedConcepts,
        HashSet<string> masteredOnlyConcepts,
        DateTimeOffset now)
    {
        var currentStability = state.FsrsStability;
        var currentDifficulty = state.FsrsDifficulty;
        var currentReps = state.FsrsReps;
        var currentLastReviewAt = state.FsrsLastReviewAt ?? state.LastAssessedAt;

        if (currentStability <= 0d && (state.AttemptCount > 0 || state.LastAssessedAt.HasValue))
        {
            var seeded = FsrsScheduler.SeedFromLegacySm2(state.IntervalDays, state.EaseFactor);
            currentStability = seeded.Stability;
            currentDifficulty = seeded.Difficulty;
            if (currentReps == 0)
            {
                currentReps = Math.Max(1, state.AttemptCount);
            }
        }

        var cardState = new FsrsCardState(
            Stability: currentStability,
            Difficulty: currentDifficulty,
            Status: string.IsNullOrWhiteSpace(state.FsrsState) ? FsrsCardStatus.New : state.FsrsState,
            Reps: currentReps,
            Lapses: state.FsrsLapses,
            LastReviewAt: currentLastReviewAt);

        var rating = FsrsScheduler.MapScoreToRating(latestPercent);
        var result = FsrsScheduler.Review(cardState, rating, now);

        state.FsrsStability = result.State.Stability;
        state.FsrsDifficulty = result.State.Difficulty;
        state.FsrsState = result.State.Status;
        state.FsrsReps = result.State.Reps;
        state.FsrsLapses = result.State.Lapses;
        state.FsrsLastReviewAt = now;

        state.AttemptCount += 1;
        state.LastAssessedAt = now;
        state.UpdatedAt = now;
        state.IntervalDays = Math.Min(9999.99m, Math.Round((decimal)result.ScheduledDays, 2, MidpointRounding.AwayFromZero));
        state.NextReviewAt = result.NextReviewAt;
        state.MasteryPercent = FsrsScheduler.ComputeCurrentMasteryPercent(result.State.Stability, now, now);

        var existingWeak = DeserializeStringList(state.WeakConceptsJson);
        var updatedWeak = new List<string>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var concept in existingWeak)
        {
            if (masteredOnlyConcepts.Contains(concept))
            {
                continue;
            }

            if (seen.Add(concept))
            {
                updatedWeak.Add(concept);
            }
        }

        foreach (var concept in missedConcepts)
        {
            if (seen.Add(concept))
            {
                updatedWeak.Add(concept);
            }
        }

        if (updatedWeak.Count > MaxStoredWeakConcepts)
        {
            updatedWeak = updatedWeak.Take(MaxStoredWeakConcepts).ToList();
        }

        state.WeakConceptsJson = JsonSerializer.Serialize(updatedWeak, JsonOptions);

        return new FsrsReviewLog
        {
            Id = Guid.NewGuid(),
            UserId = state.UserId,
            TargetKind = state.TargetKind,
            TargetId = state.TargetId,
            ReviewedAt = now,
            Rating = (int)rating,
            ElapsedDays = result.ElapsedDays,
            ScheduledDays = result.ScheduledDays,
            StabilityBefore = result.StabilityBefore,
            StabilityAfter = result.State.Stability,
            DifficultyBefore = result.DifficultyBefore,
            DifficultyAfter = result.State.Difficulty,
            SourceKind = sourceKind,
            SourceId = sourceId,
        };
    }

    private static List<FlashcardItemDto> BuildMissedQuestionFlashcards(
        List<QuizQuestionAttempt> missedAttempts,
        List<QuizQuestionDto> questions)
    {
        var cards = new List<FlashcardItemDto>(missedAttempts.Count);
        foreach (var qa in missedAttempts)
        {
            if (qa.QuestionIndex < 0 || qa.QuestionIndex >= questions.Count)
            {
                continue;
            }

            var question = questions[qa.QuestionIndex];
            var correctIdx = qa.CorrectOptionIndex >= 0 && qa.CorrectOptionIndex < question.Options.Count
                ? qa.CorrectOptionIndex
                : question.CorrectIndex;
            var correctOption = correctIdx >= 0 && correctIdx < question.Options.Count
                ? question.Options[correctIdx]
                : string.Empty;

            var front = Truncate(question.Prompt.Trim(), 2000);
            if (string.IsNullOrEmpty(front))
            {
                continue;
            }

            var explanation = string.IsNullOrWhiteSpace(question.Explanation)
                ? "Review the course material."
                : question.Explanation.Trim();
            var back = Truncate($"**Answer:** {correctOption}\n\n{explanation}", 4000);

            var concepts = DeserializeStringList(qa.ConceptLabelsJson);
            if (concepts.Count == 0 && question.Concepts is { Count: > 0 })
            {
                concepts = NormalizeConcepts(question.Concepts);
            }

            var category = concepts.Count > 0 ? Truncate(concepts[0], 48) : null;
            var sourceRef = string.IsNullOrWhiteSpace(question.SourceReference)
                ? null
                : Truncate(question.SourceReference.Trim(), 200);

            cards.Add(new FlashcardItemDto(
                front,
                back,
                Hint: null,
                Category: string.IsNullOrWhiteSpace(category) ? null : category,
                SourceReference: sourceRef));
        }

        return cards;
    }

    private static (string? TargetKind, Guid? TargetId) ResolveQuestionTarget(
        QuizQuestionDto question,
        UniversityQuiz quiz)
    {
        if (!string.IsNullOrWhiteSpace(question.TargetKind) && question.TargetId.HasValue)
        {
            var normalized = question.TargetKind.Trim().ToLowerInvariant();
            if (normalized is LearningConstants.MasteryTargetUniItem or LearningConstants.MasteryTargetLearningTopic)
            {
                return (normalized, question.TargetId.Value);
            }

            return (null, null);
        }

        if (quiz.UniversityActivityItemId.HasValue)
        {
            return (LearningConstants.MasteryTargetUniItem, quiz.UniversityActivityItemId.Value);
        }

        if (quiz.LearningTopicId.HasValue)
        {
            return (LearningConstants.MasteryTargetLearningTopic, quiz.LearningTopicId.Value);
        }

        return (null, null);
    }

    private static List<QuizQuestionDto> DeserializeQuestions(string? questionsJson)
    {
        if (string.IsNullOrWhiteSpace(questionsJson))
        {
            return [];
        }

        try
        {
            return JsonSerializer.Deserialize<List<QuizQuestionDto>>(questionsJson, JsonOptions) ?? [];
        }
        catch (JsonException)
        {
            return [];
        }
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

    private static List<string> NormalizeConcepts(IReadOnlyList<string>? concepts)
    {
        if (concepts is null || concepts.Count == 0)
        {
            return [];
        }

        var result = new List<string>(concepts.Count);
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var raw in concepts)
        {
            var trimmed = raw?.Trim();
            if (!string.IsNullOrEmpty(trimmed) && seen.Add(trimmed))
            {
                result.Add(trimmed);
            }
        }

        return result;
    }

    private static string Truncate(string value, int maxLength) =>
        value.Length <= maxLength ? value : value[..maxLength];

    private static bool IsPatPrincipal(ClaimsPrincipal principal) =>
        string.Equals(
            principal.FindFirstValue(AuthConstants.AuthTypeClaim),
            AuthConstants.PatAuthType,
            StringComparison.Ordinal);

    private static bool HasScope(ClaimsPrincipal principal, string scope) =>
        principal.FindAll(AuthConstants.ScopeClaim)
            .Any(c => string.Equals(c.Value, scope, StringComparison.Ordinal));
}

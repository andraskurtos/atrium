using System.Security.Claims;
using System.Text.Encodings.Web;
using System.Text.Json;
using Atrium.Api.Attachments;
using Atrium.Api.Auth;
using Atrium.Api.Chat;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Endpoints;
using Atrium.Api.Knowledge;
using Atrium.Api.Notes;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Learning;

public sealed class LearnSessionService(
    AppDbContext db,
    ChatAttachmentService attachmentService,
    KnowledgeGraphService knowledgeGraphService,
    NoteSketchService sketchService,
    TimeProvider? timeProvider = null)
{
    private const int MaxSessionTitleLength = 200;
    private const int MaxThreadTitleLength = 160;
    private const int MaxFreeformTopicLength = 200;

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    private readonly TimeProvider _timeProvider = timeProvider ?? TimeProvider.System;

    public async Task<KnowledgeResult<LearnSessionDetailDto>> CreateSessionAsync(
        Guid userId,
        CreateLearnSessionRequest request,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(request);

        var userExists = await db.Users.AsNoTracking().AnyAsync(u => u.Id == userId && u.IsActive, ct);
        if (!userExists)
        {
            return KnowledgeResult.Unauthorized<LearnSessionDetailDto>();
        }

        if (request.Scope is null)
        {
            return KnowledgeResult.BadRequest<LearnSessionDetailDto>("Learn scope is required.");
        }

        var normalizedScope = NormalizeScope(request.Scope);
        var hasExplicitSources =
            normalizedScope.CourseIds.Count > 0
            || normalizedScope.ActivityItemIds.Count > 0
            || normalizedScope.CurriculumIds.Count > 0
            || normalizedScope.TopicIds.Count > 0;

        if (!hasExplicitSources && string.IsNullOrWhiteSpace(normalizedScope.FreeformTopic))
        {
            return KnowledgeResult.BadRequest<LearnSessionDetailDto>(
                "Select at least one course, lecture, curriculum, or topic, or provide a freeform topic.");
        }

        var scopeResolution = await ValidateAndResolveSourceLabelsAsync(userId, normalizedScope, ct);
        if (!scopeResolution.IsSuccess || scopeResolution.Value is null)
        {
            return new KnowledgeResult<LearnSessionDetailDto>(default, scopeResolution.Error, scopeResolution.StatusCode);
        }

        var sourceLabels = scopeResolution.Value;
        var title = BuildSessionTitle(request.Title, normalizedScope.FreeformTopic, sourceLabels);
        var now = _timeProvider.GetUtcNow();

        var thread = new ChatThread
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            CourseId = null,
            Title = Truncate(title, MaxThreadTitleLength),
            CreatedAt = now,
            UpdatedAt = now,
        };

        var session = new LearnSession
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            ChatThreadId = thread.Id,
            ChatThread = thread,
            Title = title,
            Stage = LearnConstants.StageIntake,
            ScopeJson = JsonSerializer.Serialize(normalizedScope, JsonOptions),
            CurrentPageIndex = 0,
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.ChatThreads.Add(thread);
        db.LearnSessions.Add(session);
        await db.SaveChangesAsync(ct);

        var detail = await BuildDetailDtoInternalAsync(userId, session, sourceLabels, enforcePrivacy: false, ct);
        return new KnowledgeResult<LearnSessionDetailDto>(detail, null, StatusCodes.Status201Created);
    }

    public async Task<KnowledgeResult<IReadOnlyList<LearnSessionSummaryDto>>> ListSessionsAsync(
        ClaimsPrincipal principal,
        bool enforceAgentPrivacy,
        string? stage,
        Guid? courseId,
        Guid? activityItemId,
        Guid? curriculumId,
        Guid? topicId,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<IReadOnlyList<LearnSessionSummaryDto>>();

        var enforcePrivacy = ShouldEnforceAgentRules(principal, enforceAgentPrivacy);
        if (enforcePrivacy && !HasScope(principal, "learning:read"))
        {
            return KnowledgeResult.Forbidden<IReadOnlyList<LearnSessionSummaryDto>>("Missing required scope: learning:read");
        }

        var query = db.LearnSessions
            .AsNoTracking()
            .Include(s => s.Pages)
            .Where(s => s.UserId == userId.Value);

        if (enforcePrivacy)
        {
            query = query.Where(s => s.Stage == LearnConstants.StageCompleted);
        }
        else if (!string.IsNullOrWhiteSpace(stage))
        {
            var trimmedStage = stage.Trim();
            if (string.Equals(trimmedStage, "active", StringComparison.OrdinalIgnoreCase))
            {
                query = query.Where(s => s.Stage != LearnConstants.StageCompleted);
            }
            else if (!string.Equals(trimmedStage, "all", StringComparison.OrdinalIgnoreCase))
            {
                var lowerStage = trimmedStage.ToLowerInvariant();
                query = query.Where(s => s.Stage == lowerStage);
            }
        }

        var sessions = (await query.ToListAsync(ct))
            .OrderByDescending(s => s.UpdatedAt)
            .ToList();

        if (sessions.Count == 0)
        {
            return KnowledgeResult.Ok<IReadOnlyList<LearnSessionSummaryDto>>([]);
        }

        var parsedScopes = sessions.ToDictionary(s => s.Id, s => DeserializeScope(s.ScopeJson));

        Dictionary<Guid, Guid> itemCourseMap = [];
        if (courseId.HasValue)
        {
            var allItemIds = parsedScopes.Values.SelectMany(sc => sc.ActivityItemIds).Distinct().ToList();
            if (allItemIds.Count > 0)
            {
                itemCourseMap = await db.UniversityActivityItems
                    .AsNoTracking()
                    .Where(i => i.UserId == userId.Value && allItemIds.Contains(i.Id))
                    .ToDictionaryAsync(i => i.Id, i => i.CourseId, ct);
            }
        }

        Dictionary<Guid, Guid> topicCurriculumMap = [];
        if (curriculumId.HasValue)
        {
            var allTopicIds = parsedScopes.Values.SelectMany(sc => sc.TopicIds).Distinct().ToList();
            if (allTopicIds.Count > 0)
            {
                topicCurriculumMap = await db.LearningTopics
                    .AsNoTracking()
                    .Where(t => t.UserId == userId.Value && allTopicIds.Contains(t.Id))
                    .ToDictionaryAsync(t => t.Id, t => t.CurriculumId, ct);
            }
        }

        var filtered = sessions.Where(s =>
        {
            var sc = parsedScopes[s.Id];
            if (courseId.HasValue)
            {
                var matchesDirect = sc.CourseIds.Contains(courseId.Value);
                var matchesChildItem = sc.ActivityItemIds.Any(id => itemCourseMap.TryGetValue(id, out var cid) && cid == courseId.Value);
                if (!matchesDirect && !matchesChildItem) return false;
            }

            if (activityItemId.HasValue && !sc.ActivityItemIds.Contains(activityItemId.Value))
            {
                return false;
            }

            if (curriculumId.HasValue)
            {
                var matchesDirect = sc.CurriculumIds.Contains(curriculumId.Value);
                var matchesChildTopic = sc.TopicIds.Any(id => topicCurriculumMap.TryGetValue(id, out var curId) && curId == curriculumId.Value);
                if (!matchesDirect && !matchesChildTopic) return false;
            }

            if (topicId.HasValue && !sc.TopicIds.Contains(topicId.Value))
            {
                return false;
            }

            return true;
        }).ToList();

        if (filtered.Count == 0)
        {
            return KnowledgeResult.Ok<IReadOnlyList<LearnSessionSummaryDto>>([]);
        }

        var labelsBySession = await ResolveSourceLabelsBatchAsync(
            userId.Value,
            filtered.Select(s => (s.Id, parsedScopes[s.Id])).ToList(),
            ct);

        HashSet<Guid> readableNoteIds = [];
        if (enforcePrivacy)
        {
            var candidateNoteIds = filtered
                .Where(s => s.SavedReferenceNoteId.HasValue)
                .Select(s => s.SavedReferenceNoteId!.Value)
                .Distinct()
                .ToList();
            readableNoteIds = await LoadAgentReadableNoteIdsAsync(userId.Value, candidateNoteIds, ct);
        }

        var summaries = filtered.Select(s =>
        {
            var scope = parsedScopes[s.Id];
            var labels = labelsBySession.GetValueOrDefault(s.Id, []);
            var completedCount = s.Pages.Count(p => p.Status == LearnConstants.PageStatusCompleted);
            var exposedNoteId = (!enforcePrivacy || (s.SavedReferenceNoteId.HasValue && readableNoteIds.Contains(s.SavedReferenceNoteId.Value)))
                ? s.SavedReferenceNoteId
                : null;

            return new LearnSessionSummaryDto(
                s.Id,
                s.ChatThreadId,
                s.Title,
                s.Stage,
                s.GoalKind,
                s.ExamFormat,
                s.TargetMasteryPercent,
                scope,
                labels,
                s.Pages.Count,
                completedCount,
                s.CurrentPageIndex,
                s.DiagnosticQuizId,
                s.VerificationQuizId,
                exposedNoteId,
                s.CreatedAt,
                s.UpdatedAt);
        }).ToList();

        return KnowledgeResult.Ok<IReadOnlyList<LearnSessionSummaryDto>>(summaries);
    }

    public async Task<KnowledgeResult<LearnSessionDetailDto>> GetSessionAsync(
        ClaimsPrincipal principal,
        bool enforceAgentPrivacy,
        Guid sessionId,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<LearnSessionDetailDto>();

        var enforcePrivacy = ShouldEnforceAgentRules(principal, enforceAgentPrivacy);
        if (enforcePrivacy && !HasScope(principal, "learning:read"))
        {
            return KnowledgeResult.Forbidden<LearnSessionDetailDto>("Missing required scope: learning:read");
        }

        var session = await db.LearnSessions
            .AsNoTracking()
            .Include(s => s.Pages)
            .Include(s => s.ChatThread)
                .ThenInclude(t => t.Messages)
                    .ThenInclude(m => m.Attachments)
            .FirstOrDefaultAsync(s => s.Id == sessionId && s.UserId == userId.Value, ct);

        if (session is null)
        {
            return KnowledgeResult.NotFound<LearnSessionDetailDto>("Learn session not found.");
        }

        if (enforcePrivacy && !string.Equals(session.Stage, LearnConstants.StageCompleted, StringComparison.Ordinal))
        {
            return KnowledgeResult.NotFound<LearnSessionDetailDto>("Learn session not found.");
        }

        var scope = DeserializeScope(session.ScopeJson);
        var labelsBySession = await ResolveSourceLabelsBatchAsync(userId.Value, [(session.Id, scope)], ct);
        var labels = labelsBySession.GetValueOrDefault(session.Id, []);
        var detail = await BuildDetailDtoInternalAsync(userId.Value, session, labels, enforcePrivacy, ct);
        return KnowledgeResult.Ok(detail);
    }

    public async Task<KnowledgeResult<LearnSessionDetailDto>> SetActivePageAsync(
        Guid userId,
        Guid sessionId,
        int pageIndex,
        CancellationToken ct)
    {
        var session = await db.LearnSessions
            .Include(s => s.Pages)
            .FirstOrDefaultAsync(s => s.Id == sessionId && s.UserId == userId, ct);

        if (session is null)
        {
            return KnowledgeResult.NotFound<LearnSessionDetailDto>("Learn session not found.");
        }

        var pageCount = session.Pages.Count;
        if (pageIndex < 0 || (pageCount == 0 && pageIndex != 0) || (pageCount > 0 && pageIndex >= pageCount))
        {
            return KnowledgeResult.BadRequest<LearnSessionDetailDto>(
                pageCount == 0
                    ? "Cannot switch pages before a study plan exists."
                    : $"PageIndex must be between 0 and {pageCount - 1}.");
        }

        session.CurrentPageIndex = pageIndex;
        session.UpdatedAt = _timeProvider.GetUtcNow();
        await db.SaveChangesAsync(ct);

        var detail = await BuildDetailDtoAsync(userId, session, ct);
        return KnowledgeResult.Ok(detail);
    }

    public async Task<KnowledgeResult<bool>> DeleteSessionAsync(
        Guid userId,
        Guid sessionId,
        bool removeGraphLinks,
        CancellationToken ct)
    {
        var session = await db.LearnSessions
            .FirstOrDefaultAsync(s => s.Id == sessionId && s.UserId == userId, ct);

        if (session is null)
        {
            return KnowledgeResult.NotFound<bool>("Learn session not found.");
        }

        if (removeGraphLinks)
        {
            await knowledgeGraphService.RemoveSourceProvenanceAndPruneAsync(
                userId,
                KnowledgeGraphConstants.SourceLearnSession,
                sessionId,
                ct);
        }

        var threadId = session.ChatThreadId;
        await attachmentService.DeleteThreadFilesAsync(userId, threadId, ct);
        await sketchService.CleanupLearnScratchpadAsync(userId, sessionId, ct);

        // Delete LearnSession first (cascades LearnPages and SetNulls Quizzes/Decks/Explainers/Attempts),
        // then remove the backing ChatThread to avoid cascade concurrency conflicts.
        db.LearnSessions.Remove(session);
        await db.SaveChangesAsync(ct);

        var thread = await db.ChatThreads
            .FirstOrDefaultAsync(t => t.Id == threadId && t.UserId == userId, ct);
        if (thread is not null)
        {
            db.ChatThreads.Remove(thread);
            await db.SaveChangesAsync(ct);
        }

        return KnowledgeResult.Ok(true);
    }

    public async Task<LearnSessionDetailDto> BuildDetailDtoAsync(
        Guid userId,
        LearnSession session,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(session);

        var loaded = await db.LearnSessions
            .AsNoTracking()
            .Include(s => s.Pages)
            .Include(s => s.ChatThread)
                .ThenInclude(t => t.Messages)
                    .ThenInclude(m => m.Attachments)
            .FirstAsync(s => s.Id == session.Id && s.UserId == userId, ct);

        var scope = DeserializeScope(loaded.ScopeJson);
        var labelsBySession = await ResolveSourceLabelsBatchAsync(userId, [(loaded.Id, scope)], ct);
        var labels = labelsBySession.GetValueOrDefault(loaded.Id, []);
        return await BuildDetailDtoInternalAsync(userId, loaded, labels, enforcePrivacy: false, ct);
    }

    public static LearnScopeDto DeserializeScope(string? scopeJson)
    {
        if (string.IsNullOrWhiteSpace(scopeJson))
        {
            return new LearnScopeDto([], [], [], [], null, true);
        }

        try
        {
            var raw = JsonSerializer.Deserialize<LearnScopeDto>(scopeJson, JsonOptions);
            return raw is null ? new LearnScopeDto([], [], [], [], null, true) : NormalizeScope(raw);
        }
        catch (JsonException)
        {
            return new LearnScopeDto([], [], [], [], null, true);
        }
    }

    private async Task<LearnSessionDetailDto> BuildDetailDtoInternalAsync(
        Guid userId,
        LearnSession session,
        IReadOnlyList<LearnScopeSourceLabelDto> sourceLabels,
        bool enforcePrivacy,
        CancellationToken ct)
    {
        var scope = DeserializeScope(session.ScopeJson);

        var quizzes = (await db.UniversityQuizzes
            .AsNoTracking()
            .Where(q => q.UserId == userId && q.LearnSessionId == session.Id)
            .ToListAsync(ct))
            .OrderByDescending(q => q.CreatedAt)
            .Select(QuizEndpoints.ToSummaryDto)
            .ToList();

        var flashcards = (await db.UniversityFlashcardDecks
            .AsNoTracking()
            .Where(d => d.UserId == userId && d.LearnSessionId == session.Id)
            .ToListAsync(ct))
            .OrderByDescending(d => d.CreatedAt)
            .Select(FlashcardEndpoints.ToSummaryDto)
            .ToList();

        var orderedPages = session.Pages
            .OrderBy(p => p.PageIndex)
            .Select(p => ToPageDto(p))
            .ToList();

        var analogyConceptIds = orderedPages.SelectMany(p => p.AnalogyConceptIds).Distinct().ToList();
        if (analogyConceptIds.Count > 0)
        {
            var now = _timeProvider.GetUtcNow();
            var analogies = await db.KnowledgeConcepts
                .AsNoTracking()
                .Where(c => c.UserId == userId && analogyConceptIds.Contains(c.Id))
                .ToListAsync(ct);
            var analogyById = analogies.ToDictionary(c => c.Id, c => new LearnPageAnalogyDto(
                c.Id,
                c.CanonicalName,
                c.Domain,
                KnowledgeGraphService.ComputeEffectiveConceptMastery(c, now),
                c.Summary));

            orderedPages = orderedPages.Select(p => p with
            {
                AnalogyConcepts = p.AnalogyConceptIds
                    .Where(analogyById.ContainsKey)
                    .Select(id => analogyById[id])
                    .ToList(),
            }).ToList();
        }

        var orderedMessages = (session.ChatThread?.Messages ?? [])
            .OrderBy(m => m.CreatedAt)
            .Select(ChatEndpoints.ToMessageDto)
            .ToList();

        Guid? exposedNoteId = session.SavedReferenceNoteId;
        if (enforcePrivacy)
        {
            if (exposedNoteId.HasValue)
            {
                var readable = await LoadAgentReadableNoteIdsAsync(userId, [exposedNoteId.Value], ct);
                if (!readable.Contains(exposedNoteId.Value))
                {
                    exposedNoteId = null;
                }
            }

            var citedNoteIds = orderedPages
                .SelectMany(p => p.Citations)
                .Concat(orderedMessages.SelectMany(m => m.Citations))
                .Where(c => string.Equals(c.SourceType, "note", StringComparison.OrdinalIgnoreCase))
                .Select(c => c.Id)
                .Distinct()
                .ToList();
            var readableCitedNotes = citedNoteIds.Count > 0
                ? await LoadAgentReadableNoteIdsAsync(userId, citedNoteIds, ct)
                : [];

            var citedArtifactIds = orderedPages
                .SelectMany(p => p.Citations)
                .Concat(orderedMessages.SelectMany(m => m.Citations))
                .Where(c => string.Equals(c.SourceType, "artifact", StringComparison.OrdinalIgnoreCase))
                .Select(c => c.Id)
                .Distinct()
                .ToList();
            var readableCitedArtifacts = citedArtifactIds.Count > 0
                ? await LoadAgentReadableArtifactIdsAsync(userId, citedArtifactIds, ct)
                : [];

            orderedPages = orderedPages
                .Select(p => p with
                {
                    Citations = FilterPrivateCitations(p.Citations, readableCitedNotes, readableCitedArtifacts),
                })
                .ToList();

            orderedMessages = orderedMessages
                .Select(m => m with
                {
                    Citations = FilterPrivateCitations(m.Citations, readableCitedNotes, readableCitedArtifacts),
                })
                .ToList();
        }

        return new LearnSessionDetailDto(
            session.Id,
            session.ChatThreadId,
            session.Title,
            session.Stage,
            session.GoalKind,
            session.GoalDescription,
            session.ExamFormat,
            session.TargetMasteryPercent,
            scope,
            sourceLabels,
            session.DiagnosticSummary,
            session.DiagnosticQuizId,
            session.VerificationQuizId,
            exposedNoteId,
            session.CurrentPageIndex,
            orderedPages,
            orderedMessages,
            quizzes,
            flashcards,
            session.ChatThread?.LastModelId,
            session.CreatedAt,
            session.UpdatedAt);
    }

    private static IReadOnlyList<ChatCitationDto> FilterPrivateCitations(
        IReadOnlyList<ChatCitationDto> citations,
        HashSet<Guid> readableNoteIds,
        HashSet<Guid> readableArtifactIds)
    {
        if (citations.Count == 0) return citations;
        return citations.Where(c =>
        {
            if (string.Equals(c.SourceType, "note", StringComparison.OrdinalIgnoreCase))
            {
                return readableNoteIds.Contains(c.Id);
            }

            if (string.Equals(c.SourceType, "artifact", StringComparison.OrdinalIgnoreCase))
            {
                return readableArtifactIds.Contains(c.Id);
            }

            return true;
        }).ToList();
    }

    private async Task<KnowledgeResult<List<LearnScopeSourceLabelDto>>> ValidateAndResolveSourceLabelsAsync(
        Guid userId,
        LearnScopeDto scope,
        CancellationToken ct)
    {
        Dictionary<Guid, UniversityCourse> coursesById = [];
        if (scope.CourseIds.Count > 0)
        {
            var courses = await db.UniversityCourses
                .AsNoTracking()
                .Where(c => c.UserId == userId && scope.CourseIds.Contains(c.Id))
                .ToListAsync(ct);
            if (courses.Count != scope.CourseIds.Count)
            {
                return KnowledgeResult.NotFound<List<LearnScopeSourceLabelDto>>(
                    "One or more selected university courses were not found.");
            }
            coursesById = courses.ToDictionary(c => c.Id);
        }

        Dictionary<Guid, UniversityActivityItem> itemsById = [];
        if (scope.ActivityItemIds.Count > 0)
        {
            var items = await db.UniversityActivityItems
                .AsNoTracking()
                .Include(i => i.Course)
                .Where(i => i.UserId == userId && scope.ActivityItemIds.Contains(i.Id))
                .ToListAsync(ct);
            if (items.Count != scope.ActivityItemIds.Count)
            {
                return KnowledgeResult.NotFound<List<LearnScopeSourceLabelDto>>(
                    "One or more selected university lectures or activity items were not found.");
            }
            itemsById = items.ToDictionary(i => i.Id);
        }

        Dictionary<Guid, LearningCurriculum> curriculumsById = [];
        if (scope.CurriculumIds.Count > 0)
        {
            var curriculums = await db.LearningCurriculums
                .AsNoTracking()
                .Where(c => c.UserId == userId && scope.CurriculumIds.Contains(c.Id))
                .ToListAsync(ct);
            if (curriculums.Count != scope.CurriculumIds.Count)
            {
                return KnowledgeResult.NotFound<List<LearnScopeSourceLabelDto>>(
                    "One or more selected learning curriculums were not found.");
            }
            curriculumsById = curriculums.ToDictionary(c => c.Id);
        }

        Dictionary<Guid, LearningTopic> topicsById = [];
        if (scope.TopicIds.Count > 0)
        {
            var topics = await db.LearningTopics
                .AsNoTracking()
                .Include(t => t.Curriculum)
                .Where(t => t.UserId == userId && scope.TopicIds.Contains(t.Id))
                .ToListAsync(ct);
            if (topics.Count != scope.TopicIds.Count)
            {
                return KnowledgeResult.NotFound<List<LearnScopeSourceLabelDto>>(
                    "One or more selected learning topics were not found.");
            }
            topicsById = topics.ToDictionary(t => t.Id);
        }

        var labels = BuildSourceLabels(scope, coursesById, itemsById, curriculumsById, topicsById);
        return KnowledgeResult.Ok(labels);
    }

    private async Task<Dictionary<Guid, List<LearnScopeSourceLabelDto>>> ResolveSourceLabelsBatchAsync(
        Guid userId,
        List<(Guid SessionId, LearnScopeDto Scope)> entries,
        CancellationToken ct)
    {
        var courseIds = entries.SelectMany(e => e.Scope.CourseIds).Distinct().ToList();
        var itemIds = entries.SelectMany(e => e.Scope.ActivityItemIds).Distinct().ToList();
        var curriculumIds = entries.SelectMany(e => e.Scope.CurriculumIds).Distinct().ToList();
        var topicIds = entries.SelectMany(e => e.Scope.TopicIds).Distinct().ToList();

        var coursesById = courseIds.Count > 0
            ? (await db.UniversityCourses.AsNoTracking().Where(c => c.UserId == userId && courseIds.Contains(c.Id)).ToListAsync(ct))
                .ToDictionary(c => c.Id)
            : [];
        var itemsById = itemIds.Count > 0
            ? (await db.UniversityActivityItems.AsNoTracking().Include(i => i.Course).Where(i => i.UserId == userId && itemIds.Contains(i.Id)).ToListAsync(ct))
                .ToDictionary(i => i.Id)
            : [];
        var curriculumsById = curriculumIds.Count > 0
            ? (await db.LearningCurriculums.AsNoTracking().Where(c => c.UserId == userId && curriculumIds.Contains(c.Id)).ToListAsync(ct))
                .ToDictionary(c => c.Id)
            : [];
        var topicsById = topicIds.Count > 0
            ? (await db.LearningTopics.AsNoTracking().Include(t => t.Curriculum).Where(t => t.UserId == userId && topicIds.Contains(t.Id)).ToListAsync(ct))
                .ToDictionary(t => t.Id)
            : [];

        var result = new Dictionary<Guid, List<LearnScopeSourceLabelDto>>(entries.Count);
        foreach (var (sessionId, scope) in entries)
        {
            result[sessionId] = BuildSourceLabels(scope, coursesById, itemsById, curriculumsById, topicsById);
        }

        return result;
    }

    private static List<LearnScopeSourceLabelDto> BuildSourceLabels(
        LearnScopeDto scope,
        Dictionary<Guid, UniversityCourse> coursesById,
        Dictionary<Guid, UniversityActivityItem> itemsById,
        Dictionary<Guid, LearningCurriculum> curriculumsById,
        Dictionary<Guid, LearningTopic> topicsById)
    {
        var labels = new List<LearnScopeSourceLabelDto>();

        foreach (var id in scope.CourseIds)
        {
            if (coursesById.TryGetValue(id, out var c))
            {
                var label = string.IsNullOrWhiteSpace(c.Code) ? c.Name : $"{c.Code} · {c.Name}";
                labels.Add(new LearnScopeSourceLabelDto("course", id, label));
            }
        }

        foreach (var id in scope.ActivityItemIds)
        {
            if (itemsById.TryGetValue(id, out var item))
            {
                var prefix = string.IsNullOrWhiteSpace(item.Course.Code) ? item.Course.Name : item.Course.Code;
                labels.Add(new LearnScopeSourceLabelDto("activity_item", id, $"{prefix} · {item.Title}"));
            }
        }

        foreach (var id in scope.CurriculumIds)
        {
            if (curriculumsById.TryGetValue(id, out var cur))
            {
                labels.Add(new LearnScopeSourceLabelDto("curriculum", id, cur.Title));
            }
        }

        foreach (var id in scope.TopicIds)
        {
            if (topicsById.TryGetValue(id, out var topic))
            {
                labels.Add(new LearnScopeSourceLabelDto("topic", id, $"{topic.Curriculum.Title} · {topic.Title}"));
            }
        }

        if (!string.IsNullOrWhiteSpace(scope.FreeformTopic))
        {
            labels.Add(new LearnScopeSourceLabelDto("freeform", null, scope.FreeformTopic));
        }

        return labels;
    }

    private async Task<HashSet<Guid>> LoadAgentReadableNoteIdsAsync(
        Guid userId,
        List<Guid> noteIds,
        CancellationToken ct)
    {
        if (noteIds.Count == 0) return [];

        var notes = await db.Notes
            .AsNoTracking()
            .Where(n => n.UserId == userId && n.DeletedAt == null && noteIds.Contains(n.Id))
            .Select(n => new { n.Id, n.FolderId, n.AllowAgentRead })
            .ToListAsync(ct);

        if (notes.Count == 0) return [];

        var folders = await db.NoteFolders
            .AsNoTracking()
            .Where(f => f.UserId == userId && f.DeletedAt == null)
            .ToDictionaryAsync(f => f.Id, ct);

        var readable = new HashSet<Guid>();
        foreach (var note in notes)
        {
            if (!note.AllowAgentRead) continue;
            if (!note.FolderId.HasValue || IsFolderChainReadable(note.FolderId.Value, folders))
            {
                readable.Add(note.Id);
            }
        }

        return readable;
    }

    private async Task<HashSet<Guid>> LoadAgentReadableArtifactIdsAsync(
        Guid userId,
        List<Guid> attachmentIds,
        CancellationToken ct)
    {
        if (attachmentIds.Count == 0) return [];

        var attachments = await db.Attachments
            .AsNoTracking()
            .Where(a => a.UserId == userId && a.DeletedAt == null && attachmentIds.Contains(a.Id))
            .Select(a => new { a.Id, a.AllowAgentRead, a.NoteId })
            .ToListAsync(ct);

        var linkedNoteIds = attachments
            .Where(a => a.NoteId.HasValue)
            .Select(a => a.NoteId!.Value)
            .Distinct()
            .ToList();

        var readableNotes = linkedNoteIds.Count > 0
            ? await LoadAgentReadableNoteIdsAsync(userId, linkedNoteIds, ct)
            : [];

        return attachments
            .Where(a => a.AllowAgentRead && (!a.NoteId.HasValue || readableNotes.Contains(a.NoteId.Value)))
            .Select(a => a.Id)
            .ToHashSet();
    }

    private static bool IsFolderChainReadable(Guid folderId, Dictionary<Guid, NoteFolder> folders)
    {
        var visited = new HashSet<Guid>();
        Guid? curId = folderId;
        while (curId.HasValue && visited.Add(curId.Value))
        {
            if (!folders.TryGetValue(curId.Value, out var folder))
            {
                return false;
            }

            if (!folder.AllowAgentRead)
            {
                return false;
            }

            curId = folder.ParentFolderId;
        }

        return true;
    }

    private static LearnPageDto ToPageDto(LearnPage p)
    {
        var prereqs = DeserializeList<int>(p.PrerequisitePageIndicesJson);
        var refs = DeserializeList<LearnTargetRefDto>(p.TargetSourceRefsJson);
        var analogies = DeserializeList<Guid>(p.AnalogyConceptIdsJson);
        var citations = DeserializeList<ChatCitationDto>(p.CitationsJson);

        return new LearnPageDto(
            p.Id,
            p.PageIndex,
            p.Title,
            p.Objective,
            prereqs,
            refs,
            p.Status,
            p.MarkdownContent,
            p.CheckInPrompt,
            analogies,
            citations,
            p.UpdatedAt,
            ReadAloudScript: p.ReadAloudScript);
    }

    private static List<T> DeserializeList<T>(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return [];
        try
        {
            return JsonSerializer.Deserialize<List<T>>(json, JsonOptions) ?? [];
        }
        catch (JsonException)
        {
            return [];
        }
    }

    private static LearnScopeDto NormalizeScope(LearnScopeDto raw)
    {
        var courseIds = (raw.CourseIds ?? []).Distinct().ToList();
        var itemIds = (raw.ActivityItemIds ?? []).Distinct().ToList();
        var curriculumIds = (raw.CurriculumIds ?? []).Distinct().ToList();
        var topicIds = (raw.TopicIds ?? []).Distinct().ToList();
        var freeform = string.IsNullOrWhiteSpace(raw.FreeformTopic) ? null : Truncate(raw.FreeformTopic.Trim(), MaxFreeformTopicLength);

        return new LearnScopeDto(courseIds, itemIds, curriculumIds, topicIds, freeform, raw.AllowWebSearch);
    }

    private static string BuildSessionTitle(
        string? requestedTitle,
        string? freeformTopic,
        List<LearnScopeSourceLabelDto> labels)
    {
        if (!string.IsNullOrWhiteSpace(requestedTitle))
        {
            return Truncate(requestedTitle.Trim(), MaxSessionTitleLength);
        }

        if (labels.Count == 0 && !string.IsNullOrWhiteSpace(freeformTopic))
        {
            return Truncate(freeformTopic.Trim(), MaxSessionTitleLength);
        }

        if (labels.Count == 1)
        {
            return Truncate(labels[0].Label, MaxSessionTitleLength);
        }

        if (labels.Count == 2)
        {
            return Truncate($"{labels[0].Label} + {labels[1].Label}", MaxSessionTitleLength);
        }

        return Truncate($"{labels[0].Label}, {labels[1].Label} +{labels.Count - 2}", MaxSessionTitleLength);
    }

    private static string Truncate(string value, int maxLen) =>
        value.Length <= maxLen ? value : value[..(maxLen - 1)].TrimEnd() + "…";

    private static bool ShouldEnforceAgentRules(ClaimsPrincipal principal, bool enforceAgentPrivacy) =>
        enforceAgentPrivacy
        || string.Equals(principal.FindFirstValue(AuthConstants.AuthTypeClaim), AuthConstants.PatAuthType, StringComparison.Ordinal);

    private static bool HasScope(ClaimsPrincipal principal, string scope) =>
        principal.FindAll(AuthConstants.ScopeClaim).Any(c => string.Equals(c.Value, scope, StringComparison.Ordinal));
}

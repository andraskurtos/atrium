using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using System.Text.RegularExpressions;
using Atrium.Api.Attachments;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Endpoints;
using Atrium.Api.Knowledge;
using Atrium.Api.Notes;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Learning;

public sealed partial class LearningService(AppDbContext db, TimeProvider? timeProvider = null)
{
    private const int MaxTitleLength = 200;
    private const int MaxExternalLinks = 50;
    private const int MaxUrlLength = 1000;

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private readonly TimeProvider _timeProvider = timeProvider ?? TimeProvider.System;

    [GeneratedRegex(@"^#[0-9a-fA-F]{6}$", RegexOptions.CultureInvariant)]
    private static partial Regex HexColorRegex();

    public async Task<KnowledgeResult<IReadOnlyList<LearningCurriculumSummaryDto>>> ListCurriculumsAsync(
        ClaimsPrincipal principal,
        bool enforceAgentPrivacy,
        string? status,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<IReadOnlyList<LearningCurriculumSummaryDto>>();

        var enforceScopes = ShouldEnforceAgentRules(principal, enforceAgentPrivacy);
        if (enforceScopes && !HasScope(principal, "learning:read"))
        {
            return KnowledgeResult.Forbidden<IReadOnlyList<LearningCurriculumSummaryDto>>("Missing required scope: learning:read");
        }

        var curriculums = await db.LearningCurriculums
            .AsNoTracking()
            .Include(c => c.Modules)
                .ThenInclude(m => m.Topics)
            .Where(c => c.UserId == userId.Value)
            .ToListAsync(ct);

        IEnumerable<LearningCurriculum> filtered = curriculums;
        if (!string.IsNullOrWhiteSpace(status))
        {
            var trimmed = status.Trim();
            if (!string.Equals(trimmed, "all", StringComparison.OrdinalIgnoreCase))
            {
                filtered = filtered.Where(c => string.Equals(c.Status, trimmed, StringComparison.OrdinalIgnoreCase));
            }
        }

        var filteredList = filtered.ToList();
        if (filteredList.Count == 0)
        {
            return KnowledgeResult.Ok<IReadOnlyList<LearningCurriculumSummaryDto>>([]);
        }

        var canReadNotes = !enforceScopes || HasScope(principal, "notes:read");
        var stats = await LoadCurriculumStatsAsync(
            userId.Value,
            filteredList.Select(c => c.Id).ToHashSet(),
            filteredList.SelectMany(c => c.Modules).SelectMany(m => m.Topics).Select(t => t.Id).ToHashSet(),
            enforceScopes,
            canReadNotes,
            ct);

        var now = _timeProvider.GetUtcNow();
        var summaries = filteredList
            .OrderBy(c => StatusSortRank(c.Status))
            .ThenBy(c => c.Title, StringComparer.OrdinalIgnoreCase)
            .ThenBy(c => c.CreatedAt)
            .Select(c => ToSummaryDto(c, stats))
            .ToList();

        return KnowledgeResult.Ok<IReadOnlyList<LearningCurriculumSummaryDto>>(summaries);
    }

    public async Task<KnowledgeResult<LearningCurriculumDetailDto>> GetCurriculumAsync(
        ClaimsPrincipal principal,
        bool enforceAgentPrivacy,
        Guid curriculumId,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<LearningCurriculumDetailDto>();

        var enforceScopes = ShouldEnforceAgentRules(principal, enforceAgentPrivacy);
        if (enforceScopes && !HasScope(principal, "learning:read"))
        {
            return KnowledgeResult.Forbidden<LearningCurriculumDetailDto>("Missing required scope: learning:read");
        }

        var curriculum = await LoadSingleCurriculumAsync(userId.Value, curriculumId, asNoTracking: true, ct);
        if (curriculum is null)
        {
            return KnowledgeResult.NotFound<LearningCurriculumDetailDto>("Learning curriculum not found.");
        }

        var canReadNotes = !enforceScopes || HasScope(principal, "notes:read");
        var detail = await BuildDetailDtoAsync(userId.Value, curriculum, enforceScopes, canReadNotes, ct);
        return KnowledgeResult.Ok(detail);
    }

    public Task<KnowledgeResult<LearningCurriculumDetailDto>> CreateCurriculumAsync(
        ClaimsPrincipal principal,
        CreateCurriculumRequest request,
        CancellationToken ct) =>
        CreateCurriculumAsync(principal, enforceAgentPrivacy: false, request, ct);

    public async Task<KnowledgeResult<LearningCurriculumDetailDto>> CreateCurriculumAsync(
        ClaimsPrincipal principal,
        bool enforceAgentPrivacy,
        CreateCurriculumRequest request,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);
        ArgumentNullException.ThrowIfNull(request);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<LearningCurriculumDetailDto>();

        var enforceScopes = ShouldEnforceAgentRules(principal, enforceAgentPrivacy);
        if (enforceScopes && !HasScope(principal, "learning:write"))
        {
            return KnowledgeResult.Forbidden<LearningCurriculumDetailDto>("Missing required scope: learning:write");
        }

        var userExists = await db.Users.AnyAsync(u => u.Id == userId.Value && u.IsActive, ct);
        if (!userExists) return KnowledgeResult.Unauthorized<LearningCurriculumDetailDto>();

        var validationError = ValidateCurriculumInput(
            request.Title,
            request.Color,
            request.Status,
            out var normalizedTitle,
            out var normalizedColor,
            out var normalizedStatus);
        if (validationError is not null)
        {
            return KnowledgeResult.BadRequest<LearningCurriculumDetailDto>(validationError);
        }

        var now = _timeProvider.GetUtcNow();
        var curriculum = new LearningCurriculum
        {
            Id = Guid.NewGuid(),
            UserId = userId.Value,
            Title = normalizedTitle,
            Description = TrimOrNull(request.Description),
            Goal = TrimOrNull(request.Goal),
            Color = normalizedColor,
            Status = normalizedStatus,
            CreatedAt = now,
            UpdatedAt = now,
        };

        if (request.Modules is not null && request.Modules.Count > 0)
        {
            var nestedErr = BuildNestedModulesAndTopics(curriculum, request.Modules, now);
            if (nestedErr is not null)
            {
                return KnowledgeResult.BadRequest<LearningCurriculumDetailDto>(nestedErr);
            }
        }

        db.LearningCurriculums.Add(curriculum);
        await db.SaveChangesAsync(ct);

        var canReadNotes = !enforceScopes || HasScope(principal, "notes:read");
        var detail = await BuildDetailDtoAsync(userId.Value, curriculum, enforceScopes, canReadNotes, ct);
        return new KnowledgeResult<LearningCurriculumDetailDto>(detail, null, StatusCodes.Status201Created);
    }

    public async Task<KnowledgeResult<LearningCurriculumDetailDto>> UpdateCurriculumStructureAsync(
        ClaimsPrincipal principal,
        bool enforceAgentPrivacy,
        Guid curriculumId,
        UpdateCurriculumStructureRequest request,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);
        ArgumentNullException.ThrowIfNull(request);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<LearningCurriculumDetailDto>();

        var enforceScopes = ShouldEnforceAgentRules(principal, enforceAgentPrivacy);
        if (enforceScopes && !HasScope(principal, "learning:write"))
        {
            return KnowledgeResult.Forbidden<LearningCurriculumDetailDto>("Missing required scope: learning:write");
        }

        var curriculum = await LoadSingleCurriculumAsync(userId.Value, curriculumId, asNoTracking: false, ct);
        if (curriculum is null)
        {
            return KnowledgeResult.NotFound<LearningCurriculumDetailDto>("Learning curriculum not found.");
        }

        var currErr = ValidateCurriculumInput(
            request.Title ?? curriculum.Title,
            request.Color ?? curriculum.Color,
            request.Status ?? curriculum.Status,
            out var normalizedTitle,
            out var normalizedColor,
            out var normalizedStatus);
        if (currErr is not null)
        {
            return KnowledgeResult.BadRequest<LearningCurriculumDetailDto>(currErr);
        }

        var now = _timeProvider.GetUtcNow();
        var existingModulesById = curriculum.Modules.ToDictionary(m => m.Id);
        var existingTopicsById = curriculum.Modules.SelectMany(m => m.Topics).ToDictionary(t => t.Id);

        var tempKeyToTopicId = new Dictionary<string, Guid>(StringComparer.OrdinalIgnoreCase);
        var stagedNewModules = new List<LearningModule>();
        var stagedNewModuleTopics = new List<(LearningTopic Topic, IReadOnlyList<Guid>? PrereqIds, IReadOnlyList<string>? PrereqTempKeys)>();
        var stagedAddTopics = new List<(LearningTopic Topic, IReadOnlyList<Guid>? PrereqIds, IReadOnlyList<string>? PrereqTempKeys)>();

        var nextModuleSortOrder = (curriculum.Modules.Count > 0 ? curriculum.Modules.Max(m => m.SortOrder) : -1) + 1;
        var nextTopicSortByModuleId = curriculum.Modules.ToDictionary(
            m => m.Id,
            m => (m.Topics.Count > 0 ? m.Topics.Max(t => t.SortOrder) : -1) + 1);

        if (request.AddModules is not null)
        {
            for (var modIdx = 0; modIdx < request.AddModules.Count; modIdx++)
            {
                var modInput = request.AddModules[modIdx];
                if (modInput is null)
                {
                    return KnowledgeResult.BadRequest<LearningCurriculumDetailDto>("Module entry cannot be null.");
                }

                var modErr = BuildModuleWithTopics(
                    userId.Value,
                    curriculum.Id,
                    modInput,
                    modInput.SortOrder ?? (nextModuleSortOrder + modIdx),
                    now,
                    tempKeyToTopicId,
                    stagedNewModuleTopics,
                    out var newModule);
                if (modErr is not null)
                {
                    return KnowledgeResult.BadRequest<LearningCurriculumDetailDto>(modErr);
                }

                stagedNewModules.Add(newModule!);
            }
        }

        var stagedNewModulesById = stagedNewModules.ToDictionary(m => m.Id);

        if (request.AddTopics is not null)
        {
            foreach (var addInput in request.AddTopics)
            {
                if (addInput is null)
                {
                    return KnowledgeResult.BadRequest<LearningCurriculumDetailDto>("Topic entry cannot be null.");
                }

                if (!existingModulesById.TryGetValue(addInput.ModuleId, out var targetMod))
                {
                    var moduleInOtherCurriculum = await db.LearningModules
                        .AsNoTracking()
                        .AnyAsync(m => m.Id == addInput.ModuleId && m.UserId == userId.Value, ct);
                    return moduleInOtherCurriculum
                        ? KnowledgeResult.BadRequest<LearningCurriculumDetailDto>("Target learning module does not belong to this curriculum.")
                        : KnowledgeResult.NotFound<LearningCurriculumDetailDto>("Learning module not found.");
                }

                var defaultSort = nextTopicSortByModuleId[targetMod.Id]++;
                var topicErr = BuildTopicEntity(
                    userId.Value,
                    curriculum.Id,
                    targetMod.Id,
                    addInput.Title,
                    addInput.Description,
                    addInput.SortOrder ?? defaultSort,
                    addInput.Status,
                    addInput.TargetMasteryPercent,
                    addInput.ExternalLinks,
                    addInput.TempKey,
                    now,
                    tempKeyToTopicId,
                    out var newTopic);
                if (topicErr is not null)
                {
                    return KnowledgeResult.BadRequest<LearningCurriculumDetailDto>(topicErr);
                }

                stagedAddTopics.Add((newTopic!, addInput.PrerequisiteTopicIds, addInput.PrerequisiteTempKeys));
            }
        }

        var stagedUpdates = new List<StagedTopicUpdate>();
        var seenUpdatedTopicIds = new HashSet<Guid>();
        if (request.UpdateTopics is not null)
        {
            foreach (var upd in request.UpdateTopics)
            {
                if (upd is null)
                {
                    return KnowledgeResult.BadRequest<LearningCurriculumDetailDto>("Topic update entry cannot be null.");
                }

                if (!seenUpdatedTopicIds.Add(upd.TopicId))
                {
                    return KnowledgeResult.BadRequest<LearningCurriculumDetailDto>($"Duplicate update for topic '{upd.TopicId}'.");
                }

                if (!existingTopicsById.TryGetValue(upd.TopicId, out var existingTopic))
                {
                    var topicInOtherCurriculum = await db.LearningTopics
                        .AsNoTracking()
                        .AnyAsync(t => t.Id == upd.TopicId && t.UserId == userId.Value, ct);
                    return topicInOtherCurriculum
                        ? KnowledgeResult.BadRequest<LearningCurriculumDetailDto>("Topic does not belong to this curriculum.")
                        : KnowledgeResult.NotFound<LearningCurriculumDetailDto>("Learning topic not found.");
                }

                Guid? nextModuleId = null;
                if (upd.ModuleId.HasValue && upd.ModuleId.Value != existingTopic.ModuleId)
                {
                    if (!existingModulesById.ContainsKey(upd.ModuleId.Value) && !stagedNewModulesById.ContainsKey(upd.ModuleId.Value))
                    {
                        var modInOtherCurriculum = await db.LearningModules
                            .AsNoTracking()
                            .AnyAsync(m => m.Id == upd.ModuleId.Value && m.UserId == userId.Value, ct);
                        return modInOtherCurriculum
                            ? KnowledgeResult.BadRequest<LearningCurriculumDetailDto>("Target learning module does not belong to this curriculum.")
                            : KnowledgeResult.NotFound<LearningCurriculumDetailDto>("Target learning module not found.");
                    }

                    nextModuleId = upd.ModuleId.Value;
                }

                var candidateTitle = upd.Title ?? existingTopic.Title;
                var candidateStatus = upd.Status ?? existingTopic.Status;
                var candidateTarget = upd.TargetMasteryPercent ?? existingTopic.TargetMasteryPercent;
                var candidateLinks = upd.ExternalLinks ?? DeserializeJsonList<TopicExternalLinkDto>(existingTopic.ExternalLinksJson);

                var topicErr = ValidateTopicInput(
                    candidateTitle,
                    candidateStatus,
                    candidateTarget,
                    candidateLinks,
                    out var normTopicTitle,
                    out var normTopicStatus,
                    out var normLinks);
                if (topicErr is not null)
                {
                    return KnowledgeResult.BadRequest<LearningCurriculumDetailDto>(topicErr);
                }

                stagedUpdates.Add(new StagedTopicUpdate(
                    existingTopic,
                    normTopicTitle,
                    upd.Description is not null ? TrimOrNull(upd.Description) : existingTopic.Description,
                    upd.SortOrder ?? existingTopic.SortOrder,
                    normTopicStatus,
                    candidateTarget,
                    upd.ExternalLinks is not null ? normLinks : null,
                    nextModuleId,
                    upd.PrerequisiteTopicIds,
                    upd.PrerequisiteTempKeys));
            }
        }

        // Resolve all prerequisites & validate full-curriculum DAG acyclicity BEFORE mutating any tracked entities
        var allNewEntries = stagedNewModuleTopics.Concat(stagedAddTopics).ToList();
        var validTopicIds = existingTopicsById.Keys
            .Concat(allNewEntries.Select(e => e.Topic.Id))
            .ToHashSet();

        var projectedGraph = new Dictionary<Guid, List<Guid>>(validTopicIds.Count);
        foreach (var existingTopic in existingTopicsById.Values)
        {
            projectedGraph[existingTopic.Id] = DeserializeJsonList<Guid>(existingTopic.PrerequisiteTopicIdsJson);
        }

        foreach (var (newTopic, prereqIds, prereqTempKeys) in allNewEntries)
        {
            var prereqErr = ResolveTopicPrerequisites(
                newTopic.Id,
                prereqIds,
                prereqTempKeys,
                tempKeyToTopicId,
                validTopicIds,
                out var resolvedPrereqs);
            if (prereqErr is not null)
            {
                return KnowledgeResult.BadRequest<LearningCurriculumDetailDto>(prereqErr);
            }

            newTopic.PrerequisiteTopicIdsJson = JsonSerializer.Serialize(resolvedPrereqs, JsonOptions);
            projectedGraph[newTopic.Id] = resolvedPrereqs;
        }

        var resolvedUpdatePrereqs = new Dictionary<Guid, List<Guid>>();
        foreach (var upd in stagedUpdates)
        {
            if (upd.RequestedPrereqIds is null && upd.RequestedPrereqTempKeys is null)
            {
                continue;
            }

            var prereqErr = ResolveTopicPrerequisites(
                upd.Existing.Id,
                upd.RequestedPrereqIds,
                upd.RequestedPrereqTempKeys,
                tempKeyToTopicId,
                validTopicIds,
                out var resolvedPrereqs);
            if (prereqErr is not null)
            {
                return KnowledgeResult.BadRequest<LearningCurriculumDetailDto>(prereqErr);
            }

            resolvedUpdatePrereqs[upd.Existing.Id] = resolvedPrereqs;
            projectedGraph[upd.Existing.Id] = resolvedPrereqs;
        }

        var cycleErr = DetectCycleError(projectedGraph);
        if (cycleErr is not null)
        {
            return KnowledgeResult.BadRequest<LearningCurriculumDetailDto>(cycleErr);
        }

        // All validations passed — apply atomic mutations and persist once
        curriculum.Title = normalizedTitle;
        curriculum.Color = normalizedColor;
        curriculum.Status = normalizedStatus;
        if (request.Description is not null)
        {
            curriculum.Description = TrimOrNull(request.Description);
        }

        if (request.Goal is not null)
        {
            curriculum.Goal = TrimOrNull(request.Goal);
        }

        curriculum.UpdatedAt = now;

        foreach (var newModule in stagedNewModules)
        {
            db.LearningModules.Add(newModule);
        }

        foreach (var (newTopic, _, _) in stagedAddTopics)
        {
            db.LearningTopics.Add(newTopic);
            existingModulesById[newTopic.ModuleId].UpdatedAt = now;
        }

        foreach (var upd in stagedUpdates)
        {
            var topic = upd.Existing;
            topic.Module.UpdatedAt = now;
            if (upd.NewModuleId.HasValue)
            {
                topic.ModuleId = upd.NewModuleId.Value;
                if (existingModulesById.TryGetValue(upd.NewModuleId.Value, out var destMod))
                {
                    destMod.UpdatedAt = now;
                }
            }

            topic.Title = upd.Title;
            topic.Description = upd.Description;
            topic.SortOrder = upd.SortOrder;
            topic.Status = upd.Status;
            topic.TargetMasteryPercent = upd.TargetMasteryPercent;
            if (upd.Links is not null)
            {
                topic.ExternalLinksJson = JsonSerializer.Serialize(upd.Links, JsonOptions);
            }

            if (resolvedUpdatePrereqs.TryGetValue(topic.Id, out var prereqs))
            {
                topic.PrerequisiteTopicIdsJson = JsonSerializer.Serialize(prereqs, JsonOptions);
            }

            topic.UpdatedAt = now;
        }

        await db.SaveChangesAsync(ct);

        var refreshed = await LoadSingleCurriculumAsync(userId.Value, curriculum.Id, asNoTracking: true, ct);
        var canReadNotes = !enforceScopes || HasScope(principal, "notes:read");
        var detail = await BuildDetailDtoAsync(userId.Value, refreshed!, enforceScopes, canReadNotes, ct);
        return KnowledgeResult.Ok(detail);
    }

    public async Task<KnowledgeResult<LearningCurriculumDetailDto>> UpdateCurriculumAsync(
        ClaimsPrincipal principal,
        Guid curriculumId,
        UpdateCurriculumRequest request,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);
        ArgumentNullException.ThrowIfNull(request);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<LearningCurriculumDetailDto>();

        if (IsPatPrincipal(principal) && !HasScope(principal, "learning:write"))
        {
            return KnowledgeResult.Forbidden<LearningCurriculumDetailDto>("Missing required scope: learning:write");
        }

        var curriculum = await LoadSingleCurriculumAsync(userId.Value, curriculumId, asNoTracking: false, ct);
        if (curriculum is null)
        {
            return KnowledgeResult.NotFound<LearningCurriculumDetailDto>("Learning curriculum not found.");
        }

        var candidateTitle = request.Title ?? curriculum.Title;
        var candidateColor = request.Color ?? curriculum.Color;
        var candidateStatus = request.Status ?? curriculum.Status;

        var validationError = ValidateCurriculumInput(
            candidateTitle,
            candidateColor,
            candidateStatus,
            out var normalizedTitle,
            out var normalizedColor,
            out var normalizedStatus);
        if (validationError is not null)
        {
            return KnowledgeResult.BadRequest<LearningCurriculumDetailDto>(validationError);
        }

        curriculum.Title = normalizedTitle;
        curriculum.Color = normalizedColor;
        curriculum.Status = normalizedStatus;
        if (request.Description is not null)
        {
            curriculum.Description = TrimOrNull(request.Description);
        }

        if (request.Goal is not null)
        {
            curriculum.Goal = TrimOrNull(request.Goal);
        }

        curriculum.UpdatedAt = _timeProvider.GetUtcNow();
        await db.SaveChangesAsync(ct);

        var (enforceScopes, canReadNotes) = GetCallerPrivacy(principal);
        var detail = await BuildDetailDtoAsync(userId.Value, curriculum, enforceScopes, canReadNotes, ct);
        return KnowledgeResult.Ok(detail);
    }

    public async Task<KnowledgeResult<bool>> DeleteCurriculumAsync(
        ClaimsPrincipal principal,
        Guid curriculumId,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<bool>();

        if (IsPatPrincipal(principal) && !HasScope(principal, "learning:write"))
        {
            return KnowledgeResult.Forbidden<bool>("Missing required scope: learning:write");
        }

        var curriculum = await db.LearningCurriculums
            .Include(c => c.Modules)
                .ThenInclude(m => m.Topics)
            .FirstOrDefaultAsync(c => c.Id == curriculumId && c.UserId == userId.Value, ct);
        if (curriculum is null)
        {
            return KnowledgeResult.NotFound<bool>("Learning curriculum not found.");
        }

        var topicIds = curriculum.Modules
            .SelectMany(m => m.Topics)
            .Select(t => t.Id)
            .ToList();

        if (topicIds.Count > 0)
        {
            var masteryStates = await db.TopicMasteryStates
                .Where(m => m.UserId == userId.Value && m.TargetKind == "learning_topic" && topicIds.Contains(m.TargetId))
                .ToListAsync(ct);
            if (masteryStates.Count > 0)
            {
                db.TopicMasteryStates.RemoveRange(masteryStates);
            }
        }

        db.LearningCurriculums.Remove(curriculum);
        await db.SaveChangesAsync(ct);
        return KnowledgeResult.Ok(true);
    }

    public async Task<KnowledgeResult<LearningModuleDto>> CreateModuleAsync(
        ClaimsPrincipal principal,
        Guid curriculumId,
        CreateLearningModuleRequest request,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);
        ArgumentNullException.ThrowIfNull(request);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<LearningModuleDto>();

        if (IsPatPrincipal(principal) && !HasScope(principal, "learning:write"))
        {
            return KnowledgeResult.Forbidden<LearningModuleDto>("Missing required scope: learning:write");
        }

        var curriculum = await db.LearningCurriculums
            .Include(c => c.Modules)
            .FirstOrDefaultAsync(c => c.Id == curriculumId && c.UserId == userId.Value, ct);
        if (curriculum is null)
        {
            return KnowledgeResult.NotFound<LearningModuleDto>("Learning curriculum not found.");
        }

        var title = (request.Title ?? string.Empty).Trim();
        if (title.Length == 0 || title.Length > MaxTitleLength)
        {
            return KnowledgeResult.BadRequest<LearningModuleDto>($"Module title must be 1–{MaxTitleLength} characters.");
        }

        var now = _timeProvider.GetUtcNow();
        var sortOrder = request.SortOrder ?? ((curriculum.Modules.Count > 0 ? curriculum.Modules.Max(m => m.SortOrder) : -1) + 1);
        var module = new LearningModule
        {
            Id = Guid.NewGuid(),
            UserId = userId.Value,
            CurriculumId = curriculum.Id,
            Title = title,
            Description = TrimOrNull(request.Description),
            SortOrder = sortOrder,
            CreatedAt = now,
            UpdatedAt = now,
        };

        curriculum.UpdatedAt = now;
        db.LearningModules.Add(module);
        await db.SaveChangesAsync(ct);

        return new KnowledgeResult<LearningModuleDto>(
            new LearningModuleDto(module.Id, module.CurriculumId, module.Title, module.Description, module.SortOrder, [], module.CreatedAt, module.UpdatedAt),
            null,
            StatusCodes.Status201Created);
    }

    public async Task<KnowledgeResult<LearningModuleDto>> UpdateModuleAsync(
        ClaimsPrincipal principal,
        Guid moduleId,
        UpdateLearningModuleRequest request,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);
        ArgumentNullException.ThrowIfNull(request);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<LearningModuleDto>();

        if (IsPatPrincipal(principal) && !HasScope(principal, "learning:write"))
        {
            return KnowledgeResult.Forbidden<LearningModuleDto>("Missing required scope: learning:write");
        }

        var module = await db.LearningModules
            .Include(m => m.Curriculum)
            .Include(m => m.Topics)
            .FirstOrDefaultAsync(m => m.Id == moduleId && m.UserId == userId.Value, ct);
        if (module is null)
        {
            return KnowledgeResult.NotFound<LearningModuleDto>("Learning module not found.");
        }

        if (request.Title is not null)
        {
            var title = request.Title.Trim();
            if (title.Length == 0 || title.Length > MaxTitleLength)
            {
                return KnowledgeResult.BadRequest<LearningModuleDto>($"Module title must be 1–{MaxTitleLength} characters.");
            }

            module.Title = title;
        }

        if (request.Description is not null)
        {
            module.Description = TrimOrNull(request.Description);
        }

        if (request.SortOrder.HasValue)
        {
            module.SortOrder = request.SortOrder.Value;
        }

        var now = _timeProvider.GetUtcNow();
        module.UpdatedAt = now;
        module.Curriculum.UpdatedAt = now;
        await db.SaveChangesAsync(ct);

        var (enforceScopes, canReadNotes) = GetCallerPrivacy(principal);
        var topicIds = module.Topics.Select(t => t.Id).ToHashSet();
        var stats = await LoadCurriculumStatsAsync(userId.Value, [module.CurriculumId], topicIds, enforceScopes, canReadNotes, ct);
        var topics = module.Topics
            .OrderBy(t => t.SortOrder)
            .ThenBy(t => t.CreatedAt)
            .Select(t => ToTopicDto(t, stats, now))
            .ToList();

        return KnowledgeResult.Ok(new LearningModuleDto(
            module.Id,
            module.CurriculumId,
            module.Title,
            module.Description,
            module.SortOrder,
            topics,
            module.CreatedAt,
            module.UpdatedAt));
    }

    public async Task<KnowledgeResult<bool>> DeleteModuleAsync(
        ClaimsPrincipal principal,
        Guid moduleId,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<bool>();

        if (IsPatPrincipal(principal) && !HasScope(principal, "learning:write"))
        {
            return KnowledgeResult.Forbidden<bool>("Missing required scope: learning:write");
        }

        var module = await db.LearningModules
            .Include(m => m.Curriculum)
            .Include(m => m.Topics)
            .FirstOrDefaultAsync(m => m.Id == moduleId && m.UserId == userId.Value, ct);
        if (module is null)
        {
            return KnowledgeResult.NotFound<bool>("Learning module not found.");
        }

        var deletedTopicIds = module.Topics.Select(t => t.Id).ToHashSet();
        var now = _timeProvider.GetUtcNow();
        if (deletedTopicIds.Count > 0)
        {
            await CleanupDeletedTopicReferencesAsync(userId.Value, module.CurriculumId, deletedTopicIds, now, ct);
        }

        module.Curriculum.UpdatedAt = now;
        db.LearningModules.Remove(module);
        await db.SaveChangesAsync(ct);
        return KnowledgeResult.Ok(true);
    }

    public async Task<KnowledgeResult<LearningTopicDto>> CreateTopicAsync(
        ClaimsPrincipal principal,
        Guid moduleId,
        CreateLearningTopicRequest request,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);
        ArgumentNullException.ThrowIfNull(request);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<LearningTopicDto>();

        if (IsPatPrincipal(principal) && !HasScope(principal, "learning:write"))
        {
            return KnowledgeResult.Forbidden<LearningTopicDto>("Missing required scope: learning:write");
        }

        var module = await db.LearningModules
            .Include(m => m.Curriculum)
            .Include(m => m.Topics)
            .FirstOrDefaultAsync(m => m.Id == moduleId && m.UserId == userId.Value, ct);
        if (module is null)
        {
            return KnowledgeResult.NotFound<LearningTopicDto>("Learning module not found.");
        }

        var validationErr = ValidateTopicInput(
            request.Title,
            request.Status,
            request.TargetMasteryPercent ?? LearningConstants.DefaultTargetMasteryPercent,
            request.ExternalLinks,
            out var normalizedTitle,
            out var normalizedStatus,
            out var normalizedLinks);
        if (validationErr is not null)
        {
            return KnowledgeResult.BadRequest<LearningTopicDto>(validationErr);
        }

        var curriculumTopics = await db.LearningTopics
            .AsNoTracking()
            .Where(t => t.UserId == userId.Value && t.CurriculumId == module.CurriculumId)
            .ToListAsync(ct);

        var topicId = Guid.NewGuid();
        var dagErr = ValidatePrerequisiteDag(
            topicId,
            request.PrerequisiteTopicIds,
            curriculumTopics,
            out var normalizedPrerequisites);
        if (dagErr is not null)
        {
            return KnowledgeResult.BadRequest<LearningTopicDto>(dagErr);
        }

        var now = _timeProvider.GetUtcNow();
        var sortOrder = request.SortOrder ?? ((module.Topics.Count > 0 ? module.Topics.Max(t => t.SortOrder) : -1) + 1);
        var topic = new LearningTopic
        {
            Id = topicId,
            UserId = userId.Value,
            CurriculumId = module.CurriculumId,
            ModuleId = module.Id,
            Title = normalizedTitle,
            Description = TrimOrNull(request.Description),
            SortOrder = sortOrder,
            Status = normalizedStatus,
            PrerequisiteTopicIdsJson = JsonSerializer.Serialize(normalizedPrerequisites, JsonOptions),
            ExternalLinksJson = JsonSerializer.Serialize(normalizedLinks, JsonOptions),
            TargetMasteryPercent = request.TargetMasteryPercent ?? LearningConstants.DefaultTargetMasteryPercent,
            CreatedAt = now,
            UpdatedAt = now,
        };

        module.UpdatedAt = now;
        module.Curriculum.UpdatedAt = now;
        db.LearningTopics.Add(topic);
        await db.SaveChangesAsync(ct);

        var emptyStats = new CurriculumStats([], [], [], [], [], [], []);
        return new KnowledgeResult<LearningTopicDto>(ToTopicDto(topic, emptyStats, now), null, StatusCodes.Status201Created);
    }

    public async Task<KnowledgeResult<LearningTopicDto>> UpdateTopicAsync(
        ClaimsPrincipal principal,
        Guid topicId,
        UpdateLearningTopicRequest request,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);
        ArgumentNullException.ThrowIfNull(request);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<LearningTopicDto>();

        if (IsPatPrincipal(principal) && !HasScope(principal, "learning:write"))
        {
            return KnowledgeResult.Forbidden<LearningTopicDto>("Missing required scope: learning:write");
        }

        var topic = await db.LearningTopics
            .Include(t => t.Module)
            .Include(t => t.Curriculum)
            .FirstOrDefaultAsync(t => t.Id == topicId && t.UserId == userId.Value, ct);
        if (topic is null)
        {
            return KnowledgeResult.NotFound<LearningTopicDto>("Learning topic not found.");
        }

        if (request.ModuleId.HasValue && request.ModuleId.Value != topic.ModuleId)
        {
            var targetModule = await db.LearningModules
                .FirstOrDefaultAsync(m => m.Id == request.ModuleId.Value && m.UserId == userId.Value, ct);
            if (targetModule is null)
            {
                return KnowledgeResult.NotFound<LearningTopicDto>("Target learning module not found.");
            }

            if (targetModule.CurriculumId != topic.CurriculumId)
            {
                return KnowledgeResult.BadRequest<LearningTopicDto>("Topic cannot be moved to a module in a different curriculum.");
            }

            topic.ModuleId = targetModule.Id;
        }

        var candidateTitle = request.Title ?? topic.Title;
        var candidateStatus = request.Status ?? topic.Status;
        var candidateTarget = request.TargetMasteryPercent ?? topic.TargetMasteryPercent;
        var candidateLinks = request.ExternalLinks ?? DeserializeJsonList<TopicExternalLinkDto>(topic.ExternalLinksJson);

        var validationErr = ValidateTopicInput(
            candidateTitle,
            candidateStatus,
            candidateTarget,
            candidateLinks,
            out var normalizedTitle,
            out var normalizedStatus,
            out var normalizedLinks);
        if (validationErr is not null)
        {
            return KnowledgeResult.BadRequest<LearningTopicDto>(validationErr);
        }

        if (request.PrerequisiteTopicIds is not null)
        {
            var curriculumTopics = await db.LearningTopics
                .AsNoTracking()
                .Where(t => t.UserId == userId.Value && t.CurriculumId == topic.CurriculumId)
                .ToListAsync(ct);

            var dagErr = ValidatePrerequisiteDag(
                topic.Id,
                request.PrerequisiteTopicIds,
                curriculumTopics,
                out var normalizedPrerequisites);
            if (dagErr is not null)
            {
                return KnowledgeResult.BadRequest<LearningTopicDto>(dagErr);
            }

            topic.PrerequisiteTopicIdsJson = JsonSerializer.Serialize(normalizedPrerequisites, JsonOptions);
        }

        topic.Title = normalizedTitle;
        topic.Status = normalizedStatus;
        topic.TargetMasteryPercent = candidateTarget;
        if (request.Description is not null)
        {
            topic.Description = TrimOrNull(request.Description);
        }

        if (request.SortOrder.HasValue)
        {
            topic.SortOrder = request.SortOrder.Value;
        }

        if (request.ExternalLinks is not null)
        {
            topic.ExternalLinksJson = JsonSerializer.Serialize(normalizedLinks, JsonOptions);
        }

        var now = _timeProvider.GetUtcNow();
        topic.UpdatedAt = now;
        topic.Module.UpdatedAt = now;
        topic.Curriculum.UpdatedAt = now;
        await db.SaveChangesAsync(ct);

        var (enforceScopes, canReadNotes) = GetCallerPrivacy(principal);
        var stats = await LoadCurriculumStatsAsync(
            userId.Value,
            [topic.CurriculumId],
            [topic.Id],
            enforceScopes,
            canReadNotes,
            ct);
        return KnowledgeResult.Ok(ToTopicDto(topic, stats, now));
    }

    public async Task<KnowledgeResult<bool>> DeleteTopicAsync(
        ClaimsPrincipal principal,
        Guid topicId,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<bool>();

        if (IsPatPrincipal(principal) && !HasScope(principal, "learning:write"))
        {
            return KnowledgeResult.Forbidden<bool>("Missing required scope: learning:write");
        }

        var topic = await db.LearningTopics
            .Include(t => t.Module)
            .Include(t => t.Curriculum)
            .FirstOrDefaultAsync(t => t.Id == topicId && t.UserId == userId.Value, ct);
        if (topic is null)
        {
            return KnowledgeResult.NotFound<bool>("Learning topic not found.");
        }

        var now = _timeProvider.GetUtcNow();
        await CleanupDeletedTopicReferencesAsync(userId.Value, topic.CurriculumId, [topic.Id], now, ct);

        topic.Module.UpdatedAt = now;
        topic.Curriculum.UpdatedAt = now;
        db.LearningTopics.Remove(topic);
        await db.SaveChangesAsync(ct);
        return KnowledgeResult.Ok(true);
    }

    // -------------------------------------------------------------------------
    // Shared Learning Helpers (also reused by NoteEndpoints & KnowledgeReadService)
    // -------------------------------------------------------------------------

    internal static string BuildCurriculumLinkLabel(LearningCurriculum curriculum) =>
        curriculum.Title;

    internal static string BuildTopicLinkLabel(
        LearningCurriculum curriculum,
        LearningModule module,
        LearningTopic topic) =>
        $"{curriculum.Title} / {module.Title} / {topic.Title}";

    public static decimal ComputeEffectiveMasteryPercent(
        decimal rawMasteryPercent,
        DateTimeOffset? nextReviewAt,
        DateTimeOffset now)
    {
        if (!nextReviewAt.HasValue || now <= nextReviewAt.Value)
        {
            return Math.Round(rawMasteryPercent, 2, MidpointRounding.AwayFromZero);
        }

        var overdueDays = (now - nextReviewAt.Value).TotalDays;
        var decayFactor = Math.Max(0.35m, (decimal)Math.Exp(-0.04 * overdueDays));
        return Math.Round(rawMasteryPercent * decayFactor, 2, MidpointRounding.AwayFromZero);
    }

    internal static async Task<IReadOnlyList<LearningCurriculumNotesTreeDto>> BuildLearningNotesTreeAsync(
        AppDbContext db,
        Guid userId,
        bool enforcePrivacy,
        IReadOnlyList<Note> activeNotes,
        Func<Note, bool> isNoteAgentReadable,
        Func<Note, bool, string?, NoteSummaryDto> toSummaryDto,
        CancellationToken ct)
    {
        var curriculums = await db.LearningCurriculums
            .AsNoTracking()
            .Include(c => c.Modules)
                .ThenInclude(m => m.Topics)
            .Where(c => c.UserId == userId)
            .ToListAsync(ct);

        if (curriculums.Count == 0)
        {
            return [];
        }

        var learningArtifacts = await db.Attachments
            .AsNoTracking()
            .Where(a => a.UserId == userId
                && a.DeletedAt == null
                && a.Kind == AttachmentKinds.Artifact
                && (a.LearningCurriculumId != null || a.LearningTopicId != null))
            .ToListAsync(ct);

        var curriculumNotesLookup = activeNotes
            .Where(n => n.LearningCurriculumId.HasValue && !n.LearningTopicId.HasValue)
            .Select(n => (Note: n, EffectiveAgent: isNoteAgentReadable(n)))
            .Where(x => !enforcePrivacy || x.EffectiveAgent)
            .GroupBy(x => x.Note.LearningCurriculumId!.Value)
            .ToDictionary(g => g.Key, g => g.ToList());

        var topicNoteLookup = activeNotes
            .Where(n => n.LearningTopicId.HasValue)
            .GroupBy(n => n.LearningTopicId!.Value)
            .ToDictionary(g => g.Key, g => g.OrderByDescending(n => n.UpdatedAt).ToList());

        var curriculumArtifactsLookup = learningArtifacts
            .Where(a => !a.LearningTopicId.HasValue && a.LearningCurriculumId.HasValue && (!enforcePrivacy || a.AllowAgentRead))
            .GroupBy(a => a.LearningCurriculumId!.Value)
            .ToDictionary(
                g => g.Key,
                g => (IReadOnlyList<AttachmentDto>)g.OrderBy(a => a.CreatedAt).Select(AttachmentEndpoints.ToDto).ToList());

        var topicArtifactsLookup = learningArtifacts
            .Where(a => a.LearningTopicId.HasValue && (!enforcePrivacy || a.AllowAgentRead))
            .GroupBy(a => a.LearningTopicId!.Value)
            .ToDictionary(g => g.Key, g => g.OrderBy(a => a.CreatedAt).ToList());

        return curriculums
            .OrderBy(c => StatusSortRank(c.Status))
            .ThenBy(c => c.Title, StringComparer.OrdinalIgnoreCase)
            .ThenBy(c => c.CreatedAt)
            .Select(c =>
            {
                var currLabel = BuildCurriculumLinkLabel(c);
                var freeformNotes = curriculumNotesLookup.TryGetValue(c.Id, out var cNotes)
                    ? cNotes
                        .OrderByDescending(x => x.Note.UpdatedAt)
                        .Select(x => toSummaryDto(x.Note, x.EffectiveAgent, currLabel))
                        .ToList()
                    : [];

                var cArtifacts = curriculumArtifactsLookup.GetValueOrDefault(c.Id, []);

                var moduleDtos = c.Modules
                    .OrderBy(m => m.SortOrder)
                    .ThenBy(m => m.CreatedAt)
                    .Select(m =>
                    {
                        var topicDtos = m.Topics
                            .OrderBy(t => t.SortOrder)
                            .ThenBy(t => t.CreatedAt)
                            .Select(t =>
                            {
                                var topicNotes = new List<NoteSummaryDto>();
                                var topicHiddenFromAgent = false;
                                if (topicNoteLookup.TryGetValue(t.Id, out var linkedNotes))
                                {
                                    var label = BuildTopicLinkLabel(c, m, t);
                                    foreach (var linkedNote in linkedNotes)
                                    {
                                        var eff = isNoteAgentReadable(linkedNote);
                                        if (!eff) topicHiddenFromAgent = true;
                                        if (!enforcePrivacy || eff)
                                        {
                                            topicNotes.Add(toSummaryDto(linkedNote, eff, label));
                                        }
                                    }
                                }

                                IReadOnlyList<AttachmentDto> tArtifacts =
                                    enforcePrivacy && topicHiddenFromAgent
                                        ? []
                                        : (topicArtifactsLookup.TryGetValue(t.Id, out var rawArts)
                                            ? rawArts.Select(AttachmentEndpoints.ToDto).ToList()
                                            : []);

                                return new LearningTopicNotesTreeDto(
                                    t.Id,
                                    t.Title,
                                    t.SortOrder,
                                    topicNotes,
                                    tArtifacts);
                            })
                            .ToList();

                        return new LearningModuleNotesTreeDto(
                            m.Id,
                            m.Title,
                            m.SortOrder,
                            topicDtos);
                    })
                    .ToList();

                return new LearningCurriculumNotesTreeDto(
                    c.Id,
                    c.Title,
                    c.Color,
                    c.Status,
                    freeformNotes,
                    cArtifacts,
                    moduleDtos);
            })
            .ToList();
    }

    // -------------------------------------------------------------------------
    // Private Helpers
    // -------------------------------------------------------------------------

    private async Task<LearningCurriculum?> LoadSingleCurriculumAsync(
        Guid userId,
        Guid curriculumId,
        bool asNoTracking,
        CancellationToken ct)
    {
        IQueryable<LearningCurriculum> query = db.LearningCurriculums;
        if (asNoTracking)
        {
            query = query.AsNoTracking();
        }

        return await query
            .Include(c => c.Modules)
                .ThenInclude(m => m.Topics)
            .FirstOrDefaultAsync(c => c.Id == curriculumId && c.UserId == userId, ct);
    }

    private async Task CleanupDeletedTopicReferencesAsync(
        Guid userId,
        Guid curriculumId,
        HashSet<Guid> deletedTopicIds,
        DateTimeOffset now,
        CancellationToken ct)
    {
        var remainingTopics = await db.LearningTopics
            .Where(t => t.UserId == userId && t.CurriculumId == curriculumId && !deletedTopicIds.Contains(t.Id))
            .ToListAsync(ct);

        foreach (var remaining in remainingTopics)
        {
            var prereqs = DeserializeJsonList<Guid>(remaining.PrerequisiteTopicIdsJson);
            var filtered = prereqs.Where(id => !deletedTopicIds.Contains(id)).ToList();
            if (filtered.Count != prereqs.Count)
            {
                remaining.PrerequisiteTopicIdsJson = JsonSerializer.Serialize(filtered, JsonOptions);
                remaining.UpdatedAt = now;
            }
        }

        var deletedIdList = deletedTopicIds.ToList();
        var masteryStates = await db.TopicMasteryStates
            .Where(m => m.UserId == userId && m.TargetKind == "learning_topic" && deletedIdList.Contains(m.TargetId))
            .ToListAsync(ct);
        if (masteryStates.Count > 0)
        {
            db.TopicMasteryStates.RemoveRange(masteryStates);
        }
    }

    private sealed record CurriculumStats(
        Dictionary<Guid, TopicMasteryState> MasteryByTopicId,
        Dictionary<Guid, int> CurriculumNoteCounts,
        Dictionary<Guid, int> CurriculumArtifactCounts,
        Dictionary<Guid, int> TopicNoteCounts,
        Dictionary<Guid, int> TopicArtifactCounts,
        Dictionary<Guid, int> TopicQuizCounts,
        Dictionary<Guid, int> TopicFlashcardCounts,
        Dictionary<Guid, int>? TopicExplainerCounts = null);

    private async Task<CurriculumStats> LoadCurriculumStatsAsync(
        Guid userId,
        HashSet<Guid> curriculumIds,
        HashSet<Guid> topicIds,
        bool enforceScopes,
        bool canReadNotes,
        CancellationToken ct)
    {
        var curriculumIdList = curriculumIds.ToList();
        var topicIdList = topicIds.ToList();

        Dictionary<Guid, TopicMasteryState> masteryByTopic = [];
        if (topicIdList.Count > 0)
        {
            var masteryRows = await db.TopicMasteryStates
                .AsNoTracking()
                .Where(m => m.UserId == userId && m.TargetKind == "learning_topic" && topicIdList.Contains(m.TargetId))
                .ToListAsync(ct);
            masteryByTopic = masteryRows.ToDictionary(m => m.TargetId);
        }

        var notes = await db.Notes
            .AsNoTracking()
            .Where(n => n.UserId == userId
                && n.DeletedAt == null
                && ((n.LearningCurriculumId != null && curriculumIdList.Contains(n.LearningCurriculumId.Value))
                    || (n.LearningTopicId != null && topicIdList.Contains(n.LearningTopicId.Value))))
            .Select(n => new { n.LearningCurriculumId, n.LearningTopicId, n.AllowAgentRead })
            .ToListAsync(ct);

        var hiddenTopicIds = notes
            .Where(n => n.LearningTopicId.HasValue && !n.AllowAgentRead)
            .Select(n => n.LearningTopicId!.Value)
            .ToHashSet();

        var visibleNotes = canReadNotes
            ? notes.Where(n => !enforceScopes || n.AllowAgentRead).ToList()
            : [];

        var currNoteCounts = new Dictionary<Guid, int>();
        var topicNoteCounts = new Dictionary<Guid, int>();
        TallyCounts(
            visibleNotes.Select(n => (n.LearningCurriculumId, n.LearningTopicId)),
            currNoteCounts,
            topicNoteCounts);

        var artifacts = await db.Attachments
            .AsNoTracking()
            .Where(a => a.UserId == userId
                && a.DeletedAt == null
                && a.Kind == AttachmentKinds.Artifact
                && ((a.LearningCurriculumId != null && curriculumIdList.Contains(a.LearningCurriculumId.Value))
                    || (a.LearningTopicId != null && topicIdList.Contains(a.LearningTopicId.Value))))
            .Select(a => new { a.LearningCurriculumId, a.LearningTopicId, a.AllowAgentRead })
            .ToListAsync(ct);

        var visibleArtifacts = artifacts
            .Where(a => !enforceScopes || (a.AllowAgentRead && (!a.LearningTopicId.HasValue || !hiddenTopicIds.Contains(a.LearningTopicId.Value))))
            .ToList();

        var currArtifactCounts = new Dictionary<Guid, int>();
        var topicArtifactCounts = new Dictionary<Guid, int>();
        TallyCounts(
            visibleArtifacts.Select(a => (a.LearningCurriculumId, a.LearningTopicId)),
            currArtifactCounts,
            topicArtifactCounts);

        Dictionary<Guid, int> topicQuizCounts = [];
        Dictionary<Guid, int> topicFlashcardCounts = [];
        Dictionary<Guid, int> topicExplainerCounts = [];
        if (topicIdList.Count > 0)
        {
            topicQuizCounts = await db.UniversityQuizzes
                .AsNoTracking()
                .Where(q => q.UserId == userId && q.LearningTopicId != null && topicIdList.Contains(q.LearningTopicId.Value))
                .GroupBy(q => q.LearningTopicId!.Value)
                .Select(g => new { TopicId = g.Key, Count = g.Count() })
                .ToDictionaryAsync(x => x.TopicId, x => x.Count, ct);

            topicFlashcardCounts = await db.UniversityFlashcardDecks
                .AsNoTracking()
                .Where(d => d.UserId == userId && d.LearningTopicId != null && topicIdList.Contains(d.LearningTopicId.Value))
                .GroupBy(d => d.LearningTopicId!.Value)
                .Select(g => new { TopicId = g.Key, Count = g.Count() })
                .ToDictionaryAsync(x => x.TopicId, x => x.Count, ct);

            topicExplainerCounts = await db.UniversityExplainers
                .AsNoTracking()
                .Where(e => e.UserId == userId && e.LearningTopicId != null && topicIdList.Contains(e.LearningTopicId.Value))
                .GroupBy(e => e.LearningTopicId!.Value)
                .Select(g => new { TopicId = g.Key, Count = g.Count() })
                .ToDictionaryAsync(x => x.TopicId, x => x.Count, ct);
        }

        return new CurriculumStats(
            masteryByTopic,
            currNoteCounts,
            currArtifactCounts,
            topicNoteCounts,
            topicArtifactCounts,
            topicQuizCounts,
            topicFlashcardCounts,
            topicExplainerCounts);
    }

    private async Task<LearningCurriculumDetailDto> BuildDetailDtoAsync(
        Guid userId,
        LearningCurriculum curriculum,
        bool enforceScopes,
        bool canReadNotes,
        CancellationToken ct)
    {
        var topicIds = curriculum.Modules.SelectMany(m => m.Topics).Select(t => t.Id).ToHashSet();
        var stats = await LoadCurriculumStatsAsync(userId, [curriculum.Id], topicIds, enforceScopes, canReadNotes, ct);
        var now = _timeProvider.GetUtcNow();

        var modules = curriculum.Modules
            .OrderBy(m => m.SortOrder)
            .ThenBy(m => m.CreatedAt)
            .Select(m =>
            {
                var topics = m.Topics
                    .OrderBy(t => t.SortOrder)
                    .ThenBy(t => t.CreatedAt)
                    .Select(t => ToTopicDto(t, stats, now))
                    .ToList();

                return new LearningModuleDto(
                    m.Id,
                    m.CurriculumId,
                    m.Title,
                    m.Description,
                    m.SortOrder,
                    topics,
                    m.CreatedAt,
                    m.UpdatedAt);
            })
            .ToList();

        var allTopics = modules.SelectMany(m => m.Topics).ToList();
        var avgMastery = ComputeAverageMasteryPercent(allTopics.Select(t => t.MasteryPercent));

        return new LearningCurriculumDetailDto(
            curriculum.Id,
            curriculum.Title,
            curriculum.Description,
            curriculum.Goal,
            curriculum.Color,
            curriculum.Status,
            modules.Count,
            allTopics.Count,
            allTopics.Count(t => string.Equals(t.Status, "mastered", StringComparison.OrdinalIgnoreCase)),
            avgMastery,
            stats.CurriculumNoteCounts.GetValueOrDefault(curriculum.Id),
            stats.CurriculumArtifactCounts.GetValueOrDefault(curriculum.Id),
            modules,
            curriculum.CreatedAt,
            curriculum.UpdatedAt);
    }

    private static LearningCurriculumSummaryDto ToSummaryDto(
        LearningCurriculum curriculum,
        CurriculumStats stats)
    {
        var topics = curriculum.Modules.SelectMany(m => m.Topics).ToList();
        var avgMastery = ComputeAverageMasteryPercent(
            topics.Select(t => stats.MasteryByTopicId.TryGetValue(t.Id, out var m) && (m.AttemptCount > 0 || m.LastAssessedAt.HasValue)
                ? (decimal?)m.MasteryPercent
                : null));

        return new LearningCurriculumSummaryDto(
            curriculum.Id,
            curriculum.Title,
            curriculum.Description,
            curriculum.Goal,
            curriculum.Color,
            curriculum.Status,
            curriculum.Modules.Count,
            topics.Count,
            topics.Count(t => string.Equals(t.Status, "mastered", StringComparison.OrdinalIgnoreCase)),
            avgMastery,
            stats.CurriculumNoteCounts.GetValueOrDefault(curriculum.Id),
            stats.CurriculumArtifactCounts.GetValueOrDefault(curriculum.Id),
            curriculum.CreatedAt,
            curriculum.UpdatedAt);
    }

    private static LearningTopicDto ToTopicDto(
        LearningTopic topic,
        CurriculumStats stats,
        DateTimeOffset now)
    {
        stats.MasteryByTopicId.TryGetValue(topic.Id, out var mastery);
        var hasMastery = mastery is not null && (mastery.AttemptCount > 0 || mastery.LastAssessedAt.HasValue);
        decimal? masteryPercent = hasMastery ? mastery!.MasteryPercent : null;
        decimal? effectiveMasteryPercent = hasMastery
            ? ComputeEffectiveMasteryPercent(mastery!.MasteryPercent, mastery.NextReviewAt, now)
            : null;

        return new LearningTopicDto(
            topic.Id,
            topic.CurriculumId,
            topic.ModuleId,
            topic.Title,
            topic.Description,
            topic.SortOrder,
            topic.Status,
            DeserializeJsonList<Guid>(topic.PrerequisiteTopicIdsJson),
            DeserializeJsonList<TopicExternalLinkDto>(topic.ExternalLinksJson),
            topic.TargetMasteryPercent,
            masteryPercent,
            effectiveMasteryPercent,
            mastery?.AttemptCount ?? 0,
            mastery?.LastAssessedAt,
            mastery?.NextReviewAt,
            mastery is not null ? DeserializeJsonList<string>(mastery.WeakConceptsJson) : [],
            stats.TopicNoteCounts.GetValueOrDefault(topic.Id),
            stats.TopicArtifactCounts.GetValueOrDefault(topic.Id),
            stats.TopicQuizCounts.GetValueOrDefault(topic.Id),
            stats.TopicFlashcardCounts.GetValueOrDefault(topic.Id),
            stats.TopicExplainerCounts?.GetValueOrDefault(topic.Id) ?? 0,
            topic.CreatedAt,
            topic.UpdatedAt);
    }

    private sealed record StagedTopicUpdate(
        LearningTopic Existing,
        string Title,
        string? Description,
        int SortOrder,
        string Status,
        int TargetMasteryPercent,
        List<TopicExternalLinkDto>? Links,
        Guid? NewModuleId,
        IReadOnlyList<Guid>? RequestedPrereqIds,
        IReadOnlyList<string>? RequestedPrereqTempKeys);

    private static string? BuildNestedModulesAndTopics(
        LearningCurriculum curriculum,
        IReadOnlyList<CreateCurriculumModuleInput> moduleInputs,
        DateTimeOffset now)
    {
        var tempKeyToTopicId = new Dictionary<string, Guid>(StringComparer.OrdinalIgnoreCase);
        var pendingTopics = new List<(LearningTopic Topic, IReadOnlyList<Guid>? PrereqIds, IReadOnlyList<string>? PrereqTempKeys)>();

        for (var modIdx = 0; modIdx < moduleInputs.Count; modIdx++)
        {
            var modInput = moduleInputs[modIdx];
            if (modInput is null)
            {
                return "Module entry cannot be null.";
            }

            var err = BuildModuleWithTopics(
                curriculum.UserId,
                curriculum.Id,
                modInput,
                modInput.SortOrder ?? modIdx,
                now,
                tempKeyToTopicId,
                pendingTopics,
                out var module);
            if (err is not null)
            {
                return err;
            }

            curriculum.Modules.Add(module!);
        }

        // Resolve prerequisites & validate DAG acyclicity
        var allCreatedTopics = pendingTopics.Select(p => p.Topic).ToList();
        var validTopicIds = allCreatedTopics.Select(t => t.Id).ToHashSet();
        var graph = new Dictionary<Guid, List<Guid>>(allCreatedTopics.Count);

        foreach (var (topic, prereqIds, prereqTempKeys) in pendingTopics)
        {
            var prereqErr = ResolveTopicPrerequisites(
                topic.Id,
                prereqIds,
                prereqTempKeys,
                tempKeyToTopicId,
                validTopicIds,
                out var resolvedPrereqs);
            if (prereqErr is not null)
            {
                return prereqErr;
            }

            topic.PrerequisiteTopicIdsJson = JsonSerializer.Serialize(resolvedPrereqs, JsonOptions);
            graph[topic.Id] = resolvedPrereqs;
        }

        return DetectCycleError(graph);
    }

    private static string? BuildModuleWithTopics(
        Guid userId,
        Guid curriculumId,
        CreateCurriculumModuleInput modInput,
        int sortOrder,
        DateTimeOffset now,
        Dictionary<string, Guid> tempKeyToTopicId,
        List<(LearningTopic Topic, IReadOnlyList<Guid>? PrereqIds, IReadOnlyList<string>? PrereqTempKeys)> pendingTopics,
        out LearningModule? module)
    {
        module = null;
        var modTitle = (modInput.Title ?? string.Empty).Trim();
        if (modTitle.Length == 0 || modTitle.Length > MaxTitleLength)
        {
            return $"Module title must be 1–{MaxTitleLength} characters.";
        }

        var createdModule = new LearningModule
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            CurriculumId = curriculumId,
            Title = modTitle,
            Description = TrimOrNull(modInput.Description),
            SortOrder = sortOrder,
            CreatedAt = now,
            UpdatedAt = now,
        };

        if (modInput.Topics is not null)
        {
            for (var topIdx = 0; topIdx < modInput.Topics.Count; topIdx++)
            {
                var topInput = modInput.Topics[topIdx];
                if (topInput is null)
                {
                    return "Topic entry cannot be null.";
                }

                var topicErr = BuildTopicEntity(
                    userId,
                    curriculumId,
                    createdModule.Id,
                    topInput.Title,
                    topInput.Description,
                    topInput.SortOrder ?? topIdx,
                    topInput.Status,
                    topInput.TargetMasteryPercent,
                    topInput.ExternalLinks,
                    topInput.TempKey,
                    now,
                    tempKeyToTopicId,
                    out var topic);
                if (topicErr is not null)
                {
                    return topicErr;
                }

                createdModule.Topics.Add(topic!);
                pendingTopics.Add((topic!, topInput.PrerequisiteTopicIds, topInput.PrerequisiteTempKeys));
            }
        }

        module = createdModule;
        return null;
    }

    private static string? BuildTopicEntity(
        Guid userId,
        Guid curriculumId,
        Guid moduleId,
        string? title,
        string? description,
        int sortOrder,
        string? status,
        int? targetMasteryPercent,
        IReadOnlyList<TopicExternalLinkDto>? externalLinks,
        string? tempKey,
        DateTimeOffset now,
        Dictionary<string, Guid> tempKeyToTopicId,
        out LearningTopic? topic)
    {
        topic = null;
        var resolvedTargetMastery = targetMasteryPercent ?? LearningConstants.DefaultTargetMasteryPercent;
        var topicErr = ValidateTopicInput(
            title,
            status,
            resolvedTargetMastery,
            externalLinks,
            out var normalizedTitle,
            out var normalizedStatus,
            out var normalizedLinks);
        if (topicErr is not null)
        {
            return topicErr;
        }

        var topicId = Guid.NewGuid();
        if (!string.IsNullOrWhiteSpace(tempKey))
        {
            var trimmedKey = tempKey.Trim();
            if (!tempKeyToTopicId.TryAdd(trimmedKey, topicId))
            {
                return $"Duplicate topic tempKey '{trimmedKey}'.";
            }
        }

        topic = new LearningTopic
        {
            Id = topicId,
            UserId = userId,
            CurriculumId = curriculumId,
            ModuleId = moduleId,
            Title = normalizedTitle,
            Description = TrimOrNull(description),
            SortOrder = sortOrder,
            Status = normalizedStatus,
            ExternalLinksJson = JsonSerializer.Serialize(normalizedLinks, JsonOptions),
            TargetMasteryPercent = resolvedTargetMastery,
            CreatedAt = now,
            UpdatedAt = now,
        };
        return null;
    }

    private static string? ResolveTopicPrerequisites(
        Guid targetTopicId,
        IReadOnlyList<Guid>? prerequisiteTopicIds,
        IReadOnlyList<string>? prerequisiteTempKeys,
        Dictionary<string, Guid> tempKeyToTopicId,
        HashSet<Guid> validTopicIds,
        out List<Guid> resolved)
    {
        resolved = [];
        var combined = new List<Guid>();
        if (prerequisiteTopicIds is not null)
        {
            combined.AddRange(prerequisiteTopicIds);
        }

        if (prerequisiteTempKeys is not null)
        {
            foreach (var key in prerequisiteTempKeys)
            {
                if (string.IsNullOrWhiteSpace(key) || !tempKeyToTopicId.TryGetValue(key.Trim(), out var resolvedId))
                {
                    return $"Unknown prerequisite tempKey '{key}'.";
                }

                combined.Add(resolvedId);
            }
        }

        var distinct = combined.Distinct().ToList();
        foreach (var prereqId in distinct)
        {
            if (prereqId == targetTopicId)
            {
                return "Circular prerequisite detected: a topic cannot list itself as a prerequisite (cycle).";
            }

            if (!validTopicIds.Contains(prereqId))
            {
                return "All prerequisite topic IDs must belong to existing topics in the same curriculum.";
            }
        }

        resolved = distinct;
        return null;
    }

    private static string? ValidateCurriculumInput(
        string? title,
        string? color,
        string? status,
        out string normalizedTitle,
        out string normalizedColor,
        out string normalizedStatus)
    {
        normalizedTitle = (title ?? string.Empty).Trim();
        normalizedColor = LearningConstants.DefaultColor;
        normalizedStatus = "active";

        if (normalizedTitle.Length == 0 || normalizedTitle.Length > MaxTitleLength)
        {
            return $"Curriculum title must be 1–{MaxTitleLength} characters.";
        }

        if (!string.IsNullOrWhiteSpace(color))
        {
            var trimmedColor = color.Trim();
            if (!HexColorRegex().IsMatch(trimmedColor))
            {
                return "Color must be a 6-digit hex color like #2f7d6d.";
            }

            normalizedColor = trimmedColor.ToLowerInvariant();
        }

        if (!string.IsNullOrWhiteSpace(status))
        {
            var trimmedStatus = status.Trim().ToLowerInvariant();
            if (!LearningConstants.ValidCurriculumStatuses.Contains(trimmedStatus))
            {
                return "Status must be active, completed, or archived.";
            }

            normalizedStatus = trimmedStatus;
        }

        return null;
    }

    private static string? ValidateTopicInput(
        string? title,
        string? status,
        int targetMasteryPercent,
        IReadOnlyList<TopicExternalLinkDto>? externalLinks,
        out string normalizedTitle,
        out string normalizedStatus,
        out List<TopicExternalLinkDto> normalizedLinks)
    {
        normalizedTitle = (title ?? string.Empty).Trim();
        normalizedStatus = "not_started";
        normalizedLinks = [];

        if (normalizedTitle.Length == 0 || normalizedTitle.Length > MaxTitleLength)
        {
            return $"Topic title must be 1–{MaxTitleLength} characters.";
        }

        if (!string.IsNullOrWhiteSpace(status))
        {
            var trimmedStatus = status.Trim().ToLowerInvariant();
            if (!LearningConstants.ValidTopicStatuses.Contains(trimmedStatus))
            {
                return "Topic status must be not_started, learning, or mastered.";
            }

            normalizedStatus = trimmedStatus;
        }

        if (targetMasteryPercent < 0 || targetMasteryPercent > 100)
        {
            return "Target mastery percent must be between 0 and 100.";
        }

        if (externalLinks is not null)
        {
            if (externalLinks.Count > MaxExternalLinks)
            {
                return $"At most {MaxExternalLinks} external links are allowed per topic.";
            }

            foreach (var link in externalLinks)
            {
                var linkTitle = (link.Title ?? string.Empty).Trim();
                var linkUrl = (link.Url ?? string.Empty).Trim();
                if (linkTitle.Length == 0 || linkTitle.Length > MaxTitleLength)
                {
                    return $"External link title must be 1–{MaxTitleLength} characters.";
                }

                if (linkUrl.Length == 0
                    || linkUrl.Length > MaxUrlLength
                    || !Uri.TryCreate(linkUrl, UriKind.Absolute, out var uri)
                    || (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
                {
                    return "External link URL must be a valid http:// or https:// URL.";
                }

                normalizedLinks.Add(new TopicExternalLinkDto(linkTitle, linkUrl));
            }
        }

        return null;
    }

    private static string? ValidatePrerequisiteDag(
        Guid targetTopicId,
        IReadOnlyList<Guid>? requestedPrerequisites,
        List<LearningTopic> curriculumTopics,
        out List<Guid> normalizedPrerequisites)
    {
        normalizedPrerequisites = [];
        if (requestedPrerequisites is null || requestedPrerequisites.Count == 0)
        {
            return null;
        }

        var distinct = requestedPrerequisites.Distinct().ToList();
        var validTopicIds = curriculumTopics.Select(t => t.Id).ToHashSet();
        validTopicIds.Add(targetTopicId);

        foreach (var prereqId in distinct)
        {
            if (prereqId == targetTopicId)
            {
                return "Circular prerequisite detected: a topic cannot list itself as a prerequisite (cycle).";
            }

            if (!validTopicIds.Contains(prereqId))
            {
                return "All prerequisite topic IDs must belong to existing topics in the same curriculum.";
            }
        }

        var graph = new Dictionary<Guid, List<Guid>>(curriculumTopics.Count + 1);
        foreach (var t in curriculumTopics)
        {
            graph[t.Id] = t.Id == targetTopicId ? distinct : DeserializeJsonList<Guid>(t.PrerequisiteTopicIdsJson);
        }

        graph[targetTopicId] = distinct;

        var cycleErr = DetectCycleError(graph);
        if (cycleErr is not null)
        {
            return cycleErr;
        }

        normalizedPrerequisites = distinct;
        return null;
    }

    private static string? DetectCycleError(Dictionary<Guid, List<Guid>> graph)
    {
        // 0 = unvisited, 1 = visiting (on active DFS path), 2 = visited
        var state = new Dictionary<Guid, int>(graph.Count);
        foreach (var nodeId in graph.Keys)
        {
            if (state.GetValueOrDefault(nodeId) == 0 && HasCycleDfs(nodeId, graph, state))
            {
                return "Circular prerequisite detected: prerequisite topics cannot form a cycle.";
            }
        }

        return null;
    }

    private static bool HasCycleDfs(
        Guid nodeId,
        Dictionary<Guid, List<Guid>> graph,
        Dictionary<Guid, int> state)
    {
        state[nodeId] = 1;
        if (graph.TryGetValue(nodeId, out var neighbors))
        {
            foreach (var next in neighbors)
            {
                var nextState = state.GetValueOrDefault(next);
                if (nextState == 1)
                {
                    return true;
                }

                if (nextState == 0 && HasCycleDfs(next, graph, state))
                {
                    return true;
                }
            }
        }

        state[nodeId] = 2;
        return false;
    }

    private static List<T> DeserializeJsonList<T>(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
        {
            return [];
        }

        try
        {
            return JsonSerializer.Deserialize<List<T>>(json, JsonOptions) ?? [];
        }
        catch (JsonException)
        {
            return [];
        }
    }

    private static void TallyCounts(
        IEnumerable<(Guid? CurriculumId, Guid? TopicId)> rows,
        Dictionary<Guid, int> currCounts,
        Dictionary<Guid, int> topicCounts)
    {
        foreach (var (curriculumId, topicId) in rows)
        {
            if (curriculumId.HasValue)
            {
                currCounts[curriculumId.Value] = currCounts.GetValueOrDefault(curriculumId.Value) + 1;
            }

            if (topicId.HasValue)
            {
                topicCounts[topicId.Value] = topicCounts.GetValueOrDefault(topicId.Value) + 1;
            }
        }
    }

    private static decimal? ComputeAverageMasteryPercent(IEnumerable<decimal?> values)
    {
        var assessed = values
            .Where(v => v.HasValue)
            .Select(v => v!.Value)
            .ToList();
        return assessed.Count > 0
            ? Math.Round(assessed.Average(), 2, MidpointRounding.AwayFromZero)
            : null;
    }

    private static int StatusSortRank(string status) => status.ToLowerInvariant() switch
    {
        "active" => 0,
        "completed" => 1,
        _ => 2,
    };

    private static string? TrimOrNull(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return null;
        }

        return value.Trim();
    }

    private static (bool EnforceScopes, bool CanReadNotes) GetCallerPrivacy(ClaimsPrincipal principal)
    {
        var enforceScopes = IsPatPrincipal(principal);
        var canReadNotes = !enforceScopes || HasScope(principal, "notes:read");
        return (enforceScopes, canReadNotes);
    }

    private static bool ShouldEnforceAgentRules(ClaimsPrincipal principal, bool enforceAgentPrivacy) =>
        enforceAgentPrivacy || IsPatPrincipal(principal);

    private static bool IsPatPrincipal(ClaimsPrincipal principal) =>
        string.Equals(
            principal.FindFirstValue(AuthConstants.AuthTypeClaim),
            AuthConstants.PatAuthType,
            StringComparison.Ordinal);

    private static bool HasScope(ClaimsPrincipal principal, string scope) =>
        principal.FindAll(AuthConstants.ScopeClaim)
            .Any(c => string.Equals(c.Value, scope, StringComparison.Ordinal));
}

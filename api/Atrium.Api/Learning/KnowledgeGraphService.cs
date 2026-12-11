using System.Security.Claims;
using System.Text;
using System.Text.Json;
using Atrium.Api.Auth;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Atrium.Api.Knowledge;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Learning;

public sealed class KnowledgeGraphService(
    AppDbContext db,
    KnowledgeGraphExtractionSignal? signal = null,
    TimeProvider? timeProvider = null)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private readonly TimeProvider _timeProvider = timeProvider ?? TimeProvider.System;

    // ---------------------------------------------------------------------
    // Static helpers (pure, reused by the extractor in Task 3)
    // ---------------------------------------------------------------------

    public static string NormalizeSlug(string input)
    {
        if (string.IsNullOrWhiteSpace(input))
        {
            return string.Empty;
        }

        var sb = new StringBuilder();
        var lastWasDash = true;
        foreach (var c in input.Trim().ToLowerInvariant())
        {
            if (char.IsLetterOrDigit(c))
            {
                sb.Append(c);
                lastWasDash = false;
            }
            else if (!lastWasDash)
            {
                sb.Append('-');
                lastWasDash = true;
            }
        }

        var slug = sb.ToString().Trim('-');
        return slug.Length <= 160 ? slug : slug[..160].TrimEnd('-');
    }

    public static decimal ComputeEffectiveConceptMastery(KnowledgeConcept c, DateTimeOffset now)
    {
        if (c.MasteryOverride.HasValue)
        {
            return Math.Clamp(c.MasteryOverride.Value, 0m, 100m);
        }

        return LearningService.ComputeEffectiveMasteryPercent(c.MasteryScore, c.NextReviewAt, now);
    }

    public static bool ComputeEffectiveNoteGraphSync(
        Note note,
        IReadOnlyDictionary<Guid, NoteFolder> folderMap,
        bool globalAutoExtract,
        bool effectiveAllowAgentRead)
    {
        if (!effectiveAllowAgentRead)
        {
            return false;
        }

        if (note.SyncToKnowledgeGraph.HasValue)
        {
            return note.SyncToKnowledgeGraph.Value;
        }

        if (note.FolderId.HasValue)
        {
            var visited = new HashSet<Guid>();
            Guid? cursor = note.FolderId;
            while (cursor.HasValue && visited.Add(cursor.Value))
            {
                if (!folderMap.TryGetValue(cursor.Value, out var folder))
                {
                    break;
                }

                if (folder.SyncToKnowledgeGraph.HasValue)
                {
                    return folder.SyncToKnowledgeGraph.Value;
                }

                cursor = folder.ParentFolderId;
            }
        }

        return globalAutoExtract;
    }

    public static bool IsConceptDueForReview(KnowledgeConcept c, DateTimeOffset now) =>
        c.NextReviewAt.HasValue && now > c.NextReviewAt.Value;

    // ---------------------------------------------------------------------
    // Reads
    // ---------------------------------------------------------------------

    public async Task<KnowledgeResult<KnowledgeGraphSnapshotDto>> GetSnapshotAsync(
        ClaimsPrincipal principal,
        bool enforceAgentPrivacy,
        string? domain,
        string? query,
        string? masteryBand,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<KnowledgeGraphSnapshotDto>();

        var enforceScopes = ShouldEnforceAgentRules(principal, enforceAgentPrivacy);
        if (enforceScopes && !HasScope(principal, "learning:read"))
        {
            return KnowledgeResult.Forbidden<KnowledgeGraphSnapshotDto>("Missing required scope: learning:read");
        }

        var concepts = await db.KnowledgeConcepts
            .AsNoTracking()
            .Where(c => c.UserId == userId.Value)
            .ToListAsync(ct);

        var edges = await db.KnowledgeEdges
            .AsNoTracking()
            .Where(e => e.UserId == userId.Value && !e.IsSuppressed)
            .ToListAsync(ct);

        var links = await db.KnowledgeSourceLinks
            .AsNoTracking()
            .Where(l => l.UserId == userId.Value)
            .ToListAsync(ct);

        var settings = await BuildSettingsAsync(userId.Value, enforceScopes, links, ct);

        var now = _timeProvider.GetUtcNow();
        var nameById = concepts.ToDictionary(c => c.Id, c => c.CanonicalName);
        var degreeByConcept = ComputeDegree(edges);

        var filteredConcepts = concepts
            .Select(c => (Concept: c, Effective: ComputeEffectiveConceptMastery(c, now)))
            .Where(x =>
            {
                if (!string.IsNullOrWhiteSpace(domain)
                    && !string.Equals(x.Concept.Domain, domain.Trim(), StringComparison.OrdinalIgnoreCase))
                {
                    return false;
                }

                if (!string.IsNullOrWhiteSpace(query) && !MatchesQuery(x.Concept, query))
                {
                    return false;
                }

                if (!string.IsNullOrWhiteSpace(masteryBand)
                    && !string.Equals(masteryBand.Trim(), "all", StringComparison.OrdinalIgnoreCase)
                    && !string.Equals(
                        GetMasteryBand(x.Concept, x.Effective, now),
                        masteryBand.Trim(),
                        StringComparison.OrdinalIgnoreCase))
                {
                    return false;
                }

                return true;
            })
            .ToList();

        var visibleConceptIds = filteredConcepts.Select(x => x.Concept.Id).ToHashSet();
        var filteredEdges = edges
            .Where(e => visibleConceptIds.Contains(e.SourceConceptId) && visibleConceptIds.Contains(e.TargetConceptId))
            .ToList();

        var nodes = filteredConcepts
            .Select(x => ToSummaryDto(
                x.Concept,
                x.Effective,
                now,
                degreeByConcept.GetValueOrDefault(x.Concept.Id)))
            .ToList();

        var edgeDtos = filteredEdges
            .Select(e => ToEdgeDto(e, nameById.GetValueOrDefault(e.SourceConceptId, string.Empty), nameById.GetValueOrDefault(e.TargetConceptId, string.Empty)))
            .ToList();

        var domains = concepts
            .Select(c => c.Domain)
            .Where(d => !string.IsNullOrWhiteSpace(d))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .OrderBy(d => d, StringComparer.OrdinalIgnoreCase)
            .ToList();

        return KnowledgeResult.Ok(new KnowledgeGraphSnapshotDto(nodes, edgeDtos, domains, settings));
    }

    public async Task<KnowledgeResult<KnowledgeConceptDetailDto>> GetConceptDetailAsync(
        ClaimsPrincipal principal,
        bool enforceAgentPrivacy,
        Guid conceptId,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<KnowledgeConceptDetailDto>();

        var enforceScopes = ShouldEnforceAgentRules(principal, enforceAgentPrivacy);
        if (enforceScopes && !HasScope(principal, "learning:read"))
        {
            return KnowledgeResult.Forbidden<KnowledgeConceptDetailDto>("Missing required scope: learning:read");
        }

        var concept = await db.KnowledgeConcepts
            .AsNoTracking()
            .FirstOrDefaultAsync(c => c.Id == conceptId && c.UserId == userId.Value, ct);
        if (concept is null)
        {
            return KnowledgeResult.NotFound<KnowledgeConceptDetailDto>("Knowledge concept not found.");
        }

        var edges = await db.KnowledgeEdges
            .AsNoTracking()
            .Where(e => e.UserId == userId.Value && !e.IsSuppressed
                && (e.SourceConceptId == conceptId || e.TargetConceptId == conceptId))
            .ToListAsync(ct);

        var links = await db.KnowledgeSourceLinks
            .AsNoTracking()
            .Where(l => l.UserId == userId.Value && l.ConceptId == conceptId)
            .ToListAsync(ct);

        if (enforceScopes)
        {
            links = await FilterPrivateNoteLinksAsync(userId.Value, links, ct);
        }

        var conceptIds = edges.Select(e => e.SourceConceptId).Concat(edges.Select(e => e.TargetConceptId)).Distinct().ToHashSet();
        var names = await db.KnowledgeConcepts
            .AsNoTracking()
            .Where(c => c.UserId == userId.Value && conceptIds.Contains(c.Id))
            .ToDictionaryAsync(c => c.Id, c => c.CanonicalName, ct);

        var now = _timeProvider.GetUtcNow();
        var effective = ComputeEffectiveConceptMastery(concept, now);
        var degree = ComputeDegree(edges).GetValueOrDefault(conceptId);

        var incoming = edges.Where(e => e.TargetConceptId == conceptId)
            .Select(e => ToEdgeDto(e, names.GetValueOrDefault(e.SourceConceptId, string.Empty), concept.CanonicalName))
            .ToList();
        var outgoing = edges.Where(e => e.SourceConceptId == conceptId)
            .Select(e => ToEdgeDto(e, concept.CanonicalName, names.GetValueOrDefault(e.TargetConceptId, string.Empty)))
            .ToList();

        var detail = new KnowledgeConceptDetailDto(
            ToSummaryDto(concept, effective, now, degree),
            incoming,
            outgoing,
            links.Select(ToSourceLinkDto).ToList());

        return KnowledgeResult.Ok(detail);
    }

    public async Task<KnowledgeResult<KnowledgeGraphQueryResultDto>> QueryGraphAsync(
        ClaimsPrincipal principal,
        bool enforceAgentPrivacy,
        string topic,
        string mode,
        string? currentDomain,
        int maxResults,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<KnowledgeGraphQueryResultDto>();

        var enforceScopes = ShouldEnforceAgentRules(principal, enforceAgentPrivacy);
        if (enforceScopes && !HasScope(principal, "learning:read"))
        {
            return KnowledgeResult.Forbidden<KnowledgeGraphQueryResultDto>("Missing required scope: learning:read");
        }

        var normalizedTopic = (topic ?? string.Empty).Trim();
        if (normalizedTopic.Length == 0)
        {
            return KnowledgeResult.BadRequest<KnowledgeGraphQueryResultDto>("Topic is required.");
        }

        var normalizedMode = (mode ?? "mastery").Trim().ToLowerInvariant();
        if (normalizedMode is not ("mastery" or "prerequisites" or "analogies"))
        {
            return KnowledgeResult.BadRequest<KnowledgeGraphQueryResultDto>("Mode must be mastery, prerequisites, or analogies.");
        }

        var concepts = await db.KnowledgeConcepts
            .AsNoTracking()
            .Where(c => c.UserId == userId.Value)
            .ToListAsync(ct);

        var edges = await db.KnowledgeEdges
            .AsNoTracking()
            .Where(e => e.UserId == userId.Value && !e.IsSuppressed)
            .ToListAsync(ct);

        var now = _timeProvider.GetUtcNow();
        var effectiveById = concepts.ToDictionary(c => c.Id, c => ComputeEffectiveConceptMastery(c, now));

        var seedConcepts = concepts.Where(c => MatchesQuery(c, normalizedTopic)).ToList();

        List<KnowledgeGraphQueryHitDto> hits;
        switch (normalizedMode)
        {
            case "prerequisites":
                hits = QueryPrerequisites(concepts, edges, effectiveById, seedConcepts, now);
                break;
            case "analogies":
                hits = QueryAnalogies(concepts, edges, effectiveById, seedConcepts, normalizedTopic, currentDomain, now, maxResults);
                break;
            default:
                hits = QueryMastery(concepts, effectiveById, normalizedTopic, now, maxResults);
                break;
        }

        return KnowledgeResult.Ok(new KnowledgeGraphQueryResultDto(normalizedMode, normalizedTopic, currentDomain, hits));
    }

    // ---------------------------------------------------------------------
    // Manual curation
    // ---------------------------------------------------------------------

    public async Task<KnowledgeResult<KnowledgeConceptDetailDto>> CreateConceptAsync(
        ClaimsPrincipal principal,
        CreateKnowledgeConceptRequest request,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);
        ArgumentNullException.ThrowIfNull(request);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<KnowledgeConceptDetailDto>();

        var name = (request.CanonicalName ?? string.Empty).Trim();
        if (name.Length == 0 || name.Length > 160)
        {
            return KnowledgeResult.BadRequest<KnowledgeConceptDetailDto>("Concept name must be 1–160 characters.");
        }

        var slug = NormalizeSlug(name);
        if (slug.Length == 0)
        {
            return KnowledgeResult.BadRequest<KnowledgeConceptDetailDto>("Concept name must contain at least one letter or digit.");
        }

        var duplicate = await db.KnowledgeConcepts
            .AsNoTracking()
            .AnyAsync(c => c.UserId == userId.Value && c.Slug == slug, ct);
        if (duplicate)
        {
            return KnowledgeResult.BadRequest<KnowledgeConceptDetailDto>("A concept with this name already exists.");
        }

        // Clear any tombstone for this slug so a manual re-create never collides on
        // the (userId, slug) unique index later.
        var existingTombstones = await db.KnowledgeConceptTombstones
            .Where(t => t.UserId == userId.Value && t.Slug == slug)
            .ToListAsync(ct);
        if (existingTombstones.Count > 0)
        {
            db.KnowledgeConceptTombstones.RemoveRange(existingTombstones);
        }

        var domain = string.IsNullOrWhiteSpace(request.Domain) ? "General" : request.Domain.Trim();
        if (domain.Length > 120)
        {
            domain = domain[..120];
        }

        var now = _timeProvider.GetUtcNow();
        var concept = new KnowledgeConcept
        {
            Id = Guid.NewGuid(),
            UserId = userId.Value,
            CanonicalName = name,
            Slug = slug,
            Domain = domain,
            Summary = request.Summary ?? string.Empty,
            IsManual = true,
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.KnowledgeConcepts.Add(concept);
        await db.SaveChangesAsync(ct);

        return new KnowledgeResult<KnowledgeConceptDetailDto>(
            new KnowledgeConceptDetailDto(
                ToSummaryDto(concept, ComputeEffectiveConceptMastery(concept, now), now, 0),
                [],
                [],
                []),
            null,
            StatusCodes.Status201Created);
    }

    public async Task<KnowledgeResult<KnowledgeConceptDetailDto>> UpdateConceptAsync(
        ClaimsPrincipal principal,
        Guid conceptId,
        UpdateKnowledgeConceptRequest request,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);
        ArgumentNullException.ThrowIfNull(request);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<KnowledgeConceptDetailDto>();

        var concept = await db.KnowledgeConcepts
            .FirstOrDefaultAsync(c => c.Id == conceptId && c.UserId == userId.Value, ct);
        if (concept is null)
        {
            return KnowledgeResult.NotFound<KnowledgeConceptDetailDto>("Knowledge concept not found.");
        }

        var now = _timeProvider.GetUtcNow();

        if (request.CanonicalName is not null)
        {
            var name = request.CanonicalName.Trim();
            if (name.Length == 0 || name.Length > 160)
            {
                return KnowledgeResult.BadRequest<KnowledgeConceptDetailDto>("Concept name must be 1–160 characters.");
            }

            var newSlug = NormalizeSlug(name);
            if (newSlug.Length == 0)
            {
                return KnowledgeResult.BadRequest<KnowledgeConceptDetailDto>("Concept name must contain at least one letter or digit.");
            }

            if (!string.Equals(newSlug, concept.Slug, StringComparison.Ordinal))
            {
                var duplicate = await db.KnowledgeConcepts
                    .AsNoTracking()
                    .AnyAsync(c => c.UserId == userId.Value && c.Slug == newSlug && c.Id != conceptId, ct);
                if (duplicate)
                {
                    return KnowledgeResult.BadRequest<KnowledgeConceptDetailDto>("A concept with this name already exists.");
                }

                var aliases = DeserializeJsonList<string>(concept.AliasesJson);
                if (!aliases.Contains(concept.Slug, StringComparer.OrdinalIgnoreCase))
                {
                    aliases.Add(concept.Slug);
                }

                if (!aliases.Contains(concept.CanonicalName, StringComparer.OrdinalIgnoreCase))
                {
                    aliases.Add(concept.CanonicalName);
                }

                concept.AliasesJson = JsonSerializer.Serialize(aliases, JsonOptions);
                concept.Slug = newSlug;
            }

            concept.CanonicalName = name;
            concept.IsManuallyEdited = true;
        }

        if (request.Domain is not null)
        {
            var domain = request.Domain.Trim();
            concept.Domain = domain.Length > 120 ? domain[..120] : domain;
            concept.IsManuallyEdited = true;
        }

        if (request.Summary is not null)
        {
            concept.Summary = request.Summary;
            concept.IsManuallyEdited = true;
        }

        if (request.ClearMasteryOverride)
        {
            concept.MasteryOverride = null;
        }
        else if (request.MasteryOverride.HasValue)
        {
            concept.MasteryOverride = Math.Clamp(request.MasteryOverride.Value, 0m, 100m);
        }

        concept.UpdatedAt = now;
        await db.SaveChangesAsync(ct);

        var detail = await BuildDetailDtoAsync(userId.Value, concept, ct);
        return KnowledgeResult.Ok(detail);
    }

    public async Task<KnowledgeResult<KnowledgeConceptDetailDto>> MergeConceptsAsync(
        ClaimsPrincipal principal,
        Guid sourceId,
        Guid targetId,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<KnowledgeConceptDetailDto>();

        if (sourceId == targetId)
        {
            return KnowledgeResult.BadRequest<KnowledgeConceptDetailDto>("Cannot merge a concept into itself.");
        }

        var source = await db.KnowledgeConcepts.FirstOrDefaultAsync(c => c.Id == sourceId && c.UserId == userId.Value, ct);
        var target = await db.KnowledgeConcepts.FirstOrDefaultAsync(c => c.Id == targetId && c.UserId == userId.Value, ct);
        if (source is null || target is null)
        {
            return KnowledgeResult.NotFound<KnowledgeConceptDetailDto>("Knowledge concept not found.");
        }

        var now = _timeProvider.GetUtcNow();

        await using var tx = await db.Database.BeginTransactionAsync(ct);

        // Merge aliases.
        var aliases = DeserializeJsonList<string>(target.AliasesJson);
        foreach (var alias in DeserializeJsonList<string>(source.AliasesJson).Append(source.Slug).Append(source.CanonicalName))
        {
            if (!aliases.Contains(alias, StringComparer.OrdinalIgnoreCase))
            {
                aliases.Add(alias);
            }
        }

        target.AliasesJson = JsonSerializer.Serialize(aliases, JsonOptions);

        // Blend exposure & mastery, promote manual flags.
        target.ExposureCount += source.ExposureCount;
        target.MasteryScore = Math.Max(target.MasteryScore, source.MasteryScore);
        target.IsManual = target.IsManual || source.IsManual;
        target.IsManuallyEdited = target.IsManuallyEdited || source.IsManuallyEdited;
        target.UpdatedAt = now;

        // Repoint edges (delete self-loops & duplicates) and source links.
        var edges = await db.KnowledgeEdges
            .Where(e => e.UserId == userId.Value
                && (e.SourceConceptId == sourceId || e.TargetConceptId == sourceId))
            .ToListAsync(ct);

        var links = await db.KnowledgeSourceLinks
            .Where(l => l.UserId == userId.Value && l.ConceptId == sourceId)
            .ToListAsync(ct);

        db.KnowledgeEdges.RemoveRange(edges);
        db.KnowledgeSourceLinks.RemoveRange(links);
        db.KnowledgeConcepts.Remove(source);
        await db.SaveChangesAsync(ct);

        // Re-add surviving, repointed edges (deduped against target's existing edges).
        var existingTargetEdges = await db.KnowledgeEdges
            .Where(e => e.UserId == userId.Value
                && (e.SourceConceptId == targetId || e.TargetConceptId == targetId))
            .ToListAsync(ct);

        var existingKeys = existingTargetEdges
            .Select(e => (e.SourceConceptId, e.TargetConceptId, e.RelationType))
            .ToHashSet();

        foreach (var edge in edges)
        {
            var src = edge.SourceConceptId == sourceId ? targetId : edge.SourceConceptId;
            var tgt = edge.TargetConceptId == sourceId ? targetId : edge.TargetConceptId;
            if (src == tgt)
            {
                continue;
            }

            var key = (src, tgt, edge.RelationType);
            if (!existingKeys.Add(key))
            {
                continue;
            }

            db.KnowledgeEdges.Add(new KnowledgeEdge
            {
                Id = Guid.NewGuid(),
                UserId = userId.Value,
                SourceConceptId = src,
                TargetConceptId = tgt,
                RelationType = edge.RelationType,
                Rationale = edge.Rationale,
                Weight = edge.Weight,
                IsManual = edge.IsManual,
                IsSuppressed = edge.IsSuppressed,
                CreatedAt = now,
                UpdatedAt = now,
            });
        }

        var existingTargetLinks = await db.KnowledgeSourceLinks
            .Where(l => l.UserId == userId.Value && l.ConceptId == targetId)
            .ToListAsync(ct);
        var existingLinkKeys = existingTargetLinks.Select(l => (l.SourceKind, l.SourceId)).ToHashSet();

        foreach (var link in links)
        {
            var key = (link.SourceKind, link.SourceId);
            if (!existingLinkKeys.Add(key))
            {
                continue;
            }

            db.KnowledgeSourceLinks.Add(new KnowledgeSourceLink
            {
                Id = Guid.NewGuid(),
                UserId = userId.Value,
                ConceptId = targetId,
                SourceKind = link.SourceKind,
                SourceId = link.SourceId,
                SourceLabel = link.SourceLabel,
                CreatedAt = now,
            });
        }

        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        var detail = await BuildDetailDtoAsync(userId.Value, target, ct);
        return KnowledgeResult.Ok(detail);
    }

    public async Task<KnowledgeResult<bool>> DeleteConceptAsync(
        ClaimsPrincipal principal,
        Guid conceptId,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<bool>();

        var concept = await db.KnowledgeConcepts
            .FirstOrDefaultAsync(c => c.Id == conceptId && c.UserId == userId.Value, ct);
        if (concept is null)
        {
            return KnowledgeResult.NotFound<bool>("Knowledge concept not found.");
        }

        var existingTombstone = await db.KnowledgeConceptTombstones
            .FirstOrDefaultAsync(t => t.UserId == userId.Value && t.Slug == concept.Slug, ct);
        if (existingTombstone is null)
        {
            db.KnowledgeConceptTombstones.Add(new KnowledgeConceptTombstone
            {
                Id = Guid.NewGuid(),
                UserId = userId.Value,
                Slug = concept.Slug,
                CanonicalName = concept.CanonicalName,
                DeletedAt = _timeProvider.GetUtcNow(),
            });
        }

        db.KnowledgeConcepts.Remove(concept);
        await db.SaveChangesAsync(ct);
        return KnowledgeResult.Ok(true);
    }

    public async Task<KnowledgeResult<IReadOnlyList<KnowledgeConceptTombstoneDto>>> ListTombstonesAsync(
        ClaimsPrincipal principal,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<IReadOnlyList<KnowledgeConceptTombstoneDto>>();

        var tombstones = await db.KnowledgeConceptTombstones
            .AsNoTracking()
            .Where(t => t.UserId == userId.Value)
            .ToListAsync(ct);

        return KnowledgeResult.Ok<IReadOnlyList<KnowledgeConceptTombstoneDto>>(
            tombstones
                .OrderByDescending(t => t.DeletedAt)
                .Select(t => new KnowledgeConceptTombstoneDto(t.Id, t.Slug, t.CanonicalName, t.DeletedAt))
                .ToList());
    }

    public async Task<KnowledgeResult<bool>> RestoreTombstoneAsync(
        ClaimsPrincipal principal,
        Guid tombstoneId,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<bool>();

        var tombstone = await db.KnowledgeConceptTombstones
            .FirstOrDefaultAsync(t => t.Id == tombstoneId && t.UserId == userId.Value, ct);
        if (tombstone is null)
        {
            return KnowledgeResult.NotFound<bool>("Tombstone not found.");
        }

        var now = _timeProvider.GetUtcNow();
        var existingConcept = await db.KnowledgeConcepts
            .FirstOrDefaultAsync(c => c.UserId == userId.Value && c.Slug == tombstone.Slug, ct);

        if (existingConcept is null)
        {
            db.KnowledgeConcepts.Add(new KnowledgeConcept
            {
                Id = Guid.NewGuid(),
                UserId = userId.Value,
                CanonicalName = tombstone.CanonicalName,
                Slug = tombstone.Slug,
                IsManual = true,
                CreatedAt = now,
                UpdatedAt = now,
            });
        }

        db.KnowledgeConceptTombstones.Remove(tombstone);
        await db.SaveChangesAsync(ct);
        return KnowledgeResult.Ok(true);
    }

    public async Task<KnowledgeResult<KnowledgeEdgeDto>> CreateEdgeAsync(
        ClaimsPrincipal principal,
        CreateKnowledgeEdgeRequest request,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);
        ArgumentNullException.ThrowIfNull(request);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<KnowledgeEdgeDto>();

        var relationType = (request.RelationType ?? string.Empty).Trim().ToLowerInvariant();
        if (!KnowledgeGraphConstants.RelationTypes.Contains(relationType))
        {
            return KnowledgeResult.BadRequest<KnowledgeEdgeDto>($"RelationType must be one of: {string.Join(", ", KnowledgeGraphConstants.RelationTypes)}.");
        }

        if (request.SourceConceptId == request.TargetConceptId)
        {
            return KnowledgeResult.BadRequest<KnowledgeEdgeDto>("An edge cannot connect a concept to itself.");
        }

        var source = await db.KnowledgeConcepts.AsNoTracking().AnyAsync(c => c.Id == request.SourceConceptId && c.UserId == userId.Value, ct);
        var target = await db.KnowledgeConcepts.AsNoTracking().AnyAsync(c => c.Id == request.TargetConceptId && c.UserId == userId.Value, ct);
        if (!source || !target)
        {
            return KnowledgeResult.NotFound<KnowledgeEdgeDto>("Knowledge concept not found.");
        }

        var now = _timeProvider.GetUtcNow();
        var existing = await db.KnowledgeEdges.FirstOrDefaultAsync(
            e => e.UserId == userId.Value
                && e.SourceConceptId == request.SourceConceptId
                && e.TargetConceptId == request.TargetConceptId
                && e.RelationType == relationType,
            ct);

        if (existing is not null)
        {
            existing.IsSuppressed = false;
            existing.IsManual = true;
            existing.Rationale = request.Rationale ?? existing.Rationale;
            existing.Weight = request.Weight;
            existing.UpdatedAt = now;
            await db.SaveChangesAsync(ct);

            var existingNames = await db.KnowledgeConcepts
                .AsNoTracking()
                .Where(c => c.UserId == userId.Value && (c.Id == existing.SourceConceptId || c.Id == existing.TargetConceptId))
                .ToDictionaryAsync(c => c.Id, c => c.CanonicalName, ct);

            return new KnowledgeResult<KnowledgeEdgeDto>(
                ToEdgeDto(existing, existingNames.GetValueOrDefault(existing.SourceConceptId, string.Empty), existingNames.GetValueOrDefault(existing.TargetConceptId, string.Empty)),
                null,
                StatusCodes.Status200OK);
        }

        var edge = new KnowledgeEdge
        {
            Id = Guid.NewGuid(),
            UserId = userId.Value,
            SourceConceptId = request.SourceConceptId,
            TargetConceptId = request.TargetConceptId,
            RelationType = relationType,
            Rationale = request.Rationale,
            Weight = request.Weight,
            IsManual = true,
            CreatedAt = now,
            UpdatedAt = now,
        };

        db.KnowledgeEdges.Add(edge);
        await db.SaveChangesAsync(ct);

        var names = await db.KnowledgeConcepts
            .AsNoTracking()
            .Where(c => c.UserId == userId.Value && (c.Id == edge.SourceConceptId || c.Id == edge.TargetConceptId))
            .ToDictionaryAsync(c => c.Id, c => c.CanonicalName, ct);

        return new KnowledgeResult<KnowledgeEdgeDto>(
            ToEdgeDto(edge, names.GetValueOrDefault(edge.SourceConceptId, string.Empty), names.GetValueOrDefault(edge.TargetConceptId, string.Empty)),
            null,
            StatusCodes.Status201Created);
    }

    public async Task<KnowledgeResult<bool>> DeleteEdgeAsync(
        ClaimsPrincipal principal,
        Guid edgeId,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<bool>();

        var edge = await db.KnowledgeEdges.FirstOrDefaultAsync(e => e.Id == edgeId && e.UserId == userId.Value, ct);
        if (edge is null)
        {
            return KnowledgeResult.NotFound<bool>("Knowledge edge not found.");
        }

        if (edge.IsManual)
        {
            db.KnowledgeEdges.Remove(edge);
        }
        else
        {
            edge.IsSuppressed = true;
            edge.UpdatedAt = _timeProvider.GetUtcNow();
        }

        await db.SaveChangesAsync(ct);
        return KnowledgeResult.Ok(true);
    }

    public async Task<KnowledgeResult<KnowledgeGraphSettingsDto>> GetSettingsAsync(
        ClaimsPrincipal principal,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<KnowledgeGraphSettingsDto>();

        var settings = await BuildSettingsAsync(userId.Value, enforcePrivacy: false, links: null, ct);
        return KnowledgeResult.Ok(settings);
    }

    public async Task<KnowledgeResult<KnowledgeGraphSettingsDto>> UpdateSettingsAsync(
        ClaimsPrincipal principal,
        UpdateKnowledgeGraphSettingsRequest request,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);
        ArgumentNullException.ThrowIfNull(request);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<KnowledgeGraphSettingsDto>();

        var prefs = await db.UserPreferences.FirstOrDefaultAsync(p => p.UserId == userId.Value, ct);
        if (prefs is null) return KnowledgeResult.NotFound<KnowledgeGraphSettingsDto>("User preferences not found.");

        if (request.AutoExtractNotesToGraph.HasValue)
        {
            prefs.AutoExtractNotesToGraph = request.AutoExtractNotesToGraph.Value;
            await db.SaveChangesAsync(ct);
        }

        var settings = await BuildSettingsAsync(userId.Value, enforcePrivacy: false, links: null, ct);
        return KnowledgeResult.Ok(settings);
    }

    public async Task<KnowledgeResult<int>> SyncNotesAsync(
        ClaimsPrincipal principal,
        SyncNotesToGraphRequest request,
        CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(principal);
        ArgumentNullException.ThrowIfNull(request);

        var userId = principal.GetUserId();
        if (userId is null) return KnowledgeResult.Unauthorized<int>();

        var prefs = await db.UserPreferences.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == userId.Value, ct);
        var globalAutoExtract = prefs?.AutoExtractNotesToGraph ?? false;

        var folders = await db.NoteFolders
            .AsNoTracking()
            .Where(f => f.UserId == userId.Value && f.DeletedAt == null)
            .ToListAsync(ct);
        var folderMap = folders.ToDictionary(f => f.Id);

        var query = db.Notes.AsNoTracking().Where(n => n.UserId == userId.Value && n.DeletedAt == null);

        if (request.AllOptedIn)
        {
            // no additional filter
        }
        else if (request.NoteIds is { Count: > 0 })
        {
            var noteIds = request.NoteIds.ToList();
            query = query.Where(n => noteIds.Contains(n.Id));
        }
        else if (request.FolderIds is { Count: > 0 })
        {
            var folderIds = CollectSubtreeIds(request.FolderIds, folders);
            query = query.Where(n => n.FolderId != null && folderIds.Contains(n.FolderId.Value));
        }
        else
        {
            return KnowledgeResult.BadRequest<int>("Provide noteIds, folderIds, or allOptedIn.");
        }

        var notes = await query.ToListAsync(ct);

        var enqueued = 0;
        foreach (var note in notes)
        {
            var effectiveAgentRead = IsNoteAgentReadable(note, folderMap);
            var sync = ComputeEffectiveNoteGraphSync(note, folderMap, globalAutoExtract, effectiveAgentRead);
            if (sync)
            {
                await EnqueueExtractionJobAsync(userId.Value, KnowledgeGraphConstants.ExtractionSourceNote, note.Id, note.ContentHash, ct);
                enqueued++;
            }
        }

        await db.SaveChangesAsync(ct);
        return KnowledgeResult.Ok(enqueued);
    }

    // ---------------------------------------------------------------------
    // Provenance helpers (shared with the extractor in Task 3)
    // ---------------------------------------------------------------------

    public async Task RemoveSourceProvenanceAndPruneAsync(
        Guid userId,
        string sourceKind,
        Guid sourceId,
        CancellationToken ct)
    {
        var links = await db.KnowledgeSourceLinks
            .Where(l => l.UserId == userId && l.SourceKind == sourceKind && l.SourceId == sourceId)
            .ToListAsync(ct);

        var affectedConceptIds = links.Select(l => l.ConceptId).Distinct().ToList();

        if (links.Count > 0)
        {
            db.KnowledgeSourceLinks.RemoveRange(links);
        }

        var pendingJobs = await db.KnowledgeExtractionJobs
            .Where(j => j.UserId == userId && j.SourceKind == sourceKind && j.SourceId == sourceId
                && j.Status == KnowledgeGraphConstants.JobStatusPending)
            .ToListAsync(ct);
        if (pendingJobs.Count > 0)
        {
            db.KnowledgeExtractionJobs.RemoveRange(pendingJobs);
        }

        await db.SaveChangesAsync(ct);

        foreach (var conceptId in affectedConceptIds)
        {
            var concept = await db.KnowledgeConcepts.FirstOrDefaultAsync(c => c.Id == conceptId && c.UserId == userId, ct);
            if (concept is null || concept.IsManual || concept.IsManuallyEdited)
            {
                continue;
            }

            var hasRemainingLinks = await db.KnowledgeSourceLinks.AnyAsync(l => l.UserId == userId && l.ConceptId == conceptId, ct);
            var hasManualEdges = await db.KnowledgeEdges.AnyAsync(
                e => e.UserId == userId && e.IsManual && !e.IsSuppressed && (e.SourceConceptId == conceptId || e.TargetConceptId == conceptId),
                ct);

            if (!hasRemainingLinks && !hasManualEdges)
            {
                db.KnowledgeConcepts.Remove(concept);
            }
        }

        await db.SaveChangesAsync(ct);
    }

    public async Task EnqueueExtractionJobAsync(
        Guid userId,
        string sourceKind,
        Guid sourceId,
        string contentHash,
        CancellationToken ct)
    {
        var existing = await db.KnowledgeExtractionJobs
            .Where(j => j.UserId == userId && j.SourceKind == sourceKind && j.SourceId == sourceId)
            .ToListAsync(ct);

        if (existing.Any(j => j.Status is KnowledgeGraphConstants.JobStatusPending or KnowledgeGraphConstants.JobStatusRunning or KnowledgeGraphConstants.JobStatusDone
            && j.ContentHash == contentHash))
        {
            return;
        }

        var pending = existing.FirstOrDefault(j => j.Status == KnowledgeGraphConstants.JobStatusPending);
        if (pending is not null)
        {
            pending.ContentHash = contentHash;
            pending.UpdatedAt = _timeProvider.GetUtcNow();
            await db.SaveChangesAsync(ct);
            signal?.Signal();
            return;
        }

        var now = _timeProvider.GetUtcNow();
        db.KnowledgeExtractionJobs.Add(new KnowledgeExtractionJob
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            SourceKind = sourceKind,
            SourceId = sourceId,
            ContentHash = contentHash,
            Status = KnowledgeGraphConstants.JobStatusPending,
            CreatedAt = now,
            UpdatedAt = now,
        });

        await db.SaveChangesAsync(ct);
        signal?.Signal();
    }

    // ---------------------------------------------------------------------
    // Query engine helpers
    // ---------------------------------------------------------------------

    private static List<KnowledgeGraphQueryHitDto> QueryMastery(
        List<KnowledgeConcept> concepts,
        Dictionary<Guid, decimal> effectiveById,
        string topic,
        DateTimeOffset now,
        int maxResults)
    {
        var terms = Tokenize(topic);
        return concepts
            .Select(c => new { Concept = c, Score = ScoreMatch(c, terms) })
            .Where(x => x.Score > 0)
            .OrderByDescending(x => x.Score)
            .ThenByDescending(x => x.Concept.ExposureCount)
            .Take(Math.Clamp(maxResults, 1, 50))
            .Select(x => ToQueryHit(x.Concept, effectiveById[x.Concept.Id], now, $"matched '{topic}'", []))
            .ToList();
    }

    private static List<KnowledgeGraphQueryHitDto> QueryPrerequisites(
        List<KnowledgeConcept> concepts,
        List<KnowledgeEdge> edges,
        Dictionary<Guid, decimal> effectiveById,
        List<KnowledgeConcept> seedConcepts,
        DateTimeOffset now)
    {
        var conceptById = concepts.ToDictionary(c => c.Id);
        var incomingByTarget = edges
            .Where(e => e.RelationType is KnowledgeGraphConstants.RelationPrerequisite or KnowledgeGraphConstants.RelationBuildsOn)
            .GroupBy(e => e.TargetConceptId)
            .ToDictionary(g => g.Key, g => g.Select(e => e.SourceConceptId).ToList());

        var seedIds = seedConcepts.Select(c => c.Id).ToHashSet();
        var collected = new HashSet<Guid>();
        var queue = new Queue<(Guid Id, int Hop)>();
        foreach (var seedId in seedIds)
        {
            queue.Enqueue((seedId, 0));
        }

        while (queue.Count > 0)
        {
            var (current, hop) = queue.Dequeue();
            if (hop >= 2) continue;
            if (!incomingByTarget.TryGetValue(current, out var prereqs)) continue;

            foreach (var prereqId in prereqs)
            {
                if (seedIds.Contains(prereqId)) continue;
                if (collected.Add(prereqId))
                {
                    queue.Enqueue((prereqId, hop + 1));
                }
            }
        }

        return collected
            .Where(conceptById.ContainsKey)
            .Select(id => conceptById[id])
            .OrderBy(c => effectiveById.GetValueOrDefault(c.Id))
            .Select(c => ToQueryHit(c, effectiveById.GetValueOrDefault(c.Id), now, "prerequisite", []))
            .ToList();
    }

    private static List<KnowledgeGraphQueryHitDto> QueryAnalogies(
        List<KnowledgeConcept> concepts,
        List<KnowledgeEdge> edges,
        Dictionary<Guid, decimal> effectiveById,
        List<KnowledgeConcept> seedConcepts,
        string topic,
        string? currentDomain,
        DateTimeOffset now,
        int maxResults)
    {
        var seedIds = seedConcepts.Select(c => c.Id).ToHashSet();
        var seedDomains = seedConcepts.Select(c => c.Domain).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var terms = Tokenize(topic);

        var analogyLinkedCandidates = edges
            .Where(e => e.RelationType == KnowledgeGraphConstants.RelationAnalogyTo)
            .SelectMany(e => new[]
            {
                (Concept: e.SourceConceptId, Seed: e.TargetConceptId),
                (Concept: e.TargetConceptId, Seed: e.SourceConceptId),
            })
            .Where(x => seedIds.Contains(x.Seed))
            .Select(x => x.Concept)
            .ToHashSet();

        var relationByCandidate = new Dictionary<Guid, List<string>>();
        foreach (var edge in edges)
        {
            if (seedIds.Contains(edge.TargetConceptId) && !seedIds.Contains(edge.SourceConceptId))
            {
                AddRelation(relationByCandidate, edge.SourceConceptId, edge.RelationType);
            }
            else if (seedIds.Contains(edge.SourceConceptId) && !seedIds.Contains(edge.TargetConceptId))
            {
                AddRelation(relationByCandidate, edge.TargetConceptId, edge.RelationType);
            }
        }

        var limit = Math.Clamp(maxResults, 1, 12);

        return concepts
            .Select(c => new
            {
                Concept = c,
                Effective = effectiveById.GetValueOrDefault(c.Id),
                Score = RankAnalogy(c, effectiveById.GetValueOrDefault(c.Id), terms, analogyLinkedCandidates),
                ConnectedVia = relationByCandidate.GetValueOrDefault(c.Id, []),
            })
            .Where(x =>
                x.Effective >= KnowledgeGraphConstants.AnalogyMinMastery
                && !seedIds.Contains(x.Concept.Id)
                && !seedDomains.Contains(x.Concept.Domain)
                && !string.Equals(x.Concept.Domain, currentDomain?.Trim(), StringComparison.OrdinalIgnoreCase))
            .OrderByDescending(x => x.Score)
            .ThenByDescending(x => x.Effective + x.Concept.Confidence)
            .Take(limit)
            .Select(x => ToQueryHit(x.Concept, x.Effective, now, "analogy", x.ConnectedVia))
            .ToList();
    }

    private static void AddRelation(Dictionary<Guid, List<string>> map, Guid conceptId, string relationType)
    {
        if (!map.TryGetValue(conceptId, out var list))
        {
            list = [];
            map[conceptId] = list;
        }

        if (!list.Contains(relationType, StringComparer.Ordinal))
        {
            list.Add(relationType);
        }
    }

    private static decimal RankAnalogy(
        KnowledgeConcept c,
        decimal effective,
        List<string> terms,
        HashSet<Guid> analogyLinkedCandidates)
    {
        var score = 0m;
        if (analogyLinkedCandidates.Contains(c.Id))
        {
            score += 100m;
        }

        var haystack = $"{c.CanonicalName} {c.Summary} {c.Domain}".ToLowerInvariant();
        foreach (var term in terms)
        {
            if (haystack.Contains(term, StringComparison.Ordinal))
            {
                score += 20m;
            }
        }

        return score;
    }

    private static bool MatchesQuery(KnowledgeConcept c, string query)
    {
        var terms = Tokenize(query);
        return ScoreMatch(c, terms) > 0;
    }

    private static int ScoreMatch(KnowledgeConcept c, List<string> terms)
    {
        if (terms.Count == 0) return 0;
        var aliases = DeserializeJsonList<string>(c.AliasesJson);
        var haystacks = new List<string> { c.CanonicalName, c.Slug, c.Domain, c.Summary };
        haystacks.AddRange(aliases);

        var score = 0;
        foreach (var term in terms)
        {
            if (haystacks.Any(h => h.Contains(term, StringComparison.OrdinalIgnoreCase)))
            {
                score++;
            }
        }

        return score;
    }

    private static List<string> Tokenize(string input)
    {
        if (string.IsNullOrWhiteSpace(input)) return [];
        var result = new List<string>();
        var sb = new StringBuilder();
        foreach (var c in input)
        {
            if (char.IsLetterOrDigit(c))
            {
                sb.Append(char.ToLowerInvariant(c));
            }
            else if (sb.Length > 0)
            {
                result.Add(sb.ToString());
                sb.Clear();
            }
        }

        if (sb.Length > 0)
        {
            result.Add(sb.ToString());
        }

        return result;
    }

    private static string GetMasteryBand(KnowledgeConcept c, decimal effective, DateTimeOffset now)
    {
        if (IsConceptDueForReview(c, now)) return "due";
        if (effective >= 70m) return "mastered";
        if (effective > 0m && (c.LastReviewedAt.HasValue || c.MasteryOverride.HasValue || c.ExposureCount > 0)) return "learning";
        return "unassessed";
    }

    // ---------------------------------------------------------------------
    // DTO builders & shared helpers
    // ---------------------------------------------------------------------

    private async Task<KnowledgeConceptDetailDto> BuildDetailDtoAsync(Guid userId, KnowledgeConcept concept, CancellationToken ct)
    {
        var edges = await db.KnowledgeEdges
            .AsNoTracking()
            .Where(e => e.UserId == userId && !e.IsSuppressed && (e.SourceConceptId == concept.Id || e.TargetConceptId == concept.Id))
            .ToListAsync(ct);

        var links = await db.KnowledgeSourceLinks
            .AsNoTracking()
            .Where(l => l.UserId == userId && l.ConceptId == concept.Id)
            .ToListAsync(ct);

        var conceptIds = edges.Select(e => e.SourceConceptId).Concat(edges.Select(e => e.TargetConceptId)).Distinct().ToHashSet();
        var names = await db.KnowledgeConcepts
            .AsNoTracking()
            .Where(c => c.UserId == userId && conceptIds.Contains(c.Id))
            .ToDictionaryAsync(c => c.Id, c => c.CanonicalName, ct);

        var now = _timeProvider.GetUtcNow();
        var effective = ComputeEffectiveConceptMastery(concept, now);
        var degree = ComputeDegree(edges).GetValueOrDefault(concept.Id);

        var incoming = edges.Where(e => e.TargetConceptId == concept.Id)
            .Select(e => ToEdgeDto(e, names.GetValueOrDefault(e.SourceConceptId, string.Empty), concept.CanonicalName))
            .ToList();
        var outgoing = edges.Where(e => e.SourceConceptId == concept.Id)
            .Select(e => ToEdgeDto(e, concept.CanonicalName, names.GetValueOrDefault(e.TargetConceptId, string.Empty)))
            .ToList();

        return new KnowledgeConceptDetailDto(
            ToSummaryDto(concept, effective, now, degree),
            incoming,
            outgoing,
            links.Select(ToSourceLinkDto).ToList());
    }

    private async Task<KnowledgeGraphSettingsDto> BuildSettingsAsync(
        Guid userId,
        bool enforcePrivacy,
        List<KnowledgeSourceLink>? links,
        CancellationToken ct)
    {
        var prefs = await db.UserPreferences.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == userId, ct);
        var pendingCount = await db.KnowledgeExtractionJobs
            .AsNoTracking()
            .CountAsync(j => j.UserId == userId
                && (j.Status == KnowledgeGraphConstants.JobStatusPending || j.Status == KnowledgeGraphConstants.JobStatusRunning), ct);
        var failedCount = await db.KnowledgeExtractionJobs
            .AsNoTracking()
            .CountAsync(j => j.UserId == userId && j.Status == KnowledgeGraphConstants.JobStatusFailed, ct);
        var tombstoneCount = await db.KnowledgeConceptTombstones
            .AsNoTracking()
            .CountAsync(t => t.UserId == userId, ct);

        return new KnowledgeGraphSettingsDto(prefs?.AutoExtractNotesToGraph ?? false, pendingCount, failedCount, tombstoneCount);
    }

    private static Dictionary<Guid, int> ComputeDegree(List<KnowledgeEdge> edges)
    {
        var degree = new Dictionary<Guid, int>();
        foreach (var edge in edges)
        {
            degree[edge.SourceConceptId] = degree.GetValueOrDefault(edge.SourceConceptId) + 1;
            degree[edge.TargetConceptId] = degree.GetValueOrDefault(edge.TargetConceptId) + 1;
        }

        return degree;
    }

    private static KnowledgeConceptSummaryDto ToSummaryDto(
        KnowledgeConcept c,
        decimal effective,
        DateTimeOffset now,
        int degree) =>
        new(
            c.Id,
            c.CanonicalName,
            c.Slug,
            DeserializeJsonList<string>(c.AliasesJson),
            c.Domain,
            c.Summary,
            c.MasteryScore,
            c.MasteryOverride,
            effective,
            c.Confidence,
            c.ExposureCount,
            c.IsManuallyEdited,
            c.IsManual,
            IsConceptDueForReview(c, now),
            c.LastReviewedAt,
            c.NextReviewAt,
            degree,
            c.UpdatedAt);

    private static KnowledgeEdgeDto ToEdgeDto(KnowledgeEdge e, string sourceName, string targetName) =>
        new(
            e.Id,
            e.SourceConceptId,
            sourceName,
            e.TargetConceptId,
            targetName,
            e.RelationType,
            e.Rationale,
            e.Weight,
            e.IsManual,
            e.CreatedAt);

    private static KnowledgeSourceLinkDto ToSourceLinkDto(KnowledgeSourceLink l) =>
        new(l.Id, l.SourceKind, l.SourceId, l.SourceLabel, l.CreatedAt);

    private static KnowledgeGraphQueryHitDto ToQueryHit(
        KnowledgeConcept c,
        decimal effective,
        DateTimeOffset now,
        string? matchReason,
        IReadOnlyList<string> connectedVia) =>
        new(
            c.Id,
            c.CanonicalName,
            c.Domain,
            c.Summary,
            effective,
            IsConceptDueForReview(c, now),
            matchReason,
            connectedVia);

    private async Task<List<KnowledgeSourceLink>> FilterPrivateNoteLinksAsync(
        Guid userId,
        List<KnowledgeSourceLink> links,
        CancellationToken ct)
    {
        var noteLinks = links.Where(l => l.SourceKind == KnowledgeGraphConstants.SourceNote).ToList();
        if (noteLinks.Count == 0)
        {
            return links;
        }

        var noteIds = noteLinks.Select(l => l.SourceId).Distinct().ToList();
        var readableNoteIds = await LoadAgentReadableNoteIdsAsync(userId, noteIds, ct);

        return links.Where(l => l.SourceKind != KnowledgeGraphConstants.SourceNote || readableNoteIds.Contains(l.SourceId)).ToList();
    }

    private async Task<HashSet<Guid>> LoadAgentReadableNoteIdsAsync(Guid userId, List<Guid> noteIds, CancellationToken ct)
    {
        if (noteIds.Count == 0) return [];

        var notes = await db.Notes
            .AsNoTracking()
            .Where(n => n.UserId == userId && n.DeletedAt == null && noteIds.Contains(n.Id))
            .Select(n => new { n.Id, n.FolderId, n.AllowAgentRead })
            .ToListAsync(ct);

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

    private static bool IsFolderChainReadable(Guid folderId, Dictionary<Guid, NoteFolder> folders)
    {
        var visited = new HashSet<Guid>();
        Guid? cursor = folderId;
        while (cursor.HasValue && visited.Add(cursor.Value))
        {
            if (!folders.TryGetValue(cursor.Value, out var folder)) return false;
            if (!folder.AllowAgentRead) return false;
            cursor = folder.ParentFolderId;
        }

        return true;
    }

    private static bool IsNoteAgentReadable(Note note, Dictionary<Guid, NoteFolder> folderMap)
    {
        if (!note.AllowAgentRead) return false;
        if (!note.FolderId.HasValue) return true;

        var visited = new HashSet<Guid>();
        Guid? cursor = note.FolderId;
        while (cursor.HasValue && visited.Add(cursor.Value))
        {
            if (!folderMap.TryGetValue(cursor.Value, out var folder)) return false;
            if (!folder.AllowAgentRead) return false;
            cursor = folder.ParentFolderId;
        }

        return true;
    }

    private static HashSet<Guid> CollectSubtreeIds(IReadOnlyList<Guid> rootIds, List<NoteFolder> folders)
    {
        var childrenByParent = folders
            .Where(f => f.ParentFolderId.HasValue)
            .GroupBy(f => f.ParentFolderId!.Value)
            .ToDictionary(g => g.Key, g => g.Select(f => f.Id).ToList());

        var result = new HashSet<Guid>();
        var queue = new Queue<Guid>(rootIds);
        while (queue.Count > 0)
        {
            var current = queue.Dequeue();
            if (!result.Add(current)) continue;
            if (childrenByParent.TryGetValue(current, out var kids))
            {
                foreach (var kid in kids) queue.Enqueue(kid);
            }
        }

        return result;
    }

    private static List<T> DeserializeJsonList<T>(string? json)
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

    private static bool ShouldEnforceAgentRules(ClaimsPrincipal principal, bool enforceAgentPrivacy) =>
        enforceAgentPrivacy
        || string.Equals(principal.FindFirstValue(AuthConstants.AuthTypeClaim), AuthConstants.PatAuthType, StringComparison.Ordinal);

    private static bool HasScope(ClaimsPrincipal principal, string scope) =>
        principal.FindAll(AuthConstants.ScopeClaim).Any(c => string.Equals(c.Value, scope, StringComparison.Ordinal));
}

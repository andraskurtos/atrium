using System.Globalization;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Atrium.Api.Chat;
using Atrium.Api.Data;
using Atrium.Api.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace Atrium.Api.Learning;

public sealed partial class KnowledgeGraphExtractor(
    AppDbContext db,
    AiConfigService aiConfigService,
    IHttpClientFactory httpClientFactory,
    KnowledgeGraphService graphService,
    ILogger<KnowledgeGraphExtractor> logger,
    TimeProvider? timeProvider = null)
{
    private const int MaxSourceTextChars = 12_000;
    private const int MaxExistingConcepts = 40;
    private const int MaxAttempts = 3;
    private const int MaxErrorChars = 500;

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private readonly TimeProvider _timeProvider = timeProvider ?? TimeProvider.System;

    [GeneratedRegex(@"\[\[([^\]\|\n]+)(?:\|[^\]]*)?\]\]", RegexOptions.CultureInvariant)]
    private static partial Regex WikilinkRegex();

    [GeneratedRegex(@"`[^`\n]*`", RegexOptions.CultureInvariant)]
    private static partial Regex InlineCodeRegex();

    private sealed record ExtractedConcept(string Name, string? Domain, string? Summary);
    private sealed record ExtractedEdge(string Source, string Target, string? RelationType, string? Rationale);
    private sealed record ExtractedMasterySignal(string Concept, decimal ScorePercent, string? Source);
    private sealed record ExtractionPayload(
        List<ExtractedConcept>? Concepts,
        List<ExtractedEdge>? Edges,
        List<ExtractedMasterySignal>? MasterySignals);

    public static IReadOnlyList<string> ExtractWikilinkTargets(string markdown)
    {
        if (string.IsNullOrWhiteSpace(markdown))
        {
            return [];
        }

        var text = new StringBuilder();
        var inFence = false;
        foreach (var line in markdown.ReplaceLineEndings("\n").Split('\n'))
        {
            if (line.TrimStart().StartsWith("```", StringComparison.Ordinal))
            {
                inFence = !inFence;
                text.Append(' ');
                continue;
            }

            text.Append(inFence ? ' ' : line).Append('\n');
        }

        var withoutInline = InlineCodeRegex().Replace(text.ToString(), " ");

        var targets = new List<string>();
        foreach (Match match in WikilinkRegex().Matches(withoutInline))
        {
            var target = match.Groups[1].Value.Trim();
            var hashIdx = target.IndexOf('#');
            if (hashIdx >= 0)
            {
                target = target[..hashIdx].TrimEnd();
            }

            if (target.Length > 0 && !targets.Contains(target, StringComparer.OrdinalIgnoreCase))
            {
                targets.Add(target);
            }
        }

        return targets;
    }

    public async Task<int> ProcessNextPendingJobsAsync(int maxBatch, CancellationToken ct)
    {
        var now = _timeProvider.GetUtcNow();
        var pending = await db.KnowledgeExtractionJobs
            .Where(j => j.Status == KnowledgeGraphConstants.JobStatusPending)
            .ToListAsync(ct);

        var eligible = pending
            .Where(j => j.NextRetryAt == null || j.NextRetryAt <= now)
            .OrderBy(j => j.CreatedAt)
            .Take(Math.Max(1, maxBatch))
            .ToList();

        var processed = 0;
        foreach (var job in eligible)
        {
            await ProcessJobAsync(job.Id, ct);
            processed++;
        }

        return processed;
    }

    public async Task ProcessJobAsync(Guid jobId, CancellationToken ct)
    {
        var job = await db.KnowledgeExtractionJobs.FirstOrDefaultAsync(j => j.Id == jobId, ct);
        if (job is null || job.Status != KnowledgeGraphConstants.JobStatusPending)
        {
            return;
        }

        job.Status = KnowledgeGraphConstants.JobStatusRunning;
        job.Attempts += 1;
        job.UpdatedAt = _timeProvider.GetUtcNow();
        await db.SaveChangesAsync(ct);

        try
        {
            await ProcessSourceAsync(job, ct);
            job.Status = KnowledgeGraphConstants.JobStatusDone;
            job.LastError = null;
            job.NextRetryAt = null;
            job.UpdatedAt = _timeProvider.GetUtcNow();
            await db.SaveChangesAsync(ct);
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (Exception ex)
        {
            await HandleFailureAsync(job, ex, ct);
        }
    }

    private async Task ProcessSourceAsync(KnowledgeExtractionJob job, CancellationToken ct)
    {
        var sourceText = job.SourceKind switch
        {
            KnowledgeGraphConstants.ExtractionSourceNote => await LoadNoteSourceAsync(job, ct),
            KnowledgeGraphConstants.ExtractionSourceLearnSession => await LoadLearnSessionSourceAsync(job, ct),
            KnowledgeGraphConstants.ExtractionSourceQuizAttempt => await LoadQuizAttemptSourceAsync(job, ct),
            _ => string.Empty,
        };

        if (sourceText is null)
        {
            // Source was revoked/private before the job ran — do not call the LLM.
            return;
        }

        var wikilinkTargets = job.SourceKind == KnowledgeGraphConstants.ExtractionSourceNote
            ? ExtractWikilinkTargets(sourceText)
            : [];

        var resolvedModel = await aiConfigService.ResolveFastModelAsync(job.UserId, ct);

        ExtractionPayload? payload = null;
        if (resolvedModel.Success && resolvedModel.Model is not null)
        {
            payload = await CallExtractionModelAsync(job, resolvedModel.Model, sourceText, ct);
        }

        await UpsertExtractionResultsAsync(job, sourceText, wikilinkTargets, payload, ct);
    }

    private async Task<string?> LoadNoteSourceAsync(KnowledgeExtractionJob job, CancellationToken ct)
    {
        var note = await db.Notes
            .AsNoTracking()
            .FirstOrDefaultAsync(n => n.Id == job.SourceId && n.UserId == job.UserId && n.DeletedAt == null, ct);
        if (note is null)
        {
            return null;
        }

        var folders = await db.NoteFolders
            .AsNoTracking()
            .Where(f => f.UserId == job.UserId && f.DeletedAt == null)
            .ToListAsync(ct);
        var folderMap = folders.ToDictionary(f => f.Id);

        var prefs = await db.UserPreferences.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == job.UserId, ct);
        var effectiveAgentRead = note.AllowAgentRead && (!note.FolderId.HasValue || IsFolderChainReadable(note.FolderId.Value, folderMap));
        var sync = KnowledgeGraphService.ComputeEffectiveNoteGraphSync(note, folderMap, prefs?.AutoExtractNotesToGraph ?? false, effectiveAgentRead);

        if (!sync)
        {
            await graphService.RemoveSourceProvenanceAndPruneAsync(job.UserId, KnowledgeGraphConstants.SourceNote, note.Id, ct);
            return null;
        }

        return $"{note.Title}\n{note.Content}";
    }

    private async Task<string> LoadLearnSessionSourceAsync(KnowledgeExtractionJob job, CancellationToken ct)
    {
        var session = await db.LearnSessions
            .AsNoTracking()
            .Include(s => s.Pages)
            .FirstOrDefaultAsync(s => s.Id == job.SourceId && s.UserId == job.UserId, ct);
        if (session is null)
        {
            return string.Empty;
        }

        var sb = new StringBuilder();
        sb.AppendLine(CultureInfo.InvariantCulture, $"# {session.Title}");
        foreach (var page in session.Pages.OrderBy(p => p.PageIndex))
        {
            sb.AppendLine(CultureInfo.InvariantCulture, $"## {page.Title}");
            sb.AppendLine(page.MarkdownContent ?? string.Empty);
        }

        return sb.ToString();
    }

    private async Task<string> LoadQuizAttemptSourceAsync(KnowledgeExtractionJob job, CancellationToken ct)
    {
        var attempt = await db.QuizAttempts
            .AsNoTracking()
            .Include(a => a.QuestionAttempts)
            .FirstOrDefaultAsync(a => a.Id == job.SourceId && a.UserId == job.UserId, ct);
        if (attempt is null)
        {
            return string.Empty;
        }

        var quiz = await db.UniversityQuizzes
            .AsNoTracking()
            .FirstOrDefaultAsync(q => q.Id == attempt.QuizId, ct);

        var sb = new StringBuilder();
        sb.AppendLine(CultureInfo.InvariantCulture,
            $"Quiz: {quiz?.Title ?? "Untitled"} — Score {attempt.Score}/{attempt.TotalQuestions} ({attempt.Percent}%)");
        foreach (var qa in attempt.QuestionAttempts.OrderBy(q => q.QuestionIndex))
        {
            sb.AppendLine(CultureInfo.InvariantCulture, $"Q{qa.QuestionIndex + 1} correct={qa.IsCorrect}");
        }

        return sb.ToString();
    }

    private async Task<ExtractionPayload?> CallExtractionModelAsync(
        KnowledgeExtractionJob job,
        ResolvedChatModel model,
        string sourceText,
        CancellationToken ct)
    {
        var url = ResolveChatCompletionsUrl(model.BaseUrl);
        var existingConcepts = await db.KnowledgeConcepts
            .AsNoTracking()
            .Where(c => c.UserId == job.UserId)
            .OrderByDescending(c => c.ExposureCount)
            .Take(MaxExistingConcepts)
            .Select(c => new { c.Slug, c.CanonicalName, c.Domain })
            .ToListAsync(ct);

        var existingJson = JsonSerializer.Serialize(existingConcepts, JsonOptions);
        var userContent = $"Source text:\n{Truncate(sourceText, MaxSourceTextChars)}\n\nExisting concepts (slug, name, domain):\n{existingJson}";

        var body = new
        {
            model = model.ModelId,
            stream = false,
            messages = new object[]
            {
                new { role = "system", content = ExtractionSystemPrompt },
                new { role = "user", content = userContent },
            },
        };

        var client = httpClientFactory.CreateClient(OpenAiChatService.HttpClientName);
        using var request = new HttpRequestMessage(HttpMethod.Post, url);
        request.Content = new StringContent(JsonSerializer.Serialize(body, JsonOptions), Encoding.UTF8, "application/json");
        if (!string.IsNullOrWhiteSpace(model.ApiKey))
        {
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", model.ApiKey);
        }

        using var response = await client.SendAsync(request, ct);
        var responseText = await response.Content.ReadAsStringAsync(ct);
        if (!response.IsSuccessStatusCode)
        {
            throw new HttpRequestException($"Extraction model returned HTTP {(int)response.StatusCode}.");
        }

        return ParseExtractionResponse(responseText);
    }

    private ExtractionPayload? ParseExtractionResponse(string responseText)
    {
        string json = responseText;
        try
        {
            using var doc = JsonDocument.Parse(responseText);
            if (doc.RootElement.TryGetProperty("choices", out var choices)
                && choices.ValueKind == JsonValueKind.Array
                && choices.GetArrayLength() > 0
                && choices[0].TryGetProperty("message", out var message)
                && message.TryGetProperty("content", out var content))
            {
                json = content.GetString() ?? responseText;
            }
        }
        catch (JsonException)
        {
            json = responseText;
        }

        json = StripMarkdownFence(json);

        try
        {
            var payload = JsonSerializer.Deserialize<ExtractionPayload>(json, JsonOptions);
            return payload;
        }
        catch (JsonException)
        {
            LogInvalidExtractionJson(logger, Truncate(json, MaxErrorChars));
            return null;
        }
    }

    private static string StripMarkdownFence(string json)
    {
        var trimmed = json.Trim();
        if (trimmed.StartsWith("```", StringComparison.Ordinal))
        {
            var firstNewline = trimmed.IndexOf('\n');
            if (firstNewline >= 0)
            {
                trimmed = trimmed[(firstNewline + 1)..];
            }

            var lastFence = trimmed.LastIndexOf("```", StringComparison.Ordinal);
            if (lastFence >= 0)
            {
                trimmed = trimmed[..lastFence];
            }
        }

        return trimmed.Trim();
    }

    private async Task UpsertExtractionResultsAsync(
        KnowledgeExtractionJob job,
        string sourceText,
        IReadOnlyList<string> wikilinkTargets,
        ExtractionPayload? payload,
        CancellationToken ct)
    {
        var now = _timeProvider.GetUtcNow();

        var tombstones = await db.KnowledgeConceptTombstones
            .AsNoTracking()
            .Where(t => t.UserId == job.UserId)
            .Select(t => t.Slug)
            .ToListAsync(ct);
        var tombstoneSet = tombstones.ToHashSet(StringComparer.OrdinalIgnoreCase);

        var existingConcepts = await db.KnowledgeConcepts
            .Where(c => c.UserId == job.UserId)
            .ToListAsync(ct);

        var conceptBySlug = existingConcepts.ToDictionary(c => c.Slug, StringComparer.OrdinalIgnoreCase);
        var conceptByAlias = BuildAliasMap(existingConcepts);

        // Structural pass: zero-token `[[wikilink]]` edges for notes.
        var structuralEdges = new List<(string SourceName, string TargetName)>();
        if (job.SourceKind == KnowledgeGraphConstants.ExtractionSourceNote && wikilinkTargets.Count > 0)
        {
            var sourceNote = await db.Notes.AsNoTracking().FirstOrDefaultAsync(n => n.Id == job.SourceId, ct);
            var sourceName = sourceNote?.Title ?? string.Empty;
            foreach (var target in wikilinkTargets)
            {
                structuralEdges.Add((sourceName, target));
            }
        }

        var concepts = payload?.Concepts ?? [];
        var edges = payload?.Edges ?? [];
        var signals = payload?.MasterySignals ?? [];

        // Resolve concepts.
        var resolvedConceptIds = new Dictionary<string, Guid>(StringComparer.OrdinalIgnoreCase);
        var newConceptNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var touchedConceptIds = new HashSet<Guid>();

        foreach (var extracted in concepts)
        {
            if (string.IsNullOrWhiteSpace(extracted.Name)) continue;
            var slug = KnowledgeGraphService.NormalizeSlug(extracted.Name);
            if (slug.Length == 0 || tombstoneSet.Contains(slug)) continue;

            if (conceptBySlug.TryGetValue(slug, out var existing))
            {
                resolvedConceptIds[slug] = existing.Id;
                touchedConceptIds.Add(existing.Id);
                ApplyNonManualPreservation(existing, extracted, slug, now);
                continue;
            }

            if (conceptByAlias.TryGetValue(slug, out var aliased))
            {
                resolvedConceptIds[slug] = aliased.Id;
                touchedConceptIds.Add(aliased.Id);
                ApplyNonManualPreservation(aliased, extracted, slug, now);
                continue;
            }

            var created = new KnowledgeConcept
            {
                Id = Guid.NewGuid(),
                UserId = job.UserId,
                CanonicalName = extracted.Name.Trim(),
                Slug = slug,
                Domain = string.IsNullOrWhiteSpace(extracted.Domain) ? "General" : Truncate(extracted.Domain.Trim(), 120),
                Summary = extracted.Summary ?? string.Empty,
                CreatedAt = now,
                UpdatedAt = now,
            };
            db.KnowledgeConcepts.Add(created);
            conceptBySlug[slug] = created;
            resolvedConceptIds[slug] = created.Id;
            touchedConceptIds.Add(created.Id);
            newConceptNames.Add(slug);
        }

        // Apply mastery signals.
        foreach (var signal in signals)
        {
            if (string.IsNullOrWhiteSpace(signal.Concept)) continue;
            var slug = KnowledgeGraphService.NormalizeSlug(signal.Concept);
            if (slug.Length == 0) continue;
            if (!resolvedConceptIds.TryGetValue(slug, out var conceptId))
            {
                if (!conceptBySlug.TryGetValue(slug, out var existingSignalConcept)) continue;
                conceptId = existingSignalConcept.Id;
            }

            touchedConceptIds.Add(conceptId);
            var concept = conceptBySlug.Values.First(c => c.Id == conceptId);
            var isNew = newConceptNames.Contains(slug);
            var signalKind = (signal.Source ?? string.Empty).Trim().ToLowerInvariant() switch
            {
                "quiz" => KnowledgeGraphConstants.ExtractionSourceQuizAttempt,
                "learn" => KnowledgeGraphConstants.ExtractionSourceLearnSession,
                "note" => KnowledgeGraphConstants.ExtractionSourceNote,
                _ => job.SourceKind,
            };
            ApplyMasterySignal(concept, Math.Clamp(signal.ScorePercent, 0m, 100m), signalKind, isNew, now);
        }

        // Upsert edges from the LLM + structural wikilink edges.
        var relationByName = KnowledgeGraphConstants.RelationTypes;
        var upsertedEdgeKeys = new HashSet<(Guid, Guid, string)>();

        foreach (var extracted in edges)
        {
            if (string.IsNullOrWhiteSpace(extracted.Source) || string.IsNullOrWhiteSpace(extracted.Target)) continue;
            var relation = (extracted.RelationType ?? string.Empty).Trim().ToLowerInvariant();
            if (!relationByName.Contains(relation)) continue;

            var sourceId = ResolveConceptId(extracted.Source, resolvedConceptIds, conceptBySlug, conceptByAlias, tombstoneSet);
            var targetId = ResolveConceptId(extracted.Target, resolvedConceptIds, conceptBySlug, conceptByAlias, tombstoneSet);
            if (sourceId is null || targetId is null || sourceId == targetId) continue;

            touchedConceptIds.Add(sourceId.Value);
            touchedConceptIds.Add(targetId.Value);
            await UpsertEdgeAsync(job.UserId, sourceId.Value, targetId.Value, relation, extracted.Rationale, isManual: false, upsertedEdgeKeys, now, ct);
        }

        foreach (var (sourceName, targetName) in structuralEdges)
        {
            var sourceId = ResolveConceptId(sourceName, resolvedConceptIds, conceptBySlug, conceptByAlias, tombstoneSet);
            var targetId = ResolveConceptId(targetName, resolvedConceptIds, conceptBySlug, conceptByAlias, tombstoneSet);
            if (sourceId is null || targetId is null || sourceId == targetId) continue;

            touchedConceptIds.Add(sourceId.Value);
            touchedConceptIds.Add(targetId.Value);
            await UpsertEdgeAsync(job.UserId, sourceId.Value, targetId.Value, KnowledgeGraphConstants.RelationRelated, null, isManual: false, upsertedEdgeKeys, now, ct);
        }

        // Upsert source provenance — only for concepts actually touched by this job.
        var sourceLabel = await ResolveSourceLabelAsync(job, ct);
        foreach (var conceptId in touchedConceptIds)
        {
            var exists = await db.KnowledgeSourceLinks.AnyAsync(
                l => l.UserId == job.UserId && l.ConceptId == conceptId && l.SourceKind == job.SourceKind && l.SourceId == job.SourceId,
                ct);
            if (!exists)
            {
                db.KnowledgeSourceLinks.Add(new KnowledgeSourceLink
                {
                    Id = Guid.NewGuid(),
                    UserId = job.UserId,
                    ConceptId = conceptId,
                    SourceKind = job.SourceKind,
                    SourceId = job.SourceId,
                    SourceLabel = sourceLabel,
                    CreatedAt = now,
                });
            }
        }

        await db.SaveChangesAsync(ct);
    }

    private async Task UpsertEdgeAsync(
        Guid userId,
        Guid sourceId,
        Guid targetId,
        string relationType,
        string? rationale,
        bool isManual,
        HashSet<(Guid, Guid, string)> upsertedKeys,
        DateTimeOffset now,
        CancellationToken ct)
    {
        var key = (sourceId, targetId, relationType);
        if (!upsertedKeys.Add(key))
        {
            return;
        }

        var existing = await db.KnowledgeEdges.FirstOrDefaultAsync(
            e => e.UserId == userId && e.SourceConceptId == sourceId && e.TargetConceptId == targetId && e.RelationType == relationType,
            ct);

        if (existing is not null)
        {
            if (!existing.IsSuppressed)
            {
                return;
            }

            // Suppressed AI edge: never recreate.
            return;
        }

        db.KnowledgeEdges.Add(new KnowledgeEdge
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            SourceConceptId = sourceId,
            TargetConceptId = targetId,
            RelationType = relationType,
            Rationale = rationale,
            IsManual = isManual,
            CreatedAt = now,
            UpdatedAt = now,
        });
    }

    private static Guid? ResolveConceptId(
        string name,
        Dictionary<string, Guid> resolvedConceptIds,
        Dictionary<string, KnowledgeConcept> conceptBySlug,
        Dictionary<string, KnowledgeConcept> conceptByAlias,
        HashSet<string> tombstones)
    {
        var slug = KnowledgeGraphService.NormalizeSlug(name);
        if (slug.Length == 0) return null;
        if (resolvedConceptIds.TryGetValue(slug, out var resolved)) return resolved;
        if (tombstones.Contains(slug)) return null;
        if (conceptBySlug.TryGetValue(slug, out var bySlug)) return bySlug.Id;
        if (conceptByAlias.TryGetValue(slug, out var byAlias)) return byAlias.Id;
        return null;
    }

    private static void ApplyNonManualPreservation(
        KnowledgeConcept existing,
        ExtractedConcept extracted,
        string slug,
        DateTimeOffset now)
    {
        if (!existing.IsManuallyEdited)
        {
            existing.Domain = string.IsNullOrWhiteSpace(extracted.Domain) ? existing.Domain : Truncate(extracted.Domain.Trim(), 120);
            existing.Summary = extracted.Summary ?? existing.Summary;
        }

        existing.ExposureCount += 1;
        existing.UpdatedAt = now;
    }

    private static void ApplyMasterySignal(
        KnowledgeConcept concept,
        decimal signalPercent,
        string sourceKind,
        bool isNew,
        DateTimeOffset now)
    {
        switch (sourceKind)
        {
            case KnowledgeGraphConstants.ExtractionSourceQuizAttempt:
                if (isNew)
                {
                    concept.MasteryScore = signalPercent;
                }
                else
                {
                    concept.MasteryScore = Math.Round(0.65m * signalPercent + 0.35m * concept.MasteryScore, 2, MidpointRounding.AwayFromZero);
                }

                concept.LastReviewedAt = now;
                concept.NextReviewAt = now.AddDays(signalPercent >= 85m ? 5 : (signalPercent >= 60m ? 2 : 1));
                break;

            case KnowledgeGraphConstants.ExtractionSourceLearnSession:
                var learnCapped = Math.Min(signalPercent, 60m);
                concept.MasteryScore = isNew ? learnCapped : Math.Max(concept.MasteryScore, learnCapped);
                concept.LastReviewedAt ??= now;
                break;

            case KnowledgeGraphConstants.ExtractionSourceNote:
                if (isNew)
                {
                    concept.MasteryScore = 35m;
                }

                break;
        }
    }

    private async Task<string> ResolveSourceLabelAsync(KnowledgeExtractionJob job, CancellationToken ct)
    {
        var fallback = job.SourceKind switch
        {
            KnowledgeGraphConstants.ExtractionSourceNote => "Note",
            KnowledgeGraphConstants.ExtractionSourceLearnSession => "Learn session",
            KnowledgeGraphConstants.ExtractionSourceQuizAttempt => "Quiz attempt",
            _ => "Source",
        };

        string? title = job.SourceKind switch
        {
            KnowledgeGraphConstants.ExtractionSourceNote => (await db.Notes.AsNoTracking().FirstOrDefaultAsync(n => n.Id == job.SourceId, ct))?.Title,
            KnowledgeGraphConstants.ExtractionSourceLearnSession => (await db.LearnSessions.AsNoTracking().FirstOrDefaultAsync(s => s.Id == job.SourceId, ct))?.Title,
            KnowledgeGraphConstants.ExtractionSourceQuizAttempt => await ResolveQuizTitleAsync(job.SourceId, ct),
            _ => null,
        };

        var label = string.IsNullOrWhiteSpace(title) ? fallback : title.Trim();
        return Truncate(label, 240);
    }

    private async Task<string?> ResolveQuizTitleAsync(Guid attemptId, CancellationToken ct)
    {
        var attempt = await db.QuizAttempts.AsNoTracking().FirstOrDefaultAsync(a => a.Id == attemptId, ct);
        if (attempt is null)
        {
            return null;
        }

        var quiz = await db.UniversityQuizzes.AsNoTracking().FirstOrDefaultAsync(q => q.Id == attempt.QuizId, ct);
        return quiz?.Title;
    }

    private async Task HandleFailureAsync(KnowledgeExtractionJob job, Exception ex, CancellationToken ct)
    {
        var now = _timeProvider.GetUtcNow();
        job.LastError = Truncate(ex.Message, MaxErrorChars);

        if (job.Attempts < MaxAttempts)
        {
            job.Status = KnowledgeGraphConstants.JobStatusPending;
            job.NextRetryAt = now.AddSeconds(30 * (1 << (job.Attempts - 1)));
        }
        else
        {
            job.Status = KnowledgeGraphConstants.JobStatusFailed;
            job.NextRetryAt = null;
        }

        job.UpdatedAt = now;
        await db.SaveChangesAsync(ct);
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

    private static Dictionary<string, KnowledgeConcept> BuildAliasMap(List<KnowledgeConcept> concepts)
    {
        var map = new Dictionary<string, KnowledgeConcept>(StringComparer.OrdinalIgnoreCase);
        foreach (var concept in concepts)
        {
            foreach (var alias in DeserializeJsonList<string>(concept.AliasesJson))
            {
                var slug = KnowledgeGraphService.NormalizeSlug(alias);
                if (slug.Length > 0)
                {
                    map[slug] = concept;
                }
            }
        }

        return map;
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

    private static string ResolveChatCompletionsUrl(string baseUrl)
    {
        var trimmed = baseUrl.Trim().TrimEnd('/');
        return trimmed.EndsWith("/chat/completions", StringComparison.OrdinalIgnoreCase)
            ? trimmed
            : $"{trimmed}/chat/completions";
    }

    private static string Truncate(string value, int maxLen) =>
        value.Length <= maxLen ? value : value[..maxLen];

    private const string ExtractionSystemPrompt =
        "You extract a personal knowledge graph from the user's study material. " +
        "Return STRICT JSON only (no markdown fences) with the shape: " +
        "{\"concepts\":[{\"name\":\"...\",\"domain\":\"...\",\"summary\":\"...\"}], " +
        "\"edges\":[{\"source\":\"...\",\"target\":\"...\",\"relationType\":\"prerequisite|builds_on|contrasts_with|analogy_to|part_of|related\",\"rationale\":\"...\"}], " +
        "\"masterySignals\":[{\"concept\":\"...\",\"scorePercent\":85,\"source\":\"quiz|learn|note\"}]}. " +
        "Use concise concept names. Only emit relationships actually evidenced by the text.";

    [LoggerMessage(Level = LogLevel.Warning, Message = "Knowledge graph extraction returned invalid JSON: {Payload}")]
    private static partial void LogInvalidExtractionJson(ILogger logger, string payload);
}

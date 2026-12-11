# Milestone 3 Code Review — Required Fixes

**Branch:** `feature/learn-milestone-3-knowledge-graph` (`c38ad83..da33465`)
**Verdict:** Changes Requested (2 Critical, 6 Important, 2 Minor)
**Baseline Verification:** `.NET 206/206`, `web typecheck & build` (`574` modules), `web Node tests 67/67`, `plot-runner 10/11 (1 skipped)` all pass currently.

---

## Critical Issues (Must Fix)

### C1. Extraction links *every* existing concept in the user's graph to every extracted source
- **Location:** `api/Atrium.Api/Learning/KnowledgeGraphExtractor.cs` (lines 481–501, 623–629)
- **Bug:**
  - Provenance upsert loops over `conceptBySlug.Values` (which contains **all** of the user's existing concepts loaded at line 368) instead of only the concepts actually referenced/created by the current job (`resolvedConceptIds.Values.Distinct()`).
  - As a result, every extraction job attaches a `KnowledgeSourceLink` to every unrelated concept in the graph, polluting provenance and breaking orphan pruning in `RemoveSourceProvenanceAndPruneAsync`.
  - Additionally, `BuildSourceLabel(job)` (lines 623–629) emits generic `"Note"` / `"Learn session"` / `"Quiz attempt"` labels instead of the actual note title, session title, or quiz title.
- **Required Fix:**
  1. Track the exact `HashSet<Guid>` of concept IDs touched by this job (from `resolvedConceptIds.Values`, plus any concepts linked via structural `[[wikilink]]` edges or mastery signals in this job) and upsert `KnowledgeSourceLink` rows **only** for those concept IDs.
  2. Resolve the real human-readable source label (`note.Title`, `session.Title`, `quiz.Title` — truncated to 240 chars, falling back to `"Note"` / `"Learn session"` / `"Quiz attempt"` only when empty) and store it on `KnowledgeSourceLink.SourceLabel`.
- **Regression Test:** Add a test in `api/Atrium.Api.Tests/KnowledgeGraphExtractionTests.cs` verifying that when Concept A already exists from Note 1, extracting Note 2 (mentioning only Concept B) does **not** add a `KnowledgeSourceLink` from Note 2 to Concept A, and revoking Note 1 still prunes Concept A. Also assert `SourceLabel` contains the note's actual title.

### C2. Note & Folder Knowledge Map sync state is broken end-to-end
- **Locations:**
  - `api/Atrium.Api/Endpoints/NoteEndpoints.cs` (lines 459, 1381–1393, and `ToSummaryDto`/`ToDetailDto` + all callers)
  - `web/src/lib/notesClient.ts` (lines 65–79, 130–146)
- **Bugs:**
  1. **DTOs omit sync fields:** `ToFolderDto` passes `f.SyncToKnowledgeGraph` but never computes/passes `EffectiveSyncToKnowledgeGraph` (defaults to `false`). `ToSummaryDto` and `ToDetailDto` never pass `SyncToKnowledgeGraph` or `EffectiveSyncToKnowledgeGraph` at all, so the UI always displays `Inherit (Off)` even right after toggling a note to `On`.
  2. **Clearing back to "Inherit" is silently ignored:** `updateNoteFolder` and `updateNote` in `web/src/lib/notesClient.ts` send `{ syncToKnowledgeGraph: null }` without `clearSyncToKnowledgeGraph: true`. In `NoteEndpoints.cs`, `request.ClearSyncToKnowledgeGraph` is `false` and `request.SyncToKnowledgeGraph.HasValue` is `false`, so resetting a note or folder to `"Inherit"` is a no-op.
  3. **Moving a folder skips reconciliation:** In `PUT /api/notes/folders/{id}` (`NoteEndpoints.cs:459`), `ReconcileFolderSubtreeAsync` is only called when `AllowAgentRead`, `SyncToKnowledgeGraph`, or `ClearSyncToKnowledgeGraph` is set — **not** when `ParentFolderId` or `MoveToRoot` changes. Moving a synced folder under a private (`AllowAgentRead = false`) folder fails to prune its notes' graph links.
- **Required Fix:**
  1. Compute `EffectiveSyncToKnowledgeGraph` for folders (using `ComputeEffectiveFolderAccess`, folder ancestor chain, and `UserPreferences.AutoExtractNotesToGraph`) and notes (using `KnowledgeGraphService.ComputeEffectiveNoteGraphSync`), and pass both `SyncToKnowledgeGraph` and `EffectiveSyncToKnowledgeGraph` in `ToFolderDto`, `ToSummaryDto`, and `ToDetailDto` across all note/folder GET/POST/PUT endpoints.
  2. In `web/src/lib/notesClient.ts`, when `input.syncToKnowledgeGraph === null` in `updateNoteFolder` and `updateNote`, include `clearSyncToKnowledgeGraph: true` in the JSON payload.
  3. In `PUT /api/notes/folders/{id}`, also trigger `ReconcileFolderSubtreeAsync` whenever `request.ParentFolderId.HasValue || request.MoveToRoot` (after refreshing `activeFolders` / `folderMap` with the updated parent).
- **Regression Tests:**
  - Verify `GET /api/notes/tree`, `GET /api/notes/{id}`, `PUT /api/notes/{id}`, and `PUT /api/notes/folders/{id}` return accurate `syncToKnowledgeGraph` and `effectiveSyncToKnowledgeGraph` values (including toggling On → Inherit via `clearSyncToKnowledgeGraph: true`, and folder inheritance).
  - Verify moving a synced folder under a private (`AllowAgentRead = false`) folder immediately prunes its notes' `KnowledgeSourceLink` rows and orphaned non-manual concepts.

---

## Important Issues (Should Fix)

### I1. Tombstone / manual concept lifecycle can crash with 500 unique-constraint errors
- **Location:** `api/Atrium.Api/Learning/KnowledgeGraphService.cs` (lines 362–391, 644–654, 697–710)
- **Bugs:**
  - `CreateConceptAsync` does not remove any existing `KnowledgeConceptTombstone` for `(userId, slug)`. If a user deletes `"Recursion"`, manually recreates `"Recursion"`, and deletes it again, `DeleteConceptAsync` throws a unique-constraint 500 on `ix_knowledge_concept_tombstones_user_slug`.
  - `RestoreTombstoneAsync` unconditionally adds a new `KnowledgeConcept` without checking whether a concept with `tombstone.Slug` already exists, which also throws a unique-constraint 500 if it was manually recreated.
- **Required Fix:**
  - In `CreateConceptAsync`, remove any existing tombstone matching `(userId, slug)`.
  - In `DeleteConceptAsync`, only add a tombstone if one doesn't already exist for `(userId, slug)`.
  - In `RestoreTombstoneAsync`, check if a concept with `(userId, tombstone.Slug)` already exists before inserting a new one (if it exists, just remove the tombstone and return success).
- **Regression Test:** Add a test covering Delete → Manual Create → Delete again, plus Delete → Manual Create → Restore Tombstone (all returning 2xx without 500).

### I2. `MergeConceptsAsync` resurrects suppressed edges and isn't transactional
- **Location:** `api/Atrium.Api/Learning/KnowledgeGraphService.cs` (lines 550–621)
- **Bugs:**
  - Line 590 hardcodes `IsSuppressed = false` when repointing edges from `source` to `target`, resurrecting suppressed AI edges.
  - Lines 553 and 621 execute two separate `SaveChangesAsync` calls without a database transaction; a failure between them leaves `source` permanently deleted with its repointed edges/links lost.
- **Required Fix:**
  - Wrap the merge in an explicit transaction (`await using var tx = await db.Database.BeginTransactionAsync(ct); ... await tx.CommitAsync(ct);`).
  - Preserve `IsSuppressed = edge.IsSuppressed` (or skip suppressed edges when target already has an active edge, and never turn a suppressed edge active).
- **Regression Test:** Add a test verifying a suppressed AI edge on `source` remains suppressed (invisible in snapshot/detail) after merging `source` into `target`.

### I3. `CreateEdgeAsync` returns raw GUID strings as concept names when un-suppressing an existing edge
- **Location:** `api/Atrium.Api/Learning/KnowledgeGraphService.cs` (lines 750–762)
- **Bug:** When re-enabling an existing (e.g. suppressed) edge, lines 758–761 return `ToEdgeDto(existing, existing.SourceConceptId.ToString(), existing.TargetConceptId.ToString())` instead of looking up `CanonicalName` from `db.KnowledgeConcepts` (unlike lines 781–787).
- **Required Fix:** Look up `names` for `existing.SourceConceptId` and `existing.TargetConceptId` before constructing `ToEdgeDto`.

### I4. `ConceptInspector` retains stale edit state when switching concepts
- **Location:** `web/src/components/KnowledgeMapView.tsx` (lines 702, 766–775)
- **Bug:** `<ConceptInspector detail={detail} ... />` is rendered without `key={detail.concept.id}` and has no effect syncing local edit fields (`editName`, `editDomain`, `editSummary`, `editOverride`, `editing`, `confirmDelete`, `mergeOpen`, `showAddConn`) when `detail.concept.id` changes. Clicking another concept while inspecting/editing keeps the previous concept's form values and can overwrite the newly selected concept on save.
- **Required Fix:** Add `key={detail.concept.id}` on `<ConceptInspector ... />` (and/or reset form state in a `useEffect` keyed on `detail.concept.id` / `detail.concept.updatedAt`).

### I5. Add Connection & Merge Duplicate ask for raw concept UUIDs
- **Location:** `web/src/components/KnowledgeMapView.tsx` (lines 937, 1051)
- **Bug:** Both forms render `<input placeholder="Target concept ID" />`, but concept UUIDs are never displayed anywhere in the UI, making both features unusable in practice.
- **Required Fix:** Pass `allConcepts={snapshot?.nodes ?? []}` into `ConceptInspector` and `MergeControl`, and replace the raw text inputs with a `<select>` (or searchable dropdown) listing all other concepts (`c.id !== concept.id`) sorted alphabetically as `"{c.canonicalName} ({c.domain})"`.

### I6. Canvas zoom buttons, selection highlight, and theme switches don't repaint a settled graph
- **Location:** `web/src/components/KnowledgeMapView.tsx` (lines 163–175, 205–502, 535–549)
- **Bug:** `render()` is defined inside the simulation `useEffect`. Once `d3-force` settles, calling `zoomBy()`, `resetCamera()`, changing `selectedId`, or toggling `theme` mutates refs without calling `render()`, so the canvas does not visually update until the user pans or hovers.
- **Required Fix:** Store `renderRef.current = render` inside the simulation effect (clearing it in cleanup), and invoke `renderRef.current?.()` from `zoomBy`, `resetCamera`, the `theme` effect (after reading CSS vars), and a `useEffect` on `[selectedId]`.

---

## Minor Issues

### M1. `QueryAnalogies` only boosts `analogy_to` edges in one direction and doesn't trim `currentDomain`
- **Location:** `api/Atrium.Api/Learning/KnowledgeGraphService.cs` (lines 1097–1100, 1129)
- **Fix:**
  - Check both directions for `analogy_to` edges (`seedIds.Contains(e.TargetConceptId)` **and** `seedIds.Contains(e.SourceConceptId)`) so candidates linked either way receive the `+100m` analogy edge boost.
  - Trim `currentDomain` (`currentDomain?.Trim()`) before comparing against `x.Concept.Domain`.

### M2. Alias-matched concepts don't increment `ExposureCount` during extraction
- **Location:** `api/Atrium.Api/Learning/KnowledgeGraphExtractor.cs` (lines 408–412)
- **Fix:** When an extracted concept matches `conceptByAlias`, also call `ApplyNonManualPreservation(aliased, extracted, slug, now)` (or increment `aliased.ExposureCount += 1` and update `aliased.UpdatedAt = now`).

---

## Verification Checklist After Fixes
Re-run all suites and confirm 0 failures:
```bash
dotnet test api/Atrium.sln --no-restore
python3 -m unittest plot-runner/test_plot_runner.py
npm --prefix web run typecheck && npm --prefix web run build
cd web && node --test tests/knowledge-graph.test.mjs tests/learn-harness.test.mjs tests/learning-core.test.mjs tests/mobile-ui.test.mjs tests/note-citations.test.mjs tests/explainer-and-svg.test.mjs tests/note-wikilinks.test.mjs
```

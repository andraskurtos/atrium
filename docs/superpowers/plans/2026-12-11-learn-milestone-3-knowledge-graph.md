# Personal Knowledge Graph, Cross-Domain Analogies & Note Sync (Milestone 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (or a single implementer + single reviewer subagent per user preference) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship Milestone 3 of Atrium's learning system: the PostgreSQL Personal Knowledge Graph (`KnowledgeConcept`, `KnowledgeConceptTombstone`, `KnowledgeEdge`, `KnowledgeSourceLink`, `KnowledgeExtractionJob`), an async background extraction pipeline (`KnowledgeGraphExtractionService`) fed by Learn sessions, quiz attempts, and persistently opted-in Notes + `[[wikilinks]]` (powered by an optional `DefaultFastModelId` AI slot), full manual graph curation with tombstone/edit-lock protection, the `query_knowledge_graph` cross-domain analogy tool (in Learn mode, general chat, and `/mcp`), clickable **"Connects to what you know"** analogy pills in `LearnWorkspace`, persistent per-note/per-folder Knowledge Map sync toggles, and the interactive Obsidian-style `d3-force` Canvas **Knowledge Map** view under **Learning**.

**Architecture:** Stores concepts, typed relationships (`prerequisite`, `builds_on`, `contrasts_with`, `analogy_to`, `part_of`, `related`), provenance links, tombstones, and extraction jobs in PostgreSQL alongside Atrium's existing data (covered automatically by `scripts/backup.sh`). A testable scoped `KnowledgeGraphExtractor` performs a zero-token `[[wikilink]]`/structural pass plus a fast-model structured JSON extraction & alias-merging pass, driven by a signal-awakened `BackgroundService` (`KnowledgeGraphExtractionWorker`) that never blocks live chat/Learn streaming. `LearnHarnessService` calls `query_knowledge_graph(mode="analogies")` to fetch high-mastery (`>= 70%`) concepts from *distinct* domains and attaches their IDs to `LearnPage.AnalogyConceptIdsJson` (already provisioned in Milestone 2) so `LearnWorkspace` displays clickable analogy pills. On the frontend, `KnowledgeMapView.tsx` renders an interactive HiDPI `<canvas>` powered by `d3-force` with an accessible list fallback and full side-inspector curation controls.

**Tech Stack:** ASP.NET Core (.NET 10), EF Core 10 + PostgreSQL 17, xUnit (`TestAppFactory`), React 19 + TypeScript + Vite PWA, `d3-force` + `@types/d3-force` (bundled locally via npm — zero CDN), Node test runner (`/home/andrish/.local/bin/node --test`).

**Spec:** `docs/superpowers/specs/2026-12-10-learn-harness-structured-learning-design.md` (Section 5.4 & Section 6 Milestone 3)

---

## Prerequisites & Codebase Handoff Context (Read Before Starting)

This section exists so an engineer/agent starting from a fresh session can execute this plan cleanly without needing any prior chat history:

1. **Branching & Milestone 2 Dependency:**
   - Milestone 3 builds on top of **Milestone 1** (merged in PR #23, `20261210120000_AddStructuredLearningAndMastery`) AND **Milestone 2** (`feature/learn-milestone-2-harness-split-view`, `20261211120000_AddLearnSessionsAndPages`).
   - Verify `git log --oneline -n 5 main` includes `20261211120000_AddLearnSessionsAndPages` before branching! Branch cleanly off `main` with a valid name matching `scripts/check-branch-name.mjs`: `feature/learn-milestone-3-knowledge-graph` (e.g., `git worktree add .worktrees/learn-milestone-3 -b feature/learn-milestone-3-knowledge-graph origin/main`).
   - When running `npm run dev` inside a worktree, use `COMPOSE_PROJECT_NAME=assistant npm run dev` so Docker Compose reuses the existing `atrium-postgres` container instead of colliding on `container_name: atrium-postgres`.
2. **Existing Milestone 2 Seams Already Provisioned for Milestone 3:**
   - `api/Atrium.Api/Data/Entities/LearnPage.cs`: already has `string AnalogyConceptIdsJson = "[]"`.
   - `api/Atrium.Api/Learning/LearnContracts.cs`: `LearnPageDto` already has `IReadOnlyList<Guid> AnalogyConceptIds`.
   - `api/Atrium.Api/Learning/LearnHarnessService.cs`: `publish_textbook_page` already accepts and persists `analogyConceptIds`.
   - `api/Atrium.Api/Learning/LearnSessionService.cs:342-350`: `DeleteSessionAsync(Guid userId, Guid sessionId, bool removeGraphLinks, CancellationToken ct)` already accepts `bool removeGraphLinks` (currently `_ = removeGraphLinks;` stub waiting for Milestone 3!).
   - `web/src/components/LearningPage.tsx:106`: `export type LearningSubTab = 'curriculums' | 'sessions' | 'review';` (extend with `'graph'`).
   - `api/Atrium.Api/Learning/LearningService.cs`: `ComputeEffectiveMasteryPercent(decimal rawMasteryPercent, DateTimeOffset? nextReviewAt, DateTimeOffset now)` implements Atrium's canonical decay formula (`raw * max(0.35, exp(-0.04 * overdueDays))`) — reuse it verbatim for `KnowledgeConcept` effective mastery!
   - `api/Atrium.Api/Knowledge/ArtifactTextService.cs:135-190`: `ArtifactTextBackfillService` is the exact `BackgroundService` + config-gate (`Atrium:Knowledge:EnableBackfill`) pattern to mirror for `KnowledgeGraphExtractionWorker`.
   - `api/Atrium.Api/Chat/AiConfigService.cs` & `api/Atrium.Api/Data/Entities/UserPreferences.cs`: `DefaultVisionModelId` (with household AI sharing fallback from `CallerPreferences` → `OwnerPreferences`) is the exact pattern to mirror for `DefaultFastModelId`.
   - `api/Atrium.Api/Endpoints/NoteEndpoints.cs` & `web/src/components/NotePropertiesBar.tsx`: `AllowAgentRead` / `EffectiveAllowAgentRead` inheritance (`Note` → `NoteFolder` ancestor chain) is the exact pattern to mirror for `SyncToKnowledgeGraph` / `EffectiveSyncToKnowledgeGraph`.
3. **Environment & Verification Commands:**
   - **Backend (.NET 10):** `dotnet test api/Atrium.sln --no-restore` (run `dotnet restore api/Atrium.sln` once in a new worktree). All warnings are treated as errors (`Directory.Build.props`) — zero warnings allowed. Migrations are single-file `.cs` classes (no `.Designer.cs`) with `[DbContext(typeof(AppDbContext))]` and `[Migration("...")]`; `MigrationModelTests.NpgsqlModel_HasNoPendingModelChanges_AgainstMigrationSnapshot()` verifies snapshot parity! Remember SQLite tests cannot `ORDER BY` `DateTimeOffset` in SQL — always sort `DateTimeOffset` in memory after `ToListAsync()`.
   - **Python (`plot-runner`):** `python3 -m unittest plot-runner/test_plot_runner.py` (10 passed, 1 skipped locally if host lacks `matplotlib`).
   - **Frontend TypeScript & Build:** `npm --prefix web run typecheck && npm --prefix web run build` (0 errors).
   - **Frontend Node Tests:** System `/usr/bin/node` may be v20; run Node tests using `/home/andrish/.local/bin/node` (v26.8.1, supports native `.ts` imports):
     `cd web && /home/andrish/.local/bin/node --test tests/knowledge-graph.test.mjs tests/learn-harness.test.mjs tests/learning-core.test.mjs tests/mobile-ui.test.mjs tests/note-citations.test.mjs tests/explainer-and-svg.test.mjs tests/note-wikilinks.test.mjs`
     *(Note: `web/tests/markdown-notes.test.mjs` has a pre-existing `.css` ESM import failure on `main` and is out of scope.)*

---

## Global Constraints

- **Strict per-user isolation:** Every new table (`knowledge_concepts`, `knowledge_concept_tombstones`, `knowledge_edges`, `knowledge_source_links`, `knowledge_extraction_jobs`) filters strictly by `UserId == userId` on every query and mutation.
- **Strict privacy (`AllowAgentRead == true`):** Notes or folders with `EffectiveAllowAgentRead == false` MUST NEVER be extracted into the Knowledge Graph regardless of `AutoExtractNotesToGraph` or `SyncToKnowledgeGraph`, and PAT endpoints (`learning:read`) MUST NEVER expose `KnowledgeSourceLink` metadata pointing to private (`AllowAgentRead == false`) notes.
- **Opt-in by default for Notes:** `UserPreferences.AutoExtractNotesToGraph` defaults to `false`; `NoteFolder.SyncToKnowledgeGraph` and `Note.SyncToKnowledgeGraph` default to `null` (inherit parent folder → global default).
- **Manual curation & tombstone protection:** Background extraction MUST respect `KnowledgeConceptTombstone` (never resurrect deleted slugs), `KnowledgeEdge.IsSuppressed` (never recreate deleted AI edges), `KnowledgeConcept.AliasesJson` (map merged aliases to the surviving target concept), `KnowledgeConcept.IsManuallyEdited` (never overwrite user-edited name/domain/summary), and `KnowledgeConcept.MasteryOverride` (never overwrite user's mastery override).
- **Non-blocking background extraction:** Graph extraction runs asynchronously in `KnowledgeGraphExtractionWorker` (bounded concurrency 1–2 jobs, exponential retry up to 3 attempts), never blocking chat or Learn SSE streams. Worker is gated by `Atrium:Learning:EnableGraphExtractionWorker` (default `true`; tests disable it and drive `KnowledgeGraphExtractor` deterministically).
- **Cross-domain analogy integrity:** `query_knowledge_graph(mode="analogies")` returns ONLY concepts with `EffectiveMastery >= 70` in **domains distinct from `currentDomain`** (and distinct from matched seed concepts' domains).
- **UI & Packaging:** Only add `d3-force` (and `@types/d3-force`) as a new npm dependency — zero external CDNs; `MobileTabBar.tsx` stays strictly at 5 slots (`Day`, `Calendar`, `Uni`, `Notes`, `AI`); all modals use `<dialog className="atrium-dialog ...">` with `closedby="any"` + `attachClosedByFallback`; follow `docs/design/style-guide.md` and `web/tests/mobile-ui.test.mjs` constraints.
- **Backward compatibility:** Existing `/api/notes/...`, `/api/ai/...`, `/api/learning/...`, `/api/learn/...`, `/api/university/...`, `/api/quizzes/...`, and `/mcp` endpoints and tests remain 100% backward-compatible.

## Review Focus

- **Private note leakage & revocation:** A note with `AllowAgentRead == false` (directly or inherited from a private folder) must never enqueue or extract into the graph even when `AutoExtractNotesToGraph = true` or `Note.SyncToKnowledgeGraph = true`; flipping `AllowAgentRead` from `true` to `false` (or toggling `SyncToKnowledgeGraph` off) on a previously synced note must immediately remove its `KnowledgeSourceLink` rows and prune unreferenced non-manual concepts (pinned in Tasks 2 & 3).
- **Extraction vs. manual curation conflict:** After a user renames a concept (`IsManuallyEdited = true`), sets `MasteryOverride`, deletes a concept (tombstone), deletes an AI edge (`IsSuppressed = true`), or merges `A → B` (adding `A` to `B.AliasesJson`), running `KnowledgeGraphExtractor` again on content mentioning those exact terms must not resurrect deleted nodes/edges, must route `A` to `B`, and must preserve manual fields and mastery override (pinned in Task 3).
- **Concept merge edge & link collisions:** Merging `Concept A` into `Concept B` when both share edges to `Concept C` (same `RelationType`), have an edge `A → B` (would become a self-loop), or share the same `KnowledgeSourceLink` must drop self-loops and deduplicate edges/source links cleanly without unique-constraint `500` errors, without creating a tombstone for `A` (pinned in Task 2).
- **Cross-domain analogy filtering:** `query_knowledge_graph(mode="analogies", topic="Backpropagation", currentDomain="Deep Learning")` must exclude concepts in `"Deep Learning"` (case-insensitive) and concepts with `EffectiveMastery < 70` (including concepts whose raw mastery is 75% but decayed below 70%!), returning only high-mastery concepts from distinct domains (pinned in Task 2).
- **Learn session delete `removeGraphLinks` behavior:** `DELETE /api/learn/sessions/{id}?removeGraphLinks=false` preserves extracted concepts/provenance; `removeGraphLinks=true` removes that session's `KnowledgeSourceLink` rows and prunes non-manual concepts with zero remaining links while preserving concepts still linked to another note/quiz/session or marked `IsManual` (pinned in Task 2).
- **Household AI sharing for `DefaultFastModelId`:** A household member using owner AI config (`UsingOwnerConfig == true`) resolves `DefaultFastModelId` from caller preference → owner `DefaultFastModelId` → effective `DefaultAiModelId` without exposing owner provider URLs/API keys in `GET /api/ai/config` (pinned in Task 1).

---

## File Structure

### Backend (`api/Atrium.Api/`)
- Create: `Data/Entities/KnowledgeConcept.cs`, `Data/Entities/KnowledgeConceptTombstone.cs`, `Data/Entities/KnowledgeEdge.cs`, `Data/Entities/KnowledgeSourceLink.cs`, `Data/Entities/KnowledgeExtractionJob.cs`
- Modify: `Data/Entities/UserPreferences.cs`, `Data/Entities/NoteFolder.cs`, `Data/Entities/Note.cs`, `Data/AppDbContext.cs`
- Create: `Data/Migrations/20261212120000_AddKnowledgeGraphAndNoteSync.cs` (+ update `Data/Migrations/AppDbContextModelSnapshot.cs`)
- Modify: `Chat/AiConfigContracts.cs`, `Chat/AiConfigService.cs`, `Endpoints/AiConfigEndpoints.cs`
- Create: `Learning/KnowledgeGraphContracts.cs`, `Learning/KnowledgeGraphService.cs`, `Learning/KnowledgeGraphExtractor.cs`, `Learning/KnowledgeGraphExtractionWorker.cs`
- Create: `Endpoints/KnowledgeGraphEndpoints.cs`
- Modify: `Notes/NoteContracts.cs`, `Endpoints/NoteEndpoints.cs`, `Learning/LearnContracts.cs`, `Learning/LearnSessionService.cs`, `Learning/LearnHarnessService.cs`, `Learning/MasteryService.cs`, `Chat/OpenAiChatService.cs`, `Mcp/AtriumMcpTools.cs`, `Program.cs`

### Frontend (`web/`)
- Modify: `web/package.json`, `web/package-lock.json` (add `d3-force`, `@types/d3-force`)
- Modify: `web/src/types/atrium.ts`, `web/src/lib/aiConfigClient.ts`, `web/src/lib/notesClient.ts`, `web/src/lib/learnClient.ts`
- Create: `web/src/lib/knowledgeGraphClient.ts`, `web/src/lib/knowledgeGraphHelpers.ts`
- Create: `web/src/components/KnowledgeMapView.tsx`
- Modify: `web/src/components/LearnWorkspace.tsx`, `web/src/components/LearningPage.tsx`, `web/src/components/NotePropertiesBar.tsx`, `web/src/components/NotesSidebar.tsx`, `web/src/components/NotesPage.tsx`, `web/src/components/AccountPage.tsx`, `web/src/components/CommandPalette.tsx`, `web/src/App.tsx`, `web/src/styles.css`

### Tests
- Modify: `api/Atrium.Api.Tests/MigrationModelTests.cs`, `api/Atrium.Api.Tests/AiConfigAndAttachmentsTests.cs`, `api/Atrium.Api.Tests/KnowledgeAndMcpTests.cs`
- Create: `api/Atrium.Api.Tests/KnowledgeGraphServiceTests.cs`, `api/Atrium.Api.Tests/KnowledgeGraphExtractionTests.cs`, `api/Atrium.Api.Tests/KnowledgeGraphToolsAndMcpTests.cs`
- Create: `web/tests/knowledge-graph.test.mjs`

---

### Task 1: Knowledge Graph Schema, Note Sync Flags, `DefaultFastModelId` AI Slot & EF Migration

**Files:**
- Create: `api/Atrium.Api/Data/Entities/KnowledgeConcept.cs`
- Create: `api/Atrium.Api/Data/Entities/KnowledgeConceptTombstone.cs`
- Create: `api/Atrium.Api/Data/Entities/KnowledgeEdge.cs`
- Create: `api/Atrium.Api/Data/Entities/KnowledgeSourceLink.cs`
- Create: `api/Atrium.Api/Data/Entities/KnowledgeExtractionJob.cs`
- Modify: `api/Atrium.Api/Data/Entities/UserPreferences.cs`
- Modify: `api/Atrium.Api/Data/Entities/NoteFolder.cs`
- Modify: `api/Atrium.Api/Data/Entities/Note.cs`
- Modify: `api/Atrium.Api/Data/AppDbContext.cs`
- Create: `api/Atrium.Api/Data/Migrations/20261212120000_AddKnowledgeGraphAndNoteSync.cs`
- Modify: `api/Atrium.Api/Data/Migrations/AppDbContextModelSnapshot.cs`
- Modify: `api/Atrium.Api/Chat/AiConfigContracts.cs`
- Modify: `api/Atrium.Api/Chat/AiConfigService.cs`
- Modify: `api/Atrium.Api/Endpoints/AiConfigEndpoints.cs`
- Test: `api/Atrium.Api.Tests/MigrationModelTests.cs`, `api/Atrium.Api.Tests/AiConfigAndAttachmentsTests.cs`

**Interfaces:**
- Consumes: Existing `AppDbContext`, `UserPreferences`, `AiModel`, `NoteFolder`, `Note`, `AiConfigService`.
- Produces:
  - Entities & `DbSet`s on `AppDbContext`:
    - `KnowledgeConcept`: `Id`, `UserId`, `CanonicalName` (`max 160`), `Slug` (`max 160`), `AliasesJson` (`text`, default `"[]"`), `Domain` (`max 120`, default `"General"`), `Summary` (`text`, default `""`), `MasteryScore` (`decimal(5,2)`, default `0m`), `MasteryOverride` (`decimal(5,2)?`), `Confidence` (`decimal(4,3)`, default `0.500m`, `.ValueGeneratedNever()`), `ExposureCount` (`int`, default `1`, `.ValueGeneratedNever()`), `IsManuallyEdited` (`bool`, default `false`), `IsManual` (`bool`, default `false`), `LastReviewedAt` (`DateTimeOffset?`), `NextReviewAt` (`DateTimeOffset?`), `CreatedAt`, `UpdatedAt`. Unique index `ix_knowledge_concepts_user_slug` on `(UserId, Slug)`; index `ix_knowledge_concepts_user_domain` on `(UserId, Domain)`.
    - `KnowledgeConceptTombstone`: `Id`, `UserId`, `Slug` (`max 160`), `CanonicalName` (`max 160`), `DeletedAt`. Unique index `ix_knowledge_concept_tombstones_user_slug` on `(UserId, Slug)`.
    - `KnowledgeEdge`: `Id`, `UserId`, `SourceConceptId`, `TargetConceptId`, `RelationType` (`max 32`), `Rationale` (`text?`), `Weight` (`decimal(4,2)`, default `1.00m`, `.ValueGeneratedNever()`), `IsManual` (`bool`, default `false`), `IsSuppressed` (`bool`, default `false`), `CreatedAt`, `UpdatedAt`. Unique index `ix_knowledge_edges_user_src_tgt_type` on `(UserId, SourceConceptId, TargetConceptId, RelationType)`. Both `SourceConceptId` and `TargetConceptId` FK → `KnowledgeConcepts.Id` with `DeleteBehavior.Cascade`.
    - `KnowledgeSourceLink`: `Id`, `UserId`, `ConceptId`, `SourceKind` (`max 32`), `SourceId` (`Guid`), `SourceLabel` (`max 240`), `CreatedAt`. Unique index `ix_knowledge_source_links_user_concept_source` on `(UserId, ConceptId, SourceKind, SourceId)`; lookup index `ix_knowledge_source_links_user_source` on `(UserId, SourceKind, SourceId)`. `ConceptId` FK → `KnowledgeConcepts.Id` with `DeleteBehavior.Cascade`.
    - `KnowledgeExtractionJob`: `Id`, `UserId`, `SourceKind` (`max 32`), `SourceId` (`Guid`), `ContentHash` (`max 64`), `Status` (`max 24`, default `"pending"`), `Attempts` (`int`, default `0`), `LastError` (`text?`), `NextRetryAt` (`DateTimeOffset?`), `CreatedAt`, `UpdatedAt`. Indexes `ix_knowledge_extraction_jobs_status_retry` on `(Status, NextRetryAt, CreatedAt)` and `ix_knowledge_extraction_jobs_user_source` on `(UserId, SourceKind, SourceId)`.
  - Additions to existing entities:
    - `UserPreferences`: `Guid? DefaultFastModelId` (FK → `AiModels.Id`, `SetNull`), `AiModel? DefaultFastModel`, `bool AutoExtractNotesToGraph` (default `false`).
    - `NoteFolder`: `bool? SyncToKnowledgeGraph`.
    - `Note`: `bool? SyncToKnowledgeGraph`.
  - AI Config updates:
    - `AiConfigResponse` appends optional `Guid? DefaultFastModelId = null`.
    - `UpdateAiDefaultsRequest` appends optional `Guid? DefaultFastModelId = null`.
    - `AiConfigService.ResolveFastModelAsync(Guid userId, CancellationToken ct)` → `Task<ResolvedChatModelResult>` resolving `CallerPreferences.DefaultFastModelId` → (if `UsingOwnerConfig`) `OwnerPreferences.DefaultFastModelId` → `ResolveModelAsync(userId, requestedModelId: null, requiresVision: false, ct)` (fallback to default chat model!).

- [ ] **Step 1: Write failing tests in `MigrationModelTests.cs` and `AiConfigAndAttachmentsTests.cs`**

1. In `api/Atrium.Api.Tests/MigrationModelTests.cs`:
   - Extend `IdempotentMigrationScript_ContainsCalendarsAndEventsTablesAndIndexes` to assert `20261212120000_AddKnowledgeGraphAndNoteSync`, `CREATE TABLE knowledge_concepts`, `CREATE TABLE knowledge_concept_tombstones`, `CREATE TABLE knowledge_edges`, `CREATE TABLE knowledge_source_links`, `CREATE TABLE knowledge_extraction_jobs`, `ix_knowledge_concepts_user_slug`, `ix_knowledge_concept_tombstones_user_slug`, `ix_knowledge_edges_user_src_tgt_type`, `ix_knowledge_source_links_user_concept_source`, `ix_knowledge_extraction_jobs_status_retry`, `default_fast_model_id`, `auto_extract_notes_to_graph`, and `sync_to_knowledge_graph`.
   - Add `KnowledgeGraphSchema_EnforcesUniqueConstraintsCascadeAndDefaults` testing SQLite `EnsureCreatedAsync`: unique `(UserId, Slug)`, unique `(UserId, SourceConceptId, TargetConceptId, RelationType)`, cascade delete of `KnowledgeConcept` removing its `KnowledgeEdge`s and `KnowledgeSourceLink`s, and `SetNull` on `UserPreferences.DefaultFastModelId` when `AiModel` is deleted.
2. In `api/Atrium.Api.Tests/AiConfigAndAttachmentsTests.cs`:
   - Add `DefaultFastModelId_SavesResolvesAndFallsBack_IncludingHouseholdSharing`: configure 2 models (`Pro` as `DefaultModelId`, `Mini` as `DefaultFastModelId`), verify `GET /api/ai/config` returns `DefaultFastModelId == Mini.Id`, `ResolveFastModelAsync` resolves `Mini`, clearing `DefaultFastModelId` falls back to `Pro`, and a household member with `UsingOwnerConfig == true` inherits the owner's `DefaultFastModelId` without seeing owner provider URLs/API keys.

- [ ] **Step 2: Run tests to verify they fail**

Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --no-restore --filter "MigrationModelTests|AiConfigAndAttachmentsTests"`
Expected: FAIL.

- [ ] **Step 3: Implement the 5 new entities, entity updates, `AppDbContext`, migration `20261212120000_AddKnowledgeGraphAndNoteSync`, snapshot, and `DefaultFastModelId` wiring**

- Remember to use `.ValueGeneratedNever()` alongside `.HasDefaultValue(...)` on non-zero numeric defaults (`Confidence = 0.500m`, `ExposureCount = 1`, `Weight = 1.00m`) so EF Core never overwrites explicit `0` values with DB defaults.
- In `AiConfigEndpoints.cs` (`PUT /api/ai/defaults`), validate `request.DefaultFastModelId` belongs to `effectiveConfigUserId` (matching `DefaultModelId` / `DefaultVisionModelId` validation!).
- In `AiConfigService.GetConfigAsync` and `ResolveFastModelAsync`, support household sharing cleanly just like `DefaultVisionModelId`.

- [ ] **Step 4: Run migration, AI config, and full test suite**

Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --no-restore --filter "MigrationModelTests|AiConfigAndAttachmentsTests|HouseholdInvitesAndMembersTests"`
Run: `dotnet test api/Atrium.sln --no-restore`
Expected: PASS with 0 warnings.

- [ ] **Step 5: Commit**

```bash
git add api/Atrium.Api/Data api/Atrium.Api/Chat api/Atrium.Api/Endpoints/AiConfigEndpoints.cs api/Atrium.Api.Tests/MigrationModelTests.cs api/Atrium.Api.Tests/AiConfigAndAttachmentsTests.cs
git commit -m "feat(graph): add Knowledge Graph schema, note sync flags, and DefaultFastModelId AI slot"
```

---

### Task 2: `KnowledgeGraphService`, Manual Curation Endpoints, Cross-Domain Analogy Query Engine & Note/Folder/Session Sync Hooks

**Files:**
- Create: `api/Atrium.Api/Learning/KnowledgeGraphContracts.cs`
- Create: `api/Atrium.Api/Learning/KnowledgeGraphService.cs`
- Create: `api/Atrium.Api/Endpoints/KnowledgeGraphEndpoints.cs`
- Modify: `api/Atrium.Api/Notes/NoteContracts.cs`
- Modify: `api/Atrium.Api/Endpoints/NoteEndpoints.cs`
- Modify: `api/Atrium.Api/Learning/LearnSessionService.cs`
- Modify: `api/Atrium.Api/Program.cs`
- Test: `api/Atrium.Api.Tests/KnowledgeGraphServiceTests.cs`

**Interfaces:**
- Consumes: Task 1 entities (`KnowledgeConcept`, `KnowledgeConceptTombstone`, `KnowledgeEdge`, `KnowledgeSourceLink`, `KnowledgeExtractionJob`, `Note.SyncToKnowledgeGraph`, `NoteFolder.SyncToKnowledgeGraph`, `UserPreferences.AutoExtractNotesToGraph`), `LearningService.ComputeEffectiveMasteryPercent`, `NoteEndpoints` folder privacy helpers.
- Produces:
  - `KnowledgeGraphConstants`:
    - `RelationTypes`: `"prerequisite"`, `"builds_on"`, `"contrasts_with"`, `"analogy_to"`, `"part_of"`, `"related"`
    - `SourceKinds`: `"learn_session"`, `"note"`, `"uni_course"`, `"uni_item"`, `"learning_curriculum"`, `"learning_topic"`, `"quiz"`
    - `ExtractionSourceKinds`: `"learn_session"`, `"note"`, `"quiz_attempt"`
    - `JobStatuses`: `"pending"`, `"running"`, `"done"`, `"failed"`
    - `AnalogyMinMastery = 70m`
  - `KnowledgeGraphContracts.cs`:
    - `KnowledgeConceptSummaryDto(Guid Id, string CanonicalName, string Slug, IReadOnlyList<string> Aliases, string Domain, string Summary, decimal MasteryScore, decimal? MasteryOverride, decimal EffectiveMastery, decimal Confidence, int ExposureCount, bool IsManuallyEdited, bool IsManual, bool IsDueForReview, DateTimeOffset? LastReviewedAt, DateTimeOffset? NextReviewAt, int Degree, DateTimeOffset UpdatedAt)`
    - `KnowledgeEdgeDto(Guid Id, Guid SourceConceptId, string SourceName, Guid TargetConceptId, string TargetName, string RelationType, string? Rationale, decimal Weight, bool IsManual, DateTimeOffset CreatedAt)`
    - `KnowledgeSourceLinkDto(Guid Id, string SourceKind, Guid SourceId, string SourceLabel, DateTimeOffset CreatedAt)`
    - `KnowledgeConceptDetailDto(KnowledgeConceptSummaryDto Concept, IReadOnlyList<KnowledgeEdgeDto> IncomingEdges, IReadOnlyList<KnowledgeEdgeDto> OutgoingEdges, IReadOnlyList<KnowledgeSourceLinkDto> SourceLinks)`
    - `KnowledgeConceptTombstoneDto(Guid Id, string Slug, string CanonicalName, DateTimeOffset DeletedAt)`
    - `KnowledgeGraphSettingsDto(bool AutoExtractNotesToGraph, int PendingJobsCount, int FailedJobsCount, int TombstoneCount)`
    - `KnowledgeGraphSnapshotDto(IReadOnlyList<KnowledgeConceptSummaryDto> Nodes, IReadOnlyList<KnowledgeEdgeDto> Edges, IReadOnlyList<string> Domains, KnowledgeGraphSettingsDto Settings)`
    - `KnowledgeGraphQueryResultDto(string Mode, string Topic, string? CurrentDomain, IReadOnlyList<KnowledgeGraphQueryHitDto> Hits)` where `KnowledgeGraphQueryHitDto(Guid ConceptId, string CanonicalName, string Domain, string Summary, decimal EffectiveMastery, bool IsDueForReview, string? MatchReason, IReadOnlyList<string> ConnectedVia)`
    - Requests: `CreateKnowledgeConceptRequest`, `UpdateKnowledgeConceptRequest`, `CreateKnowledgeEdgeRequest`, `UpdateKnowledgeGraphSettingsRequest`, `SyncNotesToGraphRequest(IReadOnlyList<Guid>? NoteIds = null, IReadOnlyList<Guid>? FolderIds = null, bool AllOptedIn = false)`
  - `KnowledgeGraphService`:
    - `public static string NormalizeSlug(string input)` — lowercases, trims, replaces non-alphanumeric runs with `-`, trims `-`, truncates to 160 chars.
    - `public static decimal ComputeEffectiveConceptMastery(KnowledgeConcept c, DateTimeOffset now)` — returns `Math.Clamp(c.MasteryOverride.Value, 0m, 100m)` when `c.MasteryOverride.HasValue`, else `LearningService.ComputeEffectiveMasteryPercent(c.MasteryScore, c.NextReviewAt, now)`.
    - `public static bool ComputeEffectiveNoteGraphSync(Note note, IReadOnlyDictionary<Guid, NoteFolder> folderMap, bool globalAutoExtract, bool effectiveAllowAgentRead)` — returns `false` if `!effectiveAllowAgentRead`; otherwise walks `note.SyncToKnowledgeGraph` → `folder.SyncToKnowledgeGraph` → parent folder chain → `globalAutoExtract`.
    - `GetSnapshotAsync(ClaimsPrincipal principal, bool enforceAgentPrivacy, string? domain, string? query, string? masteryBand, CancellationToken ct)`
    - `GetConceptDetailAsync(ClaimsPrincipal principal, bool enforceAgentPrivacy, Guid conceptId, CancellationToken ct)` (for PATs, filters out `KnowledgeSourceLink` rows whose `SourceKind == "note"` references an `AllowAgentRead == false` note!)
    - `QueryGraphAsync(ClaimsPrincipal principal, bool enforceAgentPrivacy, string topic, string mode, string? currentDomain, int maxResults, CancellationToken ct)`:
      - `mode == "mastery"`: matches `CanonicalName`, `Slug`, `AliasesJson`, `Domain`, `Summary` against tokenized `topic` terms; returns top `maxResults` sorted by match score then `ExposureCount`.
      - `mode == "prerequisites"`: finds seed concepts matching `topic`, runs cycle-safe 2-hop BFS along incoming `prerequisite` and `builds_on` edges (`edge.TargetConceptId == curr`), returns prerequisite concepts sorted by `EffectiveMastery` ascending (weakest foundations first).
      - `mode == "analogies"`: filters user's concepts to `EffectiveMastery >= 70m` AND `!string.Equals(Domain, currentDomain, StringComparison.OrdinalIgnoreCase)` AND excludes any domain belonging to matched seed concepts of `topic`. Ranks candidates by: (1) existing `analogy_to` edge to a matched seed concept (+100), (2) shared structural relation/summary token overlap with `topic` (+20 per token hit), (3) `EffectiveMastery` + `Confidence` tiebreaker. Returns top `Math.Clamp(maxResults, 1, 12)` (default `8`).
    - Manual curation: `CreateConceptAsync`, `UpdateConceptAsync`, `MergeConceptsAsync`, `DeleteConceptAsync`, `ListTombstonesAsync`, `RestoreTombstoneAsync`, `CreateEdgeAsync`, `DeleteEdgeAsync`, `GetSettingsAsync`, `UpdateSettingsAsync`, `SyncNotesAsync`.
    - Provenance helper: `RemoveSourceProvenanceAndPruneAsync(Guid userId, string sourceKind, Guid sourceId, CancellationToken ct)` — deletes `KnowledgeSourceLink` rows matching `(userId, sourceKind, sourceId)`, cancels any `pending` `KnowledgeExtractionJob`s for that source, and deletes any `KnowledgeConcept` of `userId` where `!IsManual && !IsManuallyEdited`, remaining `KnowledgeSourceLink` count == `0`, and remaining manual `KnowledgeEdge` count == `0`.
    - Job enqueue helper (shared with Task 3): `EnqueueExtractionJobAsync(Guid userId, string sourceKind, Guid sourceId, string contentHash, CancellationToken ct)` — skips if an existing `pending`, `running`, or `done` job already matches `(userId, sourceKind, sourceId, contentHash)`; updates `pending` job's `ContentHash` if content changed; saves and signals `KnowledgeGraphExtractionSignal` (optional singleton registered in Task 3).
  - `Endpoints/KnowledgeGraphEndpoints.cs` mapped under `/api/learning/graph` in `Program.cs`:
    - `GET /api/learning/graph` (`HumanOrAgentPolicy`, requires `learning:read` for PAT)
    - `GET /api/learning/graph/concepts/{id:guid}` (`HumanOrAgentPolicy`, requires `learning:read` for PAT)
    - `GET /api/learning/graph/query` (`HumanOrAgentPolicy`, requires `learning:read` for PAT)
    - `POST /api/learning/graph/concepts`, `PATCH /api/learning/graph/concepts/{id:guid}`, `POST /api/learning/graph/concepts/{sourceId:guid}/merge/{targetId:guid}`, `DELETE /api/learning/graph/concepts/{id:guid}` (`HumanJwtOnlyPolicy`)
    - `POST /api/learning/graph/edges`, `DELETE /api/learning/graph/edges/{id:guid}` (`HumanJwtOnlyPolicy`)
    - `GET /api/learning/graph/tombstones`, `DELETE /api/learning/graph/tombstones/{id:guid}` (`HumanJwtOnlyPolicy`)
    - `GET /api/learning/graph/settings`, `PUT /api/learning/graph/settings`, `POST /api/learning/graph/sync-notes` (`HumanJwtOnlyPolicy`)
  - `LearnSessionService.DeleteSessionAsync`: when `removeGraphLinks == true`, calls `knowledgeGraphService.RemoveSourceProvenanceAndPruneAsync(userId, KnowledgeGraphConstants.SourceLearnSession, sessionId, ct)`!
  - `NoteContracts.cs` & `NoteEndpoints.cs`:
    - Add optional `bool? SyncToKnowledgeGraph = null` and `bool EffectiveSyncToKnowledgeGraph = false` to `NoteFolderDto`, `NoteSummaryDto`, `NoteDetailDto`.
    - Add optional `bool? SyncToKnowledgeGraph = null` and `bool ClearSyncToKnowledgeGraph = false` to `UpdateNoteFolderRequest` and `UpdateNoteRequest` (plus `bool? SyncToKnowledgeGraph = null` on `CreateNoteRequest` and `CreateNoteFolderRequest`).
    - On Note create/update/delete and Folder `SyncToKnowledgeGraph`/`AllowAgentRead` update: enqueue `KnowledgeExtractionJob("note", note.Id, note.ContentHash)` when `EffectiveSyncToKnowledgeGraph == true`, and call `RemoveSourceProvenanceAndPruneAsync(userId, "note", note.Id, ct)` whenever a note becomes excluded or deleted!

- [ ] **Step 1: Write failing tests in `api/Atrium.Api.Tests/KnowledgeGraphServiceTests.cs`**

Cover 6 tests:
1. `ConceptsAndEdges_Crud_Rename_MasteryOverride_Tombstone_AndEdgeSuppression`: create 2 concepts + AI edge + manual edge; rename concept (`IsManuallyEdited == true`, old slug preserved in `Aliases`), set/clear `MasteryOverride`, delete manual edge (hard-deleted) vs AI edge (`IsSuppressed == true`), delete concept (creates `KnowledgeConceptTombstone`), restore tombstone via `DELETE /api/learning/graph/tombstones/{id}`.
2. `MergeConcepts_DeduplicatesConflictingEdgesAndLinks_DropsSelfLoops_AndDoesNotTombstone`: create Concepts A, B, C with `A -> B`, `A -> C (prerequisite)`, `B -> C (prerequisite)`, shared `KnowledgeSourceLink` on A & B, and unique link on A; merge `A -> B`; assert `200`, A deleted with NO tombstone, `A`'s slug/name in `B.Aliases`, single `B -> C (prerequisite)` edge, zero self-loops, both distinct source links on B, no duplicate constraint error.
3. `QueryGraph_AnalogiesExcludesSameDomainAndLowMastery_AndPrerequisitesTraversesTwoHops`: seed Calculus (`Chain Rule` 90%, `Backpropagation` 30% in `Deep Learning` with `prerequisite` from `Chain Rule` and `Derivatives` 50% `prerequisite` of `Chain Rule`), Physics (`Fluid Pressure` 88%, `Optics` 75% overdue decaying to `< 70%`), and `Deep Learning` (`Gradient Descent` 95%). Assert:
   - `mode="analogies", topic="Backpropagation", currentDomain="Deep Learning"` returns `Fluid Pressure` (88%, Physics) and `Chain Rule` (90%, Calculus), and EXCLUDES `Gradient Descent` (same domain) and `Optics` (decayed `< 70%`).
   - `mode="prerequisites", topic="Backpropagation"` returns `Derivatives` (50%) and `Chain Rule` (90%) ordered weakest-first.
4. `NoteAndFolderSyncInheritance_NeverSyncsPrivateNotes_AndPrunesWhenRevoked`: create Folder (`SyncToKnowledgeGraph = true`), Note 1 (`AllowAgentRead = true`), Note 2 (`AllowAgentRead = false`). Assert Note 1 enqueues a `KnowledgeExtractionJob` and Note 2 does NOT (even if `Note2.SyncToKnowledgeGraph = true`). Seed a non-manual concept linked only to Note 1; flip Note 1 `AllowAgentRead = false` (or `SyncToKnowledgeGraph = false`); assert Note 1's `KnowledgeSourceLink` and unreferenced concept are immediately pruned.
5. `DeleteLearnSession_RemoveGraphLinksTruePrunesOnlyOrphanedNonManualConcepts`: seed LearnSession linked to Concept X (only this session, non-manual), Concept Y (this session + a Note), and Concept Z (only this session, `IsManual = true`). Test `removeGraphLinks=false` preserves all 3; on a second session, test `removeGraphLinks=true` deletes Concept X while keeping Concept Y and Concept Z intact.
6. `GraphEndpoints_EnforceUserIsolation_AndPatScopesAndPrivateNoteLinks`: User 2 gets `404` on User 1's concepts; PAT without `learning:read` gets `403`; PAT with `learning:read` can `GET /api/learning/graph` and `GET /api/learning/graph/query` (with private note source links stripped) and gets `403` on mutations.

- [ ] **Step 2: Run tests to verify they fail**

Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --no-restore --filter KnowledgeGraphServiceTests`
Expected: FAIL.

- [ ] **Step 3: Implement `KnowledgeGraphContracts`, `KnowledgeGraphService`, `KnowledgeGraphEndpoints`, `LearnSessionService` provenance hook, and `NoteEndpoints` sync inheritance hooks**

Register `KnowledgeGraphService` and `app.MapKnowledgeGraphEndpoints()` in `Program.cs`. Keep all `DateTimeOffset` ordering in memory (never `OrderBy(x => x.UpdatedAt)` inside SQLite EF queries).

- [ ] **Step 4: Run focused and full backend tests**

Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --no-restore --filter "KnowledgeGraphServiceTests|LearnSessionEndpointsTests|NoteEndpointsTests|LinkedNoteEndpointsTests"`
Run: `dotnet test api/Atrium.sln --no-restore`
Expected: PASS with 0 warnings.

- [ ] **Step 5: Commit**

```bash
git add api/Atrium.Api/Learning api/Atrium.Api/Endpoints api/Atrium.Api/Notes api/Atrium.Api/Program.cs api/Atrium.Api.Tests/KnowledgeGraphServiceTests.cs
git commit -m "feat(graph): add KnowledgeGraphService, manual curation API, analogy query engine, and note sync hooks"
```

---

### Task 3: Async Extraction Pipeline (`KnowledgeGraphExtractor` + `KnowledgeGraphExtractionWorker`) & Learn/Quiz Triggers

**Files:**
- Create: `api/Atrium.Api/Learning/KnowledgeGraphExtractionSignal.cs`
- Create: `api/Atrium.Api/Learning/KnowledgeGraphExtractor.cs`
- Create: `api/Atrium.Api/Learning/KnowledgeGraphExtractionWorker.cs`
- Modify: `api/Atrium.Api/Learning/KnowledgeGraphService.cs` (signal worker on enqueue)
- Modify: `api/Atrium.Api/Learning/MasteryService.cs` (enqueue `quiz_attempt` extraction job)
- Modify: `api/Atrium.Api/Learning/LearnHarnessService.cs` (enqueue `learn_session` extraction job on page publish & session completion)
- Modify: `api/Atrium.Api/Program.cs`
- Test: `api/Atrium.Api.Tests/KnowledgeGraphExtractionTests.cs`

**Interfaces:**
- Consumes: Task 1 `KnowledgeExtractionJob`, `AiConfigService.ResolveFastModelAsync`; Task 2 `KnowledgeGraphService` (`NormalizeSlug`, `ComputeEffectiveNoteGraphSync`, `EnqueueExtractionJobAsync`).
- Produces:
  - `KnowledgeGraphExtractionSignal` (singleton wrapping `SemaphoreSlim(0, 1)` with `Signal()` and `WaitAsync(TimeSpan timeout, CancellationToken ct)` so enqueuing wakes the background worker instantly without polling lag).
  - `KnowledgeGraphExtractor` (scoped service):
    - `public static IReadOnlyList<string> ExtractWikilinkTargets(string markdown)` — extracts `[[Target]]` and `[[Target|Alias]]` targets (stripping `#heading` suffixes and skipping fenced ` ``` ` / inline `` ` `` code blocks).
    - `public async Task<int> ProcessNextPendingJobsAsync(int maxBatch, CancellationToken ct)` — claims up to `maxBatch` jobs where `Status == "pending"` and `(NextRetryAt == null || NextRetryAt <= now)`, processes each, and returns count processed.
    - `public async Task ProcessJobAsync(Guid jobId, CancellationToken ct)`:
      1. Loads source (`note`, `learn_session`, or `quiz_attempt`). For `note`, re-verifies `DeletedAt == null` and `EffectiveSyncToKnowledgeGraph == true` (if false, marks job `done` and prunes provenance without calling the LLM!).
      2. **Zero-token structural pass (Notes):** extracts `[[wikilink]]` targets and resolves owned readable target notes; if both source note and target note already map to concepts (or have clean note titles), creates structural `related` edge candidates before LLM enrichment.
      3. **LLM extraction pass:** calls `AiConfigService.ResolveFastModelAsync(userId, ct)`. If no AI model is configured, persists any structural results and marks job `done` cleanly. Otherwise calls OpenAI-compatible `POST {baseUrl}/chat/completions` (`stream: false`, using `OpenAiChatService.HttpClientName` so `TestAppFactory` fake HTTP handlers intercept it identically!) with a concise extraction system prompt + up to 12,000 chars of source text + top 40 existing user concepts `(slug, canonicalName, domain)` requesting strict JSON:
         ```json
         {
           "concepts": [{ "name": "...", "domain": "...", "summary": "..." }],
           "edges": [{ "source": "...", "target": "...", "relationType": "prerequisite|builds_on|contrasts_with|analogy_to|part_of|related", "rationale": "..." }],
           "masterySignals": [{ "concept": "...", "scorePercent": 85, "source": "quiz|learn|note" }]
         }
         ```
      4. **Deterministic upsert & protection pass:**
         - Skips any concept whose normalized slug exists in `KnowledgeConceptTombstones`.
         - Resolves existing concepts by exact `Slug` OR matching slug in `AliasesJson`.
         - Preserves `CanonicalName`, `Domain`, `Summary` when `existing.IsManuallyEdited == true`; preserves `MasteryOverride` always.
         - Blends `MasteryScore`:
           - `quiz_attempt` signal: `0.65m * signal + 0.35m * prior` (or direct `signal` if `ExposureCount == 0` / unassessed), schedules SM-2 `NextReviewAt` (`>= 85` → +5d, `60..84` → +2d, `< 60` → +1d).
           - `learn_session` signal: nudges up to at most `60m` (never lowering higher mastery).
           - `note` signal: initializes new concepts at `35m` (never altering mastery on already-assessed concepts).
         - Upserts `KnowledgeEdge`s skipping self-loops, unknown `RelationType`, and edges where `existing.IsSuppressed == true`.
         - Upserts `KnowledgeSourceLink`s (and parent course/item/curriculum/topic provenance when present).
      5. **Failure & retry handling:** on HTTP/JSON/transient failure, increments `Attempts`; if `Attempts < 3`, sets `Status = "pending"` and `NextRetryAt = now + TimeSpan.FromSeconds(30 * (1 << (Attempts - 1)))`; at `Attempts >= 3`, sets `Status = "failed"` with truncated `LastError` (max 500 chars).
  - `KnowledgeGraphExtractionWorker : BackgroundService`:
    - Checks `configuration.GetValue("Atrium:Learning:EnableGraphExtractionWorker", true)` — exits immediately when `false` (for deterministic tests).
    - Loops waiting on `signal.WaitAsync(TimeSpan.FromSeconds(30), stoppingToken)` and calling `extractor.ProcessNextPendingJobsAsync(maxBatch: 2, stoppingToken)`.
  - Hook triggers:
    - `MasteryService.RecordQuizAttemptAsync`: enqueues `("quiz_attempt", attempt.Id, contentHash)` after saving the attempt.
    - `LearnHarnessService.ExecutePublishTextbookPageAsync` and `ExecuteCompleteLearnSessionAsync`: enqueues `("learn_session", session.Id, sha256(pages))`.

- [ ] **Step 1: Write failing tests in `api/Atrium.Api.Tests/KnowledgeGraphExtractionTests.cs`**

Set `Atrium:Learning:EnableGraphExtractionWorker = "false"` in test host config and drive `KnowledgeGraphExtractor.ProcessNextPendingJobsAsync` deterministically with a fake `OpenAiChatService.HttpClientName` handler. Cover 5 tests:
1. `ExtractFromLearnSessionAndQuiz_UsesFastModel_UpsertsConceptsEdgesAndMastery`: configure `Pro` (`DefaultModelId`) and `Mini` (`DefaultFastModelId`); complete a Learn session and submit a Quiz attempt; run `ProcessNextPendingJobsAsync`; assert HTTP request payload used `"model": "mini"` (NOT `"pro"`), concepts & edges & `KnowledgeSourceLink`s persisted, quiz mastery updated properly, and Learn completion capped at `<= 60%`.
2. `Extraction_RespectsTombstones_SuppressedEdges_MergedAliases_AndManualLocks`: pre-seed tombstoned slug `"deleted-idea"`, suppressed AI edge `A -> B`, merged alias `"old-name"` on concept `B`, and manually edited concept `C` (`IsManuallyEdited = true`, `MasteryOverride = 92`). Run extraction returning all four; assert `"deleted-idea"` is NOT recreated, `A -> B` stays suppressed, `"old-name"` merges into `B` instead of creating a duplicate, and `C`'s name/summary/override remain untouched.
3. `NoteExtraction_ParsesWikilinksZeroToken_AndSkipsPrivateNoteIfRevokedBeforeRun`: enqueue an opted-in note containing `[[Target Note|alias]]` (skipping `` `[[Ignored]]` ``); verify `ExtractWikilinkTargets` + structural edge creation; also verify that if `AllowAgentRead` is flipped to `false` before the worker runs, the job completes without calling the LLM or creating concepts.
4. `Extraction_RetriesWithBackoff_AndMarksFailedAfterThreeAttempts`: fake HTTP handler returns `503` three times; advance fake `TimeProvider` across retry windows; assert `Attempts == 1` (`pending`), `2` (`pending`), `3` (`failed`, `LastError` populated).
5. `DuplicateContentHash_IsDedupedWithoutSecondLlmCall`: saving the same note twice with identical content creates only 1 completed job and triggers 1 LLM call.

- [ ] **Step 2: Run tests to verify they fail**

Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --no-restore --filter KnowledgeGraphExtractionTests`
Expected: FAIL.

- [ ] **Step 3: Implement `KnowledgeGraphExtractionSignal`, `KnowledgeGraphExtractor`, `KnowledgeGraphExtractionWorker`, and wire triggers in `MasteryService`, `LearnHarnessService`, `KnowledgeGraphService`, and `Program.cs`**

Ensure `KnowledgeGraphExtractor` uses `ILoggerMessage` source-generated logs (no `CA1848` warnings) and wraps `JsonDocument` parsing defensively (handling markdown-fenced ```` ```json ... ``` ```` LLM outputs cleanly).

- [ ] **Step 4: Run focused and full backend tests**

Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --no-restore --filter "KnowledgeGraphExtractionTests|KnowledgeGraphServiceTests|LearnHarnessServiceTests|MasteryAndQuizAttemptsTests"`
Run: `dotnet test api/Atrium.sln --no-restore`
Expected: PASS with 0 warnings.

- [ ] **Step 5: Commit**

```bash
git add api/Atrium.Api/Learning api/Atrium.Api/Program.cs api/Atrium.Api.Tests/KnowledgeGraphExtractionTests.cs
git commit -m "feat(graph): add async KnowledgeGraphExtractor pipeline, worker, and session/quiz/note triggers"
```

---

### Task 4: `query_knowledge_graph` Tool in Learn Harness, General Chat & `/mcp`, Plus Hydrated `AnalogyConcepts` on `LearnPageDto`

**Files:**
- Modify: `api/Atrium.Api/Learning/LearnContracts.cs`
- Modify: `api/Atrium.Api/Learning/LearnSessionService.cs`
- Modify: `api/Atrium.Api/Learning/LearnHarnessService.cs`
- Modify: `api/Atrium.Api/Chat/OpenAiChatService.cs`
- Modify: `api/Atrium.Api/Mcp/AtriumMcpTools.cs`
- Modify: `api/Atrium.Api.Tests/KnowledgeAndMcpTests.cs`
- Test: `api/Atrium.Api.Tests/KnowledgeGraphToolsAndMcpTests.cs`

**Interfaces:**
- Consumes: Task 2 `KnowledgeGraphService.QueryGraphAsync`.
- Produces:
  - `LearnPageAnalogyDto(Guid Id, string CanonicalName, string Domain, decimal EffectiveMastery, string Summary)` in `LearnContracts.cs`; `LearnPageDto` appends optional `IReadOnlyList<LearnPageAnalogyDto>? AnalogyConcepts = null` hydrated in `LearnSessionService.BuildDetailDtoInternalAsync` in a single batch query against `db.KnowledgeConcepts` for `userId`.
  - `LearnHarnessService`:
    - Exposes `query_knowledge_graph` tool in `diagnostic`, `planning`, and `teaching` stages (`topic`, `mode` enum `["analogies", "prerequisites", "mastery"]`, optional `currentDomain`, optional `maxResults`).
    - Updates `planning` and `teaching` system prompts to encourage calling `query_knowledge_graph(mode="analogies")` before explaining tough concepts and passing cited concept IDs via `publish_textbook_page(..., analogyConceptIds: [...])`.
    - Validates `analogyConceptIds` in `ExecutePublishTextbookPageAsync` against `db.KnowledgeConcepts` owned by `userId` (silently dropping any unknown/foreign GUIDs so hallucinated IDs never reach the UI!).
  - `OpenAiChatService`: exposes `query_knowledge_graph` in unscoped chat (omitted in course-locked chat), with status text `"Checking your knowledge map…"`.
  - `AtriumMcpTools`: adds `[McpServerTool(Name = "query_knowledge_graph", ReadOnly = true, Idempotent = true)]` calling `knowledgeGraphService.QueryGraphAsync(principal, enforceAgentPrivacy: true, topic, mode, currentDomain, maxResults, ct)` (enforcing `learning:read`). Update `KnowledgeAndMcpTests.cs` expected tool list (31 → 32 tools).

- [ ] **Step 1: Write failing tests in `api/Atrium.Api.Tests/KnowledgeGraphToolsAndMcpTests.cs`**

Cover 3 tests:
1. `LearnTeaching_QueriesKnowledgeGraphForAnalogies_PublishesHydratedAnalogyPills_AndStripsHallucinatedIds`: seed mastered Physics concept `"Fluid Pressure"` (88%); run a Calculus Learn session where fake OpenAI calls `query_knowledge_graph(mode="analogies", topic="Gradient", currentDomain="Calculus")`, receives `"Fluid Pressure"`, and calls `publish_textbook_page` passing `[fluidPressure.Id, Guid.NewGuid()]`; assert `GET /api/learn/sessions/{id}` returns `Pages[0].AnalogyConcepts` containing ONLY `Fluid Pressure` (hydrated with name, domain, effective mastery, summary) and NOT the hallucinated GUID.
2. `GeneralChat_QueryKnowledgeGraph_WorksUnscoped_AndIsOmittedInCourseLockedChat`: verify `query_knowledge_graph` executes in unscoped chat and is excluded/rejected in course-locked chat.
3. `Mcp_QueryKnowledgeGraph_EnforcesLearningReadScope`: verify `/mcp` `query_knowledge_graph` returns forbidden/error without `learning:read` and returns analogy/mastery hits with `learning:read`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --no-restore --filter "KnowledgeGraphToolsAndMcpTests|KnowledgeAndMcpTests"`
Expected: FAIL.

- [ ] **Step 3: Implement tool wiring in `LearnHarnessService`, `LearnSessionService`, `OpenAiChatService`, `AtriumMcpTools`, and update `KnowledgeAndMcpTests`**

- [ ] **Step 4: Run focused and full backend tests**

Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --no-restore --filter "KnowledgeGraphToolsAndMcpTests|KnowledgeAndMcpTests|LearnHarnessServiceTests"`
Run: `dotnet test api/Atrium.sln --no-restore`
Expected: PASS with 0 warnings.

- [ ] **Step 5: Commit**

```bash
git add api/Atrium.Api/Learning api/Atrium.Api/Chat api/Atrium.Api/Mcp api/Atrium.Api.Tests/KnowledgeAndMcpTests.cs api/Atrium.Api.Tests/KnowledgeGraphToolsAndMcpTests.cs
git commit -m "feat(graph): wire query_knowledge_graph tool in Learn harness, chat, and MCP with hydrated analogy pills"
```

---

### Task 5: Frontend Graph Dependency (`d3-force`), Types, API Client & Pure Graph Helpers

**Files:**
- Modify: `web/package.json`, `web/package-lock.json` (install `d3-force` and `@types/d3-force`)
- Modify: `web/src/types/atrium.ts`
- Modify: `web/src/lib/aiConfigClient.ts`
- Modify: `web/src/lib/notesClient.ts`
- Modify: `web/src/lib/learnClient.ts` (support `{ removeGraphLinks?: boolean }` on `deleteLearnSession`)
- Create: `web/src/lib/knowledgeGraphClient.ts`
- Create: `web/src/lib/knowledgeGraphHelpers.ts`
- Test: `web/tests/knowledge-graph.test.mjs`

**Interfaces:**
- Consumes: Tasks 1, 2, 4 HTTP endpoints (`/api/learning/graph/...`, `/api/ai/config`, `/api/notes/...`, `/api/learn/sessions/{id}?removeGraphLinks=...`).
- Produces:
  - Types in `web/src/types/atrium.ts`: `KnowledgeRelationType`, `KnowledgeSourceKind`, `KnowledgeConceptSummary`, `KnowledgeConceptDetail`, `KnowledgeEdge`, `KnowledgeSourceLink`, `KnowledgeConceptTombstone`, `KnowledgeGraphSettings`, `KnowledgeGraphSnapshot`, `LearnPageAnalogy`; plus `defaultFastModelId?: string | null` on `AiConfigResponse`, `syncToKnowledgeGraph?: boolean | null` & `effectiveSyncToKnowledgeGraph?: boolean` on `NoteFolder`/`NoteSummary`/`NoteDetail`, and `analogyConcepts?: LearnPageAnalogy[]` on `LearnPage`.
  - `knowledgeGraphClient.ts`: `getKnowledgeGraph`, `getKnowledgeConcept`, `createKnowledgeConcept`, `updateKnowledgeConcept`, `mergeKnowledgeConcepts`, `deleteKnowledgeConcept`, `createKnowledgeEdge`, `deleteKnowledgeEdge`, `listKnowledgeTombstones`, `restoreKnowledgeTombstone`, `getKnowledgeGraphSettings`, `updateKnowledgeGraphSettings`, `syncNotesToKnowledgeGraph`.
  - `knowledgeGraphHelpers.ts` (pure DOM-free helpers):
    - `getConceptMasteryBand(concept: Pick<KnowledgeConceptSummary, 'effectiveMastery' | 'isDueForReview' | 'exposureCount' | 'lastReviewedAt' | 'masteryOverride'>)` → `'due' | 'mastered' | 'learning' | 'unassessed'` (`'due'` if `isDueForReview`; `'mastered'` if `effectiveMastery >= 70`; `'learning'` if `effectiveMastery > 0 && (lastReviewedAt != null || masteryOverride != null || exposureCount > 0)`; else `'unassessed'`).
    - `computeConceptNodeRadius(degree: number, exposureCount: number)` → clamped `7..22`.
    - `filterGraphSnapshot(snapshot, { query, domain, masteryBand })` → `{ nodes, edges }` (retaining only edges whose source & target are both in filtered `nodes`).
    - `findNodeAtCanvasPoint(nodes, worldX, worldY, hitPadding = 4)` → hit node or `null` (checking top-most / smallest distance within `radius + hitPadding`).
    - `formatNoteSyncStateLabel(syncToKnowledgeGraph, effectiveSync, effectiveAllowAgentRead)` → clear badge text (`"Private (off)"`, `"Syncing"`, `"Off"`, `"Inherited (On)"`, `"Inherited (Off)"`).

- [ ] **Step 1: Install `d3-force` & `@types/d3-force` and write failing tests in `web/tests/knowledge-graph.test.mjs`**

Run `npm --prefix web install d3-force @types/d3-force`.
Write unit tests in `web/tests/knowledge-graph.test.mjs` covering all 5 pure functions in `knowledgeGraphHelpers.ts` (including mastery band boundary at `70`, overdue `'due'` precedence, domain + query + mastery filtering dropping dangling edges, HiDPI hit-testing picking closest overlapping node, and private-note sync label override).

- [ ] **Step 2: Run Node test to verify it fails**

Run: `cd web && /home/andrish/.local/bin/node --test tests/knowledge-graph.test.mjs`
Expected: FAIL (`knowledgeGraphHelpers.ts` missing).

- [ ] **Step 3: Implement types, `knowledgeGraphHelpers.ts`, `knowledgeGraphClient.ts`, and updates to `aiConfigClient.ts`, `notesClient.ts`, `learnClient.ts`**

Match exact JSON property names from `KnowledgeGraphContracts.cs`, `AiConfigContracts.cs`, and `NoteContracts.cs`.

- [ ] **Step 4: Run frontend tests and typecheck**

Run: `cd web && /home/andrish/.local/bin/node --test tests/knowledge-graph.test.mjs tests/learn-harness.test.mjs tests/learning-core.test.mjs tests/mobile-ui.test.mjs tests/note-citations.test.mjs tests/explainer-and-svg.test.mjs tests/note-wikilinks.test.mjs && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/package.json web/package-lock.json web/src/types/atrium.ts web/src/lib web/tests/knowledge-graph.test.mjs
git commit -m "feat(web): add d3-force dependency, Knowledge Graph types, API client, and pure helpers"
```

---

### Task 6: Interactive Obsidian-Style Knowledge Map UI (`KnowledgeMapView.tsx`)

**Files:**
- Create: `web/src/components/KnowledgeMapView.tsx`
- Modify: `web/src/styles.css`
- Test: `web/tests/knowledge-graph.test.mjs`

**Interfaces:**
- Consumes: Task 5 `knowledgeGraphClient`, `knowledgeGraphHelpers`, `d3-force` (`forceSimulation`, `forceLink`, `forceManyBody`, `forceCenter`, `forceCollide`), `ThemePreference`, `LearnScope`.
- Produces:
  - `KnowledgeMapView` component props:
    `{ theme: ThemePreference; initialConceptId?: string | null; onConsumeInitialConceptId?: () => void; onStartLearn: (scope: LearnScope, title?: string) => void; onOpenNote: (noteId: string) => void; onOpenCourse?: (courseId: string) => void; onOpenCurriculum?: (curriculumId: string) => void; onOpenLearnSession?: (sessionId: string) => void; }`
  - Visual & interactive features:
    - **Top toolbar:** Search input, Domain filter chips (`All` + snapshot domains), Mastery band filter (`All | Mastered | Learning | Due | Unassessed`), **Map | List** view toggle (accessible keyboard list view & mobile default option), **"+ Concept"** modal button, **"Sync & Settings"** modal button (toggles `AutoExtractNotesToGraph`, triggers **"Index Opted-In Notes Now"**, shows pending/failed job counters, lists & restores `KnowledgeConceptTombstone`s), and zoom controls (`+`, `-`, `Reset`).
    - **Interactive `<canvas>` (`d3-force`):**
      - HiDPI scaling via `ResizeObserver` + `window.devicePixelRatio`; stops simulation cleanly on unmount!
      - Reads live Atrium CSS variables from `getComputedStyle(document.documentElement)` on theme change (`--text`, `--text-muted`, `--border`, `--accent`, `--ok`, `--warn`, `--danger`, `--surface`).
      - Node fill encodes mastery band (`mastered` = `--ok`, `learning` = `--warn`, `unassessed` = `--text-muted`, `due` = coral `--danger` outer ring); radius = `computeConceptNodeRadius(degree, exposureCount)`.
      - Edges: directed arrowheads for `prerequisite` / `builds_on`, dashed `--accent` stroke for `analogy_to`, subtle solid lines for `part_of` / `contrasts_with` / `related`.
      - Pointer interactions: click node to select & load `getKnowledgeConcept(id)` into inspector, drag node (sets `fx`/`fy`, releases on pointer up), drag canvas background to pan, wheel to zoom around cursor, hover highlights direct neighbors & dims non-neighbors.
      - When `initialConceptId` is supplied, centers camera on that node, selects it in the inspector, and invokes `onConsumeInitialConceptId()`.
    - **Side Inspector Panel (right drawer on desktop, full-width slide panel on mobile):**
      - Header: Concept name, Domain badge, effective mastery bar + `MasteryOverride` indicator, next review date, and **"🎓 Learn / Review"** button (launches Learn mode pre-scoped to the concept's linked lecture/topic or `{ freeformTopic: concept.canonicalName, allowWebSearch: true }`).
      - Inline **Edit** form: Canonical Name, Domain, Summary, Mastery Override (`0–100` or Clear), Save/Cancel.
      - **Merge Duplicate** dialog/panel: searchable dropdown of other concepts → `mergeKnowledgeConcepts(selectedId, targetId)` → focuses surviving target concept.
      - **Connections (Incoming & Outgoing Edges):** Grouped cleanly with relation badge, rationale, click target to navigate to neighbor, `×` delete button, and inline **"+ Add Connection"** form (`targetConceptId`, `relationType`, `rationale`).
      - **Sources (Provenance Links):** Clickable chips opening the linked Note, Uni Course, Curriculum, or Learn Session.
      - **Delete Concept** with inline confirm noting tombstone protection.
    - All modals (`+ Concept`, `Sync & Settings`) use native `<dialog className="atrium-dialog ...">` with `closedby="any"` + `attachClosedByFallback`.

- [ ] **Step 1: Add unit tests for `buildLearnScopeFromConcept(conceptDetail)` in `web/tests/knowledge-graph.test.mjs`**

Test that `buildLearnScopeFromConcept` prefers linked `uni_item` / `learning_topic` / `uni_course` / `learning_curriculum` source links when present, and falls back to `{ courseIds: [], activityItemIds: [], curriculumIds: [], topicIds: [], freeformTopic: concept.canonicalName, allowWebSearch: true }` when standalone.

- [ ] **Step 2: Run Node test to verify it fails**

Run: `cd web && /home/andrish/.local/bin/node --test tests/knowledge-graph.test.mjs`
Expected: FAIL (`buildLearnScopeFromConcept` missing).

- [ ] **Step 3: Implement `buildLearnScopeFromConcept`, build `KnowledgeMapView.tsx`, and add responsive Knowledge Map styles in `web/src/styles.css`**

Keep all mobile inputs/selects at `16px` inside the trailing `@media (max-width: 767px)` anti-zoom guard in `styles.css`, avoid `100vw`, and use valid Atrium CSS tokens only.

- [ ] **Step 4: Run frontend tests, typecheck, and build**

Run: `cd web && /home/andrish/.local/bin/node --test tests/knowledge-graph.test.mjs tests/learn-harness.test.mjs tests/learning-core.test.mjs tests/mobile-ui.test.mjs tests/note-citations.test.mjs tests/explainer-and-svg.test.mjs tests/note-wikilinks.test.mjs && npm run typecheck && npm run build`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/lib/knowledgeGraphHelpers.ts web/src/components/KnowledgeMapView.tsx web/src/styles.css web/tests/knowledge-graph.test.mjs
git commit -m "feat(web): add interactive Obsidian-style KnowledgeMapView with d3-force canvas and manual curation"
```

---

### Task 7: Wire Analogy Pills in `LearnWorkspace`, `Learning → Knowledge Map` Tab, Note/Folder Sync Toggles & `DefaultFastModelId` in Account

**Files:**
- Modify: `web/src/components/LearnWorkspace.tsx`
- Modify: `web/src/components/LearningPage.tsx`
- Modify: `web/src/components/NotePropertiesBar.tsx`
- Modify: `web/src/components/NotesSidebar.tsx`
- Modify: `web/src/components/NotesPage.tsx`
- Modify: `web/src/components/AccountPage.tsx`
- Modify: `web/src/App.tsx`
- Modify: `web/src/styles.css`
- Test: `web/tests/knowledge-graph.test.mjs`

**Interfaces:**
- Consumes: Task 4 hydrated `LearnPage.analogyConcepts`; Task 5 clients & helpers; Task 6 `KnowledgeMapView`.
- Produces:
  - `LearnWorkspace.tsx`:
    - New optional prop `onOpenConceptInGraph?: (conceptId: string) => void`.
    - At the top of an active textbook page, whenever `activePage.analogyConcepts && activePage.analogyConcepts.length > 0`, renders a **"Connects to what you know"** strip of clickable analogy pills (`🔗 <canonicalName> · <domain> (<effectiveMastery>%)`). Clicking a pill toggles a compact inline popover showing `summary`, mastery %, and **"View in Knowledge Map →"** (calls `onOpenConceptInGraph(concept.id)` and closes/minimizes `LearnWorkspace`).
  - `LearningPage.tsx`:
    - `LearningSubTab = 'curriculums' | 'sessions' | 'graph' | 'review'`.
    - Adds **Knowledge Map** button to the segmented sub-nav rendering `<KnowledgeMapView />`, accepting `initialConceptId?: string | null` and `onConsumeInitialConceptId?: () => void`.
    - In the **Sessions** delete confirmation dialog/inline confirmation, adds the explicit checkbox **"Also remove Knowledge Map links from this session"** (unchecked by default), passing `{ removeGraphLinks }` to `deleteLearnSession(id, { removeGraphLinks })`!
  - `NotePropertiesBar.tsx`, `NotesSidebar.tsx`, `NotesPage.tsx`:
    - `NotePropertiesBar`: adds a compact **"Graph Sync"** tristate control (`Inherit | On | Off`, showing effective badge via `formatNoteSyncStateLabel`, disabled with tooltip `"Enable AI agent access first"` when `!effectiveAllowAgentRead`).
    - `NotesSidebar`: adds a per-folder **"Knowledge Map Sync"** toggle (`Inherit | Sync | Exclude`) in folder actions/menu (mirroring folder `AllowAgentRead`).
  - `AccountPage.tsx`:
    - Adds **"Fast / Background Model (optional)"** dropdown bound to `defaultFastModelId` alongside Default Chat Model & Default Vision Model in the AI Settings card (with helper copy: *"Used for background Knowledge Graph extraction; falls back to Default Model when unset."*), persisting via `updateAiDefaults(...)`.
  - `App.tsx`:
    - Adds `focusedGraphConceptId` state + `handleOpenConceptInGraph(conceptId)` navigating to `'learning'` with `initialTab='graph'` and `initialConceptId=conceptId` (cleared via `onConsumeInitialConceptId` and on leaving `'learning'`, avoiding sticky navigation!).
    - Adds **"Open Knowledge Map"** command to `CommandPalette` commands.

- [ ] **Step 1: Add unit test in `web/tests/knowledge-graph.test.mjs` for `formatAnalogyPillLabel` and session delete options**

Verify `formatAnalogyPillLabel(analogy)` formats `"Fluid Pressure · Physics (88%)"` cleanly with rounded mastery percentage.

- [ ] **Step 2: Run Node test to verify the new test fails**

Run: `cd web && /home/andrish/.local/bin/node --test tests/knowledge-graph.test.mjs`
Expected: FAIL (`formatAnalogyPillLabel` missing).

- [ ] **Step 3: Implement `formatAnalogyPillLabel` and wire `LearnWorkspace`, `LearningPage`, `NotePropertiesBar`, `NotesSidebar`, `NotesPage`, `AccountPage`, `App.tsx`, and `styles.css`**

- [ ] **Step 4: Run full cross-stack verification across backend, Python, and frontend**

Run ALL 4 verification commands and confirm 0 errors / 0 warnings:
1. `dotnet test api/Atrium.sln --no-restore`
2. `python3 -m unittest plot-runner/test_plot_runner.py`
3. `npm --prefix web run typecheck && npm --prefix web run build`
4. `cd web && /home/andrish/.local/bin/node --test tests/knowledge-graph.test.mjs tests/learn-harness.test.mjs tests/learning-core.test.mjs tests/mobile-ui.test.mjs tests/note-citations.test.mjs tests/explainer-and-svg.test.mjs tests/note-wikilinks.test.mjs`

- [ ] **Step 5: Commit**

```bash
git add web/src web/tests/knowledge-graph.test.mjs
git commit -m "feat(web): wire Knowledge Map tab, textbook analogy pills, note sync toggles, and fast model setting"
```

---

## Final Whole-Branch Review Checklist (Before Merge)

Before finishing `feature/learn-milestone-3-knowledge-graph`, dispatch one fresh reviewer subagent checking:
1. All 6 **Review Focus** failure modes (private note non-leakage & revocation pruning, tombstone/suppressed-edge/alias/manual-lock preservation, concept merge collision safety, cross-domain analogy filtering, `removeGraphLinks=true/false` session delete, and household `DefaultFastModelId` sharing).
2. Zero EF Core pending model changes (`MigrationModelTests`), zero SQLite `DateTimeOffset` SQL ordering bugs, zero compiler warnings.
3. Zero external CDNs, `MobileTabBar` stays at 5 slots, `<dialog className="atrium-dialog" closedby="any">` on all new modals, `d3-force` simulation cleanly stopped on unmount, and no sticky `focusedGraphConceptId` across top-bar navigation.

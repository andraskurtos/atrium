# Learn Mode Harness & Split-View Textbook Workspace (Milestone 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship Milestone 2 of Atrium's learning system: the durable `LearnSession` / `LearnPage` state machine (`intake → diagnostic → planning → teaching → verifying → completed`), multi-source scope picker, stage-driven `LearnHarnessService` with inline `QuizPlayerModal` diagnostic/verification callback loops and Reference Note export, the fullscreen/mobile Split-View Textbook (`LearnWorkspace.tsx`) with highlight-to-ask Q&A and live `atrium://` citations, the clickable `🎓 Learn` button in `ChatSidebar`, **Learning → Sessions** archive, and direct **Learn** launchers across University and Structured Learning.

**Architecture:** Adds `LearnSession` (1:1 with a dedicated `ChatThread` excluded from `ChatSidebar`'s regular history) and `LearnPage` entities, plus `LearnPageIndex`/`LearnEventKind` metadata on `ChatMessageEntity`. A dedicated `LearnHarnessService` encapsulates stage-specific prompts, stage transition validation, `LearnScopeFilter` multi-source read enforcement, and Learn tool execution without bloating `OpenAiChatService`. On the frontend, `LearnWorkspace.tsx` renders a desktop 60/40 split view (textbook left + page-anchored Q&A right, segmented toggle on mobile) reusing `QuizPlayerModal`, `FlashcardPlayerModal`, `InlineExplainerFrame`, `StaticSvgFigure`, authenticated attachment plot images, and `NoteSourcesFooter`. Milestone 3 will plug the Personal Knowledge Graph (`query_knowledge_graph` + clickable analogy pills) into the existing `LearnPage.AnalogyConceptIdsJson` seam.

**Tech Stack:** ASP.NET Core (.NET 10), EF Core 10 + PostgreSQL 17, xUnit (`TestAppFactory`), React 19 + TypeScript + Vite PWA, `react-markdown` + `remark-gfm` + `remark-math` + `rehype-katex`, Node test runner (`/home/andrish/.local/bin/node --test`).

**Spec:** `docs/superpowers/specs/2026-12-10-learn-harness-structured-learning-design.md` (Section 5.3 & Section 6 Milestone 2)

## Global Constraints

- Strict per-user isolation (`UserId == userId`) across every Learn session, page, scope validation, quiz callback, and note export.
- Interactive Learn session execution (`POST /api/learn/sessions`, `/stream`, `/quiz-result`, `/page`, `DELETE`) requires `HumanJwtOnlyPolicy`; read-only completed session listings/details under `GET /api/learn/sessions` enforce `learning:read` for PATs and never expose private notes or active in-flight sessions to PATs.
- `GET /api/chat/threads` MUST exclude threads owned by a `LearnSession`; `DELETE /api/chat/threads/{id}` MUST return `409 Conflict` for Learn-owned threads.
- `DELETE /api/learn/sessions/{id}` MUST preserve saved Reference Notes (`SavedReferenceNoteId` FK `SetNull`) and standalone Quizzes/Flashcards (`LearnSessionId` FK `SetNull`) while cascading `LearnPage`s, backing `ChatThread`/`ChatMessageEntity` rows, and chat attachment files.
- Never force recall diagnostics or memorization targets on non-recall (`deepen`) sessions; `set_learn_profile(goalKind="deepen")` transitions directly from `intake` to `planning`.
- Completing a Learn session without recall quiz verification nudges target mastery up to at most `60%` and never downgrades higher quiz-verified mastery.
- Zero external CDN dependencies; mobile tab bar stays at 5 slots (`Day`, `Calendar`, `Uni`, `Notes`, `AI`); all new modals use native `<dialog className="atrium-dialog">` with `closedby="any"` + `attachClosedByFallback`.
- Existing `/api/chat/...`, `/api/university/...`, `/api/learning/...`, `/api/quizzes/...`, `/api/notes/...`, and `/mcp` behavior remains 100% backward-compatible.

## Review Focus

- **Accidental Learn session wipe via regular chat API:** `GET /api/chat/threads` leaking Learn threads into `ChatSidebar` or `DELETE /api/chat/threads/{id}` cascading a Learn session's textbook → `GET /api/chat/threads` excludes Learn-owned threads and `DELETE /api/chat/threads/{id}` returns `409 Conflict` (pinned in Task 2).
- **Non-recall learner trapped in recall diagnostic gate:** Choosing `goalKind = "deepen"` must skip `diagnostic`, clear `examFormat`/`targetMasteryPercent`, transition straight to `planning`, and reject `create_learn_quiz` outside `diagnostic`/`verifying`/`completed` (pinned in Task 3).
- **Cross-source / private-note leakage inside multi-source Learn scope:** A session scoped to specific lectures/topics calling `read_note`, `search_knowledge`, `list_artifacts`, or `read_artifact_text` for an unselected lecture/course/topic must be refused/filtered out (pinned in Task 3).
- **Safe session deletion preserving Reference Notes and Quizzes:** Deleting a `LearnSession` must keep its saved Reference Note and linked Quizzes intact (`SetNull`) while deleting `LearnPage`s, `ChatThread`, `ChatMessages`, and uploaded `ChatAttachment` files (pinned in Task 2).
- **Passive Learn completion mastery cap:** Calling `complete_learn_session` on an unverified topic caps mastery at `60%`, and never reduces an already `90%`-verified topic (pinned in Task 3).

---

## File Structure

### Backend (`api/Atrium.Api/`)
- Create: `Data/Entities/LearnSession.cs`, `Data/Entities/LearnPage.cs`
- Modify: `Data/Entities/ChatMessageEntity.cs`, `Data/AppDbContext.cs`, `Chat/ChatContracts.cs`
- Create: `Data/Migrations/20261211120000_AddLearnSessionsAndPages.cs` (+ updated `Data/Migrations/AppDbContextModelSnapshot.cs`)
- Create: `Learning/LearnContracts.cs`, `Learning/LearnScopeFilter.cs`, `Learning/LearnSessionService.cs`, `Learning/LearnHarnessService.cs`
- Create: `Endpoints/LearnEndpoints.cs`
- Modify: `Learning/MasteryService.cs` (add passive-completion capped mastery nudge), `Knowledge/KnowledgeWriteService.cs` (verify `LearnSession` ownership in `ResolveStudyTargetParentsAsync`), `Chat/OpenAiChatService.cs` (support Learn harness stream mode + multi-source `LearnScopeFilter`), `Endpoints/ChatEndpoints.cs` (filter out Learn threads, `409` on delete, map `LearnPageIndex`/`LearnEventKind`), `Program.cs`

### Frontend (`web/src/`)
- Modify: `types/atrium.ts`, `styles.css`
- Create: `lib/learnClient.ts`, `lib/learnHelpers.ts`
- Create: `components/MarkdownAttachmentImage.tsx` (extracted reusable authenticated `/api/attachments/<id>` image renderer shared by `ChatSidebar` and `LearnWorkspace`)
- Create: `components/LearnSourcePickerModal.tsx`, `components/LearnWorkspace.tsx`
- Modify: `components/ChatSidebar.tsx` (use `MarkdownAttachmentImage` + add clickable `🎓 Learn` trigger), `components/LearningPage.tsx` (add `Sessions` sub-tab + 1-click `Learn` buttons on curriculums/topics/review queue + inline linked sessions), `components/UniversityPage.tsx` (add 1-click `Learn` buttons on courses/lectures + upgrade Pre-Exam Banner CTA to launch Learn Mode pre-scoped to weak lectures), `components/CommandPalette.tsx`, `App.tsx`

### Tests
- Modify: `api/Atrium.Api.Tests/MigrationModelTests.cs`
- Create: `api/Atrium.Api.Tests/LearnSessionEndpointsTests.cs`, `api/Atrium.Api.Tests/LearnHarnessServiceTests.cs`
- Create: `web/tests/learn-harness.test.mjs`

---

### Task 1: Learn Session & Page Schema, ChatMessage Learn Metadata & EF Migration

**Files:**
- Create: `api/Atrium.Api/Data/Entities/LearnSession.cs`
- Create: `api/Atrium.Api/Data/Entities/LearnPage.cs`
- Modify: `api/Atrium.Api/Data/Entities/ChatMessageEntity.cs`
- Modify: `api/Atrium.Api/Data/AppDbContext.cs`
- Modify: `api/Atrium.Api/Chat/ChatContracts.cs`
- Create: `api/Atrium.Api/Data/Migrations/20261211120000_AddLearnSessionsAndPages.cs`
- Modify: `api/Atrium.Api/Data/Migrations/AppDbContextModelSnapshot.cs`
- Test: `api/Atrium.Api.Tests/MigrationModelTests.cs`

**Interfaces:**
- Consumes: Milestone 1 `AppDbContext`, `ChatThread`, `ChatMessageEntity`, `Note`, `UniversityQuiz`, `UniversityFlashcardDeck`, `UniversityExplainer`, `QuizAttempt`.
- Produces:
  - `LearnSession` (`Id`, `UserId`, `ChatThreadId` [unique FK → `ChatThreads`], `Title`, `Stage = "intake"`, `GoalKind?`, `GoalDescription?`, `ExamFormat?`, `TargetMasteryPercent?`, `ScopeJson = "{}"`, `DiagnosticSummary?`, `DiagnosticQuizId?`, `VerificationQuizId?`, `SavedReferenceNoteId?`, `CurrentPageIndex = 0`, `CreatedAt`, `UpdatedAt`, nav `Pages`, `ChatThread`, `SavedReferenceNote`).
  - `LearnPage` (`Id`, `LearnSessionId`, `PageIndex`, `Title`, `Objective`, `PrerequisitePageIndicesJson = "[]"`, `TargetSourceRefsJson = "[]"`, `Status = "pending"`, `MarkdownContent?`, `CheckInPrompt?`, `AnalogyConceptIdsJson = "[]"`, `CitationsJson = "[]"`, `UpdatedAt`) with unique index `ix_learn_pages_session_index` on `(LearnSessionId, PageIndex)`.
  - `ChatMessageEntity`: nullable `int? LearnPageIndex`, nullable `string? LearnEventKind` (`max 32`); `ChatMessageDto` appends optional `int? LearnPageIndex = null, string? LearnEventKind = null`.
  - `DbSet<LearnSession> LearnSessions`, `DbSet<LearnPage> LearnPages`.
  - Delete behaviors: `LearnSession → LearnPage` `Cascade`; `LearnSession.SavedReferenceNoteId` `SetNull`; `LearnSession.DiagnosticQuizId`/`VerificationQuizId` `SetNull`; `UniversityQuiz.LearnSessionId`, `UniversityFlashcardDeck.LearnSessionId`, `UniversityExplainer.LearnSessionId`, `QuizAttempt.LearnSessionId` FK → `LearnSessions.Id` with `SetNull`.

- [ ] **Step 1: Write failing migration assertions in `api/Atrium.Api.Tests/MigrationModelTests.cs`**

Extend `IdempotentMigrationScript_ContainsCalendarsAndEventsTablesAndIndexes` to assert `20261211120000_AddLearnSessionsAndPages`, `CREATE TABLE learn_sessions`, `CREATE TABLE learn_pages`, `ix_learn_sessions_chat_thread`, `ix_learn_pages_session_index`, `learn_page_index`, and `learn_event_kind`, plus add `LearnSessionsSchema_EnforcesUniqueThreadPageIndexAndSafeSetNull` verifying SQLite cascade (`LearnSession → LearnPage`) and `SetNull` on `SavedReferenceNote` / `UniversityQuiz.LearnSessionId`.

- [ ] **Step 2: Run migration tests to verify they fail**

Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --no-restore --filter MigrationModelTests`
Expected: FAIL.

- [ ] **Step 3: Implement `LearnSession`, `LearnPage`, `ChatMessageEntity` additions, `AppDbContext` fluent config, migration `20261211120000_AddLearnSessionsAndPages`, and updated snapshot**

Follow exact Npgsql snake_case and single-file migration conventions matching `20261210120000_AddStructuredLearningAndMastery.cs`. Ensure `ChatMessageEntity.LearnPageIndex`/`LearnEventKind` and `LearnSession`/`LearnPage` `DateTimeOffset` properties work identically under SQLite tests and PostgreSQL.

- [ ] **Step 4: Run migration and full backend test suite**

Run: `dotnet test api/Atrium.sln --no-restore`
Expected: All tests PASS with 0 warnings.

- [ ] **Step 5: Commit**

```bash
git add api/Atrium.Api/Data api/Atrium.Api/Chat/ChatContracts.cs api/Atrium.Api.Tests/MigrationModelTests.cs
git commit -m "feat(learn): add LearnSession, LearnPage, and ChatMessage metadata schema"
```

---

### Task 2: Learn Session CRUD Service, Endpoints & `ChatEndpoints` Isolation

**Files:**
- Create: `api/Atrium.Api/Learning/LearnContracts.cs`
- Create: `api/Atrium.Api/Learning/LearnSessionService.cs`
- Create: `api/Atrium.Api/Endpoints/LearnEndpoints.cs`
- Modify: `api/Atrium.Api/Endpoints/ChatEndpoints.cs`
- Modify: `api/Atrium.Api/Knowledge/KnowledgeWriteService.cs`
- Modify: `api/Atrium.Api/Program.cs`
- Test: `api/Atrium.Api.Tests/LearnSessionEndpointsTests.cs`

**Interfaces:**
- Consumes: Task 1 `LearnSession`, `LearnPage`, `ChatMessageEntity`; existing `ChatAttachmentService`, `LearningService`, `QuizEndpoints.ToSummaryDto`.
- Produces:
  - `LearnConstants`: `Stages` (`intake`, `diagnostic`, `planning`, `teaching`, `verifying`, `completed`), `GoalKinds` (`recall`, `deepen`, `custom`), `ExamFormats` (`mcq`, `detailed_answer`), `EventKinds` (`quiz_result`, `stage_transition`, `side_question`, `check_in`).
  - `LearnContracts.cs`: `LearnScopeDto(IReadOnlyList<Guid> CourseIds, IReadOnlyList<Guid> ActivityItemIds, IReadOnlyList<Guid> CurriculumIds, IReadOnlyList<Guid> TopicIds, string? FreeformTopic = null, bool AllowWebSearch = true)`, `LearnScopeSourceLabelDto(string Kind, Guid? Id, string Label)`, `LearnPageDto`, `LearnSessionSummaryDto`, `LearnSessionDetailDto`, `CreateLearnSessionRequest`, `UpdateLearnActivePageRequest`.
  - `LearnSessionService`:
    - `CreateSessionAsync(Guid userId, CreateLearnSessionRequest request, CancellationToken ct)`
    - `ListSessionsAsync(ClaimsPrincipal principal, bool enforceAgentPrivacy, string? stage, Guid? courseId, Guid? activityItemId, Guid? curriculumId, Guid? topicId, CancellationToken ct)`
    - `GetSessionAsync(ClaimsPrincipal principal, bool enforceAgentPrivacy, Guid sessionId, CancellationToken ct)`
    - `SetActivePageAsync(Guid userId, Guid sessionId, int pageIndex, CancellationToken ct)`
    - `DeleteSessionAsync(Guid userId, Guid sessionId, bool removeGraphLinks, CancellationToken ct)`
    - `BuildDetailDtoAsync(Guid userId, LearnSession session, CancellationToken ct)` (reused by Task 3 SSE `learn_state`)
  - Endpoints in `LearnEndpoints.cs`: `POST /api/learn/sessions`, `GET /api/learn/sessions`, `GET /api/learn/sessions/{id}`, `PATCH /api/learn/sessions/{id}/page`, `DELETE /api/learn/sessions/{id}`.
  - `ChatEndpoints.cs`: `GET /api/chat/threads` excludes `db.LearnSessions.Select(s => s.ChatThreadId)`; `DELETE /api/chat/threads/{id}` returns `409 Conflict` if owned by a `LearnSession`; `ToMessageDto` populates `LearnPageIndex` and `LearnEventKind`.
  - `KnowledgeWriteService.ResolveStudyTargetParentsAsync`: validates `LearnSession` ownership (`s.Id == learnSessionId && s.UserId == userId`) returning `404` if not owned.

- [ ] **Step 1: Write failing tests in `api/Atrium.Api.Tests/LearnSessionEndpointsTests.cs`**

Cover 5 tests:
1. `CreateListGetSwitchPage_ValidatesMultiSourceScope_AndEnforcesUserIsolation`: create session with 1 Uni course, 1 Uni lecture, 1 Curriculum topic, and `allowWebSearch: true`; assert `ListSessions` filters by `courseId`/`activityItemId`/`topicId`, `GetSession` returns resolved source labels & empty pages, foreign course/topic IDs return `404`, and User 2 gets `404`.
2. `ChatThreads_HideLearnSessions_AndRefuseDirectDeleteWith409`: create 1 regular chat thread + 1 Learn session; assert `GET /api/chat/threads` returns ONLY the regular thread, and `DELETE /api/chat/threads/{learnSession.ChatThreadId}` returns `409 Conflict` without deleting the session.
3. `DeleteLearnSession_CascadesThreadAndPages_PreservesReferenceNoteAndQuizzes`: link a saved Reference Note, a Quiz, a `LearnPage`, and a `ChatAttachment` to a `LearnSession`; call `DELETE /api/learn/sessions/{id}?removeGraphLinks=false`; assert `204`, `LearnSession`/`LearnPage`/`ChatThread`/`ChatMessage` removed, while saved Reference Note (`GET /api/notes/{noteId}`) and Quiz (`GET /api/quizzes/{quizId}`) still exist intact with `LearnSessionId == null`.
4. `PatListGetSessions_EnforcesLearningRead_AndShowsOnlyCompletedSessions`: verify a PAT without `learning:read` gets `403`, and a PAT with `learning:read` sees only `completed` sessions (omitting active `intake`/`teaching` sessions and hiding any `SavedReferenceNoteId` whose `AllowAgentRead == false`).
5. `KnowledgeWriteService_RejectsForeignLearnSessionId_OnQuizAndFlashcardCreation`: verify creating a quiz with another user's `learnSessionId` returns `404`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --no-restore --filter LearnSessionEndpointsTests`
Expected: FAIL.

- [ ] **Step 3: Implement `LearnContracts`, `LearnSessionService`, `LearnEndpoints`, `ChatEndpoints` isolation, and `KnowledgeWriteService` ownership check**

Register `LearnSessionService` and `app.MapLearnEndpoints()` in `Program.cs`. Ensure `CreateSessionAsync` requires either at least one source ID OR a non-empty `freeformTopic` (or `allowWebSearch: true` with a topic), and deduplicates IDs cleanly.

- [ ] **Step 4: Run focused and full backend tests**

Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --no-restore --filter "LearnSessionEndpointsTests|ChatEndpointsTests|QuizTests"`
Run: `dotnet test api/Atrium.sln --no-restore`
Expected: PASS with 0 warnings.

- [ ] **Step 5: Commit**

```bash
git add api/Atrium.Api/Learning api/Atrium.Api/Endpoints api/Atrium.Api/Knowledge/KnowledgeWriteService.cs api/Atrium.Api/Program.cs api/Atrium.Api.Tests/LearnSessionEndpointsTests.cs
git commit -m "feat(learn): add LearnSession CRUD, ChatSidebar isolation, and safe deletion"
```

---

### Task 3: Multi-Source `LearnScopeFilter`, Stage-Driven `LearnHarnessService` & Learn Streaming Endpoints

**Files:**
- Create: `api/Atrium.Api/Learning/LearnScopeFilter.cs`
- Create: `api/Atrium.Api/Learning/LearnHarnessService.cs`
- Modify: `api/Atrium.Api/Learning/MasteryService.cs`
- Modify: `api/Atrium.Api/Chat/OpenAiChatService.cs`
- Modify: `api/Atrium.Api/Endpoints/LearnEndpoints.cs`
- Modify: `api/Atrium.Api/Program.cs`
- Test: `api/Atrium.Api.Tests/LearnHarnessServiceTests.cs`

**Interfaces:**
- Consumes: Task 2 `LearnSessionService`, `LearnContracts`; existing `OpenAiChatService`, `KnowledgeReadService`, `KnowledgeWriteService`, `MasteryService`, `PlotRunnerService`, `AiConfigService`, `ChatAttachmentService`.
- Produces:
  - `LearnScopeFilter`: resolved allowlists (`AllowedCourseIds`, `AllowedActivityItemIds`, `AllowedCurriculumIds`, `AllowedTopicIds`, `HasExplicitSources`, `AllowWebSearch`) + helper predicates (`IsNoteAllowed`, `IsAttachmentAllowed`, `IsCourseAllowed`, `IsCurriculumAllowed`) used by `OpenAiChatService` when streaming a Learn turn.
  - `MasteryService.RecordPassiveLearnCompletionAsync(Guid userId, IReadOnlyList<(string TargetKind, Guid TargetId)> targets, CancellationToken ct)` — creates/updates `TopicMasteryState` nudging passive mastery up to at most `60m` (`Math.Max(existing.MasteryPercent, Math.Min(60m, existing.MasteryPercent + 20m))`, initializing at `40m` if first completion, setting `NextReviewAt` to `+2d` if null) without ever lowering a higher quiz-verified mastery.
  - `LearnHarnessService`:
    - `BuildSystemPrompt(LearnSession session, LearnScopeFilter scope, string? sourceManifest, string? pageQaSummary, bool enableWebSearch, bool enablePlotRunner)`
    - `BuildToolsForStage(string stage, LearnSession session, bool enableWebSearch, bool enablePlotRunner)` (exact stage-filtered Learn toolset from spec Section 5.3 + scoped read tools + `web_search`/`fetch_url` when enabled + `render_plot` in `teaching` when enabled)
    - `ExecuteLearnToolAsync(...)` implementing `set_learn_profile`, `create_learn_quiz`, `record_diagnostic_summary`, `save_study_plan`, `update_study_plan`, `publish_textbook_page`, `complete_teaching_phase`, `save_reference_note`, `complete_learn_session` — enforcing allowed stage transitions, validating acyclic `prerequisitePageIndices`, emitting `{"type":"learn_state","session":...}` and `{"type":"learn_quiz_ready","quizId":"...","purpose":"...","title":"..."}` SSE events.
  - `OpenAiChatService.StreamLearnChatAsync(...)`: reuses the existing streaming + multi-round tool loop (`SendStreamingRoundAsync`, vision attachment loading, `render_plot`, `web_search`, `fetch_url`, scoped `search_knowledge`/`read_note`/`list_artifacts`/`read_artifact_text`), delegating Learn tools and stage prompts to `LearnHarnessService` (dynamically refreshing stage prompt/tools across tool rounds if a tool advances the stage!).
  - `LearnEndpoints.cs`:
    - `POST /api/learn/sessions/{id}/stream` (`StreamLearnTurnRequest`: `Message`, `PageIndex?`, `EventKind?`, `ModelId?`, `AttachmentIds?`, `EnableWebSearch?`, `AdvanceToPageIndex?`) — persists user message with `LearnPageIndex`/`LearnEventKind`, appends compact current-page Q&A context when `AdvanceToPageIndex` requests generating the next page, streams SSE, persists assistant message with `LearnPageIndex`.
    - `POST /api/learn/sessions/{id}/quiz-result` (`LearnQuizResultStreamRequest`: `QuizId`, `AttemptId`, `ModelId?`, `EnableWebSearch?`) — loads the user's `QuizAttempt` + `QuizQuestionAttempt`s, records a `quiz_result` user message with exact score/percent/missed questions/concepts, and streams the tutor's diagnostic or verification follow-up turn.

- [ ] **Step 1: Write failing tests in `api/Atrium.Api.Tests/LearnHarnessServiceTests.cs`**

Cover 5 tests:
1. `RecallMcqFlow_Intake_DiagnosticQuiz_Callback_Plan_Teach_Verify_SaveNote_Complete`: drive a fake OpenAI handler through the entire 6-stage lifecycle (`set_learn_profile(recall, mcq, 85)` → `create_learn_quiz(diagnostic)` emitting `learn_quiz_ready` → submit quiz attempt via `/api/quizzes/{id}/attempt` + call `POST /api/learn/sessions/{id}/quiz-result` → `record_diagnostic_summary` → `save_study_plan` with 2 pages → `publish_textbook_page(0, ...)` emitting `learn_state` → `complete_teaching_phase` → `create_learn_quiz(verification)` → `save_reference_note` → `complete_learn_session`); assert all SSE events, persisted `LearnPage` markdown, saved Reference Note linked to the lecture, and `Stage == "completed"`.
2. `DeepenFlow_SkipsDiagnostic_AndRejectsOutOfStageTools`: call `set_learn_profile(goalKind="deepen", examFormat="mcq", targetMasteryPercent=90)` → assert stage jumps directly to `"planning"` with `ExamFormat == null` and `TargetMasteryPercent == null`; verify calling `create_learn_quiz` during `intake` or `planning` is rejected cleanly with an error tool output.
3. `MultiSourceScopeFilter_BlocksUnselectedCoursesLecturesAndPrivateNotes`: create a Learn session scoped strictly to Course A Lecture 1 + Curriculum B Topic 1; fake OpenAI attempts `read_note`, `search_knowledge`, `list_artifacts`, and `read_artifact_text` targeting Course A Lecture 2, Course C, and a note in Topic 1; assert only in-scope Course A Lecture 1 & Curriculum B Topic 1 content is returned and out-of-scope IDs receive `"Access denied"` / empty results.
4. `StudyPlan_RejectsCyclicPrerequisites_AndAllowsMidSessionAdaptation`: verify `save_study_plan` rejects cyclic `prerequisitePageIndices` (e.g. `0 -> 1 -> 0`) with a recoverable tool error, and `update_study_plan` during `teaching` appends a remedial page without wiping already-published pages.
5. `PassiveCompletion_CapsMasteryAt60_AndNeverDowngradesHigherVerifiedMastery`: complete a non-recall Learn session scoped to Lecture 1 (unassessed) and Lecture 2 (already quiz-verified at `90%`); assert Lecture 1's `TopicMasteryState` rises to `<= 60%` (`40%`) and Lecture 2 remains at `90%`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --no-restore --filter LearnHarnessServiceTests`
Expected: FAIL.

- [ ] **Step 3: Implement `LearnScopeFilter`, `MasteryService.RecordPassiveLearnCompletionAsync`, `LearnHarnessService`, `OpenAiChatService.StreamLearnChatAsync`, and `LearnEndpoints` streaming/quiz-result routes**

Register `LearnHarnessService` in `Program.cs`. Ensure `OpenAiChatService` re-evaluates stage tools when a stage transition tool (e.g., `set_learn_profile` or `record_diagnostic_summary`) succeeds mid-turn so the agent can seamlessly transition across tool rounds without stale tool lists, while pausing after `create_learn_quiz` so the user plays the quiz first!

- [ ] **Step 4: Run focused and full backend tests**

Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --no-restore --filter "LearnHarnessServiceTests|LearnSessionEndpointsTests|ChatEndpointsTests|MasteryAndQuizAttemptsTests"`
Run: `dotnet test api/Atrium.sln --no-restore`
Expected: PASS with 0 warnings.

- [ ] **Step 5: Commit**

```bash
git add api/Atrium.Api/Learning api/Atrium.Api/Chat api/Atrium.Api/Endpoints api/Atrium.Api/Program.cs api/Atrium.Api.Tests/LearnHarnessServiceTests.cs
git commit -m "feat(learn): add LearnHarnessService stage machine, multi-source scoping, and Learn streaming endpoints"
```

---

### Task 4: Frontend Learn Types, Client, Helpers & Multi-Source Picker (`LearnSourcePickerModal.tsx`)

**Files:**
- Modify: `web/src/types/atrium.ts`
- Create: `web/src/lib/learnHelpers.ts`
- Create: `web/src/lib/learnClient.ts`
- Create: `web/src/components/MarkdownAttachmentImage.tsx`
- Modify: `web/src/components/ChatSidebar.tsx` (switch `ChatMarkdownImg` to reuse `MarkdownAttachmentImage`)
- Create: `web/src/components/LearnSourcePickerModal.tsx`
- Test: `web/tests/learn-harness.test.mjs`

**Interfaces:**
- Consumes: Tasks 2 & 3 `/api/learn/sessions/...` endpoints, `attachmentsClient.ts` (`fetchAttachmentObjectUrl`, `downloadAttachment`), `UniversityCourse`, `LearningCurriculumSummary`, `LearningCurriculumDetail`.
- Produces:
  - Types in `web/src/types/atrium.ts`: `LearnStage`, `LearnGoalKind`, `LearnExamFormat`, `LearnScope`, `LearnScopeSourceLabel`, `LearnPage`, `LearnSessionSummary`, `LearnSessionDetail`, `LearnQuizReadyEvent`, plus `learnPageIndex?: number | null`, `learnEventKind?: string | null` on `ChatMessage`.
  - `learnClient.ts`: `listLearnSessions`, `getLearnSession`, `createLearnSession`, `setLearnSessionPage`, `deleteLearnSession`, `streamLearnTurn`, `streamLearnQuizResult`.
  - `learnHelpers.ts`: `buildLearnScopeSummary`, `filterMessagesForLearnPage`, `formatQuotedSelection`, `getQuickRepliesForStage`, `getLearnStageIndex`.
  - `MarkdownAttachmentImage.tsx`: reusable authenticated `/api/attachments/<id>` + external image renderer for `ReactMarkdown` (used by both `ChatSidebar` and Task 5's `LearnWorkspace`).
  - `LearnSourcePickerModal.tsx`: native `<dialog className="atrium-dialog learn-source-picker-modal">` (`closedby="any"` + `attachClosedByFallback`) supporting multi-select across University courses & nested lectures/items, Structured Learning curriculums & nested modules/topics (lazy-loading curriculum detail on expand), freeform topic input, and Allow Web Search toggle.

- [ ] **Step 1: Write failing tests in `web/tests/learn-harness.test.mjs`**

Test all 5 pure helper functions in `web/src/lib/learnHelpers.ts`:
1. `buildLearnScopeSummary` summarizes multi-course, specific lectures, curriculum topics, and freeform/web toggles into concise readable chips.
2. `filterMessagesForLearnPage` returns only messages matching `activePageIndex` (plus unanchored intake/plan messages when `showAll === true`).
3. `formatQuotedSelection` collapses whitespace, clamps excerpts over 240 chars with `…`, and formats a clean Markdown blockquote prefix (`> "..."`).
4. `getQuickRepliesForStage` returns stage-appropriate quick replies (`intake`: `Exam Recall (MCQ)`, `Exam Recall (Detailed Answer)`, `Deepen Understanding`; `planning`: `Approve Plan & Start Page 1`; `teaching`: `I'm ready for the next page`, `Move to wrap-up & verify`; `verifying`: `Save a reference note`).
5. `getLearnStageIndex` maps all 6 stages cleanly (`0..5`).

- [ ] **Step 2: Run Node test to verify it fails**

Run: `cd web && /home/andrish/.local/bin/node --test tests/learn-harness.test.mjs`
Expected: FAIL (`learnHelpers.ts` missing).

- [ ] **Step 3: Implement types, `learnHelpers.ts`, `learnClient.ts`, `MarkdownAttachmentImage.tsx`, and `LearnSourcePickerModal.tsx`**

Match exact JSON shapes from `LearnContracts.cs` & `LearnEndpoints.cs`. Fix `MarkdownAttachmentImage` reset effect to depend on `[attachmentId, src]` so changing external URLs resets `failed` cleanly.

- [ ] **Step 4: Run frontend tests and typecheck**

Run: `cd web && /home/andrish/.local/bin/node --test tests/learn-harness.test.mjs tests/learning-core.test.mjs tests/mobile-ui.test.mjs tests/note-citations.test.mjs tests/explainer-and-svg.test.mjs tests/note-wikilinks.test.mjs && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/types/atrium.ts web/src/lib/learnHelpers.ts web/src/lib/learnClient.ts web/src/components/MarkdownAttachmentImage.tsx web/src/components/ChatSidebar.tsx web/src/components/LearnSourcePickerModal.tsx web/tests/learn-harness.test.mjs
git commit -m "feat(web): add Learn client, helpers, shared plot image renderer, and multi-source picker"
```

---

### Task 5: Fullscreen Split-View Textbook Workspace (`LearnWorkspace.tsx`)

**Files:**
- Create: `web/src/components/LearnWorkspace.tsx`
- Modify: `web/src/styles.css`
- Test: `web/tests/learn-harness.test.mjs`

**Interfaces:**
- Consumes: Task 4 `learnClient`, `learnHelpers`, `MarkdownAttachmentImage`; existing `QuizPlayerModal`, `FlashcardPlayerModal`, `InlineExplainerFrame`, `StaticSvgFigure`, `NoteSourcesFooter`, `noteCitations.ts` (`extractNoteCitations`, `parseNoteCitationUrl`, `readingUrlTransform`), `markdownUtils.ts` (`normalizeBlockMathFences`), `chatClient.ts` (`uploadChatAttachment`), `quizClient.ts` (`getQuiz`, `recordQuizAttempt`, `createFlashcardsFromMissedAttempt`, `deleteUniversityQuiz`), `flashcardClient.ts` (`getFlashcardDeck`, `recordFlashcardAttempt`, `deleteFlashcardDeck`).
- Produces:
  - `LearnWorkspace` component (`isOpen`, `sessionId`, `models`, `selectedModelId`, `defaultVisionModelId`, `theme`, `onClose`, `onSelectModel`, `onOpenNote`, `onOpenPdfCitation?`, `onSessionMutated`, `onRefreshDomain`):
    - Top header: Back/Close button, session title, source chips, 5-step stage progress pills (`Intake → Probe → Plan → Teach → Verify`), collapsible **Study Plan** drawer (ordered pages, prerequisite pills, completion checkmarks, click-to-jump), model picker, web search toggle.
    - Desktop 60/40 split view (mobile < 900px segmented **Textbook | Tutor Q&A** bar with unread badge when new page/quiz arrives while on Q&A):
      - **Left Pane (Textbook):**
        - Pre-teaching states (`intake`, `diagnostic`, `planning`): stage briefing, diagnostic quiz launcher card (opens `QuizPlayerModal`), or interactive Study Plan outline with **"Approve Plan & Start Page 1"** button.
        - Teaching/Verifying/Completed states: renders active `LearnPage.markdownContent` with `ReactMarkdown` (`remark-gfm`, `remark-math`, `rehype-katex`), `StaticSvgFigure`, `InlineExplainerFrame`, `MarkdownAttachmentImage`, and clickable `atrium://` citation superscripts + `NoteSourcesFooter` (using `readingUrlTransform`).
        - **Highlight-to-Ask:** selecting text inside the textbook body shows a floating **"Ask tutor"** button that inserts `formatQuotedSelection(text)` into the right-hand Q&A composer and focuses it (switching to Q&A tab on mobile).
        - Inline **Check-in prompt** input (submits directly into right Q&A pane with `eventKind: 'check_in'`), inline **Launch Diagnostic / Verification Quiz** card (opens `QuizPlayerModal`, runs `streamLearnQuizResult` on completion, and supports **Create Flashcards from Missed Questions** → `FlashcardPlayerModal`), and footer (`← Prev Page`, `Save Reference Note` / `Open Reference Note →`, `Next Page →` calling `streamLearnTurn` with `advanceToPageIndex` if next page isn't published yet).
      - **Right Pane (Tutor Q&A):**
        - Streaming message list with reasoning drawer, citations, attachments, and `This page | All` filter toggle during `teaching`.
        - Quick-reply chips (`getQuickRepliesForStage`), ad-hoc file/image attach (`uploadChatAttachment`), composer, and Stop button.

- [ ] **Step 1: Add unit tests for Learn workspace citation/advance helpers in `web/tests/learn-harness.test.mjs`**

Add tests for `buildNextPageAdvancePrompt(currentPage, nextPage, pageMessages)` (verifying it passes a compact summary of current-page Q&A confusions without exceeding 800 chars) and `resolveLearnQuizCardState(session)` (returning active diagnostic or verification quiz CTA metadata).

- [ ] **Step 2: Run Node test to verify the new test fails**

Run: `cd web && /home/andrish/.local/bin/node --test tests/learn-harness.test.mjs`
Expected: FAIL (`buildNextPageAdvancePrompt` / `resolveLearnQuizCardState` missing).

- [ ] **Step 3: Implement helpers in `learnHelpers.ts`, build `LearnWorkspace.tsx`, and add split-view & mobile styles in `styles.css`**

Follow Atrium's CSS design tokens (`docs/design/style-guide.md`) and mobile anti-zoom rules (`web/tests/mobile-ui.test.mjs` — keep all inputs/selects at `16px` inside the trailing mobile media query, zero `100vw`, use `var(--app-height)`).

- [ ] **Step 4: Run frontend tests, typecheck, and build**

Run: `cd web && /home/andrish/.local/bin/node --test tests/learn-harness.test.mjs tests/learning-core.test.mjs tests/mobile-ui.test.mjs tests/note-citations.test.mjs tests/explainer-and-svg.test.mjs tests/note-wikilinks.test.mjs && npm run typecheck && npm run build`
Expected: PASS with 0 errors.

- [ ] **Step 5: Commit**

```bash
git add web/src/lib/learnHelpers.ts web/src/components/LearnWorkspace.tsx web/src/styles.css web/tests/learn-harness.test.mjs
git commit -m "feat(web): add fullscreen split-view LearnWorkspace textbook and highlight-to-ask Q&A"
```

---

### Task 6: ChatSidebar `🎓 Learn` Toggle, `Learning → Sessions` Tab & Direct Launchers Across Atrium

**Files:**
- Modify: `web/src/components/ChatSidebar.tsx`
- Modify: `web/src/components/LearningPage.tsx`
- Modify: `web/src/components/UniversityPage.tsx`
- Modify: `web/src/components/CommandPalette.tsx`
- Modify: `web/src/App.tsx`
- Modify: `web/src/styles.css`
- Test: `web/tests/learn-harness.test.mjs`

**Interfaces:**
- Consumes: Task 4 `LearnSourcePickerModal`, `learnClient`; Task 5 `LearnWorkspace`.
- Produces:
  - `ChatSidebar.tsx`: clickable **`🎓 Learn`** toggle button in composer toolbar (beside `🌐 Web` and `Read + Write`) and in empty state, invoking `onOpenLearnPicker(scope.courseId ? { courseIds: [scope.courseId] } : undefined)`.
  - `LearningPage.tsx`: adds **Sessions** sub-tab (`Curriculums | Sessions | Review Queue`) displaying active & completed Learn sessions (stage badge, source chips, page progress, Resume button, explicit Delete confirmation noting Reference Notes are preserved), plus **1-click `🎓 Learn` buttons** on every Curriculum header, Topic row, and Review Queue card (and compact inline linked-session chips under curriculums/topics).
  - `UniversityPage.tsx`: adds **1-click `🎓 Learn` buttons** on every Course header and Lecture/Practice/Lab row (and compact inline linked-session chips), and upgrades the **Pre-Exam Readiness Banner** CTA (`"Study Weak Lectures in Learn Mode"`) to create/open a Learn session pre-scoped directly to `examReadiness.weakItems.map(i => i.itemId)`!
  - `CommandPalette.tsx` & `App.tsx`: wires `LearnSourcePickerModal`, `LearnWorkspace`, `Start Learn Session` / `Learn Sessions` commands, and refreshes Learning/University/Notes state on Learn session mutations.

- [ ] **Step 1: Add tests for prefill scope builders (`buildLearnScopeFromPreExamReadiness`, `buildLearnScopeFromTarget`) in `web/tests/learn-harness.test.mjs`**

Assert `buildLearnScopeFromPreExamReadiness(courseId, weakItemIds)` produces `{ courseIds: [], activityItemIds: [...weakItemIds], curriculumIds: [], topicIds: [], allowWebSearch: true }` (falling back to `[courseId]` only when `weakItemIds` is empty), and `buildLearnScopeFromTarget` builds clean scopes for a course, lecture, curriculum, or topic.

- [ ] **Step 2: Run Node test to verify the new test fails**

Run: `cd web && /home/andrish/.local/bin/node --test tests/learn-harness.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement scope helpers and wire `ChatSidebar`, `LearningPage`, `UniversityPage`, `CommandPalette`, `App.tsx`, and `styles.css`**

Keep `MobileTabBar.tsx` strictly at 5 slots (`mobile-ui.test.mjs` must remain 100% green). Ensure clicking a `atrium://note/...` citation inside `LearnWorkspace` cleanly closes/minimizes `LearnWorkspace` (or opens the note) without losing session progress.

- [ ] **Step 4: Run full cross-stack verification across backend, Python, and frontend**

Run: `dotnet test api/Atrium.sln --no-restore`
Run: `python3 -m unittest plot-runner/test_plot_runner.py`
Run: `npm --prefix web run typecheck && npm --prefix web run build`
Run: `cd web && /home/andrish/.local/bin/node --test tests/learn-harness.test.mjs tests/learning-core.test.mjs tests/mobile-ui.test.mjs tests/note-citations.test.mjs tests/explainer-and-svg.test.mjs tests/note-wikilinks.test.mjs`
Expected: ALL PASS with 0 errors and 0 warnings.

- [ ] **Step 5: Commit**

```bash
git add web/src web/tests/learn-harness.test.mjs
git commit -m "feat(web): wire Learn mode toggle, Learning Sessions archive, and direct Learn launchers"
```

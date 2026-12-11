# Learn Core, Structured Learning, Mastery Tracking & Matplotlib Sidecar (Milestone 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship Milestone 1 of Atrium's learning system: the Structured Learning tab (`Curriculum → Modules → Topics`), generalized Quizzes/Flashcards with per-question target-attributed mastery tracking, Review Queue & University Pre-Exam Readiness nudges, `learning:read`/`learning:write` PAT & `/mcp` support, and the isolated Matplotlib `plot-runner` sidecar with the `render_plot` AI tool.

**Architecture:** Adds a dedicated `LearningCurriculum → LearningModule → LearningTopic` domain alongside `UniversityCourse`, generalizes existing `UniversityQuiz`/`UniversityFlashcardDeck`/`UniversityExplainer`/`Note`/`Attachment` entities with nullable learning FKs plus `QuizAttempt`/`QuizQuestionAttempt`/`TopicMasteryState`, and isolates LLM-generated Matplotlib rendering in a locked-down Python sidecar container (with local dev subprocess fallback) that stores plots as Atrium attachments (`generated_plot`). Milestones 2 (Learn Harness & Split-View Textbook) and 3 (Personal Knowledge Graph & Analogies) will each receive their own follow-up plans building directly on these interfaces.

**Tech Stack:** ASP.NET Core (.NET 10), EF Core 10 + PostgreSQL 17, xUnit (`TestAppFactory`), React 19 + TypeScript + Vite PWA, Node test runner (`node --test`), Python 3.12 + Matplotlib + NumPy + SciPy (`plot-runner` Docker sidecar).

**Spec:** `docs/superpowers/specs/2026-12-10-learn-harness-structured-learning-design.md`

## Global Constraints

- All new tables and endpoints enforce strict per-user isolation (`UserId == userId`) and `HumanJwtOnlyPolicy` unless explicitly exposed to PATs under `learning:read` / `learning:write` (or `notes:read` for linked notes).
- Never execute LLM-generated Python inside the main `atrium` production container; `plot-runner` runs in an isolated internal-only Docker service with zero DB/JWT secrets, `read_only: true`, tmpfs `/tmp`, `mem_limit: 512m`, `cpus: 1.0`, `pids_limit: 64`, 10s execution timeout, and an AST import/builtin allowlist.
- Existing `/api/university/...` quiz, flashcard, explainer, course, attendance, and grading endpoints and tests must remain 100% backward-compatible.
- No semesters, credits, attendance, grading equations, or calendar scheduling inside Structured Learning.
- Zero external CDN dependencies for plots, charts, or UI components.
- Never leak notes or attachments with `AllowAgentRead == false` through PAT or `/mcp` endpoints.
- Mobile tab bar stays at 5 slots (`Day`, `Calendar`, `Uni`, `Notes`, `AI`); switching between University and Learning on mobile uses a top `Uni | Learn` switcher pill (plus Dashboard & `⌘K`).

## Review Focus

- **SVG XSS & sandbox escape in `render_plot`:** Malicious Python scripts attempting `os`/`subprocess`/`socket`/`__import__` or injecting `<script>`/`onload` into SVG output must be rejected/stripped, and `GET /api/attachments/{id}` must serve `generated_plot` SVGs with `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox` and `X-Content-Type-Options: nosniff` (pinned in Task 5).
- **Circular topic prerequisites:** Self-referential or cyclic `prerequisiteTopicIds` (e.g., A → B → A) on create/update must return `400 Bad Request` rather than persisting broken DAGs (pinned in Task 2).
- **Legacy `{ score }`-only quiz attempts & untargeted multi-course quizzes:** Submitting `{ score: 3 }` without `answers[]` must succeed backward-compatibly, and untargeted whole-course quiz questions must record attempt history without corrupting unrelated lectures' `TopicMasteryState` (pinned in Task 3).
- **Midterm date-window slicing & untouched lectures:** A course with Midterm 1 (week 6) and Midterm 2 (week 12) must evaluate only `lecture`/`practice`/`laboratory` items scheduled after Midterm 1 and on/before Midterm 2 (including unassessed items) in the Pre-Exam Banner, while the Review Queue strictly excludes all unassessed items (pinned in Task 3).
- **Private Learning-linked note/attachment isolation on `/mcp`:** A `LearningTopic`-linked note or attachment with `AllowAgentRead == false` must be hidden/return `404` for PAT tokens even when both `learning:read` and `notes:read` scopes are granted (pinned in Tasks 2 & 4).

---

## File Structure

### Backend (`api/Atrium.Api/`)
- Create: `Data/Entities/LearningCurriculum.cs`, `Data/Entities/LearningModule.cs`, `Data/Entities/LearningTopic.cs`, `Data/Entities/QuizAttempt.cs`, `Data/Entities/QuizQuestionAttempt.cs`, `Data/Entities/TopicMasteryState.cs`
- Modify: `Data/Entities/UniversityCourse.cs`, `Data/Entities/UniversityQuiz.cs`, `Data/Entities/UniversityFlashcardDeck.cs`, `Data/Entities/UniversityExplainer.cs`, `Data/Entities/Note.cs`, `Data/Entities/Attachment.cs`, `Attachments/AttachmentContracts.cs`, `Data/AppDbContext.cs`
- Create: `Data/Migrations/20261210120000_AddStructuredLearningAndMastery.cs` (+ Designer & updated `AppDbContextModelSnapshot.cs`)
- Modify: `Auth/AuthConstants.cs` (add `learning:read`, `learning:write`)
- Create: `Learning/LearningContracts.cs`, `Learning/LearningService.cs`, `Learning/MasteryService.cs`
- Create: `Endpoints/LearningEndpoints.cs`
- Modify: `University/QuizContracts.cs`, `University/FlashcardContracts.cs`, `University/UniversityContracts.cs`, `Endpoints/QuizEndpoints.cs`, `Endpoints/FlashcardEndpoints.cs`, `Endpoints/NoteEndpoints.cs`, `Endpoints/AttachmentEndpoints.cs`, `Endpoints/UniversityEndpoints.cs`
- Create: `Chat/PlotRunnerOptions.cs`, `Chat/PlotRunnerService.cs`
- Modify: `Knowledge/KnowledgeWriteService.cs`, `Knowledge/KnowledgeReadService.cs`, `Chat/OpenAiChatService.cs`, `Mcp/AtriumMcpTools.cs`, `Program.cs`

### Plot Runner Sidecar (`plot-runner/`)
- Create: `plot-runner/Dockerfile`, `plot-runner/requirements.txt`, `plot-runner/plot_runner.py`, `plot-runner/test_plot_runner.py`
- Modify: `docker-compose.yml`

### Frontend (`web/src/`)
- Modify: `types/atrium.ts`, `lib/quizClient.ts`, `lib/flashcardClient.ts`, `lib/notesClient.ts`
- Create: `lib/learningClient.ts`
- Modify: `components/QuizPlayerModal.tsx`, `components/ChatSidebar.tsx`, `components/TopBar.tsx`, `components/UniversityPage.tsx`, `components/NotesSidebar.tsx`, `components/AccountPage.tsx`, `components/CommandPalette.tsx`, `App.tsx`, `styles.css`
- Create: `components/LearningPage.tsx`

### Tests
- Modify: `api/Atrium.Api.Tests/MigrationModelTests.cs`
- Create: `api/Atrium.Api.Tests/LearningEndpointsTests.cs`, `api/Atrium.Api.Tests/MasteryAndQuizAttemptsTests.cs`, `api/Atrium.Api.Tests/LearningAiAndMcpTests.cs`, `api/Atrium.Api.Tests/PlotRunnerTests.cs`
- Create: `web/tests/learning-core.test.mjs`

---

### Task 1: Learning Core Schema, Generalized Study Entities & EF Migration

**Files:**
- Create: `api/Atrium.Api/Data/Entities/LearningCurriculum.cs`
- Create: `api/Atrium.Api/Data/Entities/LearningModule.cs`
- Create: `api/Atrium.Api/Data/Entities/LearningTopic.cs`
- Create: `api/Atrium.Api/Data/Entities/QuizAttempt.cs`
- Create: `api/Atrium.Api/Data/Entities/QuizQuestionAttempt.cs`
- Create: `api/Atrium.Api/Data/Entities/TopicMasteryState.cs`
- Modify: `api/Atrium.Api/Data/Entities/UniversityCourse.cs`
- Modify: `api/Atrium.Api/Data/Entities/UniversityQuiz.cs`
- Modify: `api/Atrium.Api/Data/Entities/UniversityFlashcardDeck.cs`
- Modify: `api/Atrium.Api/Data/Entities/UniversityExplainer.cs`
- Modify: `api/Atrium.Api/Data/Entities/Note.cs`
- Modify: `api/Atrium.Api/Data/Entities/Attachment.cs`
- Modify: `api/Atrium.Api/Attachments/AttachmentContracts.cs`
- Modify: `api/Atrium.Api/Data/AppDbContext.cs`
- Create: `api/Atrium.Api/Data/Migrations/20261210120000_AddStructuredLearningAndMastery.cs` (and `.Designer.cs`, update `AppDbContextModelSnapshot.cs`)
- Test: `api/Atrium.Api.Tests/MigrationModelTests.cs`

**Interfaces:**
- Consumes: Existing `AppDbContext` entity configurations and Npgsql snake_case naming conventions.
- Produces:
  - Entities: `LearningCurriculum`, `LearningModule`, `LearningTopic`, `QuizAttempt`, `QuizQuestionAttempt`, `TopicMasteryState`.
  - `DbSet`s on `AppDbContext`: `LearningCurriculums`, `LearningModules`, `LearningTopics`, `QuizAttempts`, `QuizQuestionAttempts`, `TopicMasteryStates`.
  - Nullable `CourseId` + `LearningCurriculumId`, `LearningTopicId`, `LearnSessionId` on `UniversityQuiz` (plus `Purpose`), `UniversityFlashcardDeck`, and `UniversityExplainer` (already nullable `CourseId`).
  - Nullable `LearningCurriculumId`, `LearningTopicId` on `Note` and `Attachment`; `AttachmentKinds.GeneratedPlot = "generated_plot"`; `UniversityCourse.TargetMasteryPercent` (`int?`).

- [ ] **Step 1: Write the failing migration verification assertions**

In `api/Atrium.Api.Tests/MigrationModelTests.cs`, extend `IdempotentMigrationScript_ContainsCalendarsAndEventsTablesAndIndexes` to assert the new migration ID, tables, and unique indexes:

```csharp
Assert.Contains("20261210120000_AddStructuredLearningAndMastery", sql, StringComparison.Ordinal);
Assert.Contains("CREATE TABLE learning_curriculums", sql, StringComparison.Ordinal);
Assert.Contains("CREATE TABLE learning_modules", sql, StringComparison.Ordinal);
Assert.Contains("CREATE TABLE learning_topics", sql, StringComparison.Ordinal);
Assert.Contains("CREATE TABLE quiz_attempts", sql, StringComparison.Ordinal);
Assert.Contains("CREATE TABLE quiz_question_attempts", sql, StringComparison.Ordinal);
Assert.Contains("CREATE TABLE topic_mastery_states", sql, StringComparison.Ordinal);
Assert.Contains("ix_topic_mastery_states_user_target", sql, StringComparison.Ordinal);
Assert.Contains("ix_quiz_attempts_user_quiz_completed", sql, StringComparison.Ordinal);
```

- [ ] **Step 2: Run migration tests to verify they fail**

Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --filter MigrationModelTests`
Expected: FAIL because `20261210120000_AddStructuredLearningAndMastery` and the new tables do not exist yet.

- [ ] **Step 3: Create the 6 new entity classes and update existing entities + `AppDbContext`**

- Create `LearningCurriculum` (`Id`, `UserId`, `Title`, `Description?`, `Goal?`, `Color = "#2f7d6d"`, `Status = "active"`, `CreatedAt`, `UpdatedAt`, nav `Modules`).
- Create `LearningModule` (`Id`, `UserId`, `CurriculumId`, `Title`, `Description?`, `SortOrder`, `CreatedAt`, `UpdatedAt`, nav `Topics`).
- Create `LearningTopic` (`Id`, `UserId`, `CurriculumId`, `ModuleId`, `Title`, `Description?`, `SortOrder`, `Status = "not_started"`, `PrerequisiteTopicIdsJson = "[]"`, `ExternalLinksJson = "[]"`, `TargetMasteryPercent = 80`, `CreatedAt`, `UpdatedAt`).
- Create `QuizAttempt` (`Id`, `UserId`, `QuizId`, `LearnSessionId?`, `Mode = "study"`, `Score`, `TotalQuestions`, `Percent` (`decimal(5,2)`), `DurationSeconds?`, `CompletedAt`, nav `QuestionAttempts`).
- Create `QuizQuestionAttempt` (`Id`, `QuizAttemptId`, `QuestionIndex`, `SelectedOptionIndex`, `CorrectOptionIndex`, `IsCorrect`, `ConceptLabelsJson = "[]"`, `TargetKind?`, `TargetId?`).
- Create `TopicMasteryState` (`Id`, `UserId`, `TargetKind` (`"uni_item" | "learning_topic"`), `TargetId`, `MasteryPercent` (`decimal(5,2)`), `AttemptCount`, `LastAssessedAt?`, `NextReviewAt?`, `IntervalDays` (`decimal(6,2)`), `EaseFactor` (`decimal(4,2) = 2.50m`), `WeakConceptsJson = "[]"`, `UpdatedAt`) with unique index `ix_topic_mastery_states_user_target` on `(UserId, TargetKind, TargetId)`.
- Update `UniversityQuiz` & `UniversityFlashcardDeck` (`Guid? CourseId`, `UniversityCourse? Course`, `Guid? LearningCurriculumId`, `Guid? LearningTopicId`, `Guid? LearnSessionId`; plus `string Purpose = "practice"` on `UniversityQuiz`). Update any compile references in `QuizEndpoints.cs` / `FlashcardEndpoints.cs` / `KnowledgeWriteService.cs` that assumed non-nullable `CourseId`.
- Update `UniversityExplainer`, `Note`, `Attachment` with `Guid? LearningCurriculumId`, `Guid? LearningTopicId` (plus `Guid? LearnSessionId` on `UniversityExplainer`); add `int? TargetMasteryPercent` on `UniversityCourse`; add `public const string GeneratedPlot = "generated_plot";` to `AttachmentKinds`.
- Configure snake_case table/column names, indexes (`ix_quiz_attempts_user_quiz_completed`, `ix_topic_mastery_states_user_target`, `ix_notes_user_learning_topic`, `ix_attachments_user_learning_topic`), and delete behaviors (`Cascade` Curriculum → Module → Topic and Quiz → QuizAttempt → QuizQuestionAttempt; `SetNull` on `Note`/`Attachment`/`Quiz`/`FlashcardDeck`/`Explainer` when a Curriculum/Topic is deleted) in `AppDbContext`.
- Add EF Core migration `20261210120000_AddStructuredLearningAndMastery` (matching existing hand-crafted/generated Npgsql migrations in `api/Atrium.Api/Data/Migrations/`) and update `AppDbContextModelSnapshot.cs`.

- [ ] **Step 4: Run migration and full existing test suite to verify zero regressions**

Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --filter MigrationModelTests`
Expected: PASS (both `NpgsqlModel_HasNoPendingModelChanges_AgainstMigrationSnapshot` and `IdempotentMigrationScript_ContainsCalendarsAndEventsTablesAndIndexes` pass).
Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --filter "QuizTests|FlashcardTests|UniversityEndpointsTests"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/Atrium.Api/Data api/Atrium.Api/Attachments api/Atrium.Api/Endpoints api/Atrium.Api/Knowledge api/Atrium.Api.Tests/MigrationModelTests.cs
git commit -m "feat(learning): add structured learning, quiz attempt, and mastery schema"
```

---

### Task 2: Structured Learning Service, CRUD Endpoints, Linked Notes/Attachments & PAT Scopes

**Files:**
- Modify: `api/Atrium.Api/Auth/AuthConstants.cs`
- Create: `api/Atrium.Api/Learning/LearningContracts.cs`
- Create: `api/Atrium.Api/Learning/LearningService.cs`
- Create: `api/Atrium.Api/Endpoints/LearningEndpoints.cs`
- Modify: `api/Atrium.Api/Endpoints/NoteEndpoints.cs`
- Modify: `api/Atrium.Api/Endpoints/AttachmentEndpoints.cs`
- Modify: `api/Atrium.Api/Notes/NoteContracts.cs`
- Modify: `api/Atrium.Api/Attachments/AttachmentContracts.cs`
- Modify: `api/Atrium.Api/Program.cs`
- Test: `api/Atrium.Api.Tests/LearningEndpointsTests.cs`

**Interfaces:**
- Consumes: Task 1 entities (`LearningCurriculum`, `LearningModule`, `LearningTopic`, `Note`, `Attachment`, `TopicMasteryState`).
- Produces:
  - `AuthConstants.AllowedScopes`: adds `"learning:read"` and `"learning:write"`.
  - `LearningService` methods (returning `KnowledgeResult<T>`):
    - `ListCurriculumsAsync(ClaimsPrincipal principal, bool enforceAgentPrivacy, string? status, CancellationToken ct)`
    - `GetCurriculumAsync(ClaimsPrincipal principal, bool enforceAgentPrivacy, Guid curriculumId, CancellationToken ct)`
    - `CreateCurriculumAsync(ClaimsPrincipal principal, CreateCurriculumRequest request, CancellationToken ct)`
    - `UpdateCurriculumAsync(ClaimsPrincipal principal, Guid curriculumId, UpdateCurriculumRequest request, CancellationToken ct)`
    - `DeleteCurriculumAsync(ClaimsPrincipal principal, Guid curriculumId, CancellationToken ct)`
    - `CreateModuleAsync`, `UpdateModuleAsync`, `DeleteModuleAsync`
    - `CreateTopicAsync`, `UpdateTopicAsync`, `DeleteTopicAsync` (validates prerequisite DAG acyclicity via DFS)
  - HTTP endpoints in `LearningEndpoints`:
    - `GET/POST /api/learning/curriculums`, `GET/PUT/DELETE /api/learning/curriculums/{id}`
    - `POST /api/learning/curriculums/{id}/modules`, `PUT/DELETE /api/learning/modules/{id}`
    - `POST /api/learning/modules/{id}/topics`, `PUT/DELETE /api/learning/topics/{id}`
  - `CreateNoteRequest` & `NoteSummaryDto`/`NoteDetailDto` gain `LearningCurriculumId?`, `LearningTopicId?`, `LinkKind = "learning_curriculum" | "learning_topic"`, and `NoteTreeResponse` gains `IReadOnlyList<LearningCurriculumNotesTreeDto> LearningCurriculums`.
  - `AttachmentEndpoints` accepts `learningCurriculumId` / `learningTopicId` form fields and query filters, enforcing `learning:read` + `AllowAgentRead` for PAT principals.

- [ ] **Step 1: Write failing tests in `api/Atrium.Api.Tests/LearningEndpointsTests.cs`**

Cover 4 tests:
1. `Curriculums_Modules_Topics_FullCrud_AndUserIsolation`: create curriculum with modules & topics, link a note & upload a text artifact to a topic, verify `GET /api/learning/curriculums/{id}` returns note/artifact counts and mastery fields, verify a second user receives `404`.
2. `Topics_RejectCircularAndSelfPrerequisites`: creating/updating Topic A with `prerequisiteTopicIds: [A]` or cycle `A -> B -> A` returns `400 Bad Request` with `"cycle"` / `"prerequisite"` error message; valid DAG `A -> B -> C` succeeds.
3. `LearningLinkedNotes_RespectPatScopes_AndAllowAgentRead`: create a topic-linked note with `AllowAgentRead = false` and another with `AllowAgentRead = true`; verify a PAT with `notes:read` + `learning:read` sees only the readable note in `/api/notes/tree` and gets `404` on the private note and its attachments, while a PAT without `learning:read` cannot call `GET /api/learning/curriculums`.
4. `DeleteCurriculum_PreservesLinkedNotesWithNullLink`: deleting a curriculum deletes its modules/topics while keeping linked notes intact with `learningCurriculumId == null`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --filter LearningEndpointsTests`
Expected: FAIL (compile error / missing `LearningContracts`, `LearningService`, endpoints).

- [ ] **Step 3: Implement `AuthConstants`, `LearningContracts`, `LearningService`, `LearningEndpoints`, and Note/Attachment learning links**

- Add `"learning:read"` and `"learning:write"` to `AuthConstants.AllowedScopes`.
- Implement `LearningContracts.cs` (`LearningCurriculumSummaryDto`, `LearningCurriculumDetailDto`, `LearningModuleDto`, `LearningTopicDto`, `TopicExternalLinkDto`, create/update requests) and `LearningService.cs` with DFS cycle detection on `PrerequisiteTopicIds` (verifying all prerequisite IDs belong to the same `CurriculumId` and contain no self-loop or directed cycle).
- Map `/api/learning/...` endpoints in `LearningEndpoints.cs` (`HumanOrAgentPolicy` with `learning:read` check on GETs, `HumanJwtOnlyPolicy` on DELETEs, `HumanOrAgentPolicy` with `learning:write` check on POST/PUT) and register `LearningService` + `app.MapLearningEndpoints()` in `Program.cs`.
- Update `NoteContracts.cs`, `NoteEndpoints.cs`, `AttachmentContracts.cs`, and `AttachmentEndpoints.cs` so notes and attachments link cleanly to `LearningCurriculumId`/`LearningTopicId`, include `LearningCurriculums` in `GET /api/notes/tree`, and enforce `learning:read` + `AllowAgentRead` for PAT principals.

- [ ] **Step 4: Run tests to verify they pass**

Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --filter "LearningEndpointsTests|NoteEndpointsTests|LinkedNoteEndpointsTests|AttachmentEndpointsTests"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/Atrium.Api/Auth api/Atrium.Api/Learning api/Atrium.Api/Endpoints api/Atrium.Api/Notes api/Atrium.Api/Attachments api/Atrium.Api/Program.cs api/Atrium.Api.Tests/LearningEndpointsTests.cs
git commit -m "feat(learning): add structured learning CRUD, linked notes/artifacts, and PAT scopes"
```

---

### Task 3: Mastery Engine (`MasteryService`), Generalized Quiz/Flashcard Endpoints & Pre-Exam Readiness

**Files:**
- Create: `api/Atrium.Api/Learning/MasteryService.cs`
- Modify: `api/Atrium.Api/University/QuizContracts.cs`
- Modify: `api/Atrium.Api/University/FlashcardContracts.cs`
- Modify: `api/Atrium.Api/University/UniversityContracts.cs`
- Modify: `api/Atrium.Api/Endpoints/QuizEndpoints.cs`
- Modify: `api/Atrium.Api/Endpoints/FlashcardEndpoints.cs`
- Modify: `api/Atrium.Api/Endpoints/UniversityEndpoints.cs`
- Modify: `api/Atrium.Api/Endpoints/LearningEndpoints.cs`
- Modify: `api/Atrium.Api/Program.cs`
- Test: `api/Atrium.Api.Tests/MasteryAndQuizAttemptsTests.cs`

**Interfaces:**
- Consumes: Task 1 `QuizAttempt`, `QuizQuestionAttempt`, `TopicMasteryState`, `UniversityQuiz`, `UniversityFlashcardDeck`; Task 2 `LearningTopic`.
- Produces:
  - `QuizQuestionDto(string Prompt, IReadOnlyList<string> Options, int CorrectIndex, string Explanation, string? SourceReference = null, IReadOnlyList<string>? Concepts = null, string? TargetKind = null, Guid? TargetId = null)`.
  - `RecordQuizAttemptRequest(int Score, string? Mode = null, int? DurationSeconds = null, IReadOnlyList<QuizQuestionAnswerInput>? Answers = null, Guid? LearnSessionId = null)`.
  - `QuizAttemptDetailDto(Guid Id, Guid QuizId, string Mode, int Score, int TotalQuestions, decimal Percent, DateTimeOffset CompletedAt, IReadOnlyList<QuizQuestionAttemptResultDto> Questions)`.
  - `MasteryService`:
    - `RecordQuizAttemptAsync(Guid userId, UniversityQuiz quiz, RecordQuizAttemptRequest request, CancellationToken ct)` → returns `QuizAttemptDetailDto`, persists `QuizAttempt` + `QuizQuestionAttempt` rows, updates `TopicMasteryState` per attributed `(TargetKind, TargetId)` using EWMA (`0.65 * latest + 0.35 * prior`, direct on first attempt) and SM-2-inspired `NextReviewAt` (`>= 85%` expands interval `3d → 7d → round(interval * ease)`; `60–84%` holds `2d`; `< 60%` resets to `1d`), and computes effective mastery with decay past `NextReviewAt`.
    - `GetRecommendationsAsync(Guid userId, int limit, CancellationToken ct)` → `IReadOnlyList<ReviewRecommendationDto>` strictly excluding unassessed items (`AttemptCount == 0 && LastAssessedAt == null`), boosting priority for items tied to an upcoming exam within 14 days.
    - `GetCourseExamReadinessAsync(Guid userId, Guid courseId, CancellationToken ct)` → `CourseExamReadinessDto?` evaluating `lecture`/`practice`/`laboratory` items scheduled after any prior `midterm` and on/before the next upcoming `midterm`/`exam` within 14 days against `course.TargetMasteryPercent ?? 80` (counting unassessed items in that window as below target).
    - `CreateFlashcardsFromMissedAttemptAsync(Guid userId, Guid quizId, Guid attemptId, CancellationToken ct)` → deterministic zero-LLM `UniversityFlashcardDeckDetailDto` (`Front = question.Prompt`, `Back = "**Answer:** <correctOption>\n\n<explanation>"`, `Category = firstConcept`).
  - Generalized routes alongside existing `/api/university/...`:
    - `GET /api/quizzes?courseId=&curriculumId=&topicId=`, `GET /api/quizzes/{id}`, `POST /api/quizzes/{id}/attempt`, `GET /api/quizzes/{id}/attempts`, `POST /api/quizzes/{id}/attempts/{attemptId}/flashcards-from-misses`, `DELETE /api/quizzes/{id}`.
    - `GET /api/flashcards?courseId=&curriculumId=&topicId=`, `GET /api/flashcards/{id}`, `POST /api/flashcards/{id}/attempt`, `DELETE /api/flashcards/{id}`.
    - `GET /api/learning/recommendations`, `GET /api/university/courses/{courseId}/exam-readiness`.
    - `UpdateCourseRequest` / `UniversityCourseDto` expose `int? TargetMasteryPercent`.

- [ ] **Step 1: Write failing tests in `api/Atrium.Api.Tests/MasteryAndQuizAttemptsTests.cs`**

Cover 5 tests:
1. `RecordAttempt_LegacyScoreOnlyPayload_StillWorks_AndRecordsAttemptRow`: POST `{ score: 2 }` to `/api/university/quizzes/{id}/attempt` returns 200 with updated `LastScore`/`BestScore`/`AttemptCount` and creates a `QuizAttempt` row without error.
2. `RecordAttempt_PerQuestionTargets_UpdatesEachLectureIndependently_WithoutCorruptingUntargeted`: a course quiz with Q0+Q1 tagged to Lecture 1 (both correct = 100%) and Q2+Q3 tagged to Lecture 2 (both wrong = 0%) plus Q4 untagged sets Lecture 1 mastery to `100`, Lecture 2 mastery to `0`, and leaves Lecture 3 untouched (`null`).
3. `PreExamReadiness_UsesMidtermDateWindow_IncludesUnassessed_WhileReviewQueueExcludesUnassessed`: create a course with Midterm 1 (day -10), Lectures 1–2 (before Midterm 1), Lectures 3–4 + Lab 1 (between Midterm 1 and Midterm 2 at day +5), Lecture 5 (day +12, after Midterm 2), and Homework 1 (day +2). Assess only Lecture 3 at `90%`. Assert:
   - `GET /api/university/courses/{id}/exam-readiness` reports Midterm 2 in 5 days with **2 weak/unassessed items** (Lecture 4 and Lab 1 — NOT Lectures 1–2, NOT Lecture 5, NOT Homework 1, NOT Lecture 3).
   - `GET /api/learning/recommendations` contains **0 unassessed items** (does not include Lecture 4 or Lab 1).
4. `CreateFlashcardsFromMissedAttempt_CreatesDeckWithOnlyMissedQuestions`: submit an attempt missing 2 of 4 questions; call `POST /api/quizzes/{id}/attempts/{attemptId}/flashcards-from-misses`; assert returned deck has exactly 2 cards containing the missed prompts and correct answers/explanations, playable via `GET /api/flashcards/{deckId}`.
5. `MasteryDecay_DropsEffectiveMasteryAfterNextReviewAt`: using a fake `TimeProvider` advanced 10 days past `NextReviewAt`, verify `EffectiveMasteryPercent` decays below raw `MasteryPercent` and rises to the top of `GET /api/learning/recommendations`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --filter MasteryAndQuizAttemptsTests`
Expected: FAIL.

- [ ] **Step 3: Implement `MasteryService` and generalize `QuizEndpoints`, `FlashcardEndpoints`, `UniversityEndpoints`, `LearningEndpoints`**

- Register `TimeProvider.System` (if not already registered) and `Scoped<MasteryService>` in `Program.cs`.
- Implement `MasteryService.cs` with EWMA mastery update, SM-2 interval update, gentle post-due decay (`raw * max(0.35, exp(-0.04 * overdueDays))`), Review Queue query (assessed-only + upcoming-exam boost), Pre-Exam Readiness date-window query (`lecture`, `practice`, `laboratory` only), and deterministic missed-question flashcard generation.
- Update `QuizEndpoints.cs` and `FlashcardEndpoints.cs` to serve both legacy `/api/university/...` routes (preserving existing response DTOs where expected) and generalized `/api/quizzes/...` and `/api/flashcards/...` routes; wire `MasteryService` into attempt recording.
- Update `UniversityContracts.cs` & `UniversityEndpoints.cs` to persist `TargetMasteryPercent` and expose `GET /api/university/courses/{courseId}/exam-readiness`.
- Expose `GET /api/learning/recommendations` in `LearningEndpoints.cs` (`HumanOrAgentPolicy`, `learning:read`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --filter "MasteryAndQuizAttemptsTests|QuizTests|FlashcardTests|UniversityEndpointsTests"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/Atrium.Api/Learning api/Atrium.Api/University api/Atrium.Api/Endpoints api/Atrium.Api/Program.cs api/Atrium.Api.Tests/MasteryAndQuizAttemptsTests.cs
git commit -m "feat(learning): add mastery engine, per-question quiz tracking, pre-exam readiness, and miss flashcards"
```

---

### Task 4: AI Curriculum Tools (`KnowledgeWriteService`, `OpenAiChatService`) & `/mcp` Tools (`AtriumMcpTools`)

**Files:**
- Modify: `api/Atrium.Api/Knowledge/KnowledgeWriteService.cs`
- Modify: `api/Atrium.Api/Chat/OpenAiChatService.cs`
- Modify: `api/Atrium.Api/Mcp/AtriumMcpTools.cs`
- Test: `api/Atrium.Api.Tests/LearningAiAndMcpTests.cs`

**Interfaces:**
- Consumes: Task 2 `LearningService`; Task 3 `MasteryService`, generalized `UniversityQuiz`/`UniversityFlashcardDeck`.
- Produces:
  - `KnowledgeWriteService`:
    - `CreateCurriculumAsync(ClaimsPrincipal principal, bool requirePatScope, CreateCurriculumRequest request, CancellationToken ct)` (supports nested `modules` + `topics` in a single atomic call, validating prerequisite cycles).
    - `UpdateCurriculumStructureAsync(ClaimsPrincipal principal, bool requirePatScope, Guid curriculumId, UpdateCurriculumStructureRequest request, CancellationToken ct)` (adds modules/topics or updates existing topic titles/descriptions/prerequisites).
    - Updated `CreateQuizAsync` & `CreateFlashcardsAsync`: accept optional `courseId`, `universityActivityItemId`, `learningCurriculumId`, `learningTopicId`, `learnSessionId`, `purpose` (requiring at least one parent or allowing standalone when `learnSessionId != null`), plus per-question `concepts`, `targetKind`, `targetId`.
  - `OpenAiChatService` tools (unscoped chat & curriculum creation): `list_curriculums`, `get_curriculum`, `create_curriculum`, `update_curriculum_structure`, `get_review_recommendations`, plus updated `create_quiz`/`create_flashcards`; emits `{"type":"mutation","domain":"learning","id":"...","title":"..."}`.
  - `AtriumMcpTools` tools: `list_curriculums`, `get_curriculum`, `get_review_recommendations` (`learning:read`), `create_curriculum`, `update_curriculum_structure` (`learning:write`).

- [ ] **Step 1: Write failing tests in `api/Atrium.Api.Tests/LearningAiAndMcpTests.cs`**

Cover 3 tests:
1. `Chat_CreateCurriculumTool_CreatesNestedRoadmap_AndEmitsLearningMutationEvent`: fake OpenAI returns `create_curriculum` with 2 modules and 3 topics (including valid prerequisite link); assert SSE stream contains `{"type":"mutation","domain":"learning",...}` and `GET /api/learning/curriculums` returns the full nested structure.
2. `Chat_CreateQuizForLearningTopic_SucceedsWithoutUniversityCourse`: fake OpenAI calls `create_quiz` with `learningTopicId` (no `courseId`) and per-question `concepts` + `targetKind="learning_topic"` + `targetId`; assert quiz is persisted and playable via `GET /api/quizzes/{id}`.
3. `Mcp_LearningTools_EnforceReadAndWriteScopes_AndHidePrivateNotes`: test `/mcp` `list_curriculums`, `get_curriculum`, `create_curriculum`, and `get_review_recommendations` with a `learning:read`-only PAT (reads succeed, private `AllowAgentRead = false` topic notes omitted, `create_curriculum` returns forbidden error) and a `learning:read` + `learning:write` PAT (`create_curriculum` succeeds).

- [ ] **Step 2: Run tests to verify they fail**

Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --filter LearningAiAndMcpTests`
Expected: FAIL.

- [ ] **Step 3: Implement tools in `KnowledgeWriteService`, `OpenAiChatService`, and `AtriumMcpTools`**

- Extend `KnowledgeWriteService` with `CreateCurriculumAsync`, `UpdateCurriculumStructureAsync`, and generalized `CreateQuizAsync`/`CreateFlashcardsAsync` (verifying `learning:write` when `requirePatScope` is true and ownership of `learningCurriculumId`/`learningTopicId`).
- Register tool schemas, dispatch cases, and status labels (`"Creating learning curriculum…"`, `"Checking review recommendations…"`, etc.) in `OpenAiChatService.cs`.
- Add the 5 MCP tools in `AtriumMcpTools.cs` following the exact `GetPrincipal()` + `ToToolResult(...)` pattern of `list_courses`/`get_course`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --filter "LearningAiAndMcpTests|KnowledgeAndMcpTests|QuizTests"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/Atrium.Api/Knowledge api/Atrium.Api/Chat api/Atrium.Api/Mcp api/Atrium.Api.Tests/LearningAiAndMcpTests.cs
git commit -m "feat(learning): expose curriculum, topic quiz, and review tools in AI chat and MCP"
```

---

### Task 5: Isolated Matplotlib `plot-runner` Sidecar & `render_plot` Tool

**Files:**
- Create: `plot-runner/Dockerfile`
- Create: `plot-runner/requirements.txt`
- Create: `plot-runner/plot_runner.py`
- Create: `plot-runner/test_plot_runner.py`
- Modify: `docker-compose.yml`
- Create: `api/Atrium.Api/Chat/PlotRunnerOptions.cs`
- Create: `api/Atrium.Api/Chat/PlotRunnerService.cs`
- Modify: `api/Atrium.Api/Endpoints/AttachmentEndpoints.cs`
- Modify: `api/Atrium.Api/Chat/OpenAiChatService.cs`
- Modify: `api/Atrium.Api/Program.cs`
- Test: `api/Atrium.Api.Tests/PlotRunnerTests.cs`

**Interfaces:**
- Consumes: `IAttachmentStorage`, `AttachmentKinds.GeneratedPlot` (Task 1), `OpenAiChatService` tool loop.
- Produces:
  - HTTP contract on `plot-runner` (`POST /render` on port `8090`, `GET /health`):
    - Request JSON: `{ "code": string, "format": "svg" | "png", "widthInches": number, "heightInches": number }`
    - Success JSON (`200`): `{ "ok": true, "contentType": "image/svg+xml" | "image/png", "dataBase64": string }`
    - Error JSON (`200` with `ok: false` or `400`): `{ "ok": false, "error": string }`
  - `PlotRunnerOptions` (`SectionName = "Atrium:PlotRunner"`): `Mode` (`"sidecar" | "subprocess" | "disabled"`, default `"disabled"` in tests/if unconfigured, `"sidecar"` in `docker-compose.yml`), `Url` (`"http://plot-runner:8090"`), `PythonExecutable` (`"python3"`), `TimeoutSeconds` (`10`), `MaxOutputBytes` (`2_000_000`).
  - `PlotRunnerService.RenderAndSavePlotAsync(Guid userId, RenderPlotRequest request, Guid? courseId, Guid? learningCurriculumId, Guid? learningTopicId, CancellationToken ct)` → `RenderPlotResult(bool Ok, Guid? AttachmentId, string? Markdown, string? Error)`.
  - `render_plot` tool in `OpenAiChatService` (included in tool list only when `PlotRunnerService.IsEnabled`).
  - `AttachmentEndpoints` serves `AttachmentKinds.GeneratedPlot` inline with `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox` when `ContentType == "image/svg+xml"`.

- [ ] **Step 1: Write failing Python tests (`plot-runner/test_plot_runner.py`) and C# tests (`api/Atrium.Api.Tests/PlotRunnerTests.cs`)**

In `plot-runner/test_plot_runner.py` (using `unittest`, testing AST validator, SVG sanitizer, and subprocess execution):
1. `test_ast_rejects_forbidden_imports_and_builtins`: asserts `import os`, `import subprocess`, `import socket`, `from pathlib import Path`, `__import__('os')`, `open('/etc/passwd')`, `eval('1+1')`, `exec('x=1')` all fail validation with clear error messages.
2. `test_ast_allows_matplotlib_numpy_math`: asserts `import numpy as np`, `import matplotlib.pyplot as plt`, `import math` pass validation.
3. `test_svg_sanitizer_strips_script_and_event_handlers`: asserts `<script>alert(1)</script>` and `onload="alert(1)"` are removed from SVG output while valid `<svg><path .../></svg>` is preserved.
4. `test_timeout_terminates_infinite_loop`: asserts `while True: pass` returns `{ ok: False, error: ...timeout... }` within 3s (using short timeout param in test).

In `api/Atrium.Api.Tests/PlotRunnerTests.cs`:
1. `RenderPlot_SelfHealsTraceback_SavesAttachment_AndServesSvgWithStrictCsp`: configure `PlotRunnerOptions(Mode = "sidecar", Url = "http://plot-runner.test")` with fake HTTP handler returning `{ ok: false, error: "NameError: name 'x' is not defined" }` on first call and valid SVG base64 on second call; fake OpenAI fixes code on round 2. Assert:
   - Agent receives error on round 1 and succeeds on round 2.
   - Resulting `Attachment` has `Kind == "generated_plot"` and `ContentType == "image/svg+xml"`.
   - `GET /api/attachments/{id}` returns `200`, `image/svg+xml`, `X-Content-Type-Options: nosniff`, and `Content-Security-Policy` containing `default-src 'none'` and `sandbox`.
   - Second user gets `404` on `GET /api/attachments/{id}`.
2. `RenderPlot_WhenDisabled_IsOmittedFromOpenAiToolList`: with `Mode = "disabled"`, assert the OpenAI request payload's `tools` array does not include `render_plot`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `python3 -m unittest plot-runner/test_plot_runner.py`
Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --filter PlotRunnerTests`
Expected: FAIL.

- [ ] **Step 3: Implement `plot-runner/`, `docker-compose.yml` sidecar, `PlotRunnerService`, `AttachmentEndpoints` CSP, and `render_plot` tool**

- Create `plot-runner/requirements.txt` (`matplotlib`, `numpy`, `scipy`) and `plot-runner/Dockerfile` (`python:3.12-slim`, non-root user, `EXPOSE 8090`, `CMD ["python", "plot_runner.py"]`).
- Implement `plot-runner/plot_runner.py`:
  - `validate_plot_ast(code: str)` using Python `ast.parse` allowing only imports from `{"matplotlib", "matplotlib.pyplot", "matplotlib.patches", "matplotlib.ticker", "matplotlib.colors", "matplotlib.cm", "mpl_toolkits.mplot3d", "numpy", "scipy", "scipy.stats", "scipy.signal", "scipy.optimize", "scipy.interpolate", "math", "statistics", "itertools", "fractions", "decimal", "colorsys"}` and rejecting calls/names in `{"__import__", "eval", "exec", "compile", "open", "input", "breakpoint", "globals", "locals", "vars", "getattr", "setattr", "delattr"}` and dunder attribute access (`__subclasses__`, `__builtins__`, etc.).
  - `sanitize_svg(svg_bytes: bytes) -> bytes` removing `<script>` tags, `javascript:` URIs, and `on*` event handler attributes.
  - `execute_plot(code, fmt, width_inches, height_inches, timeout_sec)` spawning a fresh `python3 -I` child process with scrubbed env (`MPLBACKEND=Agg`, `MPLCONFIGDIR=/tmp/mpl`), `resource.setrlimit` (`RLIMIT_CPU`, `RLIMIT_AS`), clean neutral Atrium matplotlib rcParams preamble (`figure.facecolor='none'`, crisp slate axes/ticks legible in both light & dark themes, `dpi=150`), saving to temp file and returning base64.
  - Lightweight stdlib `ThreadingHTTPServer` serving `GET /health` and `POST /render`.
- Update `docker-compose.yml` with an `internal_plot` (`internal: true`) network connecting `atrium` and `plot-runner` (`read_only: true`, `tmpfs: ["/tmp:size=128m,noexec,nosuid"]`, `mem_limit: 512m`, `cpus: 1.0`, `pids_limit: 64`, no secrets, no host ports) and set `Atrium__PlotRunner__Mode: sidecar` + `Atrium__PlotRunner__Url: http://plot-runner:8090` on `atrium`.
- Implement `PlotRunnerOptions.cs`, `PlotRunnerService.cs` (supporting `sidecar`, `subprocess` invoking `plot_runner.py --cli` with scrubbed env, and `disabled`), update `AttachmentEndpoints.cs` to serve `AttachmentKinds.GeneratedPlot` inline with `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox` for SVGs, register in `Program.cs`, and wire `render_plot` into `OpenAiChatService.cs` (with system prompt guidance: prefer `render_plot` for quantitative math/data/scientific plots, `svg` for simple conceptual diagrams, and `explainer` for interactive simulations).

- [ ] **Step 4: Run Python and C# tests to verify they pass**

Run: `python3 -m unittest plot-runner/test_plot_runner.py`
Expected: PASS.
Run: `dotnet test api/Atrium.Api.Tests/Atrium.Api.Tests.csproj --filter "PlotRunnerTests|AttachmentEndpointsTests"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add plot-runner docker-compose.yml api/Atrium.Api/Chat api/Atrium.Api/Endpoints/AttachmentEndpoints.cs api/Atrium.Api/Program.cs api/Atrium.Api.Tests/PlotRunnerTests.cs
git commit -m "feat(plots): add isolated Matplotlib plot-runner sidecar and render_plot AI tool"
```

---

### Task 6: Frontend Clients, Generalized Quiz Player & Authenticated Chat Plot Images

**Files:**
- Modify: `web/src/types/atrium.ts`
- Create: `web/src/lib/learningClient.ts`
- Modify: `web/src/lib/quizClient.ts`
- Modify: `web/src/lib/flashcardClient.ts`
- Modify: `web/src/lib/notesClient.ts`
- Modify: `web/src/components/QuizPlayerModal.tsx`
- Modify: `web/src/components/ChatSidebar.tsx`
- Test: `web/tests/learning-core.test.mjs`

**Interfaces:**
- Consumes: Task 2 `/api/learning/...`, Task 3 `/api/quizzes/...`, `/api/flashcards/...`, `/api/learning/recommendations`, `/api/university/courses/{id}/exam-readiness`, Task 5 `/api/attachments/{id}` (`generated_plot`).
- Produces:
  - `AppView = 'dashboard' | 'university' | 'learning' | 'notes' | 'account'`.
  - `learningClient.ts` functions: `listCurriculums`, `getCurriculum`, `createCurriculum`, `updateCurriculum`, `deleteCurriculum`, `createLearningModule`, `updateLearningModule`, `deleteLearningModule`, `createLearningTopic`, `updateLearningTopic`, `deleteLearningTopic`, `getReviewRecommendations`, `getCourseExamReadiness`.
  - `quizClient.ts`: `listQuizzes(filter)`, `getQuiz(id)`, upgraded `recordQuizAttempt(quizId, score, options?)` (calling `POST /api/quizzes/{id}/attempt` with optional `mode`, `durationSeconds`, `answers` and returning `QuizAttemptDetail`), `createFlashcardsFromMissedAttempt(quizId, attemptId)` returning `UniversityFlashcardDeckDetail`.
  - `notesClient.ts` / `types/atrium.ts`: `NoteTreeResponse` adds `learningCurriculums: LearningCurriculumNotesTree[]`; `createNote` accepts optional `learningCurriculumId` / `learningTopicId`.
  - `QuizPlayerModal`: submits per-question `answers` + `mode`, invokes optional `onAttemptCompleted?: (attempt: QuizAttemptDetail) => void`, and shows **"Create Flashcards from Missed Questions"** when `missedCount > 0` (invoking `onCreateFlashcardsFromMisses?: (quizId: string, attemptId: string) => Promise<void>`).
  - `ChatSidebar`: renders `![alt](/api/attachments/<id>)` via authenticated `fetchAttachmentObjectUrl` (so `render_plot` SVGs/PNGs display immediately inside chat bubbles without broken auth requests).

- [ ] **Step 1: Write failing frontend tests in `web/tests/learning-core.test.mjs`**

Test pure helper functions exported from `web/src/lib/learningHelpers.ts` (a clean, DOM-free helper module imported by `QuizPlayerModal`, `ChatSidebar`, and `LearningPage`):
1. `buildQuizAttemptAnswers(questions, answersMap)` produces ordered `{ questionIndex, selectedOptionIndex }` entries omitting unanswered questions and calculating `missedCount` accurately.
2. `extractInternalAttachmentId(src)` extracts `<uuid>` from `/api/attachments/<uuid>` and returns `null` for external URLs (`https://...`) or data URLs.
3. `formatExamReadinessSummary(readiness)` formats `"Exam in 5 days · 2 items below 80% target (1 unassessed)"` cleanly for singular/plural days and items.

- [ ] **Step 2: Run frontend tests to verify they fail**

Run: `npm --prefix web run test`
Expected: FAIL (missing `learningHelpers.ts`).

- [ ] **Step 3: Implement `learningHelpers.ts`, TypeScript types, API clients, `QuizPlayerModal` upgrades, and `ChatSidebar` authenticated plot image renderer**

- Add Learning, QuizAttempt, ReviewRecommendation, and ExamReadiness types to `web/src/types/atrium.ts` and add `'learning'` to `AppView` and `'learning_curriculum' | 'learning_topic'` to `NoteLinkKind`.
- Create `web/src/lib/learningHelpers.ts` and `web/src/lib/learningClient.ts`; extend `web/src/lib/quizClient.ts`, `web/src/lib/flashcardClient.ts`, and `web/src/lib/notesClient.ts` (supporting `learningCurriculumId` / `learningTopicId` in `createNote`).
- Update `web/src/components/QuizPlayerModal.tsx` to call `recordQuizAttempt` with per-question `answers` + `mode`, retain `lastAttemptId`, invoke `onAttemptCompleted`, and render the **"Create Flashcards from Missed Questions"** action button in the results banner whenever `score < total` and `onCreateFlashcardsFromMisses` is provided.
- Update `web/src/components/ChatSidebar.tsx` (`CHAT_MARKDOWN_COMPONENTS`) with a `ChatMarkdownImg` component that detects `/api/attachments/<id>` via `extractInternalAttachmentId` and resolves it via `fetchAttachmentObjectUrl` from `attachmentsClient.ts` (showing a clean loading frame and theme-friendly card container for plots).

- [ ] **Step 4: Run frontend tests and typecheck**

Run: `npm --prefix web run test && npm --prefix web run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/types/atrium.ts web/src/lib/learningHelpers.ts web/src/lib/learningClient.ts web/src/lib/quizClient.ts web/src/lib/flashcardClient.ts web/src/lib/notesClient.ts web/src/components/QuizPlayerModal.tsx web/src/components/ChatSidebar.tsx web/tests/learning-core.test.mjs
git commit -m "feat(web): add learning clients, per-question quiz tracking with miss flashcards, and chat plot rendering"
```

---

### Task 7: Structured Learning Page (`LearningPage.tsx`), Review Queue, University Pre-Exam Banner & App Integration

**Files:**
- Create: `web/src/components/LearningPage.tsx`
- Modify: `web/src/components/TopBar.tsx`
- Modify: `web/src/components/UniversityPage.tsx`
- Modify: `web/src/components/NotesSidebar.tsx`
- Modify: `web/src/components/AccountPage.tsx`
- Modify: `web/src/components/CommandPalette.tsx`
- Modify: `web/src/App.tsx`
- Modify: `web/src/styles.css`

**Interfaces:**
- Consumes: Task 6 `learningClient`, `learningHelpers`, `QuizPlayerModal`, `FlashcardPlayerModal`, `ExplainerViewerModal`, `AppView`.
- Produces:
  - `LearningPage.tsx` with segmented sub-nav (`Curriculums` | `Review Queue`; Milestones 2 and 3 will add `Sessions` and `Knowledge Map` here):
    - **Curriculums view:** Create/edit/archive/delete curriculum, **"Generate with AI"** button (opens chat with a structured curriculum-builder prefill using `create_curriculum`), ordered Modules & Topics roadmap with prerequisite pills, external links, per-topic notes/attachments/quizzes/flashcards/explainers, mastery badge, and status pill (`Not Started` / `Learning` / `Mastered`).
    - **Review Queue view:** Ranked list of assessed due/weak University lectures & Curriculum topics with mastery %, days overdue, upcoming exam badge, **"Take Quiz"** (if quiz exists), **"Add to Today's Checklist"**, and **"Schedule Review"** (creates 30-min calendar event).
  - `UniversityPage.tsx`: Course **Pre-Exam Readiness Banner** (when `examReadiness` reports upcoming `midterm`/`exam` within 14 days with weak/unassessed items; in Milestone 1 its CTA opens Course-scoped AI chat prefilled to review/quiz those exact weak lectures — Milestone 2 upgrades this CTA to launch Learn Mode pre-scoped to them) + per-course `TargetMasteryPercent` input in course settings + wiring `onCreateFlashcardsFromMisses` on `QuizPlayerModal` so newly generated decks open directly in `FlashcardPlayerModal`.
  - `TopBar.tsx` (desktop **Learning** nav pill + mobile `Uni | Learn` top switcher pill when on `university` or `learning` view, keeping `MobileTabBar` at 5 slots), `NotesSidebar.tsx` (Structured Learning tree section), `AccountPage.tsx` (`learning:read`, `learning:write` PAT scope chips), `CommandPalette.tsx` (`Go to Learning`, `Review Queue`), `App.tsx` (handles `activeView === 'learning'` and auto-refreshes curriculums on `mutation` SSE with `domain === 'learning'`).

- [ ] **Step 1: Add unit test coverage for mobile switcher & Learning view helpers in `web/tests/learning-core.test.mjs`**

Add tests asserting `shouldShowUniLearnSwitcher(activeView)` returns `true` only for `'university'` and `'learning'`, and `groupTopicsByModule(modules, topics)` preserves `sortOrder` and resolves prerequisite topic titles cleanly.

- [ ] **Step 2: Run frontend tests to verify the new test fails**

Run: `npm --prefix web run test`
Expected: FAIL (`shouldShowUniLearnSwitcher` / `groupTopicsByModule` not defined).

- [ ] **Step 3: Implement `LearningPage.tsx` and wire navigation, Pre-Exam Banner, Notes tree, PAT scopes, and styles**

- Export `shouldShowUniLearnSwitcher` and `groupTopicsByModule` in `web/src/lib/learningHelpers.ts`.
- Create `web/src/components/LearningPage.tsx` following Atrium's design tokens and card/modal conventions in `docs/design/style-guide.md` (clean Curriculums roadmap + module/topic modals + per-topic Quiz/Flashcard/Explainer/Note/Attachment panels + Review Queue with 1-click checklist & calendar scheduling).
- Update `TopBar.tsx`, `UniversityPage.tsx` (Pre-Exam Readiness Banner + `TargetMasteryPercent` + `onCreateFlashcardsFromMisses`), `NotesSidebar.tsx` (Structured Learning section), `AccountPage.tsx` (`learning:read`, `learning:write`), `CommandPalette.tsx`, `App.tsx`, and `styles.css`.

- [ ] **Step 4: Run full verification across backend, frontend, and plot-runner**

Run: `dotnet test api/Atrium.sln`
Expected: All xUnit tests PASS.
Run: `python3 -m unittest plot-runner/test_plot_runner.py`
Expected: All Python tests PASS.
Run: `npm --prefix web run typecheck && npm --prefix web run test && npm --prefix web run build`
Expected: TypeScript check, Node tests, and Vite production build all PASS with zero errors.

- [ ] **Step 5: Commit**

```bash
git add web/src web/tests/learning-core.test.mjs
git commit -m "feat(web): add Structured Learning tab, Review Queue, and University pre-exam readiness banner"
```

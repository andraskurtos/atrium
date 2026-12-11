# Learn Harness, Structured Learning, Mastery Tracking & Personal Knowledge Graph — Design Spec

**Date:** 2026-12-10  
**Status:** Ready for user approval (builder-checked)  
**Builds on:** `OpenAiChatService`, `ChatSidebar`, `UniversityPage`, `QuizPlayerModal`, `FlashcardPlayerModal`, `InlineExplainerFrame`, `StaticSvgFigure`, `NotesPage` (`[[wikilinks]]` + `atrium://` citations), `KnowledgeReadService`, `KnowledgeWriteService`, `AiConfigService`, `ArtifactTextBackfillService`

---

## 1. Intent & Why

Atrium already tracks university courses, lectures, notes, PDFs, quizzes, flashcards, and interactive explainers, and provides an AI chat sidebar. Today, studying with the AI is purely ad-hoc Q&A: chat is limited to a single course scope, quizzes only store aggregate scores without per-topic diagnostics, there is no home for self-directed hobby learning outside school logistics, and knowledge gained in one session never carries forward to enrich future explanations.

This project adds an end-to-end **agentic learning system** inspired by structured study harnesses (e.g., `amosblomqvist/learnharness`) and Obsidian-style personal knowledge mapping:

1. **Active guided tutoring (Learn Mode)** that diagnoses your baseline, adapts a study plan to your actual goal (exam recall vs. deeper understanding vs. custom goal), teaches page by page in a clean textbook split view with live Q&A, verifies retention, and saves durable reference notes.
2. **Structured Learning** — a clean, self-paced home for hobby and self-directed curriculums (`Curriculum → Modules → Topics`) separate from university attendance, grading, and calendar scheduling.
3. **Granular performance & mastery tracking** across quizzes and lessons so Atrium knows what you understand, what is slipping, and what to review before exams.
4. **A Personal Knowledge Graph** connecting concepts, prerequisites, mastery levels, and provenance across your University courses, Structured Learning curriculums, and opted-in Notes — giving you an interactive map of your brain *and* letting the tutor pull concrete analogies/metaphors from unrelated domains you already master.
5. **Self-healing Matplotlib plotting (`render_plot`)** so technical, mathematical, and data-heavy lessons can render real publication-grade plots alongside SVGs and interactive HTML explainers.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
1. **Clickable Learn Mode with Multi-Source Selection:**
   - A clickable **Learn** trigger in `ChatSidebar` (and 1-click **Learn** buttons on University lectures and Structured Learning topics).
   - Detailed multi-source selection: any combination of University courses, specific lectures/activity items inside them, Structured Learning curriculums/modules/topics, or freeform/web-researched topics (zero course/curriculum required).
2. **Server-Enforced 4-Stage Learn Harness (`Intake → Diagnostic → Planning → Teaching → Verifying → Completed`):**
   - **Intake:** Clarifies learning goal — *Exam Recall*, *Deepen Understanding*, or *Custom* natural-language goal. For *Recall*, asks exam format (*Multiple Choice* vs. *Detailed Answer*) and target memorization/mastery goal.
   - **Diagnostic:**
     - *Recall + Multiple Choice:* Generates a preliminary MCQ diagnostic quiz played in the existing `QuizPlayerModal`, automatically reporting per-question results back to the tutor.
     - *Recall + Detailed Answer:* Asks targeted open-ended diagnostic questions directly in chat and evaluates answers.
     - *Deepen Understanding (non-recall):* Skips formal recall diagnostic and memorization target (optional light baseline check, then straight to planning).
   - **Planning:** Builds and persists a tailored, dependency-ordered study plan for the session (grounded in selected notes/PDFs, web research, and Knowledge Graph mastery), visible and adaptable mid-session.
   - **Teaching (Fullscreen Split View):**
     - **Left pane:** Markdown "textbook" rendered page by page (KaTeX math, GFM tables, static SVGs, inline interactive HTML explainers, Matplotlib plots, live `atrium://pdf` and `atrium://note` citations, and clickable cross-domain analogy pills).
     - **Right pane:** Page-anchored Tutor Q&A chat with **highlight-to-ask** on textbook passages. Side Q&A stays clean per page while feeding unresolved confusions back into subsequent pages.
     - Light comprehension check-ins tailored to the goal (stricter for recall, lighter/optional for deep understanding).
   - **Verifying & Wrap-Up:**
     - Once learner and tutor agree the theme is sufficiently covered, generates a follow-up quiz for recall sessions (MCQ in `QuizPlayerModal` or detailed-answer questions in chat), evaluates against the target goal, provides targeted weak-spot reminders, and offers 1-click **Flashcards from misses**.
     - Offers to save a polished **Reference Note** linked back to the University lecture/course, Structured Learning topic, or Notes folder.
     - Updates mastery scores, spaced-review dates, and queues Knowledge Graph extraction.
3. **Structured Learning Tab (`Learning`):**
   - Sibling to `University` in top navigation (and mobile nav) with four sub-views:
     - **Curriculums:** Self-paced `Curriculum → Modules → Topics` roadmaps, editable manually or generated/expanded by AI, with per-topic notes, attachments/URLs, quizzes, flashcards, explainers, mastery %, and 1-click **Learn**.
     - **Sessions:** Dedicated archive of active & completed Learn sessions (kept cleanly separate from `ChatSidebar`'s regular chat rail), also surfaced directly under linked University lectures/courses and Curriculum topics.
     - **Knowledge Map:** Interactive Obsidian-style force-directed concept graph colored by mastery, filterable by domain/course/curriculum/notes, with full manual curation (rename, merge, edit, add/remove edges, override mastery, delete with tombstone protection) and persistent per-folder/per-note sync toggles.
     - **Review Queue:** Spaced-review reminders and weak spots across both University and Structured Learning (assessed/started items only), with 1-click "Start Learn session" and optional "Add to Today checklist / Calendar".
4. **Generalized Quizzes, Flashcards & Mastery Analytics:**
   - Decouple quizzes and flashcard decks from mandatory `UniversityCourse` ownership so they attach cleanly to Uni courses/lectures, Structured Learning curriculums/topics, Learn sessions, or standalone topics.
   - Record full per-attempt and per-question (concept- and target-tagged) quiz history so multi-lecture and whole-course quizzes accurately update each individual lecture/topic's mastery.
   - Surface pre-exam readiness nudges on University courses with upcoming dated `midterm`/`exam` items (automatic date-window scoping of `lecture`, `practice`, and `laboratory` items, including unassessed past items).
5. **Personal Knowledge Graph, Cross-Domain Analogies & `/mcp` Integration:**
   - Persistent concept/edge/provenance graph in PostgreSQL with mastery levels, spaced-review schedules, manual curation + tombstone/edit-lock protection, and persistent per-note/per-folder opt-in sync.
   - Asynchronous background extraction from Learn sessions, quiz attempts, and opted-in Notes (plus zero-token structural edges from existing `[[wikilinks]]`), using an optional `DefaultFastModelId` slot in AI Settings to keep costs low.
   - Tutor tool (`query_knowledge_graph`) to fetch prior mastery, prerequisites, and high-mastery concepts from *distinct* domains for metaphors/analogies.
   - Expose Structured Learning and `query_knowledge_graph` via `/mcp` under new `learning:read` and `learning:write` PAT scopes (mirroring `university:*` and `notes:*`).
6. **Isolated Matplotlib Plotting Tool (`render_plot`):**
   - Server-side `render_plot` tool backed by a locked-down Python (`matplotlib`, `numpy`, `scipy`) sidecar container in Docker Compose (with scrubbed-env local subprocess fallback for dev).
   - Agent sees Python tracebacks in its tool loop and self-heals broken code before rendering; successful plots are saved as real Atrium attachments (`generated_plot`) so they work seamlessly in chat, Learn textbook pages, mobile browsers, and saved Markdown reference notes.

### Non-Goals
- No calendar time-blocking, attendance tracking, credits, semesters, or grade equations inside Structured Learning (time-blocked school work belongs in University).
- No collaborative/multi-user shared graphs or social leaderboards — all learning data, mastery stats, and Knowledge Graphs remain strictly per-user isolated.
- No external CDN script/font dependencies for charts, graph rendering, or explainers (everything bundled locally or rendered server-side).
- No destructive AI delete tools for curriculums, courses, or graph nodes (users delete manually in UI).
- No speech dictation/transcription subsystem in this project (can be added independently later).

### Anti-Goals
- **Never execute LLM-generated Python inside the main `atrium` API container in production** where `ATRIUM_JWT_SECRET`, Postgres credentials, or `/app/uploads` live.
- **Never force recall diagnostics or memorization targets on non-recall sessions** — if a user asks to deepen understanding, respect that and skip recall gates.
- **Never leak private notes (`AllowAgentRead == false`) or un-opted-in Notes into the Knowledge Graph.**
- **Never break existing University workflows** (existing course quizzes, flashcards, explainers, grading, attendance, calendar events, and single-course chat must keep working seamlessly).
- **Never let background graph extraction block or slow down live chat/Learn streaming.**

---

## 3. Constraints

- **Backend stack:** ASP.NET Core (.NET 10), Entity Framework Core with PostgreSQL 17 (`AppDbContext`), `IHostedService` background workers (matching `ArtifactTextBackfillService`), single-origin deployment via Docker Compose (`postgres` + `atrium` + optional `caddy`), backed up via `scripts/backup.sh` (`pg_dump` + uploads tarball).
- **Frontend stack:** React 19, TypeScript, Vite PWA (`web/`), `react-markdown` + `remark-gfm` + `remark-math` + `rehype-katex`, existing CSS design tokens & light/dark theme (`docs/design/style-guide.md`).
- **Existing UI components to reuse:** `QuizPlayerModal`, `FlashcardPlayerModal`, `InlineExplainerFrame`, `StaticSvgFigure`, `NoteSourcesFooter` / `atrium://` citation resolver, `MarkdownEditor`.
- **Auth & multi-user isolation:** All endpoints require `HumanJwtOnlyPolicy` (or scoped PATs where exposed via `/mcp`), every query filters by `UserId`, and existing household AI config sharing (`AiConfigService`) must apply cleanly to Learn mode and `DefaultFastModelId`.
- **Mobile usability:** Split view and Knowledge Map must degrade cleanly to mobile tabs/panels (e.g., `Textbook` | `Q&A` segmented toggle on narrow viewports).

---

## 4. Approaches Considered

### Approach A: Dedicated Learning Core + Server State Machine + Isolated Matplotlib Sidecar *(Selected)*
- **Summary:** Keep `UniversityCourse` focused on school logistics; add dedicated `LearningCurriculum → LearningModule → LearningTopic` entities; generalize quizzes/flashcards/explainers with nullable FKs + per-attempt/per-question tracking; add a durable `LearnSession` state machine driving stage-specific prompts/tools; store the Personal Knowledge Graph in PostgreSQL with an async background extractor; run Matplotlib in a locked-down Python sidecar container (`plot-runner`) with self-healing tool feedback.
- **Tradeoffs:** Cleanest domain boundaries, Postgres backups cover everything automatically, enforced stage transitions prevent tutor drift, and server-side Matplotlib works on mobile and persists into saved Markdown notes while letting the agent fix tracebacks. Requires more upfront EF migrations and one lightweight Docker service.

### Approach B: Reuse `UniversityCourse` + Prompt-Driven Harness + Browser Pyodide Plots
- **Summary:** Add a `Kind` flag to `UniversityCourse` to hide school fields for hobbies; drive Learn stages via system prompts alone; store graph data in Markdown notes; execute Matplotlib in-browser via Pyodide WASM.
- **Tradeoffs:** Smaller initial backend diff and no extra container, but `UniversityCourse` becomes a leaky abstraction, prompt-only harnesses drift easily, Markdown-stored graphs make mastery/analogy queries brittle, and Pyodide is heavy on mobile (~20 MB download) with no server-side traceback self-healing or saved-note asset persistence.

### Approach C: Dedicated Learning Core & Server State Machine (like A), with Browser Pyodide Plots
- **Summary:** Same clean backend core and Postgres Knowledge Graph as Approach A, replacing the Python sidecar with client-side Pyodide WASM execution.
- **Tradeoffs:** Avoids server-side Python execution and Docker Compose changes, at the cost of mobile memory/bandwidth overhead, no agent traceback self-correction inside the server tool loop, and plots not persisting as clean static assets inside Markdown reference notes.

**Why Approach A was chosen:** Atrium already deploys via Docker Compose, so an isolated `plot-runner` sidecar is low-friction and delivers self-healing, mobile-friendly, note-embeddable Matplotlib plots, while the dedicated Learning Core + Postgres Knowledge Graph keeps University, Structured Learning, Learn sessions, and mastery tracking cleanly decoupled and backup-safe.

---

## 5. System Design

### 5.1 Structured Learning Domain (`LearningCurriculum → LearningModule → LearningTopic`)

#### Entities
- **`LearningCurriculum`**: `Id`, `UserId`, `Title`, `Description`, `Goal`, `Color`, `Status` (`active | completed | archived`), `CreatedAt`, `UpdatedAt`.
- **`LearningModule`**: `Id`, `UserId`, `CurriculumId`, `Title`, `Description`, `SortOrder`, `CreatedAt`, `UpdatedAt`.
- **`LearningTopic`**: `Id`, `UserId`, `CurriculumId`, `ModuleId`, `Title`, `Description`, `SortOrder`, `Status` (`not_started | learning | mastered`), `PrerequisiteTopicIdsJson` (ordered/DAG dependencies within the curriculum), `ExternalLinksJson` (array of `{ title, url }` references), `TargetMasteryPercent` (default `80`), `CreatedAt`, `UpdatedAt`.

#### Links to Existing Atrium Entities
- **`Note`**: add nullable `LearningCurriculumId` and `LearningTopicId` (with indexes). Notes linked to a topic appear under that topic and in the Notes sidebar tree under a new **Structured Learning** section (parallel to University).
- **`Attachment`**: add nullable `LearningCurriculumId` and `LearningTopicId` so uploaded PDFs/slides/docs run through the exact same `ArtifactTextService` chunk extraction and are searchable/readable in Learn mode!
- **`UniversityExplainer`**: already has nullable `CourseId`; add nullable `LearningCurriculumId`, `LearningTopicId`, and `LearnSessionId`.
- **`UniversityQuiz` & `UniversityFlashcardDeck`**: make `CourseId` nullable (`Guid?`), and add nullable `LearningCurriculumId`, `LearningTopicId`, and `LearnSessionId`. Keep existing `/api/university/...` routes working for backward compatibility, and add generalized `/api/learning/quizzes/...` and `/api/learning/flashcards/...` routes (or `/api/quizzes/...` and `/api/flashcards/...` — *Designer call: add generalized `/api/quizzes/...` and `/api/flashcards/...` endpoints backed by the same entities while keeping `/api/university/...` routes intact so existing tests/clients never break*).

#### AI-Assisted Curriculum Authoring
- Add AI tools (in `OpenAiChatService` and `KnowledgeWriteService`, gated by `allowWriteTools`):
  - `create_curriculum(title, description?, goal?, color?, modules?)` — supports creating a full curriculum with nested modules and topics (including prerequisite topic references) in one call.
  - `update_curriculum_structure(curriculumId, addModules?, addTopics?, updateTopics?)` — expands or refines an existing curriculum.
- In the **Curriculums** view, provide both **"+ New Curriculum"** (manual form) and **"Generate with AI"** (opens chat prefilled with a curriculum-builder prompt or triggers an inline generator modal that researches the topic via `web_search` if enabled and calls `create_curriculum`).

#### Navigation & Mobile Layout *(Designer call)*
- **Desktop `TopBar`:** Add a **Learning** nav pill beside `University` and `Notes`. Inside the `Learning` view, a clean segmented sub-nav switches between **Curriculums**, **Sessions**, **Knowledge Map**, and **Review Queue**.
- **Mobile `MobileTabBar`:** Keep `MobileTabBar` to 5 clean slots (`Day`, `Calendar`, `Uni`, `Notes`, `AI`) and add a sleek `Uni | Learn` top switcher pill when inside either `University` or `Learning`, plus direct Command Palette (`⌘K`) and Dashboard card entry points so mobile stays uncluttered.

#### PAT Scopes & External `/mcp` Access
- Add `learning:read` and `learning:write` to `AuthConstants.AllowedScopes` and `AccountPage.tsx` PAT scope chips (mirroring `university:read/write` and `notes:read/write`).
- Expose Structured Learning read/write tools (`list_curriculums`, `get_curriculum`, `create_curriculum`, `update_curriculum_structure`, `get_review_recommendations`) and `query_knowledge_graph` on `/mcp` (`AtriumMcpTools`) gated by `learning:read` / `learning:write`.
- Learning-linked `Note` and `Attachment` items require `notes:read` (or `learning:read` when queried via learning endpoints) and strictly enforce `AllowAgentRead == true` on `/mcp` just like University-linked items.
- Interactive Learn session execution (`POST /api/learn/sessions/...`) stays `HumanJwtOnlyPolicy` (interactive UI tutoring flow), while completed session summaries/provenance may be surfaced read-only to `learning:read` if helpful.

---

### 5.2 Generalized Quizzes, Attempt Tracking & Mastery Engine

#### Quiz & Attempt Schema
- Extend `QuizQuestionDto` with:
  - Optional `IReadOnlyList<string>? Concepts = null` (1–3 short concept labels per question, e.g. `["Chain Rule", "Backpropagation"]`).
  - Optional `string? TargetKind = null` (`"uni_item" | "learning_topic"`) and `Guid? TargetId = null` *(Designer call: per-question target attribution so multi-lecture Learn quizzes and whole-course/curriculum quizzes update each individual lecture/topic's `TopicMasteryState` accurately without coupling Milestone 1 to Milestone 3's Knowledge Graph)*. Existing quizzes with null fields continue to work unchanged.
- Add `Purpose` (`"practice" | "diagnostic" | "verification"`, default `"practice"`) on `UniversityQuiz`.
- New **`QuizAttempt`** entity:
  - `Id`, `UserId`, `QuizId`, `LearnSessionId?`, `Mode` (`"study" | "exam"`), `Score`, `TotalQuestions`, `Percent` (`decimal`), `DurationSeconds?`, `CompletedAt`.
- New **`QuizQuestionAttempt`** entity:
  - `Id`, `QuizAttemptId`, `QuestionIndex`, `SelectedOptionIndex`, `CorrectOptionIndex`, `IsCorrect`, `ConceptLabelsJson`, `TargetKind?`, `TargetId?`.
- **Attribution rule *(Designer call)*:** When recording a `QuizAttempt`, group `QuizQuestionAttempt` rows by `(TargetKind, TargetId)` to update each referenced item/topic's `TopicMasteryState` with its exact sub-score; for questions without explicit per-question targets, fall back to the quiz's own `UniversityActivityItemId` or `LearningTopicId` (or if it is a single-target Learn session, that single target). Untargeted whole-course/freeform questions still update concept mastery in Milestone 3 and quiz history without corrupting unrelated lectures.
- Add nullable `int? TargetMasteryPercent` (default `80`) on `UniversityCourse` so students can override the default 80% mastery threshold per course.
- Update `POST /api/university/quizzes/{id}/attempt` (and new `POST /api/quizzes/{id}/attempt`) so `RecordQuizAttemptRequest` accepts optional `Mode`, `DurationSeconds`, and `Answers: IReadOnlyList<QuizQuestionAnswerInput>?` (preserving backward compatibility when older clients send only `{ score }`).
- **`QuizPlayerModal` updates:**
  - Send per-question `answers` array + `mode` on completion.
  - Support an optional `onAttemptCompleted?: (result: QuizAttemptDetailDto) => void` callback prop so Learn mode receives the full structured breakdown immediately upon submission.
  - In the results view, when `missedCount > 0`, show a **"Create Flashcards from Missed Questions"** button that creates/opens a targeted flashcard deck in `FlashcardPlayerModal` (either directly from the missed questions' prompt/correct answer/explanation or AI-polished — *Designer call: instant deterministic conversion of missed MCQ prompt → front, correct option + explanation → back, with zero LLM wait, immediately playable in `FlashcardPlayerModal`!*).

#### Mastery & Spaced-Review Engine (`MasteryService`)
- Tracks mastery across three granularities:
  1. **KnowledgeConcept** (`MasteryScore 0..100`, `NextReviewAt`) — finest grain.
  2. **UniversityActivityItem** (lecture/item) & **LearningTopic** — computed/cached summary (`TopicMasteryState` table keyed by `(UserId, TargetKind: 'uni_item' | 'learning_topic', TargetId)` storing `MasteryPercent`, `LastAssessedAt`, `NextReviewAt`, `IntervalDays`, `EaseFactor`, `AttemptCount`, `WeakConceptsJson`).
- **Scoring & Decay Model *(Designer call)*:**
  - Each quiz attempt updates the target's mastery via exponentially weighted moving average (`0.65 * latestPercent + 0.35 * priorMastery`, or direct `latestPercent` on first attempt) and schedules `NextReviewAt` using SM-2-inspired intervals (e.g., ≥85% → `interval * ease` starting at 3d → 7d → 16d; 60–84% → hold/short 2d; <60% → reset to 1d).
  - Completing a Learn session page/verification without a recall quiz nudges mastery gently (capped at ~60% until verified by recall/quiz, so passive reading never fakes 100% exam readiness).
  - Displayed "Effective Mastery" applies a gentle time-decay curve past `NextReviewAt` so overdue topics visibly drift toward "Due for review".
- **Recommendations & Nudges:**
  - **Review Queue (`GET /api/learning/recommendations`)**: ranks due/overdue and low-mastery topics across University and Structured Learning — **strictly limited to items/topics that have been assessed or started at least once** (so untouched future lectures never spam the queue), prioritizing items linked to an upcoming dated `midterm`/`exam` within 14 days.
  - **Pre-Exam Readiness Banner** on `UniversityPage`: for any active course with a dated `midterm` or `exam` in the next 14 days, automatically evaluates study-content items (`lecture`, `practice`, and `laboratory`) scheduled on or before that exam date (and after any earlier `midterm` on the same course) against the course's `TargetMasteryPercent` (default `80%`). **Unassessed past items count as "not yet mastered"** here so students are accurately warned before exams even if they haven't taken quizzes yet. Displays *"Exam in N days — X items below target mastery (Y unassessed)"* with a 1-click **"Study Weak Lectures in Learn Mode"** launcher pre-selecting those exact items in the source picker.
  - **Push to Today / Calendar:** Any item in the Review Queue has a 1-click **"Add to Today's Checklist"** (creates a `DailyCheckItem`) or **"Schedule Review"** (creates a 30-min `CalendarEvent`).

---

### 5.3 Learn Mode Harness & Split-View Textbook Workspace

#### Entry Points & Multi-Source Scope Picker
- **ChatSidebar:** Add a clickable **`🎓 Learn`** mode button in the composer toolbar (alongside `🌐 Web` and `Read + Write`) and in the chat header/empty state. Clicking it opens the **Learn Setup / Source Picker** popover or launches directly into the Learn workspace.
- **Direct Launchers:** Every University lecture row, University course header, Pre-exam nudge, Structured Learning topic row, Curriculum header, and Knowledge Map node has a **Learn** button that opens a new Learn session pre-scoped to that exact target.
- **Multi-Source Picker:**
  - Tree-checklist UI allowing selection of:
    - Any number of **University Courses** (whole course or expanded to pick specific **Lectures / Practices / Labs / Items** inside each course).
    - Any number of **Structured Learning Curriculums** (whole curriculum or specific **Modules / Topics**).
    - **Web / Freeform topic** toggle (works with zero courses/curriculums selected, or combined with selected materials to fill gaps via `web_search` / `fetch_url`).
  - Also supports attaching extra ad-hoc PDFs/images via Atrium's existing `ChatAttachment` system.

#### Session Discovery, Lifecycle & ChatSidebar Isolation
- **Clean separation from `ChatSidebar`:** `GET /api/chat/threads` excludes any `ChatThread` attached to a `LearnSession` so regular assistant chats stay uncluttered.
- **Where sessions live:** Users browse, filter (active/completed, course/curriculum/standalone), resume, and delete Learn sessions via `GET /api/learn/sessions` in **Learning → Sessions** *and* directly inside the linked University lecture/course or Structured Learning topic/curriculum detail views.
- **Safe deletion (`DELETE /api/learn/sessions/{id}?removeGraphLinks=false`):**
  - Cascades deletion to the session's `LearnPage`s and its backing `ChatThread` / `ChatMessageEntity` rows.
  - **Never deletes** a saved Reference Note (`SavedReferenceNoteId` FK is `SetNull`) or standalone quizzes/flashcards (`LearnSessionId` FK is `SetNull` on `UniversityQuiz`/`UniversityFlashcardDeck`, or user-confirmed delete if desired).
  - Lets the user choose via an explicit confirmation toggle whether to remove `KnowledgeSourceLink` provenance from that session (`removeGraphLinks=true`, pruning concepts left with zero remaining provenance) or preserve extracted knowledge (`removeGraphLinks=false`, default).
  - `DELETE /api/chat/threads/{id}` refuses to delete a thread owned by a `LearnSession` (returns `409 Conflict` directing to `DELETE /api/learn/sessions/{id}`) so sessions cannot be wiped accidentally via the chat API.

#### Durable Session Schema
- **`LearnSession`** entity (1:1 linked to a `ChatThread` via `ChatThreadId`):
  - `Id`, `UserId`, `ChatThreadId`, `Title`
  - `Stage`: `"intake" | "diagnostic" | "planning" | "teaching" | "verifying" | "completed"`
  - `GoalKind`: `"recall" | "deepen" | "custom"` (null during initial intake)
  - `GoalDescription`: `string?` (user's custom goal text)
  - `ExamFormat`: `"mcq" | "detailed_answer" | null`
  - `TargetMasteryPercent`: `int?` (set for recall goals, null for pure understanding)
  - `ScopeJson`: serialized `LearnScopeDto` (`CourseIds[]`, `ActivityItemIds[]`, `CurriculumIds[]`, `TopicIds[]`, `FreeformTopic?`, `AllowWebSearch`)
  - `DiagnosticSummary`: `string?` (model-recorded assessment of baseline knowledge & gaps)
  - `DiagnosticQuizId`: `Guid?`
  - `VerificationQuizId`: `Guid?`
  - `SavedReferenceNoteId`: `Guid?`
  - `CurrentPageIndex`: `int` (0-based)
  - `CreatedAt`, `UpdatedAt`
- **`LearnPage`** entity (ordered pages belonging to `LearnSession`):
  - `Id`, `LearnSessionId`, `PageIndex`, `Title`, `Objective`, `PrerequisitePageIndicesJson`, `TargetSourceRefsJson` (optional `uni_item`/`learning_topic` links covered by this page), `Status` (`"pending" | "active" | "completed"`), `MarkdownContent?` (populated when generated), `CheckInPrompt?`, `AnalogyConceptIdsJson`, `CitationsJson`, `UpdatedAt`.
- **`ChatMessageEntity`**: add nullable `int? LearnPageIndex` and `string? LearnEventKind` (e.g., `"quiz_result"`, `"stage_transition"`, `"side_question"`) so page-scoped Q&A filters cleanly in the UI while keeping full thread continuity.

#### Stage-Driven Server Harness (`LearnHarnessService` + `OpenAiChatService`)
To avoid bloating `OpenAiChatService` further, Learn-specific prompt construction, stage transition validation, and Learn tool execution live in a dedicated **`LearnHarnessService`** injected into `OpenAiChatService`.

Each chat turn on a Learn thread loads the `LearnSession` and injects a **stage-specific system prompt + stage-filtered toolset**:

| Stage | Available Learn Tools (plus scoped read/web/plot tools) | Allowed Next Stage(s) | Behavior |
|---|---|---|---|
| **`intake`** | `set_learn_profile` | `diagnostic` (if recall) or `planning` (if deepen/non-recall) | Greets concisely, asks 2–3 crisp intake questions (goal: exam recall vs. deepen understanding vs. custom; if recall → MCQ vs. detailed answer + target mastery %). Calls `set_learn_profile` once answered. |
| **`diagnostic`** | `create_learn_quiz` (if MCQ), `record_diagnostic_summary`, `query_knowledge_graph` | `planning` | For `recall + mcq`: reads scoped materials/web, calls `create_learn_quiz(purpose="diagnostic", 5–8 questions)` and pauses for the user to play it in `QuizPlayerModal`. Upon submission, the frontend auto-posts a structured diagnostic result message (`score`, missed questions, missed concepts) and the tutor calls `record_diagnostic_summary` → advances to `planning`. For `recall + detailed_answer`: asks 2–4 concise open-ended questions in chat, evaluates replies, calls `record_diagnostic_summary` → `planning`. |
| **`planning`** | `save_study_plan`, `query_knowledge_graph` | `teaching` | Inspects selected notes, PDF chunks, web results, diagnostic gaps, and Knowledge Graph mastery/analogies. Calls `save_study_plan` with 3–8 ordered pages (`title`, `objective`, `prerequisitePageIndices`) and asks the user to confirm or tweak — or starts Page 1 immediately if the user said "just go". |
| **`teaching`** | `publish_textbook_page`, `update_study_plan`, `render_plot`, `create_explainer`, `query_knowledge_graph`, `complete_teaching_phase` | `verifying` (or `completed` if user skips verify) | Generates the active page via `publish_textbook_page(pageIndex, markdownContent, checkInPrompt?, analogyConceptIds?)` — using KaTeX, GFM tables, `atrium://` source citations, `svg` diagrams, inline `explainer` blocks, and `render_plot` Matplotlib figures where genuinely helpful, plus analogies from mastered graph nodes. Answers page Q&A in the right pane without overwriting the page unless asked to revise it. Adapts remaining pages via `update_study_plan` if a surprise gap appears. Transitions to `verifying` once pages are covered and user agrees. |
| **`verifying`** | `create_learn_quiz`, `save_reference_note`, `complete_learn_session` | `completed` | For `recall`: generates a post-study quiz (`mcq` via `QuizPlayerModal` or detailed-answer prompts in chat) focused on the plan & earlier weak spots. After grading, compares against `TargetMasteryPercent`, gives concise targeted reminders on misses, and offers 1-click **Flashcards from misses**. For all goals: offers to save a structured **Reference Note** (`save_reference_note`) linked to the chosen lecture/topic/folder (embedding citations & plots), then calls `complete_learn_session` (which updates mastery, schedules spaced review, and queues Knowledge Graph extraction). |
| **`completed`** | Read-only Q&A + `save_reference_note` (if not yet saved) + `create_learn_quiz` (extra practice) | `completed` | Session remains permanently browsable as an interactive textbook + Q&A archive. |

**Scoped Source Enforcement:**
When a `LearnSession` has explicit University/Curriculum selections, `LearnHarnessService` scopes `search_knowledge`, `read_note`, `list_artifacts`, and `read_artifact_text` to those exact selected courses/items/curriculums/topics (extending the existing single-`lockedCourseId` mechanism to a `LearnScopeFilter`), while still permitting `web_search`/`fetch_url` if `AllowWebSearch` is enabled.

**SSE Events:**
Extend chat SSE events with:
- `{"type":"learn_state","session": <LearnSessionDetailDto>}` — emitted whenever stage, plan, active page, or linked quiz/note changes so the Split View updates live without reloading.
- `{"type":"learn_quiz_ready","quizId":"<guid>","purpose":"diagnostic"|"verification","title":"..."}` — surfaces an inline **"Start Quiz"** card in both panes (and optionally prompts to open `QuizPlayerModal`).

#### Split-View Textbook UI (`LearnWorkspace.tsx`)
- Fullscreen overlay or dedicated active view (like `NotesPage` / fullscreen chat) with a crisp top header bar: session title, selected source chips, stage progress pills (`Intake → Probe → Plan → Teach → Verify`), and a **Study Plan** collapsible drawer (showing all pages, prerequisites, completion checkmarks, and jump navigation).
- **Left Pane (~60% width on desktop) — The Textbook:**
  - Displays the active `LearnPage` rendered with `ReactMarkdown` (`remark-gfm`, `remark-math`, `rehype-katex`), `StaticSvgFigure`, `InlineExplainerFrame`, Matplotlib `<img>` figures, and clickable `atrium://` citation superscripts (reusing `NoteSourcesFooter` and jumping to slide/note previews!).
  - Top of page shows **"Connects to what you know"** clickable analogy pills when `analogyConceptIds` are present (clicking opens a compact popover or jumps to that node in the Knowledge Map).
  - Bottom of page shows:
    - Inline **Check-in prompt** (for active engagement / think-out-loud — submits directly into the right Q&A pane), OR inline **Launch Diagnostic / Verification Quiz** card when a quiz is ready.
    - Footer bar: `← Prev Page`, `Save Reference Note` (when ready), `Next Page →` (clicking `Next Page` on an ungenerated page triggers the tutor to publish the next page, automatically passing a compact summary of any Q&A from the current page!).
  - **Highlight-to-Ask:** Selecting any text in the left textbook pane shows a floating **"Ask tutor"** micro-button that inserts a quoted excerpt chip (`> "..."`) into the right-hand Q&A composer and focuses it.
- **Right Pane (~40% width on desktop) — Tutor Q&A:**
  - During `intake`, `diagnostic`, and `planning`, shows the live conversation cleanly (with quick-reply chips for common choices like `Exam Recall (MCQ)`, `Exam Recall (Detailed Answer)`, `Deepen Understanding`, `Approve Plan`).
  - During `teaching`, filters/highlights messages anchored to the active `LearnPageIndex` (with a toggle to "Show all pages" history), keeping Q&A tidy and contextual.
- **Mobile (< 900px):** Top segmented bar switches cleanly between **Textbook** and **Tutor Q&A** (with an unread badge when the tutor publishes a new page or quiz card).

---

### 5.4 Personal Knowledge Graph & Cross-Domain Analogy Engine

#### Schema
- **`KnowledgeConcept`**:
  - `Id`, `UserId`, `CanonicalName`, `Slug` (unique per `UserId` among non-deleted rows), `AliasesJson` (merged former names/slugs so re-extraction maps aliases to the surviving concept), `Domain` (e.g., `"Calculus II"`, `"Music Theory"`, `"Computer Networks"`), `Summary` (1–3 sentences), `MasteryScore` (`decimal 0..100`), `MasteryOverride` (`decimal?` — when set by user, protects displayed/effective mastery from automatic overwrite until cleared), `Confidence` (`decimal 0..1`), `ExposureCount`, `IsManuallyEdited` (`bool` — protects user-edited name/domain/summary from automatic overwrite during re-extraction), `LastReviewedAt?`, `NextReviewAt?`, `CreatedAt`, `UpdatedAt`.
- **`KnowledgeConceptTombstone`**:
  - `Id`, `UserId`, `Slug` (unique per `UserId`), `CanonicalName`, `DeletedAt`. Prevents background extraction from recreating concepts the user explicitly deleted (with an option in Knowledge Map settings to view/restore tombstoned concepts if desired).
- **`KnowledgeEdge`**:
  - `Id`, `UserId`, `SourceConceptId`, `TargetConceptId`, `RelationType` (`"prerequisite" | "builds_on" | "contrasts_with" | "analogy_to" | "part_of" | "related"`), `Rationale` (short explanation of the link/metaphor), `Weight` (`decimal`), `IsManual` (`bool`), `IsSuppressed` (`bool` — tombstones a deleted AI edge so extraction doesn't recreate it), `CreatedAt`.
  - Unique constraint on `(UserId, SourceConceptId, TargetConceptId, RelationType)` to prevent duplicate edges.
- **`KnowledgeSourceLink`**:
  - `Id`, `UserId`, `ConceptId`, `SourceKind` (`"learn_session" | "note" | "uni_course" | "uni_item" | "learning_curriculum" | "learning_topic" | "quiz"`), `SourceId`, `SourceLabel`, `CreatedAt`.
- **`KnowledgeExtractionJob`**:
  - `Id`, `UserId`, `SourceKind` (`"learn_session" | "note" | "quiz_attempt"`), `SourceId`, `ContentHash`, `Status` (`"pending" | "running" | "done" | "failed"`), `Attempts`, `LastError?`, `CreatedAt`, `UpdatedAt`.
- **Persistent Note & Folder Sync Flags:**
  - `UserPreferences`: `Guid? DefaultFastModelId` (optional cheap/fast model for background graph extraction; falls back to `DefaultAiModelId`), and `bool AutoExtractNotesToGraph` (default `false` — global opt-in).
  - `NoteFolder`: `bool? SyncToKnowledgeGraph` (`null` inherits parent folder / global `AutoExtractNotesToGraph`; `true`/`false` overrides for the folder subtree).
  - `Note`: `bool? SyncToKnowledgeGraph` (`null` inherits folder/global; `true`/`false` overrides per note).
  - Effective sync rule: `EffectiveSyncToGraph = note.AllowAgentRead && (note.SyncToKnowledgeGraph ?? nearestFolderSync ?? user.AutoExtractNotesToGraph)`.
  - Hooked into `NoteEndpoints`: saving an opted-in note enqueues a `KnowledgeExtractionJob` (deduped by `ContentHash`); turning off sync or deleting a note removes its `KnowledgeSourceLink` rows and prunes unreferenced non-manual concepts. Toggles are exposed directly in `NotesSidebar` (folder menu), `NotePropertiesBar` (note toggle), and the **Knowledge Map** sync panel.

#### Manual Graph Curation Endpoints & Behavior
- `PATCH /api/learning/graph/concepts/{id}`: rename, edit domain/summary (sets `IsManuallyEdited = true`), or set/clear `MasteryOverride`.
- `POST /api/learning/graph/concepts/{sourceId}/merge/{targetId}`: merges duplicate concept `sourceId` into `targetId` (adds `sourceId`'s name/slug to `targetId.AliasesJson`, repoints all `KnowledgeEdge` and `KnowledgeSourceLink` rows deduplicating conflicts, blends exposure/mastery, deletes `sourceId`).
- `DELETE /api/learning/graph/concepts/{id}`: deletes the concept, cascades its edges/source links, and records a `KnowledgeConceptTombstone` for its slug so extraction won't resurrect it.
- `POST /api/learning/graph/edges` / `DELETE /api/learning/graph/edges/{id}`: manually add edges (`IsManual = true`) or remove edges (marks AI-created edges `IsSuppressed = true`; hard-deletes manual edges).

#### Background Extraction Pipeline (`KnowledgeGraphExtractionService : BackgroundService`)
- Polls/signals on `KnowledgeExtractionJob` (mirroring `ArtifactTextBackfillService`), bounded concurrency (1–2 jobs at a time, exponential retry up to 3 attempts, never blocks chat).
- **Zero-token structural pass:** For opted-in Notes, parses `[[wikilinks]]` and course/topic hierarchy directly into concept/edge candidates before LLM enrichment.
- **LLM Extraction & Merge pass:** Sends a bounded text slice (completed Learn page + Q&A, quiz results, or note excerpt) plus the user's top-N matching existing concept names/slugs to the fast model with a strict JSON schema returning `{ concepts: [...], edges: [...], masterySignals: [...] }`.
- **Deterministic Upsert & Deduplication:** Normalizes slugs, skips tombstoned slugs (`KnowledgeConceptTombstone`) and suppressed edges (`IsSuppressed = true`), resolves merged aliases (`AliasesJson`) to their surviving `KnowledgeConcept`, preserves user-edited fields when `IsManuallyEdited == true` and respects `MasteryOverride`, upserts `KnowledgeEdge` and `KnowledgeSourceLink`, and blends mastery signals (quiz performance carries stronger weight than passive note ingestion).

#### Cross-Domain Analogy Query Tool (`query_knowledge_graph`)
- Exposed to `LearnHarnessService` (and optionally general chat):
  - `mode = "mastery"`: returns known concepts matching keywords/domain with current `MasteryScore` and weak spots.
  - `mode = "prerequisites"`: traverses incoming `prerequisite`/`builds_on` edges (1–2 hops) to find missing foundations.
  - `mode = "analogies"`: finds high-mastery concepts (`MasteryScore >= 70`) in **domains different from the current study domain** (prioritizing concepts with existing `analogy_to` edges or high semantic/structural overlap via keyword/summary retrieval, capped at top 8 candidates) so the tutor can ground new ideas in metaphors the learner genuinely knows well!

#### Interactive Knowledge Map UI
- Built inside the **Learning → Knowledge Map** view using a lightweight `d3-force` layout rendered on HTML5 `<canvas>` (or SVG for crisp labels & accessible focus — *Designer call: `<canvas>` for smooth 60fps zoom/pan at 500+ nodes with crisp HiDPI labels + accessible keyboard/search sidebar, adding `d3-force` as the only new frontend dependency*).
- Visual encodings:
  - **Node color:** Mastery gradient (unassessed gray → learning amber → mastered emerald → slipping/due coral ring).
  - **Node size:** Degree (connection count) + exposure.
  - **Edge styling:** Solid arrows for `prerequisite`/`builds_on`, dashed accent lines for `analogy_to` cross-domain bridges!
- Controls: Search box, Domain filter chips (Uni courses, Curriculums, Notes), Mastery filter, "Sync Notes to Graph" settings/tombstone manager, and click-to-inspect side panel (concept summary, mastery bar + manual override, next review date, linked notes/lectures/sessions, connected concepts, inline rename/edit/merge/add-edge/delete controls, and **"Learn / Review this"** button).

---

### 5.5 Isolated Matplotlib Plotting Service (`render_plot`)

#### Sidecar Architecture (`plot-runner/`)
- New lightweight service in [docker-compose.yml](file:///home/andrish/Work/personal/assistant/docker-compose.yml):
  - Base image: `python:3.12-slim` with `matplotlib`, `numpy`, `scipy`, and a tiny stdlib/FastAPI/uvicorn HTTP server (`plot_runner.py`).
  - **Security hardening:**
    - Connected only to an internal Docker bridge network with `atrium` (no internet/egress, no port published to host).
    - Zero database credentials, zero JWT secrets, no mounted `/app/uploads` volume.
    - `read_only: true` root filesystem, size-capped `tmpfs: /tmp`, non-root user, Docker `mem_limit: 512m`, `cpus: 1.0`, `pids_limit: 64`.
    - Server-side AST check blocking `os`, `subprocess`, `socket`, `urllib`, `http`, `shutil`, `pathlib`, `open` writes, `eval`/`exec`/`__import__`, allowing math/plotting modules (`matplotlib`, `numpy`, `scipy`, `math`, `statistics`, `itertools`, `fractions`, `decimal`, `colorsys`).
    - Each script executes in a fresh short-lived child process with `MPLBACKEND=Agg`, `timeout = 10s`, and `RLIMIT_CPU` / `RLIMIT_AS` caps, writing output strictly to a single pre-created temp file path.
- **Local Dev Support:** Configurable `Atrium:PlotRunner:Mode` (`"sidecar"` in Docker, `"subprocess"` using a local `python3` with scrubbed env vars and identical AST/timeout wrapper in local dev, or `"disabled"` if Python isn't installed locally — tool gracefully omits itself when disabled).

#### Tool Contract (`render_plot`)
- Available in both `OpenAiChatService` (normal chat) and `LearnHarnessService` (Learn mode) whenever plot runner is enabled:
  - Parameters: `code` (Python matplotlib script using `plt` / `np` / `scipy`), `title`, `format` (`"svg"` default for crisp scalable theme-friendly plots, or `"png"` for dense heatmaps/3D), `widthInches?` (default `7`), `heightInches?` (default `4.5`).
  - Injects a clean Atrium matplotlib preamble (`dpi=150`, crisp gridlines, tight layout, transparent/neutral figure styling that reads cleanly on both light and dark cards — *Designer call: render PNG/SVG on a clean high-contrast card surface or transparent SVG with neutral slate axes so plots stay legible in both light and dark modes*).
  - **Self-healing loop:** If execution fails (syntax error, `NameError`, `ValueError`, timeout, blocked import), returns `{ ok: false, error: "<sanitized traceback>" }` to the LLM so it fixes the script and retries silently within the same tool loop.
  - **Persistence:** On success, stores the generated SVG/PNG via Atrium's existing `IAttachmentStorage` as an `Attachment` (`Kind = "generated_plot"`, `ContentType = "image/svg+xml"` or `"image/png"`, optionally linked to the active note/session/course) and returns `{ ok: true, attachmentId, markdown: "![<title>](/api/attachments/<id>)" }`.
  - Plots render identically inside chat bubbles, Learn textbook pages, mobile browsers, and saved Markdown reference notes (and survive backups via `atrium_uploads`).

---

## 6. Phased Delivery Milestones

Because this is a substantial multi-subsystem project, implementation will be planned and shipped in **3 clean, independently verifiable milestones**:

1. **Milestone 1 — Learning Core, Structured Learning Tab, Quiz Mastery & Matplotlib Sidecar:**
   - EF migration for `LearningCurriculum`, `LearningModule`, `LearningTopic`, nullable `CourseId` + learning links on Quizzes/Flashcards/Explainers/Notes/Attachments, `UniversityCourse.TargetMasteryPercent`, and `QuizAttempt`/`QuizQuestionAttempt` (with per-question target attribution)/`TopicMasteryState`.
   - Structured Learning CRUD endpoints, `learning:read`/`learning:write` PAT scopes + `/mcp` tools, AI curriculum creation tools, and **Learning → Curriculums & Review Queue** UI (plus University automatic date-window pre-exam readiness nudges & "Flashcards from misses").
   - Isolated `plot-runner` Docker sidecar + local dev fallback + `render_plot` tool in `OpenAiChatService`.
2. **Milestone 2 — Learn Mode Harness & Split-View Textbook Workspace:**
   - EF migration for `LearnSession`, `LearnPage`, and `ChatMessageEntity` Learn metadata.
   - `LearnHarnessService` (stage state machine, multi-source scope filter, stage-filtered prompts/tools, quiz-completion callback loop, reference note export), `GET/DELETE /api/learn/sessions` (filtered out of `ChatSidebar` history with safe deletion).
   - Multi-source picker, clickable **Learn** toggle in `ChatSidebar`, 1-click **Learn** buttons on University & Curriculums, **Learning → Sessions** archive, and fullscreen/mobile **Learn Split-View Textbook** (`LearnWorkspace.tsx`) with highlight-to-ask Q&A and inline `QuizPlayerModal` integration.
3. **Milestone 3 — Personal Knowledge Graph & Cross-Domain Analogies:**
   - EF migration for `KnowledgeConcept` (with `AliasesJson`, `IsManuallyEdited`, `MasteryOverride`), `KnowledgeConceptTombstone`, `KnowledgeEdge` (with `IsManual`, `IsSuppressed`), `KnowledgeSourceLink`, `KnowledgeExtractionJob`, `NoteFolder.SyncToKnowledgeGraph`, `Note.SyncToKnowledgeGraph`, and `UserPreferences` (`DefaultFastModelId`, `AutoExtractNotesToGraph`).
   - `KnowledgeGraphExtractionService` background worker (Learn sessions, quiz attempts, persistently opted-in Notes + `[[wikilinks]]`), manual graph curation endpoints (edit/merge/delete/edges), `query_knowledge_graph` tool (in Learn mode & `/mcp`) + clickable analogy pills in Learn textbook pages, and interactive **Learning → Knowledge Map** UI (`d3-force` canvas + editable inspector + Notes sync toggles).

---

## 7. Designer Calls Made (Please Verify)

1. **Per-question target attribution on quizzes:** Optional `TargetKind` (`"uni_item" | "learning_topic"`) and `TargetId` on `QuizQuestionDto` & `QuizQuestionAttempt` (falling back to the quiz's single-target FK), so multi-lecture and whole-course quizzes accurately update each lecture/topic's `TopicMasteryState` without coupling Milestone 1 to Milestone 3's Knowledge Graph.
2. **Generalized `/api/quizzes` & `/api/flashcards` routes** added alongside existing `/api/university/...` routes so existing University tests/UI stay untouched.
3. **Mobile tab bar** keeps 5 clean slots (no cramped 6th tab) by placing a `Uni | Learn` switcher pill inside those views plus Dashboard & `⌘K` entry points.
4. **"Flashcards from misses"** converts missed MCQ questions deterministically (instant, zero extra LLM latency) into a deck playable immediately in `FlashcardPlayerModal`.
5. **Mastery scoring & decay** uses an SM-2-inspired interval model with passive reading capped at ~60% until recall-verified, so exam readiness stays honest.
6. **Knowledge Map rendering** uses `d3-force` on HTML5 `<canvas>` (smooth pan/zoom for hundreds of nodes, minimal bundle size) with a keyboard-accessible search & editable detail panel.
7. **Matplotlib plots** default to SVG (PNG optional for dense/3D figures) saved as `Attachment` (`generated_plot`) so they persist cleanly into saved Reference Notes and render lightly on mobile.

---

## 8. What's Left to the Builder

- Exact EF Core migration naming, index definitions, and fluent configuration in `AppDbContext` (following `docs/engineering/database-migrations.md`).
- Exact SM-2 ease/interval constants and decay curve parameters inside `MasteryService` (unit-tested with deterministic clock).
- Exact prompt templates for each Learn stage (`intake`, `diagnostic`, `planning`, `teaching`, `verifying`) and Knowledge Graph extraction JSON schema validation/healing.
- Exact `d3-force` simulation physics tuning, Canvas HiDPI hit-testing, and CSS styling matching `docs/design/style-guide.md`.
- Exact `plot-runner` Dockerfile, Python AST validator edge cases, and unit/integration test suites (xUnit API tests with fake HTTP/plot runner + `node --test` frontend tests).

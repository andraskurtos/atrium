# Atrium — Module & Feature Architecture Guide

This is the **living functional reference** for every domain in Atrium. It describes *what exists today* and *where it lives*, so contributors and AI agents can jump directly to the right files without scanning the repository.

For the exact auto-generated list of every route, entity, migration, MCP tool, and source file (with line counts), see **[codebase-map.md](./codebase-map.md)**.

> **Maintenance rule:** Whenever you add or substantially change a feature, route group, entity, background worker, or MCP tool, update the relevant section below and run `npm run gen:map && npm run check:docs`.

---

## 1. Auth, Accounts, Household & Agent Tokens

- **Backend:** `api/Atrium.Api/Auth/` (`AuthEndpoints.cs`, `AccountEndpoints.cs`, `TokenEndpoints.cs`, `HouseholdEndpoints.cs`, `AuthConstants.cs`, `AuthOptions.cs`, `JwtTokenService.cs`, `PatAuthenticationHandler.cs`, `RefreshCookieHelper.cs`, `SecretProtector.cs`, `TokenCrypto.cs`)
- **Entities:** `api/Atrium.Api/Data/Entities/Auth/` (`User`, `UserPreferences`, `RefreshSession`, `Invite`, `AgentToken`)
- **Frontend:** `web/src/features/account/` (`AuthScreen.tsx`, `AccountPage.tsx`, `PasswordRules.tsx`, `passwordRules.ts`, `authClient.ts`), `web/src/types/account.ts`, `web/src/styles/account.css`

**Key mechanics & invariants:**
- **Composite authentication:** `AuthConstants.CompositeScheme` routes `Bearer atr_...` to `PatAuthenticationHandler` (`AtriumPat`) and all other `Bearer` tokens to `JwtBearer` (`AtriumJwt`).
- **Authorization policies:** `HumanJwtOnly`, `OwnerOnly` (single household Owner enforced by unique filtered index `ix_users_single_owner`), `HumanOrAgent`, and `AgentPatOnly` (used by `/mcp`).
- **Refresh sessions:** Stored hashed in `refresh_sessions` with token-family reuse detection, `HttpOnly` cookie (`atrium_refresh`), and `X-Atrium-CSRF: 1` header enforcement. Every validated JWT checks live session revocation and `User.IsActive`.
- **Encrypted secrets:** `SecretProtector` encrypts AI provider keys, web-search keys, and voice TTS/STT keys with AES-GCM using a key derived from `ATRIUM_JWT_SECRET` (`Atrium:Auth:JwtSigningKey`).
- **PAT scopes:** Defined in `AuthConstants.AllowedScopes` (`calendar:*`, `tasks:*`, `vault:read`, `notes:read/write`, `university:*`, `learning:read/write`). Every PAT-accessible endpoint and service must enforce both scope and per-resource `allowAgentRead` privacy.
- **Paged account settings:** `AccountPage` separates settings into domain pages via a shared `SegmentedToggle` rail: Profile (identity), Preferences (appearance, formats, notifications), Defaults (new-note agent visibility, automatic Knowledge Map extraction, MCP mutation approval, email mailbox connections, email digest schedule, default AI models), Security (password/passkeys), Household (owner-only invites/members), AI & Voice (providers, models, web search, voice), and Developer (MCP agent tokens + data export). Active sessions and account summary remain in the persistent context rail.
- **Default note agent visibility:** `UserPreferences.DefaultAllowAgentRead` (`default_allow_agent_read`, default `true`) resolves the `AllowAgentRead` flag for newly created notes (direct, linked, and daily notes) when the client does not explicitly specify one; existing notes keep their stored visibility.

---

## 2. Day Tracker & Dashboard Focus Stream

- **Backend:** `api/Atrium.Api/Days/` (`DayEndpoints.cs`, `DayContracts.cs`)
- **Entities:** `api/Atrium.Api/Data/Entities/Days/` (`DailyCheckItem`, `DailyNote`)
- **Agent Proposals inbox:** The dashboard `AgentProposalsCard` (mounted in both desktop and mobile Today views) loads pending records from `GET /api/proposals?status=pending`, groups them by target type (calendar event / course / activity item), renders before→after field diffs (or the new item for create proposals), and approves/rejects inline. Chat sends `allowEmailSuggestions` (default `false`) to gate the `propose_change` tool.
- **Frontend:** `web/src/features/dashboard/` (`QuickCapture.tsx`, `StudyNextCard.tsx`, `studyNextHelpers.ts`, `ChecklistCard.tsx`, `DailyNoteCard.tsx`, `AgentProposalsCard.tsx`, `NotesCard.tsx`, `VaultCard.tsx`, `LocalStatusCard.tsx`, `dayClient.ts`), `web/src/styles/days.css`, `web/src/styles/shell.css`

**Key mechanics:**
- **Bento Split Dashboard (Botanical Paper):** Sticky `320px` `--surface-rail` left rail (`CalendarCard`, `Today's Timeline`, compact University/API footer) paired with a right bento grid (`Header + Progress Ring`, pill `QuickCapture`, `Checklist` + `Study Next`, and `Daily Note`).
- `/api/days/{date}` returns checklist items (`daily_check_items`) and the linked daily note (`notes.daily_date` / `daily_notes`) for a given ISO date (`YYYY-MM-DD`).
- Inline checklist create/edit/toggle/reorder/delete with optional due time; daily notes open directly into the full Notes vault.
- **Study Next Card (`StudyNextCard.tsx` + `GET /api/learning/study-next`):** Surfaces upcoming **Exams** (countdown + projected readiness vs. target), upcoming uncompleted **Deadlines** (with inline completion toggle), and the top 3–5 FSRS study recommendations with deterministic 4-branch 1-click routing (direct quiz/flashcard launch, upload-materials navigation, pre-scoped Learn Harness session, or lecture/exam page).

---

## 3. Multi-Calendar & Recurring Events

- **Backend:** `api/Atrium.Api/Calendar/` (`CalendarEndpoints.cs`, `CalendarContracts.cs`, `IcsParser.cs`, `RRuleExpander.cs`)
- **Entities:** `api/Atrium.Api/Data/Entities/Calendar/` (`UserCalendar`, `CalendarEvent`)
- **Frontend:** `web/src/features/calendar/` (`CalendarCard.tsx`, `CalendarMonthGrid.tsx`, `CalendarExpandedShell.tsx`, `calendarGridHelpers.ts`, `calendarClient.ts`), `web/src/types/calendar.ts`, `web/src/styles/calendar.css`

**Key mechanics:**
- Multiple user calendars (`Personal` created lazily on first access; dedicated `university` module calendar).
- RFC 5545 `RRULE` expansion (`RRuleExpander`) with single-occurrence overrides (`recurrence_master_id`, `recurrence_original_start_at`) and soft-deleted single occurrences (`is_recurrence_exception_deleted`), supporting `scope=single|series` edits/deletes.
- Idempotent `.ics` import (matched by `external_uid`) and `.ics` export.
- Shared month grid & expanded shell: `calendarGridHelpers.ts` owns grid building and month shifting; `CalendarMonthGrid.tsx` (compact/expanded variants with a render prop) and `CalendarExpandedShell.tsx` (month nav + expanded dialog header) are imported by `UniversityCalendarCard`, while agenda renderers stay feature-specific.

---

## 4. Notes Vault, Markdown, Citations, Wikilinks & Stylus Ink

- **Backend:**
  - `api/Atrium.Api/Notes/` (`NoteEndpoints.cs`, `NoteSketchEndpoints.cs`, `NoteContracts.cs`, `NoteFrontmatter.cs`, `NoteSketchContracts.cs`, `NoteSketchService.cs`)
  - `api/Atrium.Api/Storage/` (`AttachmentEndpoints.cs`, `IAttachmentStorage.cs`, `StorageOptions.cs`)
- **Entities:** `api/Atrium.Api/Data/Entities/Notes/` (`NoteFolder`, `Note`, `NoteTag`, `NoteSketch`) and `Data/Entities/Knowledge/` (`Attachment`)
- **Frontend:** `web/src/features/notes/` (`NotesPage.tsx`, `NotesSidebar.tsx`, `NotesSidebarSection.tsx`, `NotesTreeRow.tsx`, `notesTreeExpand.ts`, `NotePropertiesBar.tsx`, `NoteSourcesFooter.tsx`, `ReadAloudScriptPanel.tsx`, `MarkdownEditor.tsx`, `MarkdownAttachmentImage.tsx`, `SplitPanes.tsx`, `InkCanvas.tsx`, `inkEngine.ts`, `markdownLinks.ts`, `markdownLivePreview.ts`, `markdownReading.ts`, `markdownCommands.ts`, `markdownUtils.ts`, `frontmatter.ts`, `noteCitations.ts`, `noteWikilinks.ts`, `notesClient.ts`, `sketchClient.ts`, `attachmentsClient.ts`, `usePersistedBoolean.ts`, `persistedBoolean.ts`, `useFileDropUpload.ts`, `fileDrop.ts`, `ReadingMarkdown.tsx`, `markdownScanning.ts`, `keyedTaskQueue.ts`), `web/src/types/notes.ts`, `web/src/styles/notes-layout.css`, `web/src/styles/notes-editor.css`, `web/src/styles/notes-citations-wikilinks.css`, `web/src/styles/ink.css`

**Key mechanics:**
- **Unified vault tree (`/api/notes/tree`):** Organizes general folders/notes alongside linked notes for University courses/lectures, Calendar events/occurrences, Daily notes, Recipes, and Structured Learning curriculums/topics.
- **Optimistic concurrency & privacy:** Notes track `version` + `contentHash` (conflict banner on stale writes). Folders and notes support cascading `allowAgentRead` (and `syncToKnowledgeGraph` overrides).
- **Markdown editing:** CodeMirror 6 Live Preview, Reading view, and raw Source mode with KaTeX math, highlight.js code blocks, Obsidian callouts (`> [!note]`), GFM tables, and shared split-pane reference view (note+note or note+PDF) built on `SplitView`/`SplitPane` (`web/src/shared/components/SplitView.ts`, styled by `web/src/styles/split-view.css`). `ReadingMarkdown.tsx` is the shared ReactMarkdown wrapper (reading plugins + URL transform + block-math fence normalization) used by notes reading views and the quiz/flashcard players; shared backslash-parity and inline-code-span scanners live in `markdownScanning.ts`, and `describeWikilink` in `noteWikilinks.ts` drives both reading-view and live-preview wikilink resolution and tooltips.
- **Wikilinks & Citations:** Obsidian-style `[[Note name]]` / `[[Note name|Display]]` with `[[` autocomplete (`noteWikilinks.ts`); compact superscript numbered citations (`atrium://pdf?...`, `atrium://note?...`, `atrium://web?...`) with hover popover, numbered Sources footer, split-pane PDF jump/highlight (`noteCitations.ts`), and LLM-generated link repair (`markdownLinks.ts`).
- **Read Aloud & Script:** Notes support optional `readAloudScript` (viewable/editable via `ReadAloudScriptPanel` and generated by AI note tools) plus toolbar Read Aloud playback that falls back cleanly to `prepareTextForSpeech` for user-written notes.
- **Stylus Ink, Handwritten Notes & Vision OCR (Milestone 4A):**
  - `InkCanvas` + pure `inkEngine.ts` render pressure-sensitive strokes with offscreen blit + direct live stroke draw (`drawInkStroke`) and iPadOS Safari palm/Scribble touch guards (`touch-action: none`, non-passive `touchstart`/`touchmove` `preventDefault`).
  - Supports re-editable sketches embedded inside Markdown notes, full-page handwritten notes (`noteKind: 'handwritten'`, `primarySketchId`, fullscreen mode), Learn scratchpads (`/api/learn/sessions/{id}/scratchpad`), and Vision OCR transcription (`/api/ai/transcribe-handwriting`).

---

## 5. Recipes & Household Canonical Ingredients

- **Backend:** `api/Atrium.Api/Recipes/` (`RecipeEndpoints.cs`, `RecipeService.cs`, `RecipeMarkdownSync.cs`, `RecipeContracts.cs`)
- **Entities:** `api/Atrium.Api/Data/Entities/Recipes/` (`Ingredient`, `Recipe`, `RecipeIngredient`)
- **Frontend:** `web/src/features/notes/RecipeIngredientsPanel.tsx`, `web/src/features/notes/recipesClient.ts`, `web/src/types/recipes.ts`, `web/src/styles/recipes.css`

**Key mechanics:**
- Shared household canonical `ingredients` table (deduplicated by `normalized_name`) with category & default unit.
- Recipes pair structured DB metadata (`servings`, `prepMinutes`, `cookMinutes`, validated `sourceUrl`, `isShared` read-only household sharing) + `recipe_ingredients` with a synced Markdown note (`RecipeMarkdownSync` maintains a hidden-comment-delimited `## Ingredients` block).

---

## 6. University Workspace, Grading & Study Artifacts

- **Backend:** `api/Atrium.Api/University/` (`UniversityEndpoints.cs`, `QuizEndpoints.cs`, `FlashcardEndpoints.cs`, `ExplainerEndpoints.cs`, `UniversityAttendanceCalculator.cs`, `UniversityGradeCalculator.cs`, `*Contracts.cs`)
- **Entities:** `api/Atrium.Api/Data/Entities/University/` (`UniversityCourse`, `UniversityCourseActivity`, `UniversityActivityItem`, `UniversityQuiz`, `UniversityFlashcardDeck`, `UniversityExplainer`)
- **Frontend:**
  - `web/src/features/university/` (`UniversityPage.tsx`, `UniversityPageIcons.tsx`, `UniversityCalendarCard.tsx`, `UniversityTileCard.tsx`, `CourseGradingCard.tsx`, `CourseGradingModal.tsx`, `CourseFormModal.tsx`, `ActivityFormModal.tsx`, `ItemFormModal.tsx`, `GenerateSeriesModal.tsx`, `ExamScopeModal.tsx`, `ItemGradeModal.tsx`, `universityClient.ts`, `universityFormHelpers.ts`), `web/src/types/university.ts`, `web/src/styles/university-courses.css`, `web/src/styles/university-modals.css`
  - `web/src/features/study/` (`StudyGeneratorModal.tsx`, `QuizGeneratorModal.tsx`, `QuizPlayerModal.tsx`, `FlashcardGeneratorModal.tsx`, `FlashcardPlayerModal.tsx`, `ExplainerGeneratorModal.tsx`, `ExplainerViewerModal.tsx`, `InlineExplainerFrame.tsx`, `StaticSvgFigure.tsx`, `quizClient.ts`, `flashcardClient.ts`, `explainerClient.ts`, `explainerHtml.ts`, `explainerShell.ts`, `staticSvgFigure.ts`, `svgSanitizer.ts`), `web/src/types/study.ts`, `web/src/styles/study-quizzes.css`, `web/src/styles/study-explainers.css`
  - Botanical Paper Bento rework: desktop uses a sticky `320px` recessed `--surface-rail` calendar rail beside the course stream, floating header card, rail-pill semester filters, 2-up bento course grid, hover-lift cards, inset activity rows, entrance rise-in animations, and inline SVG icons instead of emoji glyphs.

**Key mechanics:**
- **Courses & Attendance:** Courses contain typed activities (`lecture`, `practice`, `laboratory`, `homework_assignment`, `semester_assignment`, `midterm`, `exam`) with recurring series item generation and `UniversityAttendanceCalculator` tracking `met` / `on_track` / `at_risk` / `impossible`.
- **Grading & Signature (`UniversityGradeCalculator`):** Per-item grades (percent or score/max), custom course final grade equation evaluator, configurable grade scale bands, target-grade minimum required average solver, and course signature requirement checks (combining attendance & grade gates).
- **Study Artifacts (shared with Structured Learning):**
  - **Quizzes:** AI-generated or manual MCQs with explanations, concepts, `practice`/`diagnostic`/`verification` purposes, per-question attempt tracking, and one-click flashcards from missed questions.
  - **Flashcards:** Swipeable player modal with mastered counts and optional hints/categories.
  - **Interactive Explainers & Static SVGs:** Sandboxed Atelier Shell HTML interactive explainers with versioned revisions and chat iteration threads, plus sanitized inline static SVG figures (`svgSanitizer.ts`).

---

## 7. Structured Learning, Mastery Engine & Learn Workspace

- **Backend:** `api/Atrium.Api/Learning/` (`LearningEndpoints.cs`, `LearnEndpoints.cs`, `LearningService.cs`, `LearnSessionService.cs`, `LearnHarnessService.cs`, `LearnCitationSanitizer.cs`, `LearnScopeFilter.cs`, `MasteryService.cs`, `FsrsScheduler.cs`, `ExamScopeResolver.cs`, `ReviewQueueBuilder.cs`, `*Contracts.cs`)
- **Entities:** `api/Atrium.Api/Data/Entities/Learning/` (`LearningCurriculum`, `LearningModule`, `LearningTopic`, `LearnSession`, `LearnPage`, `QuizAttempt`, `QuizQuestionAttempt`, `TopicMasteryState`, `FsrsReviewLog`)
- **Frontend:** `web/src/features/learning/` (`LearningPage.tsx`, `LearnWorkspace.tsx`, `LearnTutorQaPane.tsx`, `LearnScratchpadPane.tsx`, `LearnScratchpadMobileDialog.tsx`, `LearnTextbookFooter.tsx`, `LearnStudyPlanDrawer.tsx`, `LearnStagePills.tsx`, `LearnMobileHeader.ts`, `LearnMobileOverflowSheet.tsx`, `LearnPageGenerationControls.ts`, `LearnSourcePickerModal.tsx`, `CurriculumFormModal.tsx`, `ModuleFormModal.tsx`, `TopicFormModal.tsx`, `learningClient.ts`, `learningHelpers.ts`, `learnClient.ts`, `learnHelpers.ts`, `learnMobileSheet.ts`), `web/src/types/learning.ts`, `web/src/styles/learning-hub.css`, `web/src/styles/learning-workspace.css`
  - Botanical Paper Bento rework: floating header card, widened centered container, shared `SegmentedToggle` tabs/filters, hover-lift cards, inset rounded topic rows, staggered `bento-rise-in` entrance motion, enforced Outfit/Inter/IBM Plex Mono typography, and shared SVG icons replacing emoji glyphs across LearningPage, LearnWorkspace, Knowledge Map, and Learn Source Picker.

**Key mechanics:**
- **Structured Learning:** Self-directed curriculums → modules → topics with prerequisite links, external links, linked notes/artifacts/quizzes/flashcards/explainers.
- **FSRS-5 Mastery & Exam-Anchored Review Engine (`FsrsScheduler` + `ExamScopeResolver` + `ReviewQueueBuilder` + `MasteryService`):** Uses pure-C# FSRS-5 retrievability (0–100%) as the single Mastery score backed by append-only `FsrsReviewLog` entries, updated exclusively by active recall (quizzes, flashcard deck completions, and Learn Harness verification quizzes). Supports customizable per-Exam **Exam Scope** and target mastery (`/api/university/items/{id}/exam-scope`), exam-date **Projected Mastery** pull-forward, whole-exam practice recommendations & credit distribution, automatic inclusion of past/attended lectures as New, explicit **Deadline** completion (`/api/university/items/{id}/completion`, `/api/university/deadlines`), and the enriched Dashboard Study Next payload (`/api/learning/study-next`).
- **Guided Split-View Learn Workspace (`LearnHarnessService` + `LearnWorkspace.tsx`):**
  - 6-stage state machine: `intake` → `diagnostic` → `planning` → `teaching` → `verifying` → `completed`.
  - Multi-source scope filtering (`LearnScopeFilter`: courses, activity items, curriculums, topics, freeform topic, optional web search) — isolates chat threads from regular `ChatSidebar`.
  - Split-view interactive textbook pages (`learn_pages`) with highlight-to-ask side Q&A, hydrated Personal Knowledge Graph analogy pills, verified citations (`LearnCitationSanitizer` repairs broken Markdown links, strips hallucinated/empty note citations, and tracks web page citations), optional `readAloudScript` narration, inline diagnostic/verification quizzes, save-to-reference-note, and stylus scratchpad with Vision Tutor snapshot upload. Its tutor composer reuses `chat/useChatAttachments` and `chat/ChatComposer` (learn variant) without adopting the chat model picker or context toggles.
  - Full desktop chat-mode support: entering a desktop Learn Session always opens the visible docked Sidecar with Tutor Q&A by default — even when the persisted global desktop mode is `spotlight` — without overwriting the stored preference; Sidecar/Spotlight open state resets on session entry. Ctrl/⌘+J toggles the docked Sidecar (closed gives the textbook full width), Ctrl/⌘+Shift+J switches to/toggles the floating Spotlight overlay, and Ctrl/⌘+J returns to the open Sidecar; explicit mode switches persist the global desktop chat mode via `onSelectDesktopChatMode`. Chat-mode shortcut display labels live in `chatModeHelpers.ts` (`formatChatModeShortcut`) and `applyLearnChatShortcut` reuses shared `applyDesktopChatShortcut`. The right-hand split slot is a single occupant (`'chat' | 'scratchpad' | null`) built on shared `SplitView`/`SplitPane`: Tutor Q&A Sidecar is the default occupant, Scratchpad opens there instead of above the split, closing Scratchpad restores chat if it was open, and both closed gives full-width textbook; chat visibility reflects the actual occupant (Scratchpad hides the Sidecar, and the Tutor Q&A toggle reveals the Sidecar by closing the Scratchpad). Mobile keeps the Textbook/Tutor Q&A switcher and mobile Scratchpad sheet with Sidecar-only presentation.
  - Invisible system-triggered page generation (`page_generation` Learn event kind): the Learn stream endpoint validates and persists `page_generation` on both the synthetic user prompt and assistant reply, exposes it in session message DTOs, and rejects unknown kinds; Tutor Q&A filters `page_generation` messages in both page-scoped and all-messages views (including reloads and optimistic turns) while user-typed turns, side questions, and quick-reply chips remain visible and hidden turns stay persisted for tutor context. A `page_generation` turn's `publish_textbook_page` publishes the target Page while preserving `CurrentPageIndex` and the active Page's status (it does not complete the Page being read); normal teaching/advance turns still advance and complete Pages as before.
  - Manual silent next-Page generation (`LearnWorkspace.tsx` + `learnHelpers.ts` + `LearnPageGenerationControls.ts`, ADR 0004): the textbook footer's bottom-right control follows a pure per-Page generation state model (`generate` → disabled `Generating Page N…` → `turn-page`, with inline failure/retry and unchanged last-Page `Wrap Up & Verify`). Plan-preview Generate also routes through the silent page-generation path so failures surface inline with no Tutor Q&A chat bubble. Generating the next Page keeps the active Page selected with no auto-jump, reuses `page_generation` turns so synthetic prompts/replies stay hidden, aborts the in-flight request on workspace close, and locks only Tutor Q&A (composer, quick replies, check-in, voice turns) while scroll, Prev/Next, Study Plan drawer, and Scratchpad stay usable. The full Study Plan preview card is limited to planning / before any Page exists; unpublished teaching-stage Pages render a compact placeholder with a consistent Generate Page button.
  - Compact mobile Learn header (`LearnMobileHeader.ts` + `LearnMobileOverflowSheet.tsx` + `learnMobileSheet.ts` + `learning-workspace.css`, aligned to the shared `max-width: 767px` mobile breakpoint in `MOBILE_VIEWPORT_MEDIA_QUERY`): the desktop header collapses into two slim rows — row 1 keeps Back, a truncated title, the compact stage badge, icon-only Scratchpad and Study Plan controls (with completed/total count), and an overflow `⋯` button; row 2 is the slim shared `SegmentedToggle` Textbook/Tutor Q&A switcher. Source chips and the goal pill are hidden from the compact header and shown in the shared `MobileActionSheet` overflow sheet, which also holds the model select, Web search toggle, and desktop-applicable Tutor Q&A Sidecar/Spotlight control. Desktop header markup and styling remain unchanged. Shared icon glyph paths live in `web/src/shared/components/iconGlyphs.ts` for both TSX icons and SSR-safe `createElement` components.

---

## 8. Personal Knowledge Graph & Note Sync

- **Backend:** `api/Atrium.Api/Learning/` (`KnowledgeGraphEndpoints.cs`, `KnowledgeGraphService.cs`, `KnowledgeGraphExtractor.cs`, `KnowledgeGraphExtractionWorker.cs`, `KnowledgeGraphExtractionSignal.cs`, `KnowledgeGraphContracts.cs`)
- **Entities:** `api/Atrium.Api/Data/Entities/Knowledge/` (`KnowledgeConcept`, `KnowledgeEdge`, `KnowledgeSourceLink`, `KnowledgeConceptTombstone`, `KnowledgeExtractionJob`)
- **Frontend:** `web/src/features/learning/KnowledgeMapView.tsx`, `knowledgeGraphClient.ts`, `knowledgeGraphHelpers.ts`, `web/src/types/knowledgeGraph.ts`, `web/src/styles/knowledge-graph.css`

**Key mechanics:**
- **Async extraction pipeline:** `KnowledgeGraphExtractionWorker` (`IHostedService`) drains `knowledge_extraction_jobs` signaled by Learn session completion, quiz attempts, and note updates (using the optional `DefaultFastModelId` AI slot).
- **Manual curation & tombstones:** Interactive Obsidian-style `d3-force` canvas (`KnowledgeMapView`) supports searching/filtering by domain & mastery band, editing/merging/deleting concepts (creating `KnowledgeConceptTombstone` records so deleted concepts aren't silently resurrected), and managing typed edges (`prerequisite`, `builds_on`, `contrasts_with`, `analogy_to`, `part_of`, `related`).
- **Note/folder opt-in/out:** `autoExtractNotesToGraph` global preference plus cascading per-folder/per-note `syncToKnowledgeGraph` toggles (private notes with `allowAgentRead=false` are guarded).
- **Analogy query engine:** `query_knowledge_graph` is wired into the Learn harness, Chat assistant, and MCP tools to surface cross-domain mastered analogies.

---

## 9. AI Chat, Multi-Provider Config, Web Tools, Plot Runner & Voice

- **Backend:** `api/Atrium.Api/Chat/` (`ChatEndpoints.cs`, `AiConfigEndpoints.cs`, `VoiceEndpoints.cs`, `OpenAiChatService.cs`, `AiConfigService.cs`, `ChatAttachmentService.cs`, `WebToolsService.cs`, `SafeHttpFetcher.cs`, `HtmlMarkdownConverter.cs`, `PlotRunnerService.cs`, `PlotRunnerOptions.cs`, `VoiceService.cs`, `*Contracts.cs`)
- **Plot Runner Sidecar:** `plot-runner/` (`plot_runner.py`, `Dockerfile`, `requirements.txt`, `test_plot_runner.py`)
- **Entities:** `api/Atrium.Api/Data/Entities/Chat/` (`AiProvider`, `AiModel`, `ChatThread`, `ChatMessageEntity`, `ChatAttachment`)
- **Frontend:** `web/src/features/chat/` (`ChatSidebar.tsx`, `ChatComposer.tsx`, `useChatAttachments.ts`, `VoiceSettingsCard.tsx`, `aiConfigClient.ts`, `chatClient.ts`, `voiceClient.ts`, `voiceHelpers.ts`, `useVoice.ts`), `web/src/types/ai.ts`, `web/src/styles/chat.css`, `web/src/styles/voice.css`

**Key mechanics:**
- **Multi-provider AI & Household sharing:** Users configure OpenAI-compatible providers and models with default chat, vision, and fast model slots. Owners can opt in to share AI/web-search/voice configuration with household members (`shareAiConfigWithHousehold` / `useOwnerAiConfig`).
- **3-Mode Desktop AI Chat (`ChatSidebar.tsx` + `chatModeHelpers.ts`):** Toggleable between `sidecar` (default, `⌘J` / `Ctrl+J`), `spotlight` (`⌘⇧J` / `Ctrl+Shift+J` floating `740px` modal sheet — also lets `LearnWorkspace` switch to floating Tutor Q&A and expand its textbook full-width), and `studio` (`⌘⌥J` / `Ctrl+Alt+J` full-page dedicated view), persisted in `localStorage`. Inside `LearnWorkspace` the same desktop bindings toggle the docked Sidecar and floating Spotlight and persist mode switches globally; mobile is Sidecar-only: `resolveEffectiveDesktopChatMode` / `resolveChatShortcutForViewport` coerce the effective mode and shortcuts to sidecar on mobile, the mode switcher and Studio controls are hidden, and the persisted desktop mode is left untouched. On mobile the full-screen chat drawer fills the full-page pager card via flex sizing (`--app-height` visual viewport, safe-area composer padding, no `100vw` or hardcoded bar heights).
- **SSE streaming chat + tool calling:** `OpenAiChatService` streams tokens, reasoning blocks, citations (notes, artifacts, and fetched/cited web pages), and live mutation events (`ChatMutationEvent`) with optional write-tool execution and course scoping.
- **Safe web tools:** Configurable DuckDuckGo / Tavily / Brave / SearXNG search plus SSRF-hardened `SafeHttpFetcher` (no auto-redirects, private IP blocks) and `HtmlMarkdownConverter`.
- **Isolated `render_plot` sidecar:** `PlotRunnerService` sends Python plotting scripts to `atrium-plot-runner` (Docker `internal_plot` network, `read_only: true`, `cap_drop: ALL`, AST import/builtin validator, 10s timeout, SVG sanitizer) and saves rendered figures as authenticated `generated_plot` attachments.
- **Voice TTS & STT (Milestone 4B):** `/api/voice/*` supports Browser Web Speech, ElevenLabs TTS (with voice list proxy), and OpenAI-compatible TTS/STT (`multipart/form-data` up to 25 MB), paired with `useVoice.ts` and `voiceHelpers.ts` (prefers stored `readAloudScript` via `resolveReadAloudText`, with rich Markdown/callout/frontmatter/image-alt/LaTeX speech cleanup & sentence chunking).
- **Shared chat composer (`ChatComposer.tsx` + `useChatAttachments.ts`):** Owns pending attachments, the five-file cap, paste/drop/file-input and drag state, upload/voice banners, auto-resize textarea with stop-speaking, and mic/send-stop chrome. `ChatSidebar` supplies its Web/Write/Learn/model toolbar extras as children; `LearnWorkspace` reuses the hook and `learn` chrome variant with only its attach button as a toolbar child.
- **Email suggestions toggle (`allowEmailSuggestions`):** Off by default in `ChatStreamRequest` and the `ChatSidebar` toggle. When on, the chat tool schema adds `propose_change` (targetType, optional targetId, changes[] of field/oldValue/newValue, optional source email metadata) and the system prompt instructs the agent to propose rather than apply. The tool is always refused server-side when the flag is off (including Learn sessions, which never receive it); it only creates a pending `AgentProposal` and never mutates calendar/university data directly.

---

## 10. Knowledge Indexing & Scoped MCP Server

- **Backend:**
  - `api/Atrium.Api/Knowledge/` (`KnowledgeEndpoints.cs`, `KnowledgeReadService.cs`, `KnowledgeWriteService.cs`, `ArtifactTextExtractor.cs`, `ArtifactTextService.cs`, `KnowledgeContracts.cs`)
  - `api/Atrium.Api/Mcp/AtriumMcpTools.cs`
- **Entities:** `api/Atrium.Api/Data/Entities/Knowledge/` (`Attachment`, `AttachmentTextChunk`)

**Key mechanics:**
- **PDF/artifact text extraction:** `ArtifactTextExtractor` (PdfPig) + `ArtifactTextBackfillService` (`IHostedService`) chunk uploaded PDFs/documents into `attachment_text_chunks` for full-text search and page-cited reading.
- **Unified knowledge layer:** `KnowledgeReadService` and `KnowledgeWriteService` power `/api/knowledge/*`, the built-in AI Chat tool loop, and all 32 MCP tools exposed at `/mcp` (stateless HTTP transport, `AgentPatOnly` policy). See [codebase-map.md](./codebase-map.md) for the exact live list of MCP tools.

---

## 11. Email Mailboxes & IMAP (Read-Only)

- **Backend:** `api/Atrium.Api/Email/` (`EmailEndpoints.cs`, `EmailContracts.cs`, `ImapConnectionService.cs` — `IImapConnectionService` / `MailKitImapConnectionService`, `EmailReadService.cs`, `EmailDigestEndpoints.cs`, `EmailDigestContracts.cs`, `EmailDigestService.cs`, `EmailDigestWorker.cs`, `EmailExtractionEndpoints.cs`, `EmailExtractionContracts.cs`, `EmailChangeExtractionService.cs`, `EmailChangeExtractionWorker.cs`, `EmailExtractionMatcher.cs`, `EmailExtractionFields.cs`, `EmailScheduleCalculator.cs`, `EmailSettingsMapper.cs`, `EmailConstants.cs`)
- **Entities:** `api/Atrium.Api/Data/Entities/Email/` (`EmailMailbox`, `EmailDigest`, `EmailSettings`)
- **Frontend:** `web/src/features/email/` (`EmailSettingsCard.tsx`, `EmailDigestScheduleCard.tsx`, `EmailDigestCard.tsx`, `EmailSummariesPage.tsx`, `EmailExtractionScheduleCard.tsx`, `emailClient.ts`, `emailHelpers.ts`, `digestHelpers.ts`, `extractionHelpers.ts`), `web/src/features/account/AccountPage.tsx` (Defaults page), `web/src/features/dashboard/` (digest card mounted in both Today views), `web/src/shared/components/TopBar.tsx` (Email nav + `#email`), `web/src/types/email.ts`, `web/src/styles/email.css`
- **API routes (all `HumanJwtOnly`):** `GET/POST /api/email/mailboxes`, `PUT/DELETE /api/email/mailboxes/{id}`, `POST /api/email/mailboxes/{id}/test`, `POST /api/email/mailboxes/test`, `GET /api/email/digests/{date}`, `GET /api/email/digests?limit=30`, `POST /api/email/digests/run`, `GET/PUT /api/email/settings`, `POST /api/email/workflows/extraction/run`.
- **Key mechanics & invariants:**
  - Mailboxes are strictly scoped to the authenticated `UserId`; another user's mailbox ids resolve as `404` on update/delete/test.
  - App passwords are encrypted at rest with `SecretProtector` and never returned in any DTO (`HasPassword` boolean only); editing with a blank password preserves the stored secret.
  - Per-mailbox `SummariesEnabled` (daily digest opt-in) and `SuggestionsEnabled` (change-extraction opt-in) toggles persist alongside `UseSsl`, `Port`, and `LastSyncAt`.
  - IMAP connectivity is abstracted behind `IImapConnectionService` (MailKit, read-only — no SMTP client anywhere) so tests stub connections; `ReadRecentMessagesAsync` feeds the digest from a read-only inbox. The test-connection action never stores a mailbox or echoes the password.
  - **Daily digest workflow:** `EmailDigestService` aggregates only `SummariesEnabled` mailboxes, keeps unread messages inside the configurable importance window (today + prior N−1 local days, default 1), asks the fast model for per-email category/urgency/one-line summary in one structured JSON call, drops excluded categories (default newsletter/social/ad), sorts by urgency, and upserts a date-keyed `EmailDigest` (`(user_id, date_key)` unique). Raw email bodies live only in memory for the model call and are never persisted in `items_json` or logs. `EmailDigestWorker` (`BackgroundService`) respects `DigestEnabled`/`DigestFrequency`/`DigestIntervalHours`/`DigestTime` via pure `EmailScheduleCalculator` and only starts when `Atrium:Email:EnableDigestWorker` is true (false in tests).
  - **Digest surfaces:** `EmailDigestCard` is mounted in both the desktop bento and mobile Today slide, refetches whenever the selected day changes, treats a 404 as "no digest for this day", expands in place from a one-line preview to the per-email list (category, urgency, sender, subject, summary), and links to `EmailSummariesPage`. The summaries page (TopBar Email nav / `#email`, rendered in place of the mobile pager when active) lists digest history grouped by day with per-email expandable details and a manual Run digest action.
  - **Shared email settings entity:** `EmailSettings` (one row per user) holds both digest and extraction schedule fields, last-run timestamps, importance window (1–7), and excluded categories JSON, so later extraction work reuses the same `/api/email/settings` surface without a new migration. GET returns defaults without persisting.
  - **Change-extraction workflow (scheduled + manual):** `EmailChangeExtractionService` scans only `SuggestionsEnabled` mailboxes since `LastSyncAt` (bounded by `MaxMessagesPerMailbox`), builds a compact catalog of the user's calendar events, courses, activities, and activity items, makes one structured fast-model call, then deterministically matches with title similarity + date nearness (`EmailExtractionMatcher`, course-code resolution, unique-best margin) — confident match → update proposal with `oldValue` sourced from the DB, ambiguous/no match/`action:create` → create proposal. Fields are allowlisted per target (`EmailExtractionFields`); room changes use the activity_item `Location` field (applied to both `UniversityCourseActivity.DefaultLocation` and the linked `CalendarEvent.Location` by `ProposalService`). No-ops are dropped and pending proposals are deduped by source mailbox/message + target + field so reruns are idempotent. Proposals are created exclusively through `ProposalService.CreateProposalAsync` (nothing applied without approval); raw bodies stay in memory for the model prompt and are never persisted or logged. `POST /api/email/workflows/extraction/run` runs manually for the owner (400 when no AI model is configured) and bypasses schedule `Enabled` while still honoring `SuggestionsEnabled` and user scope. `EmailChangeExtractionWorker` respects `ExtractionEnabled`/`ExtractionFrequency`/`ExtractionIntervalHours`/`ExtractionTime` via `EmailScheduleCalculator.IsExtractionDue` and only starts when `Atrium:Email:EnableExtractionWorker` is true (false in tests). The Account Defaults page `EmailExtractionScheduleCard` edits the extraction schedule through `/api/email/settings` and can trigger a manual run.
  - **Chat email-read tool:** `ChatStreamRequest.EnableEmailRead` defaults to `false` (the chat "Email" toggle, off by default). When enabled, ordinary chat exposes the read-only `read_email` tool (search summaries or read a message body by `uid`/`mailboxId`); `EmailReadService` resolves only the authenticated owner's mailboxes, decrypts credentials server-side, caps results (≤10) and bodies (8,000 chars), and never persists message bodies. The Learn harness does not expose email tools. With the flag off the tool is omitted from the schema and server-side refused.

---

## 12. Agent Proposals (Single Write Path)

- **Backend:** `api/Atrium.Api/Proposals/` (`ProposalEndpoints.cs`, `ProposalService.cs`, `ProposalContracts.cs` — `ProposalConstants`, `ProposalChangeDto`, `CreateProposalInput`, `AgentProposalDto`)
- **Entity:** `api/Atrium.Api/Data/Entities/Proposals/AgentProposal.cs` (table `agent_proposals`)
- **Frontend:** `web/src/features/email/` (`proposalsClient.ts`, `proposalHelpers.ts`, `ProposalBadge.tsx`), `web/src/features/dashboard/AgentProposalsCard.tsx`, `web/src/types/email.ts`, `web/src/styles/email.css`
- **API routes (all `HumanJwtOnly`, user-scoped):** `GET /api/proposals?status=pending|approved|rejected|all` (defaults to `pending`), `POST /api/proposals/{id}/approve`, `POST /api/proposals/{id}/reject`.
- **Key mechanics & invariants:**
  - Approved proposals resolve `targetType` (`calendar_event`, `course`, `activity_item`) against the authenticated user; `targetId = null` creates a new item (calendar events land in the user's default calendar via `CalendarEndpoints.EnsureUserCalendarsAsync`; create proposals record the new id on the proposal).
  - Approval applies the diff transactionally in `ProposalService.ApproveAsync`; rejection only marks the record `rejected`. Resolved proposals return `409 Conflict` on any re-resolve attempt; another user's ids return `404`.
  - Update proposals store `oldValue` from the current entity value at creation time (supplied `oldValue`s are validated against current state); create proposals keep `oldValue = null` so the UI shows the new item.
  - Room/location changes on an `activity_item` target write `UniversityCourseActivity.DefaultLocation` and the linked `CalendarEvent.Location` together; date/time fields write the linked `CalendarEvent`. A course has no room field. Unknown fields/targets fail validation with `400` and leave the proposal pending.
  - The chat `propose_change` tool and the email change-extraction workflow are the only creators; direct calendar/university mutation on approve is the sole write path.
  - **Inline badges:** `App` owns the single pending-proposals list (loaded on auth, cleared on sign-out) shared by both dashboard cards, `CalendarCard` (event rows), and `UniversityPage` (course card/detail header and activity item rows). Pending proposals render as `ProposalBadge` pills indexed by exact `(targetType, targetId)`; expanding shows the before→after diff and Approve/Reject calls the same endpoints, clearing the badge everywhere and refreshing calendar/university data. Create proposals (`targetId = null`) and unknown target types render no badge.

---

## 13. Mobile App-Like PWA Architecture & Decomposition Backlog

### Mobile PWA & Botanical Paper Invariants
- **7-Page Mobile Depth Pager (`MobileDepthPager` + `MobileTopBar` + `mobile-pager.css`):** Full-height depth-scaled horizontal swipe pager across `Calendar`, `Today`, `Study Next`, `Notes`, `University`, `Learning`, and `AI` (landing on `Today`), with a safe-area top bar, top-right avatar button opening `AccountPage` overlay, and `[data-no-swipe]` opt-outs for `InkCanvas`, `KnowledgeMapView`, and CodeMirror. Each full-page slide stamps `data-mobile-page`; on the `ai` slide the Sidecar chat drawer is laid out as a flex child inside the pager card (`height: 100%`, `min-height: 0`) instead of a fixed `--app-height` overlay, so the composer and tool row stay above the bottom edge.
- **Locked app frame:** `useVisualViewport` tracks `--app-height` and `data-keyboard-open`; `web/index.html` locks viewport scaling; `web/src/styles/mobile-guard.css` MUST stay imported **last** in `web/src/styles.css` so `font-size: 16px` prevents iOS Safari zoom on inputs/selects.
- **Native dialogs & sheets:** Modals and `MobileActionSheet` use native `<dialog>` with lifecycle owned by `useNativeDialog` (`web/src/shared/hooks/useNativeDialog.ts`: showModal/close sync, `closedby="any"`, cancel/close sync, `attachClosedByFallback` from `web/src/shared/lib/dialogDismiss.ts`) and the canonical kicker/title/close header rendered by `DialogHeader` (`web/src/shared/components/DialogHeader.tsx`); custom headers (expanded calendars, command palette, mobile action sheet) keep their own markup. Never use `100vw` or hardcoded `100dvh - 53px - 58px` offsets.
- **Shared frontend primitives:** Cross-feature UI modules live in `web/src/shared/` only once a second domain consumer exists (single-consumer modules stay in their owning feature folder and may be imported by sibling features). Form primitives in `web/src/shared/components/` are `FormField` (label, optional label-row action slot, hint, error, control slot), `FormGrid` (2/3-column layout), `FormFooter` (hint + submit with saving label), and `SecretField` (password/API-key show/hide with optional clear action); all pass `className` through so existing CSS classes and visuals stay unchanged. Standalone forms (`AccountPage`, `AuthScreen`, `VoiceSettingsCard`) use them, and the University/Learning page form modals (`CourseFormModal`, `ActivityFormModal`, `ItemFormModal`, `GenerateSeriesModal`, `CurriculumFormModal`, `ModuleFormModal`, `TopicFormModal`) own their form state, validation, saving and error handling on the shared dialog/header/field/footer primitives while their pages keep only open-target state and an `onSaved` callback. Controlled inline delete confirmation is shared via `InlineConfirm` (`web/src/shared/components/InlineConfirm.tsx`: confirm/cancel buttons with existing class names, optional busy label and wrapper pass-through, no internal pending state) and `useConfirmTarget<T>()` (`web/src/shared/hooks/useConfirmTarget.ts`), used across University, Learning, Knowledge Map, study players, Calendar, Notes and the notes sidebar.
- **Shared split view:** `SplitView` + `SplitPane` (`web/src/shared/components/SplitView.ts`, `web/src/styles/split-view.css`) provide the shared two-slot proportional layout (pane left/right, optional swap-sides, optional close) and pane-chrome header (title, subtitle, actions, swap, close) plus the mobile single-pane Back overlay; shared icon path data lives in `web/src/shared/components/iconGlyphs.ts`. Notes uses it for the editor/read/PDF split view, and Learn uses it for the textbook plus the single right-hand occupant slot (Tutor Q&A Sidecar or Scratchpad); style with Botanical Paper tokens only and keep shared split rules out of notes CSS.
- **Shared error & action helpers:** `web/src/shared/lib/errorMessage.ts` normalizes unknown thrown values to a fallback string (`errorMessage(err, fallback)`) across feature catch blocks; `web/src/shared/hooks/useSubmitAction.ts` owns saving/error state around async form submits and `web/src/shared/hooks/useBusyIds.ts` owns per-id in-flight guards for save/delete handlers (University and Learning pages, grading modals).
- **Botanical Paper tokens only:** All colors/surfaces must use the 2-tier themeable semantic tokens from `web/src/styles/tokens.css` (see [`docs/design/style-guide.md`](../design/style-guide.md) and [`docs/adr/0003-botanical-paper-themeable-tokens.md`](../adr/0003-botanical-paper-themeable-tokens.md)), verified by `web/tests/botanical-tokens.test.mjs` and `web/tests/mobile-ui.test.mjs`.
- **Shared date/time & password helpers:** `web/src/shared/lib/dateTime.ts` owns UTC date keys (`utcDateToKey`), event-occurrence matching (`eventOccursOnDateKey`), clock labels (`formatClockTime`) and `formatRelativeTime`; the account-local `web/src/features/account/passwordRules.ts` owns the pure password-rule evaluator, rendered by `web/src/features/account/PasswordRules.tsx` across auth and account screens.
- **Shared load hook & notes-local preference/file-drop hooks:** `useScopedLoad` (`web/src/shared/hooks/useScopedLoad.ts`) owns cancellation-aware load effects used by the University and Learning pages and load-on-open dialogs; `usePersistedBoolean` (`web/src/features/notes/usePersistedBoolean.ts`, backed by `features/notes/persistedBoolean.ts`) owns localStorage boolean preferences and toggles for the notes sidebar/page; `useFileDropUpload` (`web/src/features/notes/useFileDropUpload.ts`, using `features/notes/fileDrop.ts`) owns drag detection and dropped-file upload handling for the notes sidebar and canvas.

### Recommended Future Decomposition Targets
While folders, CSS, and TS types are now modular by domain, a few large files remain candidates for incremental splitting whenever you make substantial changes inside them:
- **Backend:** `api/Atrium.Api/Chat/OpenAiChatService.cs` (~4.2k lines — candidate to split tool definitions/dispatchers vs SSE streaming loop), `KnowledgeReadService.cs` / `KnowledgeWriteService.cs` (~2.2k lines each), `Notes/NoteEndpoints.cs` (~2.1k lines), `Data/AppDbContext.cs` (~1.6k lines — candidate for `IEntityTypeConfiguration<T>` classes per domain).
- **Frontend:** `features/notes/NotesPage.tsx` (~4.0k lines), `App.tsx` (~3.9k lines), `features/university/UniversityPage.tsx` (~3.5k lines), `features/learning/LearnWorkspace.tsx` (~2.55k lines), `features/learning/LearningPage.tsx` (~2.8k lines), `features/account/AccountPage.tsx` (~2.3k lines).

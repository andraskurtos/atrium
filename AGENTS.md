# Atrium — AI Agent Guide

Read this file first before exploring the repository. It is designed so you can jump straight to the right files with minimal context usage.

---

## 1. Context-Saving Rules (Read Before Exploring)

1. **Do NOT run broad repo-wide file walks or read `docs/archive/`.** Everything under `docs/archive/superpowers/` is historical and superseded.
2. **Use the Lookup Table below** (or [`docs/architecture/codebase-map.md`](docs/architecture/codebase-map.md)) to go directly to the exact feature folder.
3. **Read ONLY the area guide for the layer you are changing:**
   - Backend (`.NET 10`): [`api/AGENTS.md`](api/AGENTS.md)
   - Frontend (React/Vite/TS): [`web/AGENTS.md`](web/AGENTS.md)
   - Plot sidecar (Python): [`plot-runner/AGENTS.md`](plot-runner/AGENTS.md)
4. **Never read mega-files end-to-end.** For large files (`OpenAiChatService.cs`, `KnowledgeReadService.cs`, `KnowledgeWriteService.cs`, `NoteEndpoints.cs`, `AppDbContext.cs`, `UniversityPage.tsx`, `NotesPage.tsx`, `App.tsx`, `LearningPage.tsx`, `LearnWorkspace.tsx`, `AccountPage.tsx`), always locate the exact symbol with `rg -n` first and inspect only the relevant line slice.
5. **Prefer domain CSS & type files.** Edit `web/src/styles/<domain>.css` and `web/src/types/<domain>.ts` instead of scanning the entire stylesheet or type barrel.

---

## 2. Feature-to-Folder Lookup Table

| Domain | Backend (`api/Atrium.Api/`) | Entities (`Data/Entities/`) | Frontend (`web/src/features/`) | Types & Styles (`web/src/`) | Key Tests |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Auth, Account, PATs, Household** | `Auth/` | `Auth/` | `account/` | `types/account.ts`, `styles/account.css` | `AuthFlowTests`, `AccountAndTokensTests`, `HouseholdInvitesAndMembersTests`, `StartupSecurityTests` |
| **Day Tracker & Dashboard** | `Days/` | `Days/` | `dashboard/` | `types/core.ts`, `styles/days.css`, `styles/shell.css` | `DayEndpointsTests` |
| **Calendar & Recurrence** | `Calendar/` | `Calendar/` | `calendar/` | `types/calendar.ts`, `styles/calendar.css` | `CalendarEndpointsTests`, `RecurringEventsTests`, `RRuleExpanderTests`, `IcsParserTests` |
| **Notes, Citations, Wikilinks, Ink/OCR** | `Notes/`, `Storage/` | `Notes/`, `Knowledge/Attachment*` | `notes/` | `types/notes.ts`, `styles/notes.css`, `styles/notes-citations-wikilinks.css`, `styles/ink.css` | `NoteEndpointsTests`, `LinkedNoteEndpointsTests`, `NoteSketchTests`, `AttachmentEndpointsTests`, `web/tests/markdown-notes`, `note-citations`, `note-wikilinks`, `ink-engine` |
| **Recipes & Ingredients** | `Recipes/` | `Recipes/` | `notes/RecipeIngredientsPanel.tsx`, `notes/recipesClient.ts` | `types/recipes.ts`, `styles/recipes.css` | `RecipeEndpointsTests` |
| **University, Grading & Attendance** | `University/` | `University/` | `university/` | `types/university.ts`, `styles/university.css` | `UniversityEndpointsTests`, `UniversityAttendanceCalculatorTests`, `UniversityGradeCalculatorTests` |
| **Quizzes, Flashcards, Explainers, SVGs** | `University/{Quiz,Flashcard,Explainer}*` | `University/University{Quiz,FlashcardDeck,Explainer}.cs` | `study/` | `types/study.ts`, `styles/study.css` | `QuizTests`, `FlashcardTests`, `ExplainerEndpointsTests`, `web/tests/explainer-and-svg` |
| **Structured Learning, Mastery & Learn** | `Learning/` | `Learning/` | `learning/` | `types/learning.ts`, `styles/learning.css` | `LearningEndpointsTests`, `LearnSessionEndpointsTests`, `LearnHarnessServiceTests`, `MasteryAndQuizAttemptsTests`, `LearningAiAndMcpTests`, `web/tests/learning-core`, `learn-harness` |
| **Personal Knowledge Graph** | `Learning/KnowledgeGraph*` | `Knowledge/Knowledge*.cs` | `learning/KnowledgeMapView.tsx`, `learning/knowledgeGraph*` | `types/knowledgeGraph.ts`, `styles/knowledge-graph.css` | `KnowledgeGraphServiceTests`, `KnowledgeGraphExtractionTests`, `KnowledgeGraphToolsAndMcpTests`, `web/tests/knowledge-graph` |
| **AI Chat, Web Tools, Plots, Voice** | `Chat/`, `plot-runner/` | `Chat/` | `chat/` | `types/ai.ts`, `styles/chat.css`, `styles/voice.css` | `ChatEndpointsTests`, `AiConfigAndAttachmentsTests`, `WebToolsTests`, `PlotRunnerTests`, `VoiceEndpointsTests`, `plot-runner/test_plot_runner.py`, `web/tests/voice-helpers` |
| **Knowledge Indexing & MCP (`/mcp`)** | `Knowledge/`, `Mcp/AtriumMcpTools.cs` | `Knowledge/` | *(cross-cutting)* | — | `KnowledgeAndMcpTests`, `ArtifactTextExtractionTests` |
| **Email Mailboxes (IMAP read-only)** | `Email/` | `Email/` | `email/` | `types/email.ts`, `styles/email.css` | `EmailMailboxTests`, `EmailReadChatTests`, `web/tests/email-helpers` |
| **Agent Proposals (suggestion write path)** | `Proposals/` | `Proposals/` | `email/proposalsClient.ts`, `dashboard/AgentProposalsCard.tsx` | `types/email.ts`, `styles/email.css` | `AgentProposalsTests`, `web/tests/email-proposals` |
| **Push Notifications (Web Push)** | `Notifications/` | `Notifications/` | `notifications/`, `account/` | `types/account.ts`, `styles/account.css` | `PushDeliveryTests`, `web/tests/push-helpers`, `web/tests/push-sw` |
| **Sync Change Feed & Offline Client** | `Sync/` | *(Notes, Calendar, Auth)* | `offline/` | `types/core.ts`, `types/notes.ts`, `types/calendar.ts`, `styles/offline.css` | `SyncEndpointsTests`, `web/tests/offline-*` |
| **App Shell, Mobile UI & Shared Hooks** | `Program.cs`, `Health/` | — | `App.tsx`, `shared/` | `types/core.ts`, `styles/tokens.css`, `styles/base.css`, `styles/mobile-guard.css` | `HealthEndpointTests`, `StaticSpaServingTests`, `web/tests/mobile-ui` |

Full route, entity, migration, and MCP tool inventory: [`docs/architecture/codebase-map.md`](docs/architecture/codebase-map.md).
Offline client: `api/Atrium.Api/Sync/` serves the pull change feed and `web/src/features/offline/` holds the per-user mirror, outbox, sync engine, recurrence expansion, conflict resolution, and scope gating. The Tauri v2 desktop/mobile wrapper lives in `src-tauri/` (bundles `web/dist`; Android project committed under `src-tauri/gen/android`, iOS generated on macOS; see [`docs/deployment.md`](docs/deployment.md)).
Functional overview of all modules: [`docs/architecture/modules.md`](docs/architecture/modules.md).

---

## 3. Non-Negotiable Repository Rules

- **Branching:** Never commit or push directly to `main`. Work on `feature/<slug>` or `bugfix/<slug>` (enforced by `.githooks/pre-push` and CI).
- **Zero Undocumented Warnings:** Both .NET (`-warnaserror`) and TypeScript (`strict`, `noUnusedLocals`, `noUnusedParameters`) treat warnings as errors. Never use `@ts-ignore` or `@ts-nocheck`. Any unavoidable suppression MUST have an inline `Justification: <reason>` checked by `scripts/check-suppressions.mjs` (and project-wide entries logged in [`docs/engineering/warning-justifications.md`](docs/engineering/warning-justifications.md)).
- **Security & Privacy Invariants:**
  - Always scope DB queries by authenticated `userId` (except explicit household-shared resources like canonical ingredients, shared recipes, or Owner AI/voice config when opted in, and the deliberate global-id ownership check for client-generated id collisions, which returns no foreign entity data).
  - Every PAT-accessible endpoint and MCP tool MUST enforce both `AuthConstants.AllowedScopes` and per-note/folder `effectiveAllowAgentRead`.
  - Encrypt persisted third-party API keys via `SecretProtector`; never return raw secrets in DTOs.
  - **Email & proposals (read-only, suggestion-based):** IMAP access is read-only with no SMTP anywhere; raw email bodies are never persisted or logged; mailbox app passwords are `SecretProtector`-encrypted and never returned (`HasPassword` only); `/api/email/*` and `/api/proposals/*` are `HumanJwtOnlyPolicy`; chat email tools are gated by `EnableEmailRead` / `AllowEmailSuggestions` (both default off) and excluded from the Learn harness; only an explicitly approved `AgentProposal` may mutate calendar/university data (approve is the sole write path, with room/location mapping to the activity's default location + linked calendar event location).
- **Incremental Decomposition:** When making non-trivial changes in a >1,500-line file, extract cohesive helpers or subcomponents into the same feature folder instead of growing the monolith further.

---

## 4. Mandatory Documentation & Agent-Map Maintenance (Every Task!)

**Before finishing ANY task that adds or changes behavior, structure, routes, schema, tools, or invariants, you MUST:**

1. **Refresh the codebase map** if you added, moved, renamed, or changed routes, endpoints, entities, services, migrations, MCP tools, web features, styles, or types:
   ```bash
   npm run gen:map
   ```
2. **Update living feature docs** ([`docs/architecture/modules.md`](docs/architecture/modules.md), plus [`README.md`](README.md) or [`docs/deployment.md`](docs/deployment.md) if top-level capabilities, Docker services, or env vars changed).
3. **Update migrations registry** ([`docs/engineering/database-migrations.md`](docs/engineering/database-migrations.md)) if you added an EF Core migration.
4. **Append new lessons/invariants** to `AGENTS.md` or the relevant area guide (`api/AGENTS.md`, `web/AGENTS.md`, `plot-runner/AGENTS.md`) whenever you introduce a new rule, pitfall, or convention. Keep additions crisp (1–2 bullet lines) so these guides stay fast to load.
5. **Run doc & map verification:**
   ```bash
   npm run check:docs
   ```
   *(CI fails automatically if the codebase map is stale, a migration is undocumented, or a relative doc link is broken.)*

---

## 5. Verification Commands

- **Fast targeted checks while iterating:**
  - Backend single test class: `dotnet test api/Atrium.sln --filter <TestClassName>`
  - Frontend single unit test: `node --test web/tests/<name>.test.mjs`
  - Frontend typecheck: `npm --prefix web run typecheck`
  - Frontend lint: `npm --prefix web run lint` (ESLint + Stylelint)
  - Plot runner tests: `python3 -m unittest discover -s plot-runner -p "test_*.py" -v`
  - Docs & map check: `npm run check:docs`
- **Full pre-PR verification (required before finishing):**
  ```bash
  npm run check:all
  ```

---

## Agent skills

### Issue tracker

Issues and specs are tracked in GitHub Issues (`andraskurtos/atrium`) via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role triage label vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` and `docs/adr/` at the repo root). See `docs/agents/domain.md`.

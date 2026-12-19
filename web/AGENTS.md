# Atrium Frontend (`web/`) — Agent Guide

Load this guide only when modifying files under `web/`. See root [`AGENTS.md`](../AGENTS.md) for repo-wide rules and the cross-stack lookup table.

---

## 1. Layout & Context Rules

- **Feature-colocated code (`web/src/features/<domain>/`):** Components, API clients (`*Client.ts`), and pure domain helpers (`*Helpers.ts`, `inkEngine.ts`, etc.) live side by side in their feature folder:
  - `account/`, `calendar/`, `chat/`, `dashboard/`, `email/`, `learning/`, `notes/`, `notifications/`, `offline/`, `study/`, `university/`.
  - **Offline client (`offline/`):** per-user local mirror (`repository.ts`), IndexedDB storage adapter, session marker, offline banner, read-through mirror sync, recurrence expansion (`recurrence.ts`), outbox/sync engine (`entityAdapters.ts`, `optimisticMutations.ts`, `conflicts.ts`, `conflictResolution.ts`), scope gating (`offlineScope.ts`, `OfflineFeatureGate.tsx`), and shared UI (`SyncStatusBadge.tsx`, `ConflictResolutionDialog.tsx`, `useConflictResolutionDialog.ts`). Pure logic modules are injected with storage/transport adapters for Node tests (`web/tests/offline-*.test.mjs`). Invariants: derive connectivity only via `OfflineStatusProvider`/`useOfflineStatus()`; use neutral `offline-sync-*` CSS classes (never `notes-sync-*` or undefined `.btn-sm`); never call `clearOfflineUserData`/destructive logout on 401 or refresh failure (only explicit sign-out wipes; refresh failures distinguish definite 401/403 rejection from network/5xx unreachability); health polling runs only while offline/degraded; general markdown notes/folders and standalone calendar events write local-first through the outbox, while handwritten/linked notes, attachments/ink, recurring-event edit/create, ICS import, and other domains stay online-only; conflict resolution is explicit Keep mine / Keep server / Keep both (conflicted copy) with tombstones never resurrected in place.
- **Shared primitives (`web/src/shared/`):** Cross-app shell chrome (`TopBar`, `MobileDepthPager`, `MobileActionSheet`, `CommandPalette`, `SegmentedToggle`, `Icons`, `TimeInput`), shared UI primitives (`DialogHeader`, `FormField`, `FormGrid`, `FormFooter`, `SecretField`, `InlineConfirm`), shared hooks (`useApiHealth`, `useTheme`, `useVisualViewport`, `useNativeDialog`, `useConfirmTarget`, `useSubmitAction`, `useBusyIds`, `useScopedLoad`), and shared libs (`dialogDismiss`, `mobileViewport`, `mobileDepthPager`, `errorMessage`, `dateTime`, `joinClasses`). Account-local password rules and auth strategies (`authStrategy.ts` web cookie default + `nativeAuthStrategy.ts` installed only in the Tauri shell) live in the account feature folder; `shared/lib/apiBase.ts` resolves cross-origin `/api`/`/mcp` paths for the wrapper.
- **Shared-only-on-second-consumer placement rule:** Promote a module to `web/src/shared/` only when two or more domains consume it. Single-domain modules stay in their feature folder (and may be imported by sibling features). Prefer an existing shared primitive over re-implementing markup inline.
- **Modular domain types (`web/src/types/<domain>.ts`):** Add/edit types in the matching domain file (`core.ts`, `account.ts`, `calendar.ts`, `email.ts`, `notes.ts`, `recipes.ts`, `university.ts`, `study.ts`, `learning.ts`, `knowledgeGraph.ts`, `ai.ts`). `types/atrium.ts` is only a barrel re-export.
- **Modular domain CSS (`web/src/styles/<domain>.css`):** `web/src/styles.css` is an ordered `@import` manifest. Always edit the domain stylesheet for your feature rather than scanning all CSS. Large feature stylesheets are split by sub-surface:
  - Email: `email.css`
  - Notes: `notes-layout.css`, `notes-editor.css`, `notes-citations-wikilinks.css`, `ink.css`
  - University: `university-courses.css`, `university-modals.css`
  - Learning: `learning-hub.css`, `learning-workspace.css`, `knowledge-graph.css`
  - Study: `study-quizzes.css`, `study-explainers.css`
  - Mobile: `mobile-pager.css`, `mobile-guard.css` (MUST remain last)
  - Offline: `offline.css` (offline banner / read-only indicators; keep before `mobile-guard.css`)
- **Large page components:** For `UniversityPage.tsx`, `NotesPage.tsx`, `App.tsx`, `LearningPage.tsx`, `LearnWorkspace.tsx`, and `AccountPage.tsx`, locate handlers/JSX with `rg -n` first and read only the needed range. Extract new modals/panels into sibling files in the same feature folder.

---

## 2. Design System, CSS & Mobile PWA Invariants

These invariants are actively enforced by `web/tests/mobile-ui.test.mjs`, `web/tests/ink-engine.test.mjs`, and `web/tests/learn-harness.test.mjs`:

- **Botanical Paper tokens only (`web/src/styles/tokens.css`):** Follow [`docs/design/style-guide.md`](../docs/design/style-guide.md) and [`docs/adr/0003-botanical-paper-themeable-tokens.md`](../docs/adr/0003-botanical-paper-themeable-tokens.md). Use the 2-tier themeable semantic tokens (`--bg`, `--surface-rail`, `--surface`, `--surface-subtle`, `--border`, `--border-strong`, `--text`, `--text-muted`, `--text-faint`, `--accent`, `--accent-fg`, `--live`, `--ok`, `--warn`, `--danger`), self-hosted `Outfit + Inter + IBM Plex Mono` fonts, `18px` (`--radius-lg`) cards, pill controls (`--radius-pill`), and `--dur-fast` / `--ease-spring` motion. Never introduce undefined token names or hardcoded `#hex`/`rgb()`/`rgba()` color literals in feature CSS.
- **Bento Dashboard, 3-Mode Desktop AI Chat & 7-Page Mobile Depth Pager:**
  - **Dashboard (`Today`):** 2-column Bento Split (`320px` sticky `--surface-rail` left rail for `CalendarCard`, `Today's Timeline`, and compact University/API footer; right bento for Header + Progress Ring, Pill `QuickCapture`, `Checklist` + `Study Next`, and `Daily Note`).
  - **Desktop AI Chat (3-Mode):** `sidecar` (default, `⌘J` / `Ctrl+J` toggle), `spotlight` (`⌘⇧J` / `Ctrl+Shift+J` centered `740px` modal sheet), and `studio` (`⌘⌥J` / `Ctrl+Alt+J` full-page dedicated view), persisted via `features/chat/chatModeHelpers.ts`. In a desktop `LearnWorkspace` session the Sidecar with Tutor Q&A opens by default; `Ctrl/Cmd+J` toggles the docked Sidecar, `Ctrl/Cmd+Shift+J` switches to/toggles floating Spotlight, and mode switches persist the global desktop mode.
  - **Mobile (`<= 768px`, 7-Page Depth Pager):** `MobileDepthPager` (with its inline top bar) swipes horizontally across 7 views (`Calendar`, `Today`, `Email`, `Notes`, `University`, `Learning`, `AI`), landing on `Today` (the `Today` slide holds the `StudyNextCard` bento; the `Email` slide is the full `EmailSummariesPage` digest), with top-right avatar opening `AccountPage` overlay and `[data-no-swipe]` opt-outs for `InkCanvas`, `KnowledgeMapView`, and CodeMirror. Chat on mobile is **Sidecar-only**: Spotlight/Studio controls are hidden/coerced, float/studio shortcuts are ignored, and the persisted desktop mode is left untouched. The full-page mobile chat drawer flex-fills the pager card (`position: static; height: 100%; min-height: 0`) instead of using a fixed `--app-height` overlay.
- **Learn workspace invariants:** Desktop right-hand pane is a single occupant slot (`chat` Sidecar or `scratchpad`) rendered through shared `SplitView`/`SplitPane`; Scratchpad is no longer an above-split drawer, and closing it restores the Sidecar if it was open. System-triggered page-generation turns use `LearnEventKind = 'page_generation'` and are filtered from Tutor Q&A in both scopes (persisted for context), while user-typed messages and quick-reply chips stay visible. Silent next-Page generation uses its own page-generation lock (Tutor Q&A disabled; scrolling, page navigation, Study Plan drawer, and Scratchpad remain usable), preserves the active Page server-side, and shows failures inline with retry instead of a chat bubble. On small screens the Learn header collapses into a compact two-row header with secondary controls in the shared `MobileActionSheet` overflow sheet.
- **Canonical `base.css` primitives:** Reuse existing classes from `web/src/styles/base.css` instead of inventing `.panel`, `.panel-header`, or `.btn-sm` — use `.card` + `.card-header` + `.card-title`, `.btn` combined with `.btn-primary`/`.btn-secondary`/`.btn-ghost`/`.btn-outline` and `.btn-compact`/`.btn-xs`, `.pill-accent`/`.pill-neutral`, `.hairline-list`, `.native-checkbox`, `.kicker`, `.row-title`, `.meta-text`, and `.mono-num`. Always inspect sibling components in the same feature folder before adding new UI.
- **Cascade guard order:** `web/src/styles/mobile-guard.css` MUST remain the **last** `@import` in `web/src/styles.css` so mobile `font-size: 16px` anti-zoom overrides win after all component rules.
- **No `100vw` or hardcoded bar heights:** Use `100%` and `var(--app-height)` (driven by `useVisualViewport`), never `width: 100vw` or `calc(100dvh - 53px - 58px)`.
- **Native `<dialog>` modals & sheets:** Drive every dialog through `useNativeDialog` (`shared/hooks/useNativeDialog.ts`), which owns `showModal()`/`close()` sync, `closedby="any"` and the `attachClosedByFallback` fallback, and use `DialogHeader` for the canonical kicker/title/close header. Keep the `<dialog>` element in the caller's JSX with its own className; custom headers stay custom. Do not add manual `role="dialog"` / `aria-modal` wrappers.
- **Markdown & citations:** ReactMarkdown views must pass `urlTransform={readingUrlTransform}` so `atrium://` citation links are preserved and unsafe URLs remain stripped.
- **Stylus / iPadOS InkCanvas:** Keep `drawInkStroke(visCtx, live)` direct live rendering, explicit `--text-${resolvedTheme}` / `--surface-${resolvedTheme}` tokens, and non-passive `touchstart`/`touchmove` `preventDefault` + `touch-action: none` on `.ink-viewport`.

---

## 3. Testing & Verification

- **Pure-logic unit tests:** Keep complex parsing, layout, state-machine, and formatting logic in pure `.ts` modules so Node can test them directly without a browser DOM (`web/tests/*.test.mjs`).
- **CSS test helper:** When writing CSS invariant tests in `web/tests/`, read bundled cascade order via `readCombinedStyles` (`web/tests/helpers/readStyles.mjs`).
- **Source-guard test:** `web/tests/shared-primitives-guard.test.mjs` scans feature code to block regression to raw `showModal()` / `attachClosedByFallback`, inline `instanceof Error ? err.message` fallbacks, legacy `modal-*`/`text-input` classes, and single-domain modules placed in shared.
- **Commands:**
  ```bash
  # Single test suite
  node --test web/tests/<suite>.test.mjs

  # Full frontend check (typecheck + lint + unit tests + production PWA build)
  npm --prefix web run typecheck && npm --prefix web run lint && npm --prefix web test && npm --prefix web run build
  ```
- **Lint config:** `web/eslint.config.js` runs type-aware `typescript-eslint` recommendations plus `react-hooks/rules-of-hooks` and `react-hooks/exhaustive-deps` (warn). `web/stylelint.config.mjs` bans hardcoded colors and raw `rgb()/rgba()/hsl()/hsla()` outside `tokens.css`. Both run in CI and `npm run check:all`.
- **Mandatory doc update:** When adding/moving feature files, styles, or types, run `npm run gen:map`, update `docs/architecture/modules.md` (and this file for new UI/CSS invariants), and run `npm run check:docs`.

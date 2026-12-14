# Mobile App-Like UI Overhaul Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign Atrium’s `< 768px` mobile UI into a consistent, native-feeling app frame with zero accidental zoom, zero overscroll/horizontal-overflow void, shared bottom-sheet primitives, and streamlined mobile layouts for University, Notes, Dashboard, Calendar, Assistant, and Account.

**Architecture:** Preserve desktop (`≥ 1024px`) and tablet (`768px–1023px`) completely while switching `< 768px` to a locked `var(--app-height)` flex app-frame driven by a lightweight `useVisualViewport` hook (handling both iOS Safari and Android Chrome virtual keyboards). Standardize all blocking overlays on native `<dialog>` with `closedby="any"` + Safari coordinate fallback and `dialog:modal` / `dialog::backdrop` scroll containment, add a reusable `<MobileActionSheet>` primitive, and apply targeted mobile sub-tabs and overflow sheets across dense workspaces.

**Tech Stack:** React 19, TypeScript 5.7, Vite 6, CSS custom properties (Atelier token system in `web/src/styles/tokens.css`), native HTML `<dialog>`, Node native test runner (`node --test`).

**Spec:** `docs/superpowers/specs/2026-11-28-mobile-app-ui-design.md`

## Global Constraints

- Follow Atrium’s Warm Tactile Swiss (*"Atelier"*) design system in `docs/design/style-guide.md`; consume only semantic CSS variables from `web/src/styles/tokens.css` (zero hardcoded hex fallbacks or undefined `--surface-elevated` / `--text-primary` tokens).
- Preserve desktop (`≥ 1024px`) and tablet (`768px–1023px`) layouts, workflows, and `position: sticky` rails unchanged.
- Zero new frontend npm dependencies (`web/package.json` stays untouched).
- Zero backend API or database schema changes.
- All mobile form controls (`< 768px`) must use `font-size: 16px` to prevent iOS Safari focus auto-zoom; interactive tap targets must be `≥ 40px` (`44px+` preferred for rows and primary controls).
- Never mutate `html`/`body` overflow or `position: fixed` dynamically on modal open; use native `<dialog>` scroll containment (`dialog:modal` + `dialog::backdrop`).
- Maintain WCAG AA contrast in both Light (`#f6f3ed`) and Dark (`#141311`) modes and honor `prefers-reduced-motion`.

## Review Focus

1. **iOS Safari & Android Chrome virtual keyboard height/tabbar collision:** Focusing an input in Notes or Chat must update `--app-height` from `visualViewport.height` and set `data-keyboard-open="true"` only when an editable element is focused and height shrinks by `> 120px`, hiding `MobileTabBar` without falsely hiding it during normal browser URL-bar collapse (pinned in Task 1).
2. **Safari light-dismiss edge cases on `<dialog>`:** Tapping inside a dialog’s padding or dragging a text selection from inside to outside must NOT dismiss the sheet; only a press+release outside `getBoundingClientRect()` closes it (pinned in Task 2).
3. **Destructive actions inside `<MobileActionSheet>`:** Deleting a course, activity, session item, or note from a bottom sheet must require an explicit confirmation step inside the sheet rather than executing immediately on a single accidental tap (pinned in Tasks 2, 4, 5).
4. **Long user-entered titles & URLs overflowing narrow `360px` viewports:** Course names, lecture note titles, quiz titles, artifact filenames, API tokens, and invite URLs must wrap or ellipsize inside `max-width: 100%; min-width: 0;` containers without widening the page (`scrollWidth <= clientWidth`) (pinned in Tasks 1, 4, 6).
5. **Broken Light Mode fallback & unreachable mobile sections:** `.modal-card` / quiz modals must never reference undefined CSS tokens that fall back to dark `#18181b`, and Dashboard’s `UniversityTileCard` must render on the mobile Day tab while `MobileTabBar` remains present on `Account` (pinned in Tasks 2, 3).

---

## File Structure

- **Create:**
  - `web/src/lib/mobileViewport.ts` — Pure helper computing visual viewport height and virtual-keyboard-open state.
  - `web/src/hooks/useVisualViewport.ts` — React hook syncing `--app-height` CSS variable and returning `isKeyboardOpen` on `< 768px`.
  - `web/src/lib/dialogDismiss.ts` — Pure coordinate hit-test (`isPointOutsideRect`) and Safari `closedby="any"` fallback attachment (`attachClosedByFallback`).
  - `web/src/components/MobileActionSheet.tsx` — Reusable native `<dialog>` bottom action sheet with optional inline confirmation and custom children slot.
  - `web/tests/mobile-ui.test.mjs` — Automated unit, SSR markup, and CSS/HTML regression test suite for mobile primitives and invariants.
- **Modify:**
  - `web/index.html` — Non-zooming PWA viewport and Apple/mobile standalone meta tags.
  - `web/src/components/Icons.tsx` — Add `MoreHorizontalIcon` and `MenuIcon`.
  - `web/src/components/QuizGeneratorModal.tsx` — Migrate to native `<dialog>` (`showModal()`, `closedby="any"` + fallback).
  - `web/src/components/QuizPlayerModal.tsx` — Migrate to native `<dialog>` (`showModal()`, `closedby="any"` + fallback).
  - `web/src/App.tsx` — Wire `useVisualViewport()`, `.app-view-pane` scroll container + scroll reset, persistent `MobileTabBar` on `account`, and mobile `UniversityTileCard` placement.
  - `web/src/components/TopBar.tsx` — Compact mobile header (section title, `←` back button on Account, hide duplicate Assistant & `⌘K` on mobile).
  - `web/src/components/MobileTabBar.tsx` — Non-scrolling 5-column grid (`Day`, `Calendar`, `Uni`, `Notes`, `AI` with accessible labels) and inactive highlight state on Account.
  - `web/src/components/DailyNoteCard.tsx` — Add visible mobile `"Open"` button in header alongside desktop double-click.
  - `web/src/components/UniversityPage.tsx` — Mobile `[ Courses | Schedule ]` sub-tabs, `<MobileActionSheet>` for course, activity, and session overflow actions, and compact mobile headers/chips.
  - `web/src/components/NotesPage.tsx` — Flex-filled shell, 2-row non-overflowing mobile toolbar, `<MobileActionSheet>` with embedded reference/PDF selector, and mobile drawer auto-close.
  - `web/src/components/NotesSidebar.tsx` — Ensure note selection/creation closes drawer cleanly on mobile.
  - `web/src/components/SplitPanes.tsx` — Mobile `"← Back to note"` header button and PDF open/download action inside full-pane mobile overlay.
  - `web/src/components/CalendarCard.tsx` — Collapsible `"Calendars"` chip-bar toggle on inline mobile card and collapsed-by-default `"Manage calendars"` toggle in expanded modal on mobile.
  - `web/src/components/ChatSidebar.tsx` — Enable History toggle in mobile non-fullscreen sheet, remove `100vw` dependency, bind mobile height to `var(--app-height)`.
  - `web/src/components/AccountPage.tsx` — Responsive short labels on Theme segmented control (`System | Light | Dark` on mobile, full labels on desktop) and mobile-safe wrapping.
  - `web/src/styles.css` — All mobile app-frame, anti-zoom, dialog scroll-containment, bottom/full-screen sheet, token fixes, and per-view `< 768px` styling.

---

### Task 1: Viewport, Anti-Zoom, Overscroll & Locked Mobile App-Frame Foundation

**Files:**
- Create: `web/src/lib/mobileViewport.ts`
- Create: `web/src/hooks/useVisualViewport.ts`
- Modify: `web/index.html:1-18`
- Modify: `web/src/styles.css:1-60, 1709-1880`
- Test: `web/tests/mobile-ui.test.mjs`

**Interfaces:**
- Produces:
  - `isEditableElement(el: { tagName?: string; isContentEditable?: boolean } | null | undefined): boolean` in `web/src/lib/mobileViewport.ts`
  - `computeVisualViewportState(params: { layoutHeight: number; visualHeight: number; isMobile: boolean; activeElementEditable: boolean }): { appHeightPx: number | null; isKeyboardOpen: boolean }` in `web/src/lib/mobileViewport.ts`
  - `useVisualViewport(): { isKeyboardOpen: boolean }` in `web/src/hooks/useVisualViewport.ts`

- [ ] **Step 1: Write failing tests in `web/tests/mobile-ui.test.mjs` for viewport logic, HTML meta tags, and CSS anti-zoom/overscroll invariants**

Add tests verifying:
1. `computeVisualViewportState`:
   - Desktop (`isMobile: false`) returns `{ appHeightPx: null, isKeyboardOpen: false }`.
   - Mobile URL-bar resize (`layoutHeight: 844, visualHeight: 790, activeElementEditable: false`) returns `{ appHeightPx: 790, isKeyboardOpen: false }` (delta `54 <= 120` and not editable).
   - Mobile keyboard open (`layoutHeight: 844, visualHeight: 510, activeElementEditable: true`) returns `{ appHeightPx: 510, isKeyboardOpen: true }` (delta `334 > 120` and editable).
   - Mobile viewport shrink without focused editable element (`layoutHeight: 844, visualHeight: 600, activeElementEditable: false`) returns `{ appHeightPx: 600, isKeyboardOpen: false }`.
   - `isEditableElement` returns `true` for `INPUT`, `TEXTAREA`, `SELECT`, or `isContentEditable: true`, and `false` for `BUTTON` / `DIV` / `null`.
2. `web/index.html` contains `maximum-scale=1.0`, `user-scalable=no`, `viewport-fit=cover`, `interactive-widget=resizes-content`, `apple-mobile-web-app-capable`, and `mobile-web-app-capable`.
3. `web/src/styles.css` defines `--app-height: 100dvh`, `touch-action: manipulation`, `overscroll-behavior: none`, `dialog:modal` with `overscroll-behavior: contain`, `dialog::backdrop` with both `overflow: hidden` and `overscroll-behavior: contain`, and `font-size: 16px` for mobile inputs/selects/textareas inside `@media (max-width: 767px)`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && npm test`
Expected: FAIL (`Cannot find module '../src/lib/mobileViewport.ts'` and failing HTML/CSS assertions).

- [ ] **Step 3: Implement `web/src/lib/mobileViewport.ts` and `web/src/hooks/useVisualViewport.ts`**

- In `web/src/lib/mobileViewport.ts`, implement `KEYBOARD_HEIGHT_THRESHOLD_PX = 120`, `isEditableElement(...)`, and `computeVisualViewportState(...)`.
- In `web/src/hooks/useVisualViewport.ts`, implement `useVisualViewport()`:
  - Check `window.matchMedia('(max-width: 767px)')` and subscribe to changes + `window.visualViewport` `resize` / `scroll` + `focusin` / `focusout`.
  - When mobile, set `document.documentElement.style.setProperty('--app-height', `${appHeightPx}px`)` and call `window.scrollTo(0, 0)` if `window.scrollY !== 0 || window.scrollX !== 0` (stops iOS WebKit layout-viewport drift).
  - When leaving mobile or unmounting, remove the inline `--app-height` property.

- [ ] **Step 4: Update `web/index.html` and add mobile foundation CSS in `web/src/styles.css`**

- Update `web/index.html` viewport meta tag and add the 3 PWA standalone meta tags from Spec §5.1.
- In `web/src/styles.css`:
  - Add `:root { --app-height: 100dvh; }`, global `touch-action: manipulation` and `-webkit-tap-highlight-color: transparent` on interactive elements, `user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;` on UI chrome, and `dialog:modal` + `dialog::backdrop` scroll containment rules.
  - Add `.katex-display`, `.notes-reading-prose pre`, `.chat-markdown-body pre` `max-width: 100%; overflow-x: auto;` guardrails.
  - Inside `@media (max-width: 767px)`: lock `html, body, #root` to `height: var(--app-height); max-height: var(--app-height); width: 100%; overflow: hidden; overscroll-behavior: none;`; configure `.app-shell` as `height: var(--app-height); overflow: hidden;`, `.app-view-pane` as `flex: 1; min-height: 0; overflow-y: auto; overflow-x: clip; overscroll-behavior-y: contain; -webkit-overflow-scrolling: touch;`, `.app-view-pane.is-fixed-pane` as `overflow: hidden; display: flex; flex-direction: column;`, `.app-shell[data-keyboard-open='true'] .mobile-tabbar { display: none; }`, and `font-size: 16px` across all mobile form controls + `.cm-content`.

- [ ] **Step 5: Run tests and typecheck to verify Task 1 passes**

Run: `cd web && npm run typecheck && npm test`
Expected: PASS (all existing markdown tests + new Task 1 tests pass, 0 TS errors).

- [ ] **Step 6: Commit Task 1**

```bash
git add web/index.html web/src/lib/mobileViewport.ts web/src/hooks/useVisualViewport.ts web/src/styles.css web/tests/mobile-ui.test.mjs
git commit -m "feat(mobile): add locked app-frame, visualViewport hook, and anti-zoom foundation"
```

---

### Task 2: Shared Mobile Action Sheet & Native `<dialog>` Modal Standardization

**Files:**
- Create: `web/src/lib/dialogDismiss.ts`
- Create: `web/src/components/MobileActionSheet.tsx`
- Modify: `web/src/components/Icons.tsx:225-250`
- Modify: `web/src/components/QuizGeneratorModal.tsx:1-169`
- Modify: `web/src/components/QuizPlayerModal.tsx:1-426`
- Modify: `web/src/styles.css:1050-1150, 5970-6260`
- Test: `web/tests/mobile-ui.test.mjs`

**Interfaces:**
- Produces:
  - `isPointOutsideRect(clientX: number, clientY: number, rect: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>): boolean` in `web/src/lib/dialogDismiss.ts`
  - `attachClosedByFallback(dialog: HTMLDialogElement, onClose: () => void): () => void` in `web/src/lib/dialogDismiss.ts`
  - `MoreHorizontalIcon(props: IconProps)` and `MenuIcon(props: IconProps)` in `web/src/components/Icons.tsx`
  - `export interface ActionSheetItem { id: string; label: string; description?: string; tone?: 'default' | 'primary' | 'danger'; disabled?: boolean; badge?: string; confirmLabel?: string; keepOpen?: boolean; onSelect: () => void; }` in `web/src/components/MobileActionSheet.tsx`
  - `MobileActionSheet({ isOpen, title, subtitle, actions, onClose, children }: MobileActionSheetProps)` in `web/src/components/MobileActionSheet.tsx`

- [ ] **Step 1: Add failing tests to `web/tests/mobile-ui.test.mjs`**

Add tests verifying:
1. `isPointOutsideRect`: returns `false` for points inside or on edges of rect (including dialog padding), and `true` for points outside `left`, `right`, `top`, or `bottom`.
2. `MobileActionSheet` SSR markup renders a native `<dialog>` with `closedby="any"` (and does NOT emit manual `role="dialog"` or `aria-modal`), includes title, action items, and a Cancel button.
3. `QuizGeneratorModal` and `QuizPlayerModal` SSR markup render native `<dialog>` elements (not `<div class="modal-backdrop" role="dialog">`) with `closedby="any"`.
4. `web/src/styles.css` contains zero references to undefined variables `--surface-elevated`, `--surface-card`, `--surface-soft`, `--text-primary`, or `--border-subtle`, and contains zero hardcoded `#18181b` modal fallbacks.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && npm test`
Expected: FAIL (`dialogDismiss.ts` and `MobileActionSheet.tsx` missing; Quiz modals still render `modal-backdrop`; CSS still contains undefined vars).

- [ ] **Step 3: Implement `web/src/lib/dialogDismiss.ts`, new icons in `web/src/components/Icons.tsx`, and `web/src/components/MobileActionSheet.tsx`**

- `web/src/lib/dialogDismiss.ts`:
  - `isPointOutsideRect` compares `clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom`.
  - `attachClosedByFallback(dialog, onClose)`: no-ops when `'closedBy' in HTMLDialogElement.prototype`; otherwise tracks `pointerdown` outside rect and only calls `onClose()` on `pointerup` outside rect (preventing drag-selection dismissal).
- `web/src/components/Icons.tsx`: add `MoreHorizontalIcon` (three horizontal dots) and `MenuIcon` (three horizontal bars).
- `web/src/components/MobileActionSheet.tsx`:
  - Opens/closes `<dialog ref={dialogRef} className="mobile-action-sheet" {...({ closedby: 'any' } as Record<string, string>)}>` via `showModal()` / `close()`.
  - Supports 2-step inline confirmation for any item with `confirmLabel` (first tap switches that row into `[Confirm <label> | Cancel]`, second tap executes `onSelect()` and closes unless `keepOpen` is true); resets pending confirmation state on close.
  - Renders optional `children` slot above the action list.

- [ ] **Step 4: Migrate `QuizGeneratorModal.tsx` and `QuizPlayerModal.tsx` to native `<dialog>` and fix modal/sheet styles in `web/src/styles.css`**

- Convert both quiz modals to use `<dialog ref={dialogRef} className="atrium-dialog quiz-gen-modal" ...>` / `quiz-player-modal` with `showModal()`, `closedby="any"`, `attachClosedByFallback`, and `onCancel`.
- In `web/src/styles.css`:
  - Replace all undefined `--surface-elevated`, `--surface-card`, `--surface-soft`, `--text-primary`, `--border-subtle` and `#18181b` in `.modal-card` / `.quiz-*` with `tokens.css` variables (`--surface`, `--surface-subtle`, `--text`, `--border`, `--ok`, `--danger`), and scope flex display on `<dialog>` strictly to `[open]` (e.g., `.quiz-player-modal[open]`, `.mobile-action-sheet[open]`).
  - Add `.mobile-action-sheet` styles (desktop centered compact dialog; `< 768px` bottom-docked sheet with grab bar, `16px 16px 0 0` radius, `48px` rows, safe-area bottom padding).
  - Add `< 768px` sheet overrides: bottom-sheet style for `.atrium-dialog`, `.quiz-gen-modal`, `.command-dialog` (top-anchored compact full-width sheet so keyboard doesn't cover search results); full-screen sheet (`width: 100%; max-width: 100%; height: var(--app-height); max-height: var(--app-height); margin: 0; border-radius: 0;`) for `.calendar-dialog` and `.quiz-player-modal`.

- [ ] **Step 5: Run tests and typecheck to verify Task 2 passes**

Run: `cd web && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 6: Commit Task 2**

```bash
git add web/src/lib/dialogDismiss.ts web/src/components/Icons.tsx web/src/components/MobileActionSheet.tsx web/src/components/QuizGeneratorModal.tsx web/src/components/QuizPlayerModal.tsx web/src/styles.css web/tests/mobile-ui.test.mjs
git commit -m "feat(mobile): add native MobileActionSheet and migrate modals to Atelier dialog sheets"
```

---

### Task 3: Consistent Mobile App Shell, TopBar, MobileTabBar & Dashboard Fixes

**Files:**
- Modify: `web/src/App.tsx:250-275, 623-675, 2046-2485`
- Modify: `web/src/components/TopBar.tsx:1-189`
- Modify: `web/src/components/MobileTabBar.tsx:1-67`
- Modify: `web/src/components/DailyNoteCard.tsx:215-285`
- Modify: `web/src/styles.css:465-610, 1710-1880`
- Test: `web/tests/mobile-ui.test.mjs`

**Interfaces:**
- Consumes: `useVisualViewport()` from Task 1.
- Produces:
  - `TopBar` accepts optional `mobileTitle?: string` and `showMobileBack?: boolean` / `onMobileBack?: () => void` (used on `Account` view).
  - `MobileTabBar` accepts `activeTab: MobileTab | null` (allowing `null` when on `Account` so no tab is wrongly highlighted while all 5 tabs remain tappable).

- [ ] **Step 1: Add failing tests to `web/tests/mobile-ui.test.mjs`**

Add SSR & CSS regression tests verifying:
1. `MobileTabBar` renders 5 tabs (`Day`, `Calendar`, `Uni`, `Notes`, `AI`) with accessible `aria-label`s (`"University"`, `"AI Assistant"`), highlights zero tabs when `activeTab={null}` and `isChatOpen={false}`, and highlights `AI` when `isChatOpen={true}`.
2. `TopBar` renders a mobile back button when `showMobileBack={true}` and uses `mobileTitle` for its mobile section header.
3. `DailyNoteCard` renders an explicit `"Open"` button when `onOpenInNotes` is provided (so touch users aren't reliant on `onDoubleClick`).
4. `web/src/styles.css` defines `.mobile-tabbar` with `grid-template-columns: repeat(5, minmax(0, 1fr))` (not `overflow-x: auto`), hides `.topbar .kbd` and `.topbar-chat-btn` on `< 768px`, and does NOT hide `.university-tile-mobile-wrap` on the mobile `stream` tab.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && npm test`
Expected: FAIL.

- [ ] **Step 3: Update `TopBar.tsx`, `MobileTabBar.tsx`, `DailyNoteCard.tsx`, and `App.tsx`**

- `TopBar.tsx`:
  - Support `mobileTitle`, `showMobileBack`, `onMobileBack`.
  - Render `<span className="topbar-mobile-title">{mobileTitle ?? breadcrumbLabel}</span>` and compact back icon button (`.topbar-mobile-back`) visible only on `< 768px` when `showMobileBack` is true.
- `MobileTabBar.tsx`:
  - Allow `activeTab: MobileTab | null`.
  - Use concise 5-tab labels: `Day`, `Calendar`, `Uni` (`aria-label="University"`), `Notes`, `AI` (`aria-label="AI Assistant"`).
- `DailyNoteCard.tsx`:
  - Add a compact `"Open"` button (`className="btn btn-ghost btn-xs daily-note-open-btn"`) in `.daily-note-header-meta` when `onOpenInNotes` is passed, reusing the same flush-dirty-then-open logic as `handleCardDoubleClick`.
- `App.tsx`:
  - Call `const { isKeyboardOpen } = useVisualViewport();` and set `data-keyboard-open={isKeyboardOpen ? 'true' : undefined}` on `.app-shell`.
  - Wrap the active view content inside `<div ref={viewPaneRef} className={\`app-view-pane ${activeView === 'notes' ? 'is-fixed-pane' : ''}\`}>` and reset `viewPaneRef.current?.scrollTo({ top: 0, behavior: 'auto' })` in `navigateTo` and `handleSelectMobileTab`.
  - Render `<MobileTabBar>` **once** at the bottom of `.app-shell` across all authenticated views (passing `activeTab={activeView === 'account' ? null : activeView === 'university' ? 'university' : activeView === 'notes' ? 'notes' : mobileTab}`).
  - Fix the unreachable `UniversityTileCard` bug on Dashboard: render `UniversityTileCard` inside `.focus-stream` on mobile (or place it in a `.dashboard-mobile-uni-tile` block with `data-mobile-section="stream"` inside `.focus-stream` that is `display: none` on `≥ 768px` while the rail copy shows on `≥ 768px`, and keep `LocalStatusCard` desktop-only on Dashboard since it is in Account).
  - Pass `mobileTitle` (`activeView === 'dashboard' && mobileTab === 'calendar' ? 'Calendar' : ...`) and `showMobileBack={activeView === 'account'}` to `TopBar`.

- [ ] **Step 4: Update `web/src/styles.css` for mobile TopBar, MobileTabBar, Dashboard touch affordances, and App-Frame panes**

- On `< 768px`:
  - Compact `.topbar-inner` (`min-height: 48px; padding: 6px var(--space-3)`), hide `.brand-name`, `.breadcrumb-sep`, `.breadcrumb-current`, `.topbar .kbd`, `.topbar-chat-btn`, `.topbar-nav-pill`, `.topbar-welcome-link`, show `.topbar-mobile-title` and `.topbar-mobile-back`.
  - Switch `.mobile-tabbar` to normal flex-item at the bottom of `.app-shell` (`position: relative; flex-shrink: 0; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); overflow: visible; padding: 4px var(--space-1) max(6px, env(safe-area-inset-bottom));`).
  - Add active pill styling on `.mobile-tab-btn.is-active .mobile-tab-icon-wrap` (`background-color: var(--accent-soft); padding: 3px 12px; border-radius: var(--radius-pill);`).
  - On `@media (hover: none), (max-width: 767px)`: show `.row-remove-btn` and `.checklist-move-btn` at `opacity: 0.72` so touch users can see and tap checklist actions without hover.
  - Tighten `.dashboard-container` padding on `< 768px` (no more `84px` bottom hack since `MobileTabBar` is in flex flow; use `padding: var(--space-4) var(--space-4) var(--space-6)`).

- [ ] **Step 5: Run tests and typecheck to verify Task 3 passes**

Run: `cd web && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 6: Commit Task 3**

```bash
git add web/src/App.tsx web/src/components/TopBar.tsx web/src/components/MobileTabBar.tsx web/src/components/DailyNoteCard.tsx web/src/styles.css web/tests/mobile-ui.test.mjs
git commit -m "feat(mobile): unify mobile app shell, TopBar, 5-tab bar, and Dashboard touch UX"
```

---

### Task 4: Mobile-First University Redesign

**Files:**
- Modify: `web/src/components/UniversityPage.tsx:358-420, 1195-2315`
- Modify: `web/src/components/UniversityCalendarCard.tsx:106-320`
- Modify: `web/src/styles.css:2580-3310`
- Test: `web/tests/mobile-ui.test.mjs`

**Interfaces:**
- Consumes: `MobileActionSheet`, `ActionSheetItem` from Task 2; `MoreHorizontalIcon`, `ChevronRightIcon` from `Icons.tsx`.
- Produces: Mobile `[ Courses | Schedule ]` sub-tabs (`data-uni-mobile-tab="courses" | "schedule"` on `.university-page-container`) and mobile `<MobileActionSheet>` triggers for course, activity, and session item actions.

- [ ] **Step 1: Add failing tests to `web/tests/mobile-ui.test.mjs`**

Add SSR & CSS regression tests verifying:
1. `UniversityPage` renders the mobile sub-tab switcher (`Courses` and `Schedule` buttons) and sets `data-uni-mobile-tab="courses"` by default.
2. When a course is selected (`initialCourseId`), `UniversityPage` renders mobile `•••` action-sheet trigger buttons (`aria-label` matching course/activity/item actions) alongside 1-tap attendance buttons and the 1-tap Note button.
3. `web/src/styles.css` contains `< 768px` rules that:
   - Hide `.university-page-container[data-uni-mobile-tab='courses'] .context-rail` and `.university-page-container[data-uni-mobile-tab='schedule'] .university-main`.
   - Hide desktop-only `.uni-desktop-only` action clusters on `< 768px` and hide `.uni-mobile-only` triggers/subtabs on `≥ 768px`.
   - Constrain `.uni-course-notes-list .btn` and `.notes-artifact-chip` with `max-width: 100%` and truncation/wrapping so long note/quiz titles cannot cause horizontal overflow.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && npm test`
Expected: FAIL.

- [ ] **Step 3: Refactor `UniversityPage.tsx` for mobile sub-tabs and `<MobileActionSheet>` overflow actions**

- Add `const [mobileSubTab, setMobileSubTab] = useState<'courses' | 'schedule'>('courses');` and sheet state `const [actionSheetState, setActionSheetState] = useState<...>(null);` supporting `'course'`, `'activity'`, and `'item'` targets.
- Render `.uni-mobile-subtabs` (`[ Courses | Schedule ]`, `className="segmented-group uni-mobile-subtabs uni-mobile-only"`) right at the top of `.university-page-container` (outside `.university-main` / `.context-rail` so switching to `Schedule` still keeps the switcher pinned at top!). When a user taps a course inside `Schedule` (`onSelectCourse`), automatically switch `mobileSubTab` back to `'courses'` and select that course.
- Course list header: mark `← Today` button `.uni-desktop-only` when `!selectedCourse`; keep `← All courses` visible when a course is selected. On course cards, mark the `Open` button `.uni-desktop-only` and render a subtle `<ChevronRightIcon className="uni-mobile-only uni-course-chevron" />`.
- Course detail header:
  - Keep `Ask AI` (compact label on mobile) + `.uni-desktop-only` full desktop actions (`Edit course`, `Delete`), plus a `.uni-mobile-only` `•••` button opening `<MobileActionSheet>` with `Edit course`, `+ Course note`, `✦ Course quiz` (or `Quiz progress`), `+ Upload file`, and `Delete course` (`tone: 'danger', confirmLabel: 'Confirm delete course'`).
  - Mark the desktop header buttons inside `.uni-course-notes-header` `.uni-desktop-only` (and hide `.uni-course-notes-panel` on mobile when empty so it takes zero vertical space until there are notes/quizzes/files).
- Activity card header:
  - Keep `+ Item` always visible, mark `Weekly series` / `Edit` / `Remove` `.uni-desktop-only`, and add `.uni-mobile-only` `•••` button opening `<MobileActionSheet>` (`Weekly series` when `supportsAttendance`, `Edit activity`, `Remove activity` with `tone: 'danger', confirmLabel: 'Confirm remove'`).
- Session item rows:
  - Keep the 4-way `.uni-attendance-segment` always visible (1-tap).
  - Desktop actions remain wrapped in `.uni-item-row-actions.uni-desktop-only`.
  - Add `.uni-item-mobile-bar.uni-mobile-only` showing: 1-tap `Note` / `+ Note` button, any active generating job pill (`Quiz progress` / `View progress`), and a `•••` button opening `<MobileActionSheet>` with `Generate Quiz`, `Study Guide`, `Follow up` (when done), `Upload file`, `Edit item`, and `Delete item` (`tone: 'danger', confirmLabel: 'Confirm delete'`).

- [ ] **Step 4: Polish mobile University styles in `web/src/styles.css` and `UniversityCalendarCard.tsx`**

- Add `.uni-mobile-only` (`display: none` on desktop, shown inside `@media (max-width: 767px)`) and `.uni-desktop-only` (`display: none` inside `@media (max-width: 767px)`).
- Make `.uni-semester-pills` a bounded single-line horizontal scroll row on `< 768px` (`flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; max-width: 100%;`), and `.uni-status-select` full-width `16px`.
- Ensure `.uni-course-notes-list .btn` and `.quiz-chip` allow `max-width: 100%; overflow: hidden; text-overflow: ellipsis;` and `.uni-seg-btn` uses compact horizontal padding (`padding: 6px 4px; font-size: 0.75rem; min-height: 40px;`) so all 4 attendance options fit cleanly on `360px` screens.
- Ensure `UniversityCalendarCard`'s expanded modal uses the full-screen mobile `.calendar-dialog` layout cleanly and `.uni-agenda-course-name` removes its cramped `145px` cap on mobile in favor of `flex: 1; min-width: 0;`.

- [ ] **Step 5: Run tests and typecheck to verify Task 4 passes**

Run: `cd web && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 6: Commit Task 4**

```bash
git add web/src/components/UniversityPage.tsx web/src/components/UniversityCalendarCard.tsx web/src/styles.css web/tests/mobile-ui.test.mjs
git commit -m "feat(mobile): redesign University with sub-tabs and bottom action sheets"
```

---

### Task 5: Mobile-First Notes & Reference/PDF Overlay Redesign

**Files:**
- Modify: `web/src/components/NotesPage.tsx:1370-1690`
- Modify: `web/src/components/NotesSidebar.tsx:155-200, 620-700`
- Modify: `web/src/components/SplitPanes.tsx:18-135`
- Modify: `web/src/styles.css:3485-3565, 3885-3965, 4675-4875`
- Test: `web/tests/mobile-ui.test.mjs`

**Interfaces:**
- Consumes: `MobileActionSheet`, `ActionSheetItem` from Task 2; `MenuIcon`, `MoreHorizontalIcon`, `ArrowLeftIcon` from `Icons.tsx`.
- Produces: Non-overflowing 2-row mobile Notes toolbar, mobile `•••` sheet with embedded reference/PDF `<select>`, full-pane mobile `SplitPanes` overlay (`← Back to note`), and flex-fitted `.notes-page-shell` with zero hardcoded `53px`/`58px` offsets.

- [ ] **Step 1: Add failing tests to `web/tests/mobile-ui.test.mjs`**

Add SSR & CSS regression tests verifying:
1. `SplitPanes` (`NoteReadPane` / `PdfViewerPane`) renders a mobile back button (`← Back`) and download button for PDFs.
2. `web/src/styles.css` no longer contains hardcoded `100dvh - 53px - 58px` or `top: 53px; bottom: 58px;` for `.notes-page-shell` / `.notes-sidebar`, positions `.notes-sidebar` with `position: absolute; inset-block: 0; left: 0;` on `< 768px`, and renders `.notes-split-pane` as a full-pane overlay (`position: absolute; inset: 0;`) on `< 768px`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && npm test`
Expected: FAIL.

- [ ] **Step 3: Update `NotesPage.tsx`, `NotesSidebar.tsx`, and `SplitPanes.tsx`**

- `NotesPage.tsx`:
  - Add `const [mobileSheetOpen, setMobileSheetOpen] = useState(false);`.
  - Restructure `.notes-toolbar-bar` cleanly:
    - Row 1 (`.notes-toolbar-inner`): `#notes-sidebar-toggle` (with `<MenuIcon />` + compact label on mobile), `.notes-mode-switcher` (short mobile labels `Live` / `Read` / `Src` via `<span className="notes-label-desktop">Live Preview</span><span className="notes-label-mobile">Live</span>`), desktop inline `.notes-format-toolbar` (desktop stays single-row!), `.notes-toolbar-right` (desktop split-view select + save status + delete/find controls marked `.notes-desktop-only` where appropriate), and a `.notes-mobile-only` `•••` button opening `<MobileActionSheet>`.
    - Row 2 (`.notes-mobile-format-row.notes-mobile-only`, rendered when `activeNote && mode !== 'reading'`): self-contained horizontal scroll strip with all formatting buttons (`H1–H3`, `B`, `I`, `Quote`, `Callout`, `Code`, `Math`, `Link`, `Image`, `HR`).
    - Inside `<MobileActionSheet>` (`title={activeNote.title || 'Note actions'}`):
      - `children`: when `splitOptions.notes.length > 1 || splitOptions.pdfs.length > 0`, render the `16px` grouped `"Open reference note or PDF"` `<select>` (selecting a value opens `splitPane` and closes the sheet).
      - `actions`: `Find & replace`, `Attach file`, `Agents: Allowed / Hidden` (toggle agent read), `Close reference pane` (when `splitPane` active), and `Delete note` (`tone: 'danger', confirmLabel: 'Confirm delete note'`).
  - Ensure `openNote` and `handleCreateNote` call `setSidebarOpen(false)` when `window.innerWidth < 768`.
- `SplitPanes.tsx`:
  - Add a compact `.notes-split-mobile-back` (`← Back`) button in `PaneChrome` header (visible on `< 768px` while desktop keeps `⇄` and `×`), and keep `Download` (plus `Open` in new tab for `blobUrl` on PDFs) accessible in `PdfViewerPane`.

- [ ] **Step 4: Update Notes CSS in `web/src/styles.css`**

- Replace `.notes-page-shell` height math on `< 768px` with `height: 100%; flex: 1; min-height: 0;`.
- Update `.notes-toolbar-inner` on `< 768px`: strictly bounded (`width: 100%; overflow: hidden; padding: 6px var(--space-3); gap: 6px;`), hide `.notes-toolbar-inner > .notes-format-toolbar` on `< 768px` (since Row 2 `.notes-mobile-format-row` hosts it cleanly without pushing Row 1 wider!), hide `.notes-desktop-only` controls, and style `.notes-mobile-format-row` (`display: flex; align-items: center; gap: 4px; padding: 4px var(--space-3); overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: none; border-top: 1px solid var(--border);`).
- Update `.notes-sidebar` & `.notes-sidebar-backdrop` on `< 768px` to `position: absolute; inset-block: 0; left: 0;` (backdrop `position: absolute; inset: 0;`) inside `.notes-vault-layout` with `overscroll-behavior: contain`.
- Update `.notes-split-pane` on `< 768px` to `position: absolute; inset: 0; z-index: 25; background-color: var(--bg);` inside `.notes-main-area` (`position: relative;`) and hide the `⇄` swap button on `< 768px`.
- Keep `.notes-statusbar-inner` a single compact horizontal row on `< 768px`.

- [ ] **Step 5: Run tests and typecheck to verify Task 5 passes**

Run: `cd web && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 6: Commit Task 5**

```bash
git add web/src/components/NotesPage.tsx web/src/components/NotesSidebar.tsx web/src/components/SplitPanes.tsx web/src/styles.css web/tests/mobile-ui.test.mjs
git commit -m "feat(mobile): fix Notes toolbar overflow, drawer alignment, and mobile reference overlay"
```

---

### Task 6: Mobile Calendar, AI Assistant & Account Polish

**Files:**
- Modify: `web/src/components/CalendarCard.tsx:168-220, 620-760, 1020-1120`
- Modify: `web/src/components/ChatSidebar.tsx:144-185, 310-445`
- Modify: `web/src/components/AccountPage.tsx:1120-1160`
- Modify: `web/src/styles.css:1525-1770, 2200-2435, 5430-5685`
- Test: `web/tests/mobile-ui.test.mjs`

**Interfaces:**
- Consumes: `--app-height` from Task 1; `attachClosedByFallback` from Task 2 (applied to `CalendarCard` and `CommandPalette` dialogs too for Safari light-dismiss consistency).
- Produces: Collapsible mobile calendar toggles, full-viewport mobile Assistant with always-accessible History drawer, and horizontal Theme segmented control + safe wrapping on Account.

- [ ] **Step 1: Add failing tests to `web/tests/mobile-ui.test.mjs`**

Add SSR & CSS regression tests verifying:
1. `ChatSidebar` renders the `History` toggle button on mobile even when `isFullscreen={false}` (and renders `.chat-history-rail` when opened).
2. `AccountPage` renders responsive short mobile labels (`System`, `Light`, `Dark`) inside the Color Theme `.segmented-group` while preserving `"Light · Warm Linen"` / `"Dark · Warm Obsidian"` for desktop, and keeps `#pref-week-start` and `#pref-time-format` as `<select>`.
3. `web/src/styles.css` contains zero `width: 100vw` declarations, binds `.chat-sidebar-drawer` mobile height to `var(--app-height)`, and keeps `.segmented-group` horizontal (`repeat(3, minmax(0, 1fr))`) on `< 768px`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && npm test`
Expected: FAIL.

- [ ] **Step 3: Update `CalendarCard.tsx`, `ChatSidebar.tsx`, and `AccountPage.tsx`**

- `CalendarCard.tsx`:
  - Add `const [mobileChipsOpen, setMobileChipsOpen] = useState(false);` and `const [mobileManagerOpen, setMobileManagerOpen] = useState(false);`.
  - Add a compact `.cal-mobile-toggle` button (`Calendars (${calendars.length})`) in the card header / above `.calendar-chip-bar` and inside the expanded dialog above `.calendar-manager-strip`; toggle `is-mobile-open` classes so desktop always shows them expanded while `< 768px` keeps them collapsed until tapped.
  - Wire `closedby="any"` + `attachClosedByFallback` on the expanded `<dialog>`.
- `ChatSidebar.tsx`:
  - Allow `mobileHistoryOpen` to toggle `.chat-history-rail` even when `!isFullscreen` (on `< 768px`, the `History` button is always visible in `.chat-sidebar-header`, and `.chat-history-rail` renders whenever `isFullscreen || mobileHistoryOpen`).
  - Hide the desktop `Fullscreen / Compact` toggle on `< 768px` (since mobile Assistant is always full-viewport).
- `AccountPage.tsx`:
  - Render `<span className="seg-label-desktop">{option.label}</span><span className="seg-label-mobile">{option.shortLabel}</span>` inside the Color Theme `.segmented-group` (`System`, `Light`, `Dark`).

- [ ] **Step 4: Update Calendar, Chat, and Account mobile styles in `web/src/styles.css`**

- **Chat:** Replace `width: 100vw` on `.chat-sidebar-drawer.is-fullscreen` with `width: 100%`; on `< 768px`, set `.chat-sidebar-drawer { position: fixed; top: 0; left: 0; width: 100%; height: var(--app-height); z-index: 60; }`, `overscroll-behavior: contain` on `.chat-sidebar-messages` and `.chat-history-list`, hide `.chat-fullscreen-toggle` on `< 768px`, and ensure `.chat-composer-tools` scrolls or wraps cleanly with `40px` touch targets.
- **Calendar:** On `< 768px`, hide `.calendar-chip-bar:not(.is-mobile-open)` and `.calendar-manager-strip:not(.is-mobile-open)` behind their toggles; style `.calendar-dialog` as a clean full-screen mobile sheet with sticky header and bounded scrollable body.
- **Account:** On `< 768px`, hide `.account-back-row` (TopBar shows `←`), override `.segmented-group` to stay `grid-template-columns: repeat(3, minmax(0, 1fr))` (do NOT collapse to `1fr`), toggle `.seg-label-desktop` / `.seg-label-mobile`, and add `overflow-wrap: anywhere; word-break: break-word;` on `.token-reveal-value`, `.account-meta-val`, `.setting-item-body`, and `.session-item`.
- **Auth (`AuthScreen`):** Ensure `.welcome-shell` uses `height: var(--app-height); overflow-y: auto; overscroll-behavior: none;` on `< 768px`.

- [ ] **Step 5: Run tests and typecheck to verify Task 6 passes**

Run: `cd web && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 6: Commit Task 6**

```bash
git add web/src/components/CalendarCard.tsx web/src/components/ChatSidebar.tsx web/src/components/AccountPage.tsx web/src/styles.css web/tests/mobile-ui.test.mjs
git commit -m "feat(mobile): polish Calendar collapsible strips, Assistant viewport, and Account controls"
```

---

### Task 7: Full Verification (Typecheck, Tests, Production Build & Browser Viewport Audit)

**Files:**
- Modify (only if verification catches an issue): affected files under `web/`

**Interfaces:**
- Consumes: All changes from Tasks 1–6.

- [ ] **Step 1: Run full frontend typecheck, test suite, and production build**

Run: `cd web && npm run typecheck && npm test && npm run build`
Expected: 0 TypeScript errors, all tests in `tests/*.test.mjs` PASS, clean Vite + PWA production bundle output.

- [ ] **Step 2: Run automated CSS & DOM sanity audit across all views**

Verify in `web/tests/mobile-ui.test.mjs` (or via headless inspection if dev server is available) that:
- Zero occurrences of `100vw`, `--surface-elevated`, `--surface-card`, `--text-primary`, `--border-subtle`, or `#18181b` remain in `web/src/styles.css`.
- Zero hardcoded `53px` / `58px` Notes shell/sidebar offsets remain.
- All `<dialog>` modals set `closedby="any"` and have `dialog:modal` + `dialog::backdrop` scroll containment.
- Desktop layout rules (`≥ 1024px` and `768px–1023px`) are intact.

- [ ] **Step 3: Review `git diff --stat` and commit any final polish**

Run: `git status -sb && git diff --stat`
Expected: Clean working tree with only intended mobile UI changes and spec/plan docs.


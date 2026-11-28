# Mobile App-Like UI Overhaul — Design Spec

**Date:** 2026-11-28  
**Status:** Draft (pending user approval)  
**Builds on:** `docs/design/style-guide.md`, `web/index.html`, `web/src/styles/tokens.css`, `web/src/styles.css`, `App.tsx`, `TopBar.tsx`, `MobileTabBar.tsx`, `UniversityPage.tsx`, `NotesPage.tsx`, `ChatSidebar.tsx`, `CalendarCard.tsx`, `AccountPage.tsx`, `QuizGeneratorModal.tsx`, `QuizPlayerModal.tsx`

---

## 1. Intent & Why

Atrium is used daily on mobile phones (especially as an installed PWA), but the current mobile experience feels like a shrunk desktop website rather than a cohesive native app:
- Tapping form inputs (`12px–14px`) triggers browser auto-zoom, and tapping controls triggers double-tap zoom.
- Rubber-band overscroll, horizontal layout overflow (nowrap buttons/toolbars, `100vw` overlays), and unlocked background scrolling behind open modals/drawers let users scroll into empty dark space ("the dark nothingness").
- Navigation chrome is inconsistent across views (duplicate Assistant triggers, `⌘K` badge still visible on phones, Account dropping the bottom tab bar, Dashboard hiding `UniversityTileCard` via conflicting CSS rules).
- Dense workspaces—especially **University** and **Notes**—stack desktop layouts vertically or overflow horizontally, burying the University schedule at the bottom of the page and cramming 10+ controls into every lecture row.
- Modals render as cramped floating boxes, and `.modal-card` (Quiz modals) references undefined CSS variables that fall back to dark `#18181b` even in Light Mode.

This redesign makes `< 768px` behave consistently like a calm, tactile native app while preserving desktop (`≥ 1024px`) and tablet (`768px–1023px`) layouts unchanged.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
1. **Zero accidental zoom:** Eliminate focus auto-zoom and double-tap zoom across every input, select, textarea, and interactive control on mobile.
2. **Zero scrolling into empty void:** Lock `< 768px` into a fixed `100dvh` app-frame with `overscroll-behavior: none`, strict horizontal overflow containment (`overflow-x: clip`, `min-width: 0`, wrapping/truncating chips), and bounded per-view scroll panes so no gesture exposes blank canvas or scrolls the page behind open modals/drawers.
3. **Consistent navigation chrome:** One compact mobile TopBar and one persistent 5-tab `MobileTabBar` across all authenticated views (including Account), with no duplicate triggers and no horizontal tab-bar scrolling.
4. **App-first streamlined views:**
   - **University:** `[ Courses | Schedule ]` mobile sub-tabs; clean course cards; 1-tap attendance + 1-tap Note on session rows with secondary actions (`Quiz`, `Study Guide`, `File`, `Edit`, `Delete`) and course/activity secondary actions tucked into a reusable native bottom action sheet.
   - **Notes:** Flex-fitted layout (no hardcoded `53px`/`58px` math), non-overflowing 2-zone mobile toolbar with `•••` overflow sheet, and safe-area-aligned slide-over sidebar drawer.
   - **Dashboard (Day & Calendar):** Restore mobile access to `UniversityTileCard`, make touch actions discoverable without hover (including an explicit "Open in Notes" button on `DailyNoteCard`), and streamline Calendar navigation.
   - **Assistant & Account:** Full-viewport mobile Assistant sheet with keyboard-friendly composer and zero `100vw` overflow; Account kept inside the consistent app shell with horizontal segmented controls and safe wrapping for long tokens/URLs.
   - **Modals & Sheets:** Convert Quiz modals to native `<dialog>` using real Atelier tokens, and adapt all `<dialog>` overlays into mobile bottom sheets or full-screen sheets with proper scroll containment.

### Non-Goals
- Changing desktop (`≥ 1024px`) or tablet (`768px–1023px`) layouts, workflows, or visual hierarchy.
- Changing any backend API endpoints, database schemas, or data contracts.
- Introducing native mobile wrapper frameworks (Capacitor/React Native) or third-party mobile UI kits (Ionic/Vaul).
- Adding physics-based swipe-between-tabs gestures (clean, instant tactile transitions per `style-guide.md` §8).

### Anti-Goals
- **Never break Light Mode or Dark Mode token fidelity** (zero hardcoded hex fallbacks like `#18181b` or undefined CSS custom properties).
- **Never hide essential daily actions behind deep menus** (quick capture, checklist completion, attendance marking, opening a lecture note, and switching views stay 1 tap).
- **Never lock desktop root scrolling or break desktop `position: sticky` rails** when applying mobile viewport containment.
- **Never mutate `html`/`body` `overflow` or `position: fixed` dynamically on modal open**—use native `<dialog>` top-layer scroll containment (`dialog:modal` + `dialog::backdrop`).

---

## 3. Constraints

- **Design System:** Strictly follow Warm Tactile Swiss (*"Atelier"*) in `docs/design/style-guide.md` (`tokens.css` semantic variables, serif display titles, system sans UI, tabular monospace numerics, `1px solid var(--border)` hairlines, tactile `140–180ms` motion, `prefers-reduced-motion` support, WCAG AA contrast in both Light and Dark modes).
- **Zero new frontend dependencies:** Build on React, TypeScript, CSS, and native HTML `<dialog>`.
- **Browser support:** Must work cleanly on iOS Safari / iOS standalone PWA, Android Chrome / Android PWA, and modern desktop browsers (with explicit Safari fallback for `<dialog closedby="any">`).
- **Touch targets:** Interactive mobile controls must be at least `40px × 40px` (`44px` preferred for primary/row actions).

---

## 4. Approaches Considered

### Approach A: Locked Mobile App-Frame + Shared Sheet Primitives *(Selected)*
- **How it works:** Keep existing page components as the single source of truth. Below `768px`, switch `.app-shell` into a fixed `100dvh` flex frame (TopBar + bounded scroll pane + MobileTabBar), introduce a lightweight native `<dialog>` `<MobileActionSheet>` primitive and shared horizontal `.segmented-control`, and add targeted mobile sub-tab/overflow states in `UniversityPage` and `NotesPage`.
- **Trade-offs:** Zero duplicated business logic across 3k-line pages, zero new dependencies, preserves desktop completely, and structurally fixes every zoom/overflow/overscroll bug.

### Approach B: Separate Mobile View Layer
- **How it works:** Add a `useIsMobile()` shell that swaps in parallel mobile-only screen components (`MobileUniversityView`, `MobileNotesView`, etc.).
- **Trade-offs:** Total layout freedom per screen, but duplicates API/state wiring across `UniversityPage` (~3k lines), `NotesPage` (~2k lines), and `CalendarCard` (~1.7k lines), doubling maintenance cost.

### Rejected: Third-Party Mobile UI Library (Ionic / Vaul)
- **Why rejected:** Conflicts with Atrium's Atelier CSS token system and native `<dialog>` guidelines, adding dependency weight without solving Atrium's specific layout/overflow issues.

---

## 5. Detailed Design

### 5.1 Viewport, Anti-Zoom & Overscroll Foundation

1. **`web/index.html`:**
   - Update viewport meta tag *(builder call: enforce app-like non-zooming viewport while keeping KaTeX math, Markdown tables, and code blocks horizontally scrollable inside their own boxes)*:
     ```html
     <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover, interactive-widget=resizes-content" />
     ```
   - Add standalone PWA meta tags:
     ```html
     <meta name="apple-mobile-web-app-capable" content="yes" />
     <meta name="apple-mobile-web-app-status-bar-style" content="default" />
     <meta name="mobile-web-app-capable" content="yes" />
     ```
2. **Global Touch & Anti-Zoom Rules (`web/src/styles.css`):**
   - Apply `touch-action: manipulation;` and `-webkit-tap-highlight-color: transparent;` on `html`, `body`, `button`, `a`, `input`, `select`, `textarea`, `[role="button"]`.
   - Apply `user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;` to UI chrome (`.topbar`, `.mobile-tabbar`, `.btn`, `.mode-chip`, `.uni-filter-pill`, `.uni-seg-btn`, `.segmented-btn`, `.calendar-day`, `.mobile-sheet-item`) while keeping text selectable inside notes, chat messages, quiz prompts, and form fields.
   - Inside `@media (max-width: 767px)`: enforce `font-size: 16px;` on all `input:not([type="checkbox"]):not([type="radio"])`, `select`, `textarea`, `.input`, `.input-control`, `.command-input`, `.uni-status-select`, `.uni-filter-select`, `.notes-title-input`, `.notes-tag-add-input`, `.notes-split-select`, and `.cm-content` (preventing iOS Safari auto-zoom on focus everywhere).
3. **Horizontal Overflow Guardrails:**
   - All `.btn` elements inside narrow mobile containers that hold user-provided titles (note chips, quiz chips, course titles, artifact chips) use `max-width: 100%; overflow: hidden; text-overflow: ellipsis;` or allow wrapping (`white-space: normal; text-align: left;`) so user data can never widen a flex/grid container past `100%`.
   - Enforce `min-width: 0;` on all grid/flex children inside cards, headers, and rows.
   - Keep KaTeX display blocks (`.katex-display`), Markdown tables (`.notes-reading-table-wrap`, `.cm-md-table-wrap`), and `<pre>` code blocks strictly bounded (`max-width: 100%; overflow-x: auto;`) so wide equations/tables remain readable without widening the viewport.

---

### 5.2 Locked Mobile App-Frame & Virtual Keyboard Handling (`< 768px`)

Inside `@media (max-width: 767px)`:
- Lock the root viewport so the document itself never scrolls or rubber-bands into empty dark canvas, driven by `--app-height` (defaulting to `100dvh` and updated dynamically via `window.visualViewport` for iOS Safari/PWA compatibility):
  ```css
  :root {
    --app-height: 100dvh;
  }

  html,
  body,
  #root {
    height: var(--app-height);
    max-height: var(--app-height);
    width: 100%;
    overflow: hidden;
    overscroll-behavior: none;
  }
  ```
- **Virtual Keyboard Layer (`useVisualViewport` hook — builder call):**
  - Because iOS Safari/PWA ignores `interactive-widget=resizes-content` while Android Chrome honors it (which otherwise pushes a normal-flow `MobileTabBar` above the keyboard and crushes Notes editor height), add a tiny `web/src/hooks/useVisualViewport.ts` hook active on `< 768px`:
    - Listens to `window.visualViewport` `resize` and `scroll` events and sets `--app-height: ${Math.round(vv.height)}px` (and resets `window.scrollTo(0, 0)` if iOS WebKit attempts to pan the layout viewport).
    - Detects when the virtual keyboard is open (`window.innerHeight - vv.height > 120` while an editable element `input` / `textarea` / `contenteditable` is focused) and sets `data-keyboard-open="true"` on `.app-shell`.
    - When `data-keyboard-open="true"`, hides `.mobile-tabbar` so typing in Notes, QuickCapture, Daily Note, or Account gets full vertical space above the soft keyboard instead of losing ~60px to the bottom nav bar.
    - `ChatSidebar` (`position: fixed; top: 0; left: 0; width: 100%; height: var(--app-height);`) naturally shrinks above the keyboard on both iOS and Android.
- Structure `.app-shell` as a bounded 3-row flex column:
  ```text
  .app-shell (height: var(--app-height); display: flex; flex-direction: column; overflow: hidden;)
    ├── header.topbar              (flex-shrink: 0; padding-top: env(safe-area-inset-top))
    ├── .app-view-pane             (flex: 1; min-height: 0; overflow-y: auto; overflow-x: clip;
    │                               overscroll-behavior-y: contain; -webkit-overflow-scrolling: touch)
    │     ↳ (For Notes: overflow: hidden; display: flex; flex-direction: column;)
    └── nav.mobile-tabbar          (flex-shrink: 0; padding-bottom: max(6px, env(safe-area-inset-bottom));
                                    hidden when [data-keyboard-open='true'])
  ```
- **Benefits:**
  - `MobileTabBar` sits in normal flex flow at the bottom of `.app-shell` (never overlapping content, never requiring magic `84px` / `88px` bottom padding hacks).
  - `NotesPage` automatically fills the exact space between `TopBar` and `MobileTabBar` via `flex: 1; min-height: 0;`—completely removing hardcoded `calc(100dvh - 53px - 58px ...)` height math.
  - Switching views resets the active `.app-view-pane`'s `scrollTop = 0` cleanly (via ref/effect in `App.tsx`) instead of relying on `window.scrollTo`.
  - `.welcome-shell` (`AuthScreen`) sits directly inside `#root` as its own bounded scroll pane (`height: var(--app-height); overflow-y: auto; overscroll-behavior: none;`).
  - `.toast-status` positions cleanly just above `MobileTabBar` (`bottom: calc(70px + env(safe-area-inset-bottom))`).

---

### 5.3 Shared Primitives

#### A. `<MobileActionSheet>` (`web/src/components/MobileActionSheet.tsx`)
A lightweight, reusable native `<dialog>` bottom sheet for mobile overflow menus and contextual actions:
- **Props:**
  - `isOpen: boolean`
  - `title: string`
  - `subtitle?: string`
  - `onClose: () => void`
  - `actions: ActionSheetItem[]` where each item has `{ id: string; label: string; description?: string; tone?: 'default' | 'primary' | 'danger'; disabled?: boolean; badge?: string; onSelect: () => void; keepOpen?: boolean; }`
  - Optional `children?: ReactNode` (e.g., for inline confirmation or custom controls inside a sheet).
- **Platform behavior:**
  - Uses `<dialog>` opened via `showModal()` (no manual `role="dialog"`, `aria-modal`, or focus trap).
  - Sets `closedby="any"` (cast cleanly in TSX) **plus** a Safari fallback (`!('closedBy' in HTMLDialogElement.prototype)`) checking `pointerdown` and `pointerup` coordinates outside `dialog.getBoundingClientRect()`.
  - Applies mandatory scroll-containment CSS (`dialog:modal { overscroll-behavior: contain; }` and `dialog::backdrop { overflow: hidden; overscroll-behavior: contain; }`).
  - Scopes flex layout strictly to `dialog[open]` so closed dialogs stay hidden.
  - On `< 768px`: docks flush to the bottom (`margin: auto 0 0 0; width: 100%; max-width: 100%; max-height: 85dvh; border-radius: 16px 16px 0 0; padding-bottom: max(var(--space-4), env(safe-area-inset-bottom));`), with a centered subtle grab-bar indicator, clear title/subtitle, `min-height: 48px` action rows separated by `1px` hairlines, and a dedicated Cancel button.

#### B. Native `<dialog>` Modal Standardization & Sheet Adaptation
- Convert `QuizGeneratorModal` and `QuizPlayerModal` from `<div className="modal-backdrop">` to native `<dialog>` opened with `showModal()` (with `closedby="any"` + fallback and backdrop scroll containment).
- Replace all undefined CSS variables in `.modal-card`, `.quiz-*` (`--surface-elevated`, `--surface-card`, `--surface-soft`, `--text-primary`, `--border-subtle`) with valid `tokens.css` variables (`--surface`, `--surface-subtle`, `--text`, `--border`, `--ok`, `--danger`), fixing broken Light Mode rendering.
- Mobile modal presentation (`< 768px`):
  - **Bottom sheets** (`margin: auto 0 0 0; width: 100%; max-width: 100%; max-height: 90dvh; border-radius: 16px 16px 0 0; padding-bottom: max(var(--space-4), env(safe-area-inset-bottom));`): University Course/Activity/Item/Series modals, `QuizGeneratorModal`, `CommandPalette` (top-anchored or full-width sheet so the keyboard doesn't cover search results).
  - **Full-screen sheets** (`margin: 0; width: 100%; max-width: 100%; height: 100dvh; max-height: 100dvh; border-radius: 0;` with safe-area top & bottom padding): Expanded `CalendarCard` dialog, Expanded `UniversityCalendarCard` dialog, and `QuizPlayerModal`.

#### C. Horizontal Segmented Control (`.segmented-group` / `.mobile-subtabs`)
- Keep 2- and 3-option segmented controls **horizontal** on mobile (`grid-template-columns: repeat(2, minmax(0, 1fr))` or `repeat(3, minmax(0, 1fr))`, `min-height: 40px`) instead of collapsing `.segmented-group` into a tall vertical stack on `< 768px`.

---

### 5.4 Navigation Chrome (`TopBar` & `MobileTabBar`)

#### `TopBar` on Mobile (`< 768px`)
- Single compact row (`min-height: 48px`, `padding: 6px var(--space-3)`, plus `env(safe-area-inset-top)`).
- **Left:** Compact Atrium mark (`22px`) + current section title (`Today`, `Calendar`, `University`, `Notes`, `Account`). On `Account`, show a compact `←` back button next to `Account`. Hide `.brand-name` + `.breadcrumb-sep` on narrow mobile so the section title reads cleanly like a native app header.
- **Right:** Only 3 compact `40×40` icon buttons:
  1. Search (opens Command Palette — **hide `.kbd` `⌘K` badge** on `< 768px`)
  2. Theme toggle
  3. Account avatar button
- **Hidden on mobile:** `.topbar-nav-pill` (`University`, `Notes`), `.topbar-chat-btn` (Assistant lives in `MobileTabBar`), and `.topbar-welcome-link` (`Sign out` lives in Account).

#### `MobileTabBar` on Mobile (`< 768px`)
- Rendered consistently across **all** authenticated views (`dashboard`, `university`, `notes`, `account`).
- Uses `display: grid; grid-template-columns: repeat(5, minmax(0, 1fr));` (no `overflow-x: auto` scrolling!).
- 5 tabs with crisp `11px` labels and full `aria-label`s:
  1. `Day` (`stream`)
  2. `Calendar` (`calendar`)
  3. `Uni` (`university`, `aria-label="University"`)
  4. `Notes` (`notes`)
  5. `AI` (`assistant`, `aria-label="AI Assistant"`)
- Active state: subtle `--accent-soft` icon pill + `--accent` icon/label. When viewing `Account`, no tab is highlighted; tapping any tab switches directly to that view.

---

### 5.5 Screen-by-Screen Mobile Layout

#### 1. Dashboard — Day Tab (`stream`)
- **Header:** Relative badge + date title + compact horizontal `Prev | Today | Next` bar (tight single row or clean 2-line layout with `40px` touch targets).
- **Quick Capture:** Full-width `16px` input, compact Task/Event chips + date hint on row 1, input + primary `Capture` button (and `TimeInput` when Event mode is active) cleanly sized on row 2.
- **ChecklistCard:** `44px` tap targets; action icons (`move to next day`, `remove`) visible at subtle `0.7` opacity on touch devices (`@media (hover: none), (max-width: 767px)`) rather than hidden until hover.
- **DailyNoteCard:** `16px` CodeMirror body; add a compact `"Open"` button in the card header (visible on mobile/touch) so touch users can open the full Markdown note without needing desktop double-click.
- **UniversityTileCard:** Fix the dead mobile CSS rule in `App.tsx` / `styles.css` so `UniversityTileCard` renders at the bottom of the Day stream on mobile (keeping `LocalStatusCard` desktop-only on Dashboard since it is already available on `AccountPage`).

#### 2. Dashboard — Calendar Tab (`calendar`)
- Shows `CalendarCard` full-width in the scroll pane: month header + navigation + `44px`-tall day cells + selected-day agenda list cleanly below.
- Touch-friendly agenda row actions (`Note`, `Edit`, `Delete`) with clean wrapping and zero horizontal overflow.
- **Calendar management (builder call):** In the inline Calendar tab card, collapse `.calendar-chip-bar` behind a compact `"Calendars"` toggle button on `< 768px` (default collapsed) so the month grid sits immediately above the fold. In the full-screen expanded Calendar modal, likewise collapse `.calendar-manager-strip` (create/toggle/import/export/delete) behind a `"Manage calendars"` toggle by default on `< 768px` while keeping all existing management actions intact without duplicating forms.

#### 3. University (`UniversityPage` & `UniversityCalendarCard`)
- **Mobile Sub-Tab Switcher (`< 768px`):**
  - Rendered right beneath the compact University header (when not inside a course, or optionally at top of University): `[ Courses | Schedule ]` using the horizontal segmented control.
  - `Courses` shows the course list or selected course detail; `Schedule` shows `UniversityCalendarCard` full-width (hidden from the bottom of the Courses scroll view on `< 768px`).
- **Course List View:**
  - Compact header: `New course` primary button (no redundant `← Today` button on mobile since `MobileTabBar` is always present!).
  - Semester filter pills live in a self-contained single-line horizontal scroll strip (`overflow-x: auto; scrollbar-width: none; max-width: 100%;`) paired with the `16px` status `<select>`.
  - Course cards tap anywhere to open; hide the redundant `Open` button on `< 768px` and show a subtle chevron indicator instead; activity chips wrap cleanly inside card bounds.
- **Course Detail View:**
  - Top bar: `← Courses` back button on the left; `Ask AI` + `•••` button on the right (`•••` opens `<MobileActionSheet>` for `Edit course`, `+ Course note`, `✦ Course quiz`, `+ Upload file`, and `Delete course` with inline confirmation).
  - Course notes/quizzes/artifacts list renders only when items exist, with chips constrained to `max-width: 100%` and ellipsis truncation so long titles never overflow.
  - **Activity Cards:**
    - Header: Activity type badge + title + location on the left; `+ Item` button + `•••` button on the right (`•••` opens `<MobileActionSheet>` for `Weekly series`, `Edit activity`, `Remove activity`).
    - Attendance progress box: wraps cleanly with readable fraction, status pill, and progress bar.
  - **Session / Item Rows:**
    - Top: Title, date/time pill, location, theme, and any linked notes/quizzes/artifacts (cleanly truncated/wrapped).
    - Controls (mobile `< 768px`):
      - Full-width 4-way attendance segmented bar (`min-height: 40px`, compact padding/labels so all 4 buttons fit cleanly on `360px` screens without overflowing).
      - Below attendance bar: a clean single row with **1-tap Note button** (`Note` / `+ Note`), **1-tap live job status button** (if Quiz or Study Guide is currently generating), and **`•••` Actions button** opening `<MobileActionSheet>` with: `Generate Quiz` (or `Quiz progress`), `Study Guide` (or `View progress` / `Follow up`), `Upload file`, `Edit item`, and `Delete item` (with confirm step inside the sheet).
    - On desktop (`≥ 768px`), all inline controls remain unchanged.

#### 4. Notes (`NotesPage`, `NotesSidebar`, `NotePropertiesBar`)
- **Flex Shell:** `.notes-page-shell` uses `flex: 1; min-height: 0; height: 100%;` inside the locked app-frame—eliminating `calc(100dvh - 53px - 58px ...)` drift.
- **Mobile Toolbar (`< 768px`):**
  - **Row 1 (Primary bar — strictly bounded, never overflows):**
    - Left: `Files` drawer toggle button.
    - Center: Compact 3-way mode switcher (`Live`, `Read`, `Src` labels on mobile via compact responsive text/padding).
    - Right: Compact save status indicator + `•••` button opening `<MobileActionSheet>` (`Find & replace`, `Attach file`, `Toggle AI agent visibility`, `Delete note`, plus an embedded `16px` grouped `"Open reference / PDF"` `<select>` inside the sheet's `children` when reference notes or PDFs exist).
  - **Row 2 (Formatting strip — visible only in `live` / `source` modes when a note is open):**
    - Dedicated full-width row with `overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: none;` and `min-height: 38px` touch buttons (`H1`, `H2`, `H3`, `B`, `I`, `Quote`, `Callout`, `Code`, `Math`, `Link`, `Image`, `HR`).
  - Hide desktop-only `.notes-split-controls` select dropdown and desktop delete/find buttons from Row 1 on `< 768px` (accessible via the `•••` sheet instead).
- **Mobile Reference / PDF Viewer (`SplitPanes.tsx` — builder call):**
  - On `< 768px`, when a split reference note or PDF is opened, render `.notes-split-pane` as a full-pane overlay inside `.notes-main-area` (`position: absolute; inset: 0; z-index: 25;`) with a `"← Back to note"` close button (plus an `"Open / Download"` action for PDFs, since iOS Safari handles multi-page PDFs best natively) instead of squishing a 50/50 vertical iframe split.
- **Mobile Vault Drawer (`NotesSidebar`):**
  - Positioned `position: absolute; inset-block: 0; left: 0;` inside `.notes-vault-layout` (so it aligns seamlessly below the Notes toolbar and above `MobileTabBar` with zero hardcoded pixel offsets!), `width: min(85vw, 310px)`, `overscroll-behavior: contain`, with a matching backdrop that closes on tap.
  - Selecting a note or creating a note automatically closes the drawer on `< 768px`.
- **Properties Bar & Status Bar:**
  - `NotePropertiesBar`: `16px+` title input, wrapping tag chips, clean full-width folder select (`16px`).
  - Status bar: single compact row (`word/char count` on left, save state on right) to preserve editor vertical space.

#### 5. AI Assistant (`ChatSidebar`)
- On `< 768px`, opens as a full-viewport sheet (`position: fixed; top: 0; left: 0; width: 100%; height: var(--app-height); z-index: 60;`), covering `MobileTabBar` so the bottom composer sits flush at the bottom (with safe-area inset) and rises cleanly with the virtual keyboard on both iOS and Android.
- Remove `width: 100vw` from `.chat-sidebar-drawer.is-fullscreen` (use `width: 100%` / `inset: 0`).
- Apply `overscroll-behavior: contain` on `.chat-sidebar-messages` and `.chat-history-list`.
- Header includes clear Close (`←` / `×`), History toggle (works in mobile sheet mode even when not in desktop fullscreen!), New Chat, and Scope chip (with `×` to clear course scope).
- Composer bar keeps `16px` textarea, clean single-row model selector / web-search / write-tools toggles (scrollable or compact pills so nothing wraps wildly), and `40px+` Attach / Send / Stop buttons.

#### 6. Account & Auth (`AccountPage`, `AuthScreen`)
- **`AccountPage`:**
  - Renders inside `.app-view-pane` with `MobileTabBar` visible below and a clean `←` back control in `TopBar` (hide the redundant `.account-back-row` inside the page body on `< 768px`).
  - **Preference controls (builder call):** Keep `.segmented-group` (Color Theme) horizontal (`repeat(3, minmax(0, 1fr))`) on `< 768px` with concise mobile labels (`System | Light | Dark`, while keeping full `"Light · Warm Linen"` / `"Dark · Warm Obsidian"` labels on desktop). Keep **Week Start** and **Time Format** as `16px` `<select>` dropdowns so desktop form controls stay untouched.
  - Enforce `overflow-wrap: anywhere` / `word-break: break-word` on token values, invite URLs, provider base URLs, and session metadata so nothing pushes viewport width.
  - Keep a visible, comfortable `Sign out` button in the Account page (since `TopBar` hides `Sign out` on mobile).
- **`AuthScreen`:**
  - Bounded `var(--app-height)` scroll container with `overscroll-behavior: none`, `16px` inputs, and generous mobile padding.

---

## 6. What's Left to the Builder

- Exact icon additions in `web/src/components/Icons.tsx` (e.g., `MoreHorizontalIcon` for `•••` action sheet triggers, `MenuIcon` / `FolderIcon` for Notes drawer toggle).
- Exact responsive breakpoint class hooks (pure CSS media queries vs a minimal `useMediaQuery('(max-width: 767px)')` helper only where conditional rendering of mobile-only sheets/sub-tabs is cleaner).
- Exact CSS transitions and subtle grab-handle styling for `<MobileActionSheet>` respecting `prefers-reduced-motion`.
- Verification: `npm run build` + `npm test` in `web/`, plus visual/DOM inspection at `375×812` (iPhone) and `390×844` in both Light and Dark modes confirming zero horizontal overflow (`scrollWidth <= clientWidth`), `>= 16px` input font-sizes, working bottom sheets, and zero Light Mode dark-fallback bugs.


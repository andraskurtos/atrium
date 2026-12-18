# Atrium Design System & Style Guide

**Theme:** Botanical Paper
**Layout Pattern:** Bento Split (Dashboard) & Calm Matte Workspace (Inner Pages)
**Target Audience:** Any human developer or AI agent building UI for Atrium

> **Rule for agents:** Treat this document as the single source of truth for all frontend styling, layout, typography, color tokens, motion, and interaction patterns in `web/`. Do not introduce hardcoded colors, glassmorphism/blur-heavy meshes, or competing themes.

---

## 1. Design Philosophy

Atrium is a private, self-hosted personal everything-app used every day alongside AI agents. **Botanical Paper** pairs the matte, paper-like clarity of modern workspaces (Sana AI, Notion) with a grounded **deep forest sage** signature—calm, tactile, clutter-free, and subtly animated.

### Core Principles
1. **Matte paper over visual noise.** Solid alabaster/stone surfaces in Light Mode and deep matte charcoal in Dark Mode. No blurry gradient meshes, neon glows, or heavy glassmorphism.
2. **Whisper-soft depth & `1px` hairlines.** Separate rails from elevated cards using subtle surface contrast (`--surface-rail` vs `--surface`), `1px solid var(--border)` hairlines, and soft ambient shadows.
3. **Bento clarity on Today.** The Dashboard uses a sticky left rail (`CalendarCard` + `Today's Timeline` + compact University/API footer) and a focused right bento (`Header + Progress Ring`, `Pill Quick Capture`, `Checklist` + `Study Next`, `Daily Note`).
4. **Pill-shaped controls & tactile micro-motion.** Primary actions, quick capture, and segmented toggles use pill radii (`9999px`) with crisp spring transitions (`--ease-spring`), always gated behind `prefers-reduced-motion`.
5. **Community-theme-ready tokens.** Every color in feature CSS flows through Tier 1 semantic variables in `tokens.css` so future community themes only override ~14 base tokens.

### Anti-Patterns (Never Do)
- **No** hardcoded `#hex`, `rgb()`, or `rgba()` colors in feature CSS or inline component styles (except user-configured calendar colors).
- **No** heavy `backdrop-filter` glassmorphism or multi-color gradient backgrounds.
- **No** crowding the Dashboard stream with extra widget walls beyond the core Bento Split cards.
- **No** external font CDNs—`Outfit`, `Inter`, and `IBM Plex Mono` are self-hosted in `web/`.
- **No** silent AI mutations: agent-drafted items remain visibly badged and reviewable.

---

## 2. 2-Tier Themeable Color System (`tokens.css`)

All colors are defined on `:root` using `color-scheme: light dark`, `@media (prefers-color-scheme: dark)` fallback, and `[data-theme='light'|'dark']` overrides.

### Tier 1 — Base Semantic Tokens (Themeable Surface)

| Semantic Token | Light Mode (*Alabaster*) | Dark Mode (*Deep Moss Charcoal*) | Purpose |
| :--- | :--- | :--- | :--- |
| `--bg` | `#f7f7f5` | `#111312` | Viewport / canvas background |
| `--surface-rail` | `#f0f1ed` | `#161917` | Sticky left rail, recessed wells, segmented tracks |
| `--surface` | `#ffffff` | `#1a1e1c` | Primary elevated Bento cards & sheets |
| `--surface-subtle` | `#f9faf8` | `#202522` | Nested checklist rows, inset cards, inputs |
| `--border` | `rgba(17, 22, 20, 0.075)` | `rgba(255, 255, 255, 0.08)` | Standard `1px` structural hairline |
| `--border-strong` | `rgba(17, 22, 20, 0.15)` | `rgba(255, 255, 255, 0.16)` | Hover/focused card & control border |
| `--text` | `#111614` | `#eef2ef` | Primary readable ink |
| `--text-muted` | `#5a635e` | `#9aa69f` | Secondary metadata, subtitles |
| `--text-faint` | `#8a948e` | `#66726b` | Kickers, placeholders, completed-task strike |
| `--accent` | `#2d5a43` | `#52a87b` | Primary CTA, active day, progress ring, send button |
| `--accent-fg` | `#ffffff` | `#0b140f` | Text/icon on `--accent` fill |
| `--live` | `#15803d` | `#4ade80` | Pulsing live event dot & active session indicator |
| `--ok` | `#15803d` | `#4ade80` | Healthy status, completed state |
| `--warn` | `#b4691e` | `#e5a95c` | Degraded status, pending approval |
| `--danger` | `#b83227` | `#e86a5e` | Destructive actions, errors |

### Tier 2 — Derived Tints (`color-mix()`)
Derived automatically in `tokens.css` so community themes never have to hand-tune translucent variants:
```css
--accent-soft: color-mix(in srgb, var(--accent) 11%, transparent);
--live-soft: color-mix(in srgb, var(--live) 15%, transparent);
--ok-soft: color-mix(in srgb, var(--ok) 12%, transparent);
--warn-soft: color-mix(in srgb, var(--warn) 12%, transparent);
--danger-soft: color-mix(in srgb, var(--danger) 12%, transparent);
```

---

## 3. Typography (Self-Hosted)

Botanical Paper pairs **Outfit** (airy, architectural neo-grotesque display) with **Inter** (crisp UI body) and **IBM Plex Mono** (tabular numbers & times). All three are bundled locally in `web/`.

```css
--font-display: 'Outfit', -apple-system, BlinkMacSystemFont, sans-serif;
--font-body: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
--font-mono: 'IBM Plex Mono', ui-monospace, 'SFMono-Regular', Menlo, monospace;
```

### Type Scale & Usage

| Role | Size | Weight | Font | Tracking | Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Page Title / Date | `1.45rem–1.75rem` | `650` | `--font-display` | `-0.025em` | Primary page header (*"Thursday, Dec 17"*) |
| Section Heading | `0.95rem–1.05rem` | `600` | `--font-display` | `-0.015em` | Modal/panel headers |
| Body / Row Title | `0.875rem–0.9rem` | `450` | `--font-body` | `0` | Tasks, notes, descriptions |
| Secondary / Meta | `0.75rem–0.8125rem` | `400` | `--font-body` | `0` | Context labels, subtitles |
| Kicker / Eyebrow | `0.6875rem` (`11px`) | `650` | `--font-body` | `0.08em` | Uppercase card labels (`CHECKLIST`, `STUDY NEXT`) |
| Time / Numeric | `0.74rem–0.8rem` | `500` | `--font-mono` | `0` | Event times, task counts, shortcuts (`tabular-nums`) |

---

## 4. Spacing, Radii, Shadows & Motion

### Spacing & Radii
- **4px base scale:** `4px`, `8px`, `12px`, `16px`, `20px`, `24px`, `28px`.
- **Left rail:** `20px` radius (`--radius-rail`), `320px` sticky width on desktop.
- **Bento cards:** `18px` radius (`--radius-lg`), `20px 22px` padding.
- **Nested rows & inputs:** `12px–14px` radius (`--radius-md`).
- **Buttons, pills, capture bar, checkboxes:** `9999px` (`--radius-pill`) for pills/buttons/capture, `6px` (`--radius-sm`) for checkboxes.

### Elevation Shadows
- **Light card:** `0 1px 2px rgba(15, 20, 18, 0.04), 0 8px 24px -6px rgba(15, 20, 18, 0.05)`
- **Light card hover:** `0 4px 12px rgba(15, 20, 18, 0.06), 0 14px 32px -8px rgba(15, 20, 18, 0.08)`
- **Dark card:** `0 2px 6px rgba(0, 0, 0, 0.28), 0 12px 28px -8px rgba(0, 0, 0, 0.45)`

### Motion Tokens & Reduced-Motion Guard
```css
--ease-spring: cubic-bezier(0.22, 1, 0.36, 1);
--dur-fast: 160ms;
--dur-enter: 380ms;
```
- Interactive cards lift `translateY(-2px)` on hover; buttons compress `scale(0.97)` on `:active`.
- Entrance staggers and the pulsing `--live` dot are wrapped in `@media (prefers-reduced-motion: no-preference)`.

---

## 5. Layout Patterns, Mobile & AI Chat

- **Dashboard (`Today`, Desktop):** 2-column Bento Split (`320px` sticky `--surface-rail` left rail for `CalendarCard`, `Today's Timeline`, and compact University/API footer; `minmax(0, 1fr)` right bento for Header + Progress Ring, Pill Quick Capture, `Checklist` + `Study Next`, and `Daily Note`).
- **Mobile (`<= 768px`, 7-Page Depth Pager):** Replaces `MobileTabBar` with a full-height depth-scaled horizontal swipe pager across 7 views (`Calendar`, `Today`, `Study Next`, `Notes`, `University`, `Learning`, `AI`), landing on `Today`. Uses a minimal safe-area top bar (`padding-top: max(10px, env(safe-area-inset-top))`) with 7 page dots + active label and a compact **user avatar button on the top right** to open `AccountPage` as a full-screen overlay (`← Back`). Outer swipes ignore touches originating inside `[data-no-swipe]` (`InkCanvas`, `KnowledgeMapView`, CodeMirror horizontal scroll). `Notes` opens today's Daily Note on first visit, preserves the last opened note when swiping away, and provides a `Go to Daily` pill.
- **Desktop AI Chat (3 Toggleable Modes, persisted in `localStorage`, defaulting to Sidecar):**
  - **Split Sidecar (`⌘J` / `Ctrl+J`):** Docked `430px` right-hand Botanical Paper card alongside the active page (persists alongside the Learning textbook when Sidecar mode is active).
  - **Floating Spotlight (`⌘⇧J` / `Ctrl+Shift+J`):** Centered `740px` modal sheet over dimmed content, leaving the underlying page (including Learning's full-width textbook) unobstructed when closed.
  - **Full-Focus Studio (expand button or `⌘⌥J` / `Ctrl+Alt+J`):** Dedicated 2-column workspace (`260px` `--surface-rail` thread history + `720px` centered conversation canvas).
  - **Mobile is Sidecar-only:** Spotlight and Studio controls are hidden, float/studio shortcuts are coerced/ignored, and the persisted desktop mode is preserved untouched for desktop. The full-screen mobile chat drawer is flex-sized inside the `AI` pager slide with safe-area bottom padding on the composer/tool row.
- **Inner Pages (`University`, `Learning`, `Notes`, `Account`):** Retain domain-specific functional layouts (trees, split editors, gradebooks) while consuming Botanical Paper tokens, `18px` cards, pill controls, and `Outfit + Inter` typography.
- **CSS Manifest (`web/src/styles.css`):** Oversized stylesheets are split by sub-surface as each phase is reworked, with `mobile-guard.css` always remaining **last**.
- **Modals & PWA:** Native `<dialog>` + `showModal()` + `closedby="any"` (`shared/lib/dialogDismiss.ts`), `100%` / `var(--app-height)` (never `100vw`), and `16px` mobile input font-size guard.

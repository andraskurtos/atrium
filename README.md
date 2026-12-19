# Atrium

**A private, self-hosted home for your days, notes, studies, and knowledge — designed for both humans and AI agents.**

[Mission](#the-mission) · [Philosophy](#philosophy) · [What's Inside](#whats-inside) · [How It Works](#how-it-works) · [Get Started](#get-started) · [Technical Docs & AI Agents](#technical-documentation--for-ai-agents)

> **Working in this repo as an AI agent or contributor?** Skip this overview and jump straight to **[AGENTS.md](AGENTS.md)**, **[docs/architecture/modules.md](docs/architecture/modules.md)**, and **[docs/architecture/codebase-map.md](docs/architecture/codebase-map.md)** for technical structure, invariants, and commands.

---

## The Mission

Most people's digital lives are fragmented across half a dozen cloud tools: a calendar in one app, notes in another, PDFs in a folder, flashcards somewhere else, recipes in browser bookmarks, and an AI chat tab that has no idea what you're working on.

**Atrium brings all of it under one quiet, self-hosted roof.** It is a personal operating space where your schedule, Markdown and handwritten notes, university coursework, self-directed study, recipes, and an evolving Personal Knowledge Graph all live together — connected, searchable, owned by you, and safely accessible to both a built-in AI tutor and your own external AI agents.

---

## Philosophy

1. **Own your data, host it anywhere.**
   Atrium runs as a self-contained single-origin Docker stack on a VPS, homelab, Raspberry Pi, or laptop. Your notes, PDFs, grades, sketches, and encrypted provider keys stay on hardware you control — with verified backups and no vendor lock-in.

2. **Human-first *and* agent-native — with real boundaries.**
   AI isn't bolted on as a gimmicky sidebar, and agents aren't handed blind root access either. Every domain in Atrium is modeled for both human ergonomics (installable mobile-first PWA) and structured agent collaboration via a built-in **Model Context Protocol (`/mcp`)** server — guarded by fine-grained `atr_` token scopes and per-note/folder privacy controls so private thoughts stay strictly off-limits.

3. **Quiet, tactile craft (*"Atelier"*).**
   Atrium is designed to feel like a calm, precision instrument — warm linen and warm obsidian palettes, `1px` hairlines, editorial typography, and a focused daily stream rather than loud SaaS dashboards or notification clutter. *(See the [Atelier Style Guide](docs/design/style-guide.md).)*

4. **Active learning over passive hoarding.**
   Saving PDFs and notes is easy; actually mastering them is hard. Atrium indexes your real lecture slides and notes so you can turn them into guided split-view textbooks, diagnostic and verification quizzes, swipeable flashcards, interactive HTML explainers, Matplotlib plots, stylus scratchpads, and a Personal Knowledge Graph that teaches new concepts using analogies to things you already understand.

---

## What's Inside

### Daily Focus & Multi-Calendar
- **Day Tracker & Focus Stream:** A calm daily workspace with per-day checklists, inline editing, and an auto-saving daily note that lives seamlessly inside your Notes vault.
- **Multi-Calendar & Recurrence:** Color-coded personal and university calendars, RFC 5545 recurring event series (`RRULE`) with single-occurrence overrides and deletions, and idempotent `.ics` import/export.

### Notes Vault, Citations & Stylus Ink
- **Markdown Vault:** Nested folders, YAML frontmatter tags, optimistic concurrency, and CodeMirror 6 **Live Preview**, **Reading**, and **Source** modes with KaTeX math, syntax-highlighted code, Obsidian callouts, and side-by-side split panes (note + note or note + PDF).
- **Wikilinks & Verifiable Citations:** Obsidian-style `[[Note name]]` linking with autocomplete, plus compact numbered superscript citations (`atrium://pdf`, `atrium://note`, `atrium://web`) with hover previews, a Sources footer, and one-click split-pane jump to the exact PDF page.
- **Stylus Ink & Handwritten Notes:** Pressure-sensitive `InkCanvas` tuned for iPadOS + Apple Pencil (palm/Scribble rejection, fullscreen mode) supporting re-editable sketches embedded inside Markdown notes, full-page handwritten notes, and Vision OCR transcription to Markdown.

### University & Study Studio
- **Course Management:** Semesters, courses, typed activities (lectures, labs, practices, homeworks, midterms, exams), attendance requirement tracking, and a dedicated University calendar.
- **Grading & Signature Solver:** Per-item grades, custom course final-grade equations, configurable grade scales, a target-grade solver (what average you need on remaining work), and signature eligibility tracking.
- **Study Artifacts:** AI-generated multiple-choice quizzes (with per-question tracking and one-click flashcards from missed questions), swipeable flashcard decks, sanitized static SVG diagrams, and interactive sandboxed Atelier HTML explainers with revision history.

### Guided Learn Workspace & Personal Knowledge Graph
- **Structured Learning & Mastery:** Build self-paced curriculums (modules, topics, prerequisites) alongside University courses, tracked by a spaced-review mastery engine, prioritized Review Queue, and University Pre-Exam Readiness banners.
- **Split-View Learn Workspace:** A 6-stage guided tutor (`intake` → `diagnostic` → `planning` → `teaching` → `verifying` → `completed`) that generates an interactive textbook scoped strictly to your selected lectures/topics, paired with highlight-to-ask side Q&A, a stylus scratchpad with Vision Tutor feedback, and isolated Python Matplotlib plots.
- **Personal Knowledge Graph:** Automatically extracts concepts and relationships in the background from your Learn sessions, quizzes, and opted-in notes into an interactive `d3-force` Knowledge Map — complete with manual curation, tombstones, and cross-domain analogy lookup in Learn, Chat, and MCP.

### Recipes & Household
- **Recipes & Canonical Ingredients:** Structured recipe notes backed by household-shared canonical ingredients, automatic DB-to-Markdown ingredient syncing, and read-only recipe sharing across your household.
- **Private Household Accounts:** Single Owner + invite-based household Member accounts with isolated personal data and optional Owner-shared AI, web-search, and voice configurations.

### Self-Host & Native Clients
- **Installable PWA + Tauri Wrapper (Desktop & Mobile):** The PWA installs on mobile/desktop with offline reading and caching; a Tauri v2 wrapper (`src-tauri/`) packages the same SPA for Linux (AppImage/deb), macOS (locally built ad-hoc signed app), iOS (free Apple ID personal-team provisioning with a one-line weekly re-sign script that preserves app data), and Android (sideloaded debug/self-signed release APK, no Play account). It signs in through native bearer endpoints with the refresh token held in the OS keychain (Apple Keychain / Linux Secret Service / Android Keystore-backed store) and shares the same offline mirror. See [docs/deployment.md](docs/deployment.md#tauri-wrapper-linux-macos-ios--android).

### Bring Your Own AI, Voice & External Agents
- **Multi-Provider AI & Web Tools:** Connect any OpenAI-compatible provider (local or cloud) with dedicated default, vision, and fast model slots, plus optional DuckDuckGo, Tavily, Brave, or SearXNG web search and SSRF-hardened URL fetching.
- **Voice TTS & STT:** Configurable text-to-speech and speech-to-text across Browser Web Speech, ElevenLabs, and OpenAI-compatible endpoints.
- **Scoped MCP Server (`/mcp`):** Connect Claude, Cursor, or your own agents directly to Atrium through 32 scoped read/write tools protected by revocable `atr_` Personal Access Tokens.

---

## How It Works

```mermaid
flowchart LR
    Human["You\n(Desktop, Mobile & iPad PWA)"]
    Agents["External AI Agents\n(Claude, Cursor, etc. via /mcp)"]

    subgraph Stack["Your Self-Hosted Atrium Stack (Docker)"]
        App["Atrium Server\nReact PWA + .NET 10 API + MCP"]
        DB["PostgreSQL 17\n(Notes, Calendar, Courses, Graph)"]
        Files["Uploads Volume\n(PDFs, Images, Sketches, Plots)"]
        Plot["Isolated Plot Runner\n(Python Matplotlib, no internet egress)"]
    end

    BYO["Your Chosen Providers\n(OpenAI-compatible LLMs, Voice, Web Search)"]

    Human -- "HTTPS (Single Origin)" --> App
    Agents -- "Scoped atr_ PAT" --> App
    App --> DB
    App --> Files
    App -- "Internal network only" --> Plot
    App -. "Encrypted BYO keys" .-> BYO
```

- **Single-origin simplicity:** In production, one container serves both the built React PWA and the `.NET 10` API — zero CORS headaches, with optional automatic Let's Encrypt HTTPS via Caddy (or zero-open-port hosting via Tailscale Serve / Cloudflare Tunnel).
- **Bring your own models, encrypted at rest:** Atrium never locks you into one AI vendor. Third-party LLM, search, and voice keys are encrypted at rest with AES-GCM.
- **Sandboxed execution:** AI-generated Python plotting scripts run in a read-only, capability-dropped `plot-runner` container on an internal-only Docker network with no internet access, AST validation, strict resource caps, and SVG sanitization.
- **Safe day-2 operations:** Built-in scripts handle verified PostgreSQL + uploads backups (`scripts/backup.sh`), atomic restores (`scripts/restore.sh`), and pre-backed-up upgrades (`scripts/update.sh`).

---

## Get Started

### Self-Host in Minutes (Linux / Homelab / VPS)

Requires Docker + Docker Compose v2:

```bash
git clone git@github.com:andraskurtos/atrium.git
cd atrium
./scripts/setup-server.sh
```

The interactive setup script generates strong secrets, builds the stack, optionally configures automatic HTTPS with Caddy, and verifies `/api/health`. See **[docs/deployment.md](docs/deployment.md)** for manual setup, Tailscale/Cloudflare Tunnel guides, Nginx reverse proxy config, and day-2 operations.

### Local Development

Requires [.NET 10 SDK](https://dotnet.microsoft.com/), [Node.js 22+](https://nodejs.org/), and [Docker](https://www.docker.com/) (for local PostgreSQL):

```bash
cp .env.example .env
npm run hooks:install   # installs local pre-push branch policy hook
npm run dev             # auto-starts Postgres + .NET API watch + Vite PWA (LAN-enabled)
```

Or open the repository in VS Code / Antigravity and press **F5** (**`Atrium: Dev (Full Stack)`**).

---

## Technical Documentation & For AI Agents

All deep engineering references live outside this README so it stays approachable for humans and fast to navigate for contributors:

| Audience | Document | What's Inside |
| :--- | :--- | :--- |
| **AI Coding Agents** | **[AGENTS.md](AGENTS.md)** | Context-saving rules, domain lookup table, invariants, and mandatory doc-maintenance contract *(plus scoped guides in [`api/AGENTS.md`](api/AGENTS.md), [`web/AGENTS.md`](web/AGENTS.md), and [`plot-runner/AGENTS.md`](plot-runner/AGENTS.md))* |
| **Architecture** | **[docs/architecture/modules.md](docs/architecture/modules.md)** | Living technical reference across all 10 Atrium domains and mobile PWA invariants |
| **Fast Navigation** | **[docs/architecture/codebase-map.md](docs/architecture/codebase-map.md)** | Auto-generated index of every route, entity, migration, MCP tool, PAT scope, and web feature (`npm run gen:map`) |
| **Design System** | **[docs/design/style-guide.md](docs/design/style-guide.md)** | Warm Tactile Swiss (*"Atelier"*) tokens, typography, and layout principles |
| **Self-Hosting & Ops** | **[docs/deployment.md](docs/deployment.md)** & **[backups-and-restore.md](docs/engineering/backups-and-restore.md)** | Docker setup, HTTPS options, safe upgrades, automated snapshots, and verified restores |
| **Contributing & CI** | **[CONTRIBUTING.md](CONTRIBUTING.md)** & **[contributing-and-ci.md](docs/engineering/contributing-and-ci.md)** | Getting started as a contributor, `feature/*` / `bugfix/*` PR workflow, CI checks (`npm run check:all`), and zero-undocumented-warnings policy |
| **Security & Community** | **[SECURITY.md](SECURITY.md)** & **[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)** | Private vulnerability reporting, security boundaries, and community standards |
| **Database** | **[docs/engineering/database-migrations.md](docs/engineering/database-migrations.md)** | Full registry of EF Core migrations and migration authoring/application guides |
| **Historical Archive** | **[docs/archive/README.md](docs/archive/README.md)** | Superseded point-in-time design specs and implementation plans (archived — not current truth) |

---

## License

Copyright (C) 2026 Andras Kurtos

This project is licensed under the **GNU Affero General Public License v3.0 or later** (`AGPL-3.0-or-later`). See [LICENSE](LICENSE) for the full license text.

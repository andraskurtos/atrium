# Atrium

A private, self-hosted personal everything-app for daily planning, university coursework, structured learning, Markdown & handwritten notes, recipes, and a personal knowledge graph — designed for both human use (installable mobile-first PWA) and AI agents (via scoped MCP tools).

## Architecture

- **`web/`** — React 19 + Vite + TypeScript Progressive Web App (`vite-plugin-pwa`), organized by feature under `web/src/features/`, modular domain styles under `web/src/styles/`, and domain types under `web/src/types/`
- **`api/`** — ASP.NET Core (.NET 10) Minimal API + Entity Framework Core (`Npgsql`) + stateless HTTP MCP server (`/mcp`), organized by domain folder with colocated endpoints, services, and contracts
- **`plot-runner/`** — Isolated Python Matplotlib/NumPy/SciPy sidecar (`internal_plot` network, read-only rootfs, AST sandbox + SVG sanitizer) used by AI chat and Learn workspace `render_plot`
- **`docker-compose.yml`** — Single-origin Docker stack (`postgres` 17, `atrium`, `plot-runner`, optional `caddy` automatic HTTPS)
- **`scripts/`** — Zero-dependency Node and Bash tooling for full-stack dev, production builds, migrations, backups/restores, safe upgrades, suppression auditing, and codebase map / doc freshness checks

## Core Capabilities

- **Auth, Household & Scoped Agent PATs** — Single-Owner + invite-based Household Member accounts, JWT access + rotating `HttpOnly` refresh cookies with CSRF guard, and scoped `atr_` Personal Access Tokens for external AI agents
- **Day Tracker & Multi-Calendar** — Per-day checklist + auto-saving daily note, multiple color-coded calendars, RFC 5545 `RRULE` recurring series with single-occurrence overrides/deletions, and idempotent `.ics` import/export
- **Notes Vault, Citations, Wikilinks & Stylus Ink** — Nested folders, YAML frontmatter tags, CodeMirror 6 Live Preview + Reading + Source modes, Obsidian-style `[[wikilinks]]`, superscript hoverable PDF/note/web citations with split-pane jump, re-editable stylus `InkCanvas` sketches, full-page handwritten notes, and Vision OCR transcription
- **Recipes & Canonical Ingredients** — Structured recipe notes with household-shared canonical ingredient declarations, automatic DB-to-Markdown ingredient syncing, and read-only household recipe sharing
- **University Workspace** — Courses, activities, attendance requirement tracking, custom final grade equations & target grade solver, signature tracking, dedicated University calendar, AI-generated multiple-choice quizzes, swipeable flashcard decks, and interactive Atelier HTML explainers
- **Structured Learning & Guided Learn Workspace** — Self-paced curriculums/modules/topics with prerequisites, per-question mastery & spaced-review engine, pre-exam readiness banners, fullscreen split-view Learn textbook workspace with highlight-to-ask Q&A, scratchpad Vision Tutor, and isolated Matplotlib plots
- **Personal Knowledge Graph** — Automatic background concept extraction from Learn sessions, quizzes, and synced notes/folders, interactive `d3-force` Obsidian-style Knowledge Map with manual curation/tombstones, and cross-domain analogy lookup in Learn/Chat/MCP
- **AI Assistant, Web Tools & Voice (TTS/STT)** — Multi-provider OpenAI-compatible AI config (default, vision, and fast model slots) with optional household sharing from Owner, DuckDuckGo/Tavily/Brave/SearXNG web search + safe URL fetching, and configurable Browser / ElevenLabs / OpenAI-compatible TTS & STT
- **Scoped MCP Server (`/mcp`)** — 32 read/write Model Context Protocol tools protected by `atr_` PAT scopes and per-note/folder `allowAgentRead` privacy controls

## Documentation

| Document | Purpose |
| :--- | :--- |
| **[AGENTS.md](AGENTS.md)** | AI agent guide, context-saving rules, invariants, and mandatory doc-update workflow (plus scoped guides in `api/AGENTS.md`, `web/AGENTS.md`, `plot-runner/AGENTS.md`) |
| **[docs/architecture/modules.md](docs/architecture/modules.md)** | Living architecture & feature guide across all 10 Atrium domains |
| **[docs/architecture/codebase-map.md](docs/architecture/codebase-map.md)** | Auto-generated index of routes, endpoints, entities, migrations, MCP tools, and web features (`npm run gen:map`) |
| **[docs/design/style-guide.md](docs/design/style-guide.md)** | Warm Tactile Swiss (*"Atelier"*) + Focus Stream UI design system |
| **[docs/deployment.md](docs/deployment.md)** | One-click and manual self-hosted Docker deployment, HTTPS options, and day-2 operations |
| **[docs/engineering/contributing-and-ci.md](docs/engineering/contributing-and-ci.md)** | Branch policy (`feature/*`, `bugfix/*`), CI checks, doc freshness, and zero-undocumented-warnings policy |
| **[docs/engineering/database-migrations.md](docs/engineering/database-migrations.md)** | Full registry of EF Core migrations and how to author/apply them |
| **[docs/engineering/backups-and-restore.md](docs/engineering/backups-and-restore.md)** | Automated PostgreSQL + uploads snapshots, systemd timer, and verified restores |
| **[docs/engineering/warning-justifications.md](docs/engineering/warning-justifications.md)** | Logged project-wide compiler/linter workarounds and suppressions |
| **[docs/archive/README.md](docs/archive/README.md)** | Historical point-in-time design specs & plans (archived — not current truth) |

## Prerequisites

- [.NET 10 SDK](https://dotnet.microsoft.com/)
- [Node.js 22+](https://nodejs.org/)
- [Docker](https://www.docker.com/) (for local PostgreSQL and optional production stack)
- [Python 3.12+](https://www.python.org/) (optional locally, for running `plot-runner` tests or subprocess mode)

## Quickstart (F5 or CLI)

### One-Key Development (VS Code / Antigravity IDE)
Press **F5** (runs **`Atrium: Dev (Full Stack)`**):
1. Ensures PostgreSQL (`atrium-postgres`) is running via Docker Compose.
2. Starts the `.NET 10` API in watch mode on `http://0.0.0.0:5000`.
3. Starts the Vite PWA dev server on `http://localhost:5173` (with `--host` for LAN/iPad testing, proxying `/api` to `:5000`).
4. Pipes color-coded logs (`[db]`, `[api]`, `[web]`) to the integrated terminal.

Switch the launch dropdown to **`Atrium: Production (Build & Start)`** and press **F5** to build `web/dist` and the Release API and serve both from `http://localhost:5000`.

### CLI Commands
```bash
# Optional: customize local ports/credentials
cp .env.example .env

# Install local git pre-push hook (blocks direct pushes to main & validates branch names)
npm run hooks:install

# Full-stack development (auto-starts Postgres + API watch + Vite LAN dev server)
npm run dev

# Production build & start (auto-starts Postgres + builds PWA & Release API + serves on :5000)
npm run prod

# Regenerate docs/architecture/codebase-map.md after adding/moving routes, entities, tools, or files
npm run gen:map

# Run all PR checks locally (suppressions + docs/map freshness + web tests + .NET Release build/tests + web typecheck/build)
npm run check:all
```

## Milestone Status

- [x] **Bootstrap & Deployment** — Monorepo, single-origin Docker + Caddy HTTPS stack, local F5 runners, strict CI, backups/restore, safe updater
- [x] **Authentication & Household Security** — Owner/Member accounts, invite codes, rotating refresh sessions, encrypted AI/voice secrets, scoped `atr_` PATs
- [x] **Core Productivity** — Day Tracker, multi-calendar with `RRULE` overrides & ICS import/export, Notes Vault with live Markdown, wikilinks, citations, PDF indexing, and Recipes
- [x] **University & Study Tools** — Courses, attendance, grade equations & target solver, signature tracking, quizzes, swipeable flashcards, interactive Atelier explainers, static SVGs
- [x] **Structured Learning & Knowledge Graph** — Curriculums, mastery engine, pre-exam readiness, split-view Learn textbook workspace, isolated Matplotlib `plot-runner`, Obsidian-style Knowledge Map & analogy lookup
- [x] **Stylus Ink & Handwritten Notes (Milestone 4A)** — `InkCanvas`, embedded re-editable sketches, full-page handwritten notes, Learn scratchpad Vision Tutor, Vision OCR
- [x] **MCP Server & Mobile App UI** — 32 scoped read/write MCP tools and locked-frame mobile PWA UX with native `<dialog>` sheets
- [~] **App-Wide Voice TTS/STT (Milestone 4B)** — Backend voice config + ElevenLabs / OpenAI-compatible TTS/STT endpoints & frontend client/hook/settings complete; ongoing UI polish

## License

Copyright (C) 2026 Andras Kurtos

This project is licensed under the **GNU Affero General Public License v3.0 or later** (`AGPL-3.0-or-later`). See [LICENSE](LICENSE) for the full license text.

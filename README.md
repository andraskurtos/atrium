# Atrium

A private, self-hosted personal everything-app for storing personal data, calendar info, and custom modules — designed for both human use (installable PWA) and AI agents (via MCP tools).

## Architecture

- **`web/`** — React + Vite + TypeScript Progressive Web App (`vite-plugin-pwa`)
- **`api/`** — Lightweight ASP.NET Core (.NET 10) Minimal API + Entity Framework Core (`Npgsql`)
- **`docker-compose.yml`** — Local PostgreSQL 17 database bound strictly to `127.0.0.1`
- **`scripts/`** — Zero-dependency Node runners for Postgres auto-start, full-stack dev, production, and CI checks

## Documentation

- **UI Style Guide:** [docs/design/style-guide.md](docs/design/style-guide.md) — Warm Tactile Swiss (*"Atelier"*) + Focus Stream design system
- **Contributing, Branching & CI Policy:** [docs/engineering/contributing-and-ci.md](docs/engineering/contributing-and-ci.md) — `main` PR workflow, `feature/*` & `bugfix/*` branches, and zero undocumented warnings policy
- **Database Migrations Guide:** [docs/engineering/database-migrations.md](docs/engineering/database-migrations.md) — Applying EF Core migrations automatically, via CLI/Docker, or via idempotent SQL script
- **Backups & Restore Guide:** [docs/engineering/backups-and-restore.md](docs/engineering/backups-and-restore.md) — Automated PostgreSQL + uploads snapshots, secondary drive copies, and verified restores
- **Warning Justification Registry:** [docs/engineering/warning-justifications.md](docs/engineering/warning-justifications.md) — Logged project-wide workarounds and suppressions

## Prerequisites

- [.NET 10 SDK](https://dotnet.microsoft.com/)
- [Node.js 20+](https://nodejs.org/)
- [Docker](https://www.docker.com/) (for local PostgreSQL)

## Quickstart (F5 or CLI)

### One-Key Development (VS Code / Antigravity IDE)
Press **F5** (runs **`Atrium: Dev (Full Stack)`**):
1. Checks if PostgreSQL (`atrium-postgres`) is running and starts it via Docker Compose if needed.
2. Starts the `.NET 10` API in watch mode on `http://localhost:5000`.
3. Starts the Vite PWA dev server on `http://localhost:5173` (proxying `/api` to `:5000`).
4. Pipes all color-coded logs (`[db]`, `[api]`, `[web]`) to the integrated terminal.

To run the **Production Build** from the IDE, switch the launch dropdown to **`Atrium: Production (Build & Start)`** and press **F5**. It ensures Postgres is running, builds `web/dist` and the Release API, and serves both the API and built PWA from `http://localhost:5000`.

### CLI Commands
```bash
# Optional: customize local ports/credentials
cp .env.example .env

# Install local git pre-push hook (blocks direct pushes to main & checks feature/* / bugfix/* names)
npm run hooks:install

# Full-stack development (auto-starts Postgres + API watch + Vite)
npm run dev

# Production build & start (auto-starts Postgres + builds PWA & Release API + serves on :5000)
npm run prod

# Run all PR checks locally (suppression audit + .NET Release warnaserror + tests + web typecheck & build)
npm run check:all
```

## Roadmap

- [x] **Phase 1: Bootstrap** — Monorepo, private GitHub remote, local Postgres, minimal EF Core API skeleton, installable placeholder PWA, F5 dev & production runners, CI & style guide
- [ ] **Phase 2: Authentication & Security** — Strong local auth (passkeys / WebAuthn + session hardening), secret management, scoped API tokens for agents
- [ ] **Phase 3: Core Data & Calendar** — Flexible personal knowledge/data store, calendar/events, adaptive native-feeling UI modules
- [ ] **Phase 4: MCP Server** — Model Context Protocol tools so AI agents can safely read/write Atrium data with user-controlled permissions

## License

Copyright (C) 2026 Andras Kurtos

This project is licensed under the **GNU Affero General Public License v3.0 or later** (`AGPL-3.0-or-later`). See [LICENSE](LICENSE) for the full license text.

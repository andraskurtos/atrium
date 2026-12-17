# Contributing to Atrium

Thanks for your interest in contributing to **Atrium**! Whether you're fixing a bug, polishing the UI, improving docs, or building a new capability, this guide gets you started quickly.

By participating in this project, you agree to abide by our [Code of Conduct](CODE_OF_CONDUCT.md).

---

## Before You Start

- **Check existing issues & PRs** before starting large work so effort isn't duplicated. For major features or architectural changes, opening a short issue first to align on design is always welcome.
- **Read the right guide for your change:**
  - High-level architecture: [docs/architecture/modules.md](docs/architecture/modules.md)
  - Auto-generated routes, entities, MCP tools & file map: [docs/architecture/codebase-map.md](docs/architecture/codebase-map.md)
  - UI & visual craft (*"Atelier"*): [docs/design/style-guide.md](docs/design/style-guide.md)
  - Full CI, branching & warning-justification rules: [docs/engineering/contributing-and-ci.md](docs/engineering/contributing-and-ci.md)
  - **Using an AI coding agent?** Point it to [AGENTS.md](AGENTS.md) (and the scoped `api/AGENTS.md`, `web/AGENTS.md`, `plot-runner/AGENTS.md` guides).

---

## Local Setup

Prerequisites: [.NET 10 SDK](https://dotnet.microsoft.com/), [Node.js 22+](https://nodejs.org/), and [Docker](https://www.docker.com/) (for local PostgreSQL). Python 3.12+ is optional locally if you want to run `plot-runner` tests.

```bash
git clone https://github.com/andraskurtos/atrium.git
cd atrium
cp .env.example .env

# Install the local pre-push hook (enforces feature/* and bugfix/* branches)
npm run hooks:install

# Start Postgres + .NET API watch + Vite PWA dev server
npm run dev
```

*(In VS Code or Antigravity IDE, you can also press **F5** to launch `Atrium: Dev (Full Stack)`.)*

---

## Branching & Pull Request Workflow

1. **Create a branch from `main`** using one of the required prefixes:
   - `feature/<short-slug>` — new features, enhancements, refactors, docs, or tooling
   - `bugfix/<short-slug>` — bug fixes and regressions
   *(Lowercase letters, digits, `.`, `_`, and `-` only after the prefix. Direct pushes to `main` are blocked.)*
2. **Keep changes focused and well-tested.** Add unit or integration tests alongside behavioral changes:
   - Backend: `dotnet test api/Atrium.sln --filter <TestClass>`
   - Frontend: `node --test web/tests/<suite>.test.mjs`, `npm --prefix web run typecheck`, and `npm --prefix web run lint`
   - Plot runner: `python3 -m unittest discover -s plot-runner -p "test_*.py" -v`
3. **Zero undocumented warnings:** Both `.NET` (`-warnaserror`) and the frontend (`tsc` strict + ESLint + Stylelint) treat warnings as errors. Never use `@ts-ignore` or `@ts-nocheck`. Any unavoidable suppression requires an inline `Justification: <reason>` — see [docs/engineering/contributing-and-ci.md](docs/engineering/contributing-and-ci.md) for the exact rules.
4. **Keep docs & the codebase map in sync:**
   - If you added, moved, or changed routes, entities, migrations, MCP tools, or feature files, run `npm run gen:map`.
   - If you added an EF Core migration, append it to [docs/engineering/database-migrations.md](docs/engineering/database-migrations.md) and ensure `MigrationModelTests` passes.
   - Update [docs/architecture/modules.md](docs/architecture/modules.md) (and `AGENTS.md` if you introduced a new invariant).
5. **Run the full verification suite before opening a PR:**
   ```bash
   npm run check:all
   ```
   *(If you modified `plot-runner/`, also run `python3 -m unittest discover -s plot-runner -p "test_*.py" -v`.)*
6. **Open a Pull Request targeting `main`** and complete the checklist in [.github/PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md).

---

## Reporting Security Issues

Please **do not** report security vulnerabilities in public issues or pull requests. Follow our private disclosure process in [SECURITY.md](SECURITY.md).

---

## License

By contributing to Atrium, you agree that your contributions will be licensed under the project's **GNU Affero General Public License v3.0 or later** (`AGPL-3.0-or-later`). See [LICENSE](LICENSE).

# Atrium — Branching, Pull Requests, CI, Docs & Warning Policy

This document defines how changes reach `main`, what GitHub Actions enforces on every Pull Request, how documentation and agent maps must be kept up to date, and how unavoidable compiler/linter warnings must be justified. Any human developer or AI agent working in this repository **must** follow these rules.

---

## 1. Branching Model & `main` Protection

- **`main` is protected:** Direct pushes to `main` are forbidden. Every change must go through a Pull Request targeting `main` with all CI checks passing.
- **Allowed branch prefixes:**
  - `feature/<short-slug>` — new features, refactors, docs, or tooling (e.g. `feature/passkey-auth`, `feature/warm-swiss-shell`)
  - `bugfix/<short-slug>` — bug fixes and regressions (e.g. `bugfix/health-503-handling`)
- **Naming rule (enforced by CI & local hook):**
  ```regex
  ^(feature|bugfix)\/[a-z0-9][a-z0-9._-]*$
  ```
  Lowercase letters, digits, `.`, `_`, and `-` only after the prefix.

### Local Git Hook (Recommended)
Install the repository's local `pre-push` hook once per clone so invalid pushes are caught before they even hit GitHub:
```bash
npm run hooks:install
```
This configures `core.hooksPath` to `.githooks`, blocking direct pushes to `main` and validating `feature/*` / `bugfix/*` branch names via `scripts/check-branch-name.mjs`.

### Enabling Branch Protection on GitHub (`andraskurtos/atrium`)
Enable these settings once in **GitHub → Settings → Rules → Rulesets → New branch ruleset** targeting `main`:
1. **Restrict deletions**, **Block force pushes**, and **Require a pull request before merging**.
2. **Require status checks to pass before merging**:
   - `Branch Policy`
   - `Suppression Audit`
   - `Docs & Map Freshness`
   - `Backend (.NET 10)`
   - `Frontend Lint (ESLint + Stylelint)`
   - `Frontend (Web PWA)`
   - `Plot Runner (Python)`

---

## 2. GitHub Actions PR Checks (`.github/workflows/pr-checks.yml`)

Every Pull Request targeting `main` runs seven independent jobs:

| Job Name | What It Verifies | Fails Merge When |
| :--- | :--- | :--- |
| **Branch Policy** | Validates `github.head_ref` via `scripts/check-branch-name.mjs` | Source branch is not `feature/*` or `bugfix/*` |
| **Suppression Audit** | Runs `scripts/check-suppressions.test.mjs` and `scripts/check-suppressions.mjs` | Any undocumented warning/error suppression or banned directive exists |
| **Docs & Map Freshness** | Runs `scripts/check-docs.test.mjs` and `scripts/check-docs.mjs` | `docs/architecture/codebase-map.md` is stale, any EF migration is missing from `database-migrations.md`, or a relative Markdown doc link is broken |
| **Backend (.NET 10)** | `dotnet restore`, `dotnet build -c Release -warnaserror`, `dotnet test -c Release` | Any C# compiler/analyzer warning, build error, or test failure (including `MigrationModelTests`) |
| **Frontend Lint (ESLint + Stylelint)** | `npm ci`, `npm run lint` | Any ESLint error (type-aware TypeScript rules, React hooks) or Stylelint error (hardcoded colors outside `tokens.css`) |
| **Frontend (Web PWA)** | `npm ci`, `npm test`, `npm run typecheck`, `npm run build`, PWA artifact check, `docker compose config --quiet` | Any unit test failure, TypeScript strict error, unused local/param, Vite build failure, missing `manifest.webmanifest`/`sw.js`, or invalid Compose file |
| **Plot Runner (Python)** | `python3 -m unittest discover -s plot-runner -p "test_*.py" -v` | Any AST sandbox, runtime isolation, or SVG sanitizer regression |

Run the full local verification suite before opening or updating a PR:
```bash
npm run check:all
```

---

## 3. Mandatory Documentation & Agent-Map Maintenance Policy

To keep context-loading fast and prevent stale documentation, **every PR that changes structure, behavior, APIs, schema, or invariants must update docs in the same PR**:

| If your change adds or modifies… | You MUST also update… |
| :--- | :--- |
| Routes, endpoints, entities, services, MCP tools, web features, styles, or types | Run `npm run gen:map` to refresh `docs/architecture/codebase-map.md` |
| An EF Core migration | Append the migration row to `docs/engineering/database-migrations.md` |
| A feature's capabilities, flows, or module boundaries | Update the corresponding section in `docs/architecture/modules.md` (and `README.md` if top-level) |
| A repo-wide or area-specific invariant, gotcha, or command | Append/update `AGENTS.md`, `api/AGENTS.md`, `web/AGENTS.md`, or `plot-runner/AGENTS.md` (keep them concise!) |
| Docker services, env vars, ports, or operational scripts | Update `.env.example` and `docs/deployment.md` |
| A project-wide compiler/build suppression | Log it in `docs/engineering/warning-justifications.md` |

Verify doc & map consistency locally:
```bash
npm run check:docs
```

---

## 4. Zero Undocumented Warnings & Errors Policy

Atrium treats **all compiler and static analysis warnings as errors**:
- **Backend (.NET / C#):** `api/Directory.Build.props` sets `<TreatWarningsAsErrors>true</TreatWarningsAsErrors>` and `<AnalysisLevel>latest-recommended</AnalysisLevel>`, and CI passes `-warnaserror`.
- **Frontend (TypeScript / Vite):** `web/tsconfig.app.json` enforces `"strict": true`, `"noUnusedLocals": true`, and `"noUnusedParameters": true`. `web/eslint.config.js` adds type-aware `typescript-eslint` recommended rules (including `no-floating-promises` and `no-misused-promises`) and React hook rules; `web/stylelint.config.mjs` enforces Botanical Paper token-only colors outside `tokens.css`. Both run as errors except `react-hooks/exhaustive-deps`, which reports warnings.

### When May a Warning Be Suppressed?
Suppressing a warning is a **last resort**, permitted only when:
1. Fixing the warning is impossible without breaking correctness, security, or an external SDK/library contract (e.g., an upstream package bug or generated code), **and**
2. The suppression is scoped as narrowly as possible (single line or single member—never file-wide or project-wide unless unavoidable), **and**
3. The suppression carries an explicit, specific **`Justification: <reason>`** explaining *why* the warning cannot be fixed and *when* it can be removed.

### Approved Justification Syntax (Checked by `scripts/check-suppressions.mjs`)

#### C# Inline Pragma
Always restore the warning immediately after the affected line(s):
```csharp
#pragma warning disable CA1031 // Justification: health endpoint must convert any DB driver fault into HTTP 503
canConnect = await dbHealth.CanConnectAsync(ct);
#pragma warning restore CA1031
```

#### C# `[SuppressMessage]` Attribute
Must include a non-empty `Justification = "..."` argument:
```csharp
[SuppressMessage("Design", "CA1031", Justification = "Health probe intentionally catches all DB transport errors")]
```

#### MSBuild `<NoWarn>` (`.csproj` / `.props`)
Must have a `<!-- Justification: ... -->` XML comment on the same or immediately preceding line, **and** must be recorded in [warning-justifications.md](./warning-justifications.md):
```xml
<!-- Justification: EF Core generated migration snapshots omit XML doc comments -->
<NoWarn>CS1591</NoWarn>
```

#### TypeScript / JavaScript
Use `@ts-expect-error` (which automatically fails once the underlying issue is fixed) with an explicit `Justification:`:
```ts
// @ts-expect-error Justification: testing runtime handling of malformed API payload
parseHealthPayload({ unexpected: true });
```
Similarly for ESLint:
```ts
// eslint-disable-next-line react-hooks/exhaustive-deps -- Justification: intentionally runs only on session id change
```

### Strictly Forbidden (Always Rejected by CI)
- `@ts-ignore` and `@ts-nocheck` (use `@ts-expect-error` with `Justification:` instead)
- `<TreatWarningsAsErrors>false</TreatWarningsAsErrors>`
- Any `#pragma warning disable`, `[SuppressMessage]`, `<NoWarn>`, `@ts-expect-error`, or `eslint-disable` without a `Justification:`
- Vague justifications like `Justification: fix later` or `Justification: ignore`

### Logging Repo-Wide or Non-Trivial Justifications
Any project-level build property workaround (e.g., in `Directory.Build.props` or `vite.config.ts`) or recurring suppression must also be logged in [warning-justifications.md](./warning-justifications.md) with:
- Code / setting name
- Exact file location
- Technical reason
- Removal criteria (what upstream fix lets us delete it)

## Summary
- What does this PR change and why?

## Type of Change
- [ ] `feature/*` — New functionality, refactor, docs, or tooling
- [ ] `bugfix/*` — Fix for an existing issue

## Verification
- [ ] `npm run check:all` passes locally with zero errors and zero undocumented warnings
- [ ] Relevant unit/integration tests added or updated

## Documentation & Agent Context Checklist (Mandatory)
- [ ] Ran `npm run gen:map` and `npm run check:docs` (required if routes, entities, migrations, MCP tools, or feature files changed)
- [ ] Updated `docs/architecture/modules.md` (and `README.md` / `docs/deployment.md` if architecture, features, or env vars changed)
- [ ] Updated `docs/engineering/database-migrations.md` *(if an EF Core migration was added)*
- [ ] Appended any new invariants, gotchas, or conventions to `AGENTS.md` or the scoped area guide (`api/AGENTS.md`, `web/AGENTS.md`, `plot-runner/AGENTS.md`)

## Warning & Error Justification Checklist
- [ ] No new warnings or errors were suppressed
- [ ] *(If any suppression was unavoidable)* Every suppression includes an inline `Justification: <reason>` comment and any repo-wide or non-trivial entry is logged in `docs/engineering/warning-justifications.md`

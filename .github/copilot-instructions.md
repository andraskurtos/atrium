# GitHub Copilot Instructions

Follow [`AGENTS.md`](../AGENTS.md) as the single source of truth for Atrium repository rules, domain lookup tables, security/UI invariants, and mandatory documentation updates.

Read only the scoped guide for the area you are modifying:
- `api/` → [`api/AGENTS.md`](../api/AGENTS.md)
- `web/` → [`web/AGENTS.md`](../web/AGENTS.md)
- `plot-runner/` → [`plot-runner/AGENTS.md`](../plot-runner/AGENTS.md)

Never read `docs/archive/` by default. Always run `npm run gen:map` and `npm run check:docs` after structural, route, entity, migration, or MCP tool changes, and run `npm run check:all` before finalizing.

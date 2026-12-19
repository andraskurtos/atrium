# Atrium Backend (`api/`) — Agent Guide

Load this guide only when modifying files under `api/`. See root [`AGENTS.md`](../AGENTS.md) for repo-wide rules and the cross-stack lookup table.

---

## 1. Layout & Naming Conventions

- **Domain-colocated folders:** Each feature lives under `api/Atrium.Api/<Domain>/` containing its `*Endpoints.cs`, `*Service.cs`, and `*Contracts.cs` together (`Auth/`, `Calendar/`, `Chat/`, `Days/`, `Email/`, `Knowledge/`, `Learning/`, `Notes/`, `Notifications/`, `Recipes/`, `Storage/`, `University/`).
  - Keep `namespace Atrium.Api.Endpoints;` on `*Endpoints.cs` files so `Program.cs` and cross-endpoint helpers (`AttachmentEndpoints.SanitizeFileName`) resolve cleanly.
  - **Sync change feed:** `/api/sync/*` endpoints live in `Sync/` (`SyncEndpoints.cs`, `SyncContracts.cs`) and are `HumanJwtOnlyPolicy`, userId-scoped; `GET /api/sync/changes?since=<cursor>` returns notes/folders/calendars/calendar-events changes plus tombstones ordered by `UpdatedAt` + id tie-break.
  - **Offline concurrency & tombstones:** calendar events carry `Version` + soft-delete `DeletedAt`; note folders carry `Version`; note/folder/event PUT accept optional body `expectedVersion`, DELETEs accept optional `?expectedVersion=` query, and stale versions return `409` with the server copy (`currentNote`/`currentFolder`/`currentEvent`); calendar-event queries filter `DeletedAt == null`; create endpoints accept optional client `Id` with idempotent same-user replay and cross-user `409`. Every calendar-event removal path (including university unlink paths and clearing a series RRULE) MUST soft-delete `DeletedAt`+`UpdatedAt` so the sync feed emits tombstones; series-scope PUT/DELETE initiated from an exception row validates and bumps the master `Version` consistently.
  - **Push notifications:** `/api/push/*` endpoints are `HumanJwtOnlyPolicy` and user-scoped; the VAPID private key never leaves the server (public key only via `GET /api/push/public-key`); subscriptions live in `push_subscriptions`, produced notifications in `notifications` (dedup keyed per trigger/item/schedule tick). Triggers live in `Notifications/Triggers/` (`INotificationTrigger`); event-driven hooks (digest, proposal) go through `EventNotificationPublisher`; every push payload's `tag` is its unique dedup key so same-category notifications don't collapse; shared bounds live in `NotificationLimits`.
- **Entities by domain:** Entities live under `api/Atrium.Api/Data/Entities/<Domain>/` and keep `namespace Atrium.Api.Data.Entities;` so EF Core migrations and `AppDbContextModelSnapshot.cs` stay stable.
- **Wiring:** Register new DI services, hosted workers, HttpClients, and `app.Map*Endpoints()` in `api/Atrium.Api/Program.cs`.
- **MCP tools:** All external agent MCP tools live in `api/Atrium.Api/Mcp/AtriumMcpTools.cs` (mapped at `/mcp` with `AgentPatOnlyPolicy`). Delegate business logic to `KnowledgeReadService`, `KnowledgeWriteService`, or domain services rather than duplicating queries.
- **Learn stream event kinds:** Client event kinds are allow-listed in `LearnConstants` and `LearnEndpoints.AllowedClientEventKinds` (unknown kinds → 400). Persist the turn's event kind on both the synthetic user prompt and assistant reply; `page_generation` turns (silent next-Page generation) must preserve the session's active Page index and the active Page's status.

---

## 2. EF Core Schema & Migration Checklist

Whenever you add or alter an entity or column:
1. Update the entity under `api/Atrium.Api/Data/Entities/<Domain>/` and fluent configuration in `api/Atrium.Api/Data/AppDbContext.cs` (use `rg -n` to jump to the entity's section — do not read all 1,600 lines).
2. Add a timestamped migration in `api/Atrium.Api/Data/Migrations/` AND update `AppDbContextModelSnapshot.cs`.
3. Run `dotnet test api/Atrium.sln --filter MigrationModelTests` — this asserts zero pending model drift between `AppDbContext` and the snapshot.
4. Append the new migration row to [`docs/engineering/database-migrations.md`](../docs/engineering/database-migrations.md) and run `npm run gen:map && npm run check:docs`.

---

## 3. Auth, PAT & Security Invariants

- **Policies (`Auth/AuthConstants.cs`):**
  - `HumanJwtOnlyPolicy` — UI-only user settings, chat streaming, voice, sessions, tokens.
  - `OwnerOnlyPolicy` — household invites and member management.
  - `HumanOrAgentPolicy` — data endpoints usable by both humans and scoped PATs.
  - `AgentPatOnlyPolicy` — `/mcp` and `/api/agent/whoami`.
- **PAT enforcement:** Whenever an endpoint uses `HumanOrAgentPolicy` or is called by MCP, explicitly verify the required scope (`principal.HasScope(...)`) and honor `allowAgentRead` on notes/folders/attachments.
- **Native auth & CORS:** `/api/auth/native/{login,refresh,logout}` share the `RefreshSession` model, hash-only storage, rotation, sliding/absolute expiry, and family reuse detection with the cookie flow, but return/accept the raw refresh token in the request/response body and never set cookies; the web cookie + `X-Atrium-CSRF` flow is untouched. `Atrium:Cors:AllowedOrigins` (empty default) allowlists webview origins for `Authorization`/`Content-Type` headers with credentials disallowed.
- **Secrets:** Encrypt/decrypt provider keys exclusively via `SecretProtector`. Never return plaintext keys in response DTOs (return `Has*ApiKey` booleans).
- **SSRF & uploads:** Use `SafeHttpFetcher` for external URL fetching (no auto-redirects, private IP blocking) and `AttachmentEndpoints.SanitizeFileName` for uploaded filenames.
- **Startup security:** `AuthOptions.ValidateForEnvironment` enforces a `>= 32` char `Atrium:Auth:JwtSigningKey` in Production (`StartupSecurityTests`).

---

## 4. Testing & Build Commands

- **Fast targeted run:** `dotnet test api/Atrium.sln --filter <TestClassOrMethod>`
- **Full strict Release check (matches CI):**
  ```bash
  dotnet build api/Atrium.sln -c Release -warnaserror
  dotnet test api/Atrium.sln -c Release --no-build
  ```
- **Test harness:** Integration tests inherit `TestAppFactory` (`api/Atrium.Api.Tests/TestAppFactory.cs`), which spins up an isolated in-memory/SQLite-backed host with deterministic test configuration.
- **Mandatory doc update:** After adding/changing endpoints, entities, services, PAT scopes, or MCP tools, run `npm run gen:map`, update `docs/architecture/modules.md` (and this file for new backend invariants), and run `npm run check:docs`.

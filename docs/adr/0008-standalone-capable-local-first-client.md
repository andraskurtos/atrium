# Standalone-Capable Local-First Client with Optional Server Sync

Atrium's Tauri app must work as a complete personal application without any Atrium server — including for users who never self-host — while server-connected users keep the server as the sync hub, web backend, and automation runner. Rather than duplicating domain logic into a Rust local backend or shipping the .NET API as a sidecar, the existing shared web local-first layer (per-user repository mirror, persisted outbox, optimistic-concurrency change feed) is extended from notes/calendar to every structured personal domain, with the Tauri Rust shell staying thin (OS keychain, direct AI-provider HTTP/streaming, later vault filesystem and notifications). The same app has two modes: **Standalone Mode** (no server configured; local profile; local versions/ids; everything on device; AI via user-supplied keys stored in the OS keychain calling providers directly) and **Connected Mode** (native bearer auth to the Atrium server, which remains version authority and sync hub). Deterministic engines that currently live only in C# (FSRS scheduling, mastery, quiz scoring, grading/attendance, Learn session state, notification trigger rules) are ported to pure TypeScript modules with parity tests against shared fixtures; the server keeps its C# engines for the web PWA and automations and revalidates client-computed state pushed by clients.

## Considered Options

- **Rust/SQLite local backend owning the data**: rejected — reimplements every domain rule and sync/conflict rule in Rust, diverges from the PWA's shared offline layer, and doubles the maintenance surface.
- **Bundling the .NET API as a Tauri sidecar with a local database syncing to the remote server**: rejected — large runtime payload, a second database provider/migration story, and two servers to keep consistent.
- **Local-first webview layer shared by Tauri (extended) and PWA, server-authoritative when connected** (chosen): reuses existing repository/outbox/change-feed/conflict machinery and keeps one sync model; cost is porting deterministic engines to TypeScript and moving AI orchestration client-side for local BYOK.
- **Standalone as a separate app/edition**: rejected — one codebase and one local schema, mode chosen at first run.

## Consequences

- Tauri AI (both modes) calls providers directly with keys in the OS keychain; server-held AI config remains for the web PWA and automations.
- Calendar events, notes, folders and every newly synced entity follow the same version/tombstone/outbox/conflict discipline; append-only logs (FSRS reviews, quiz attempts, chat messages, learn stream events) sync idempotently without conflicts.
- Attachments and sketches sync as content-addressed blobs separate from the change feed (attachments already carry a SHA-256 hash).
- Server-only features (email, agent proposals, automations, knowledge extraction jobs, MCP server, household sharing, server AI config editor) are disabled and clearly marked in Standalone Mode and while offline in Connected Mode.
- Browser PWA remains server-backed; its existing notes/calendar offline scope is unchanged.
- Vaults (real Markdown files on disk) and desktop OS notifications are separate follow-up specs; the notification trigger rules engine is ported here as pure logic.

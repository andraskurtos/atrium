# Offline-First Notes and Calendar via Local Mirror, Outbox and Optimistic Concurrency

Atrium's clients must read and write Notes and Calendar events without connectivity and reconcile with the server on reconnect, without losing or silently overwriting changes. The chosen model is a local-first mirror (client-side IndexedDB store behind a repository interface) plus a persisted outbox of mutations, replayed one at a time with each entity's expected version; the server rejects stale writes with a conflict response, and the user resolves conflicts explicitly (keep mine, keep server, keep both) with no automatic merge. Deletes travel as tombstones via a per-user change feed so an offline client cannot resurrect deleted items. The server remains the authority; the sync engine is shared by the browser PWA and the Tauri wrapper.

## Considered Options

- **HTTP caching plus Workbox Background Sync**: rejected — a service worker cache can serve stale reads and replay queued requests, but it cannot detect drift, cannot merge or present conflicts, and Calendar events currently have no version to detect drift with.
- **CRDT / operational transform / automatic three-way text merge**: rejected for v1 — the extra machinery does not pay for itself on a single-user personal app, and silent auto-merges of note text or event fields are worse than an explicit choice.
- **Last-write-wins**: rejected — one device would silently erase the other's edits.
- **Markdown vault as the source of truth** (user-visible folder of `.md` files, Obsidian-style): deferred — see ADR 0007 and the glossary **Vault**; note metadata, sketches, and attachments make it a separate persistence decision, kept behind the repository interface.

## Consequences

- Calendar events gain a `Version` column and soft delete (`DeletedAt`), and every offline-eligible mutation accepts an expected version.
- A per-user sync change feed endpoint is added; offline-created entities carry client-generated ids.
- Offline v1 scope is limited to Notes (tree, folders, read, create, edit, delete) and standalone Calendar events; everything else stays online-only.

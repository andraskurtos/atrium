# Vaults as Device-Local Markdown Folders Materializing Notes

In the Tauri app, **Notes** are stored as plain Markdown files inside registered local vault folders (a user-chosen directory on desktop, the app documents directory on mobile), while the shared local-first store keeps indexing/search, sync metadata, and all other entities. The vault mirrors the note folder tree as directories: one `.md` file per note, with a reserved `atrium:` frontmatter block carrying identity and Atrium metadata (id, version, title, tags, links, flags), the note body as Markdown, and sidecar directories for attachments and sketches. Vault registration and file paths are device-local and never synced; note identity travels in frontmatter so external renames keep the same note. A Rust filesystem layer owns atomic writes, vault registration, path safety, and a `notify`-based watcher that debounces external changes and suppresses echoes of Atrium's own writes; the SPA translates external edits/creates/renames/moves/deletes into the same local note/folder mutations used everywhere else, so Connected Mode reuses optimistic-concurrency conflict resolution and Standalone Mode treats the files as the truth.

## Considered Options

- **Vault as export-only mirror**: rejected — the user wants real local files as the working store, editable outside Atrium with detected changes.
- **Obsidian-compatible vault format**: rejected — compatibility guarantees add format constraints with no requirement; plain Markdown plus our own frontmatter is enough. Existing user-authored frontmatter stays part of note content; Atrium metadata lives under a reserved key so it cannot collide.
- **Rust-owned note database with files as projections**: rejected — would duplicate note domain logic; the webview local-first layer remains the single mutation/sync path and the vault is its file-backed storage.
- **Folder tree stored as empty directories with no metadata (pure path convention)**: rejected for folder-level metadata (id, version, allow-agent-read, sort order) — kept in a hidden vault metadata file mapping relative directories to folder records, with unregistered directories imported as folders.

## Consequences

- Notes are real `.md` files with a stable frontmatter identity; filename carries a human-readable slug plus short id suffix.
- External edits, creates, renames, moves, and deletes become normal note/folder mutations (with conflict resolution when connected; direct truth when standalone); deletes move files/directories to a vault `.atrium/trash` area.
- Attachments and sketches live in visible sidecar directories and sync through the content-addressed blob model.
- The local search index is rebuilt from files on startup and updated incrementally from watcher events.
- Vaults are Tauri-only; the browser PWA has no vaults and remains server-backed.

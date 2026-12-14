# Milestone 4A Implementation Plan — Stylus Ink Engine, Learn Scratchpad (Vision Tutor), & Handwritten Notes

**Design Spec:** `docs/superpowers/specs/2026-12-13-scratchpad-handwritten-notes-and-voice-design.md` (Section 2)  
**Target Branch:** `feature/scratchpad-and-handwritten-notes` (branch cleanly off `main`; note `scripts/check-branch-name.mjs` enforces `^(feature|bugfix)\/[a-z0-9][a-z0-9._-]*$`)  
**Prerequisite:** `main` with Milestones 1–3 merged.

---

## Standalone Handoff Context & Global Constraints

An implementing agent should be able to execute this entire plan without prior conversation history. Obey these repo-wide invariants on every task:

1. **Zero Warnings (`-warnaserror`):** `api/Directory.Build.props` treats all C# compiler & analyzer warnings as errors.
2. **Suppression Audit (`node scripts/check-suppressions.mjs`):** Every `#pragma warning disable` (including in `AppDbContextModelSnapshot.cs`) and every `eslint-disable` comment MUST include an explicit `Justification: <reason>` comment. Never leave an undocumented suppression.
3. **Single-File EF Core Migrations:** Migrations in `api/Atrium.Api/Data/Migrations/` are single-file `.cs` classes (no `.Designer.cs`), annotated with `[DbContext(typeof(AppDbContext))]` and `[Migration("20261214120000_AddNoteSketchesAndHandwrittenNotes")]`. Update `AppDbContextModelSnapshot.cs` so `MigrationModelTests.NpgsqlModel_HasNoPendingModelChanges_AgainstMigrationSnapshot()` passes with 0 pending changes.
4. **EF Core Defaults & SQLite Test Compatibility:**
   - Any non-zero numeric or non-empty string default value (`HasDefaultValue(...)`) MUST also call `.ValueGeneratedNever()` so explicit assignments aren't clobbered.
   - Never `ORDER BY` a `DateTimeOffset` column in LINQ-to-SQL (SQLite test provider throws); fetch with `ToListAsync(ct)` and sort in memory.
5. **No Heavy Drawing Libraries or External CDNs:** Zero new npm runtime dependencies are needed for Milestone 4A — the ink engine is pure TypeScript + HTML5 `<canvas>` Pointer Events.
6. **UI & Mobile Standards:**
   - All modals use native `<dialog className="atrium-dialog" closedby="any">` + `attachClosedByFallback(dialog, onClose)` (`web/src/lib/dialogDismiss.ts`).
   - `MobileTabBar.tsx` stays strictly at 5 slots.
   - Any new `<input>`/`<select>`/`<textarea>` classes must be included in the trailing `@media (max-width: 767px) { ... font-size: 16px; }` anti-zoom block at the end of `web/src/styles.css`.
7. **Privacy & Ownership Invariants:**
   - Every `NoteSketch` query/mutation filters by `UserId`.
   - `GET /api/notes/sketches/{id}/preview` enforces owner auth for JWT and `notes:read` + effective `AllowAgentRead` (including ancestor folder chain) for PAT tokens.
   - Deleting a `Note` or `LearnSession` cascades/cleans up its `NoteSketch` preview attachment files on disk via `IFileStorage`.

---

## Task 1 — Backend Schema, EF Migration, & Note Contracts

### Files to Create / Modify
- **Create:** `api/Atrium.Api/Data/Entities/NoteSketch.cs`
- **Modify:** `api/Atrium.Api/Data/Entities/Note.cs`
- **Modify:** `api/Atrium.Api/Data/Entities/LearnSession.cs` (add optional navigation `NoteSketch? Scratchpad` if helpful, or keep one-way FK on `NoteSketch`)
- **Modify:** `api/Atrium.Api/Data/AppDbContext.cs`
- **Create:** `api/Atrium.Api/Data/Migrations/20261214120000_AddNoteSketchesAndHandwrittenNotes.cs`
- **Modify:** `api/Atrium.Api/Data/Migrations/AppDbContextModelSnapshot.cs`
- **Modify:** `api/Atrium.Api/Notes/NoteContracts.cs`
- **Create:** `api/Atrium.Api/Notes/NoteSketchContracts.cs`

### Exact Specifications
1. **`NoteSketch` entity:**
   - `Guid Id`, `Guid UserId`, `Guid? NoteId`, `Guid? LearnSessionId`
   - `string Title = "Sketch"` (maxLength 160)
   - `string StrokeJson = "{}"` (`text`)
   - `Guid? PreviewAttachmentId` (FK → `Attachment.Id`, `OnDelete(DeleteBehavior.SetNull)`)
   - `int PageCount = 1` (`.HasDefaultValue(1).ValueGeneratedNever()`)
   - `DateTimeOffset CreatedAt`, `DateTimeOffset UpdatedAt`
   - Navigations: `User`, `Note?`, `LearnSession?`, `Attachment? PreviewAttachment`
   - Indexes:
     - `ix_note_sketches_user_note` on `(user_id, note_id)`
     - `ix_note_sketches_user_learn_session` on `(user_id, learn_session_id)`
2. **`Note` entity additions:**
   - `string NoteKind { get; set; } = "markdown";` (`note_kind`, maxLength 24, `.HasDefaultValue("markdown").ValueGeneratedNever()`)
   - `Guid? PrimarySketchId { get; set; }` (`primary_sketch_id`, FK → `NoteSketch.Id`, `OnDelete(DeleteBehavior.SetNull)`)
3. **`NoteContracts.cs` additions:**
   - Add `string NoteKind = "markdown"` and `Guid? PrimarySketchId = null` to `NoteSummaryDto` and `NoteDetailDto` (trailing optional params to keep existing callers compiling cleanly, then update `ToSummaryDto` and `ToDetailDto` in `NoteEndpoints.cs` to pass `n.NoteKind` and `n.PrimarySketchId`).
   - Add `string? NoteKind = null` to `CreateNoteRequest` (validated as `"markdown"` or `"handwritten"`, defaulting to `"markdown"`).
4. **`NoteSketchContracts.cs`:**
   - `NoteSketchDto(Guid Id, Guid? NoteId, Guid? LearnSessionId, string Title, string StrokeJson, string? PreviewUrl, int PageCount, DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt)`
   - `CreateNoteSketchRequest(Guid? NoteId, Guid? LearnSessionId, string? Title, string StrokeJson, string? PreviewPngBase64, int PageCount = 1)`
   - `UpdateNoteSketchRequest(string? Title, string StrokeJson, string? PreviewPngBase64, int PageCount = 1)`
   - `TranscribeHandwritingRequest(Guid? SketchId, int? PageIndex, string? ImageBase64)`
   - `TranscribeHandwritingResponse(string Markdown, string ModelDisplayName)`

### Verification
- Run `dotnet test api/Atrium.sln --no-restore --filter MigrationModelTests` and verify `NpgsqlModel_HasNoPendingModelChanges_AgainstMigrationSnapshot` passes.

---

## Task 2 — `NoteSketchService`, `NoteSketchEndpoints`, Handwritten Note Creation, & Vision OCR

### Files to Create / Modify
- **Create:** `api/Atrium.Api/Notes/NoteSketchService.cs`
- **Create:** `api/Atrium.Api/Endpoints/NoteSketchEndpoints.cs`
- **Modify:** `api/Atrium.Api/Endpoints/NoteEndpoints.cs` (support `NoteKind == "handwritten"` in `POST /api/notes`, pass `NoteKind`/`PrimarySketchId` in `ToSummaryDto`/`ToDetailDto`, clean up sketch preview files on note delete)
- **Modify:** `api/Atrium.Api/Learning/LearnSessionService.cs` (clean up scratchpad sketch preview file on `DeleteSessionAsync`)
- **Modify:** `api/Atrium.Api/Program.cs` (register `AddScoped<NoteSketchService>()` and `app.MapNoteSketchEndpoints()`)

### Exact Specifications
1. **Payload & Security Limits in `NoteSketchService`:**
   - Reject `StrokeJson` > `5 * 1024 * 1024` bytes (400 Bad Request) or invalid JSON.
   - Validate `PreviewPngBase64` (if provided): strip optional `data:image/png;base64,` prefix, decode base64, verify PNG magic bytes (`89 50 4E 47 0D 0A 1A 0A`), enforce max 10 MB, store via `IFileStorage` as an `Attachment` with `Kind = "sketch_preview"`, `ContentType = "image/png"`, `AllowAgentRead = note?.AllowAgentRead ?? true`.
   - On `UpdateAsync`, if a new preview PNG is provided, save the new `Attachment`, update `sketch.PreviewAttachmentId`, then delete the old `Attachment` row and storage file cleanly (ignore missing-file errors on disk).
   - Validate ownership: if `NoteId` is supplied, verify the note belongs to `userId` and is not deleted; if `LearnSessionId` is supplied, verify the session belongs to `userId`. Never allow a sketch to belong to both a `Note` and a `LearnSession` simultaneously.
2. **Endpoints in `NoteSketchEndpoints.cs`:**
   - `POST /api/notes/sketches` (`HumanJwtOnlyPolicy`) → `201 Created` with `NoteSketchDto` (`PreviewUrl = $"/api/notes/sketches/{sketch.Id}/preview"` when `PreviewAttachmentId.HasValue`).
   - `GET /api/notes/sketches/{id:guid}` (`HumanJwtOnlyPolicy`) → `200 OK` with `NoteSketchDto`.
   - `PUT /api/notes/sketches/{id:guid}` (`HumanJwtOnlyPolicy`) → `200 OK` with `NoteSketchDto`.
   - `DELETE /api/notes/sketches/{id:guid}` (`HumanJwtOnlyPolicy`) → `204 NoContent` (deletes sketch + preview file).
   - `GET /api/notes/sketches/{id:guid}/preview` (`HumanOrAgentPolicy`) → streams `image/png` with `Cache-Control: private, no-cache` (so updated sketches refresh immediately). If PAT (`AuthConstants.PatAuthType`), require `notes:read` scope AND verify the owning note (and ancestor folder chain) has `EffectiveAllowAgentRead == true`; return `404` otherwise.
   - `GET /api/learn/sessions/{id:guid}/scratchpad` (`HumanJwtOnlyPolicy`) → returns `200 OK` with `NoteSketchDto` or `204 NoContent` if no scratchpad exists yet.
   - `PUT /api/learn/sessions/{id:guid}/scratchpad` (`HumanJwtOnlyPolicy`) → upserts the single `NoteSketch` for `(userId, LearnSessionId = id)` and returns `200 OK` with `NoteSketchDto`.
   - `POST /api/ai/transcribe-handwriting` (`HumanJwtOnlyPolicy`):
     - Resolves PNG bytes either from `request.ImageBase64` (validated PNG, max 10 MB) or from `request.SketchId` (owner-checked, reads its `PreviewAttachment` from `IFileStorage`).
     - Calls `aiConfigService.ResolveModelForChatAsync(userId, requestedModelId: null, turnHasImages: true, ct)`. If `!resolved.Success || !resolved.Model.SupportsVision`, return `400 Bad Request` with `{ error = "Configure a Vision-capable model in Account → AI Settings to transcribe handwriting." }`.
     - Sends a single non-streaming OpenAI chat completion request (`OpenAiChatService.HttpClientName`) with `image_url: { url: "data:image/png;base64,..." }` and system prompt:
       > "Transcribe the handwritten notes, equations, and diagrams in this image into clean GitHub-Flavored Markdown. Format all mathematics using LaTeX (`$...$` for inline, `$$...$$` for display equations). Describe any diagrams concisely in a blockquote (`> [Diagram: ...]`). Output only the transcribed Markdown without extra commentary."
     - Returns `200 OK` with `TranscribeHandwritingResponse(markdown, resolved.Model.DisplayName)`.
3. **Handwritten Note Creation in `NoteEndpoints.cs`:**
   - In `POST /api/notes`, validate `NoteKind`: `null` or `"markdown"` → `"markdown"`, `"handwritten"` → `"handwritten"`, anything else → `400`.
   - When `"handwritten"`, create an initial empty `NoteSketch` (`PageCount = 1`, `StrokeJson = "{\"version\":1,\"activePageIndex\":0,\"pages\":[{\"id\":\"page-1\",\"width\":1200,\"height\":1550,\"paper\":\"dots\",\"strokes\":[]}]}"`) inside the same save/transaction and set `note.PrimarySketchId = sketch.Id`.

### Verification Tests (`api/Atrium.Api.Tests/NoteSketchTests.cs`)
Add integration tests covering:
1. Create, fetch, update (replacing preview PNG), stream preview, and delete `NoteSketch` + cross-user 404 isolation.
2. PAT privacy test: `GET /api/notes/sketches/{id}/preview` returns `200` for agent-readable note with `notes:read`, `403` without `notes:read`, and `404` when the note or its parent folder has `AllowAgentRead == false`.
3. `POST /api/notes` with `NoteKind = "handwritten"` creates `PrimarySketchId` and returns both `noteKind` and `primarySketchId` in `GET /api/notes/tree` and `GET /api/notes/{id}`.
4. `PUT`/`GET /api/learn/sessions/{id}/scratchpad` upserts cleanly (second PUT updates in place, no duplicate rows) and deleting the Learn session cleans up the sketch.
5. `POST /api/ai/transcribe-handwriting` returns `400` when no Vision model is configured, and returns transcribed Markdown + model display name when a mocked Vision model responds.

---

## Task 3 — Pure Ink Engine (`inkEngine.ts`), API Client (`sketchClient.ts`), & Unit Tests

### Files to Create / Modify
- **Modify:** `web/src/types/atrium.ts` (add `NoteKind`, `NoteSketch`, `TranscribeHandwritingResponse`; add optional `noteKind?: NoteKind` and `primarySketchId?: string | null` to `NoteSummary` and `NoteDetail`)
- **Create:** `web/src/lib/inkEngine.ts`
- **Create:** `web/src/lib/sketchClient.ts`
- **Create:** `web/tests/ink-engine.test.mjs`

### Exact Specifications
1. **`web/src/lib/inkEngine.ts` (pure TypeScript, zero DOM dependency in core logic so Node tests run directly):**
   - Types: `InkPaperStyle`, `InkToolKind`, `InkPoint`, `InkStroke`, `InkPage`, `InkDocument`.
   - `createEmptyInkDocument(paper?: InkPaperStyle, preset?: 'landscape' | 'portrait'): InkDocument` (`landscape` = `1200x900` for Scratchpad/Embedded, `portrait` = `1200x1550` for Full-Page Handwritten).
   - `parseInkDocument(json: string | null | undefined, fallbackPaper?: InkPaperStyle): InkDocument` (defensive parse with schema clamping; never throws on corrupt JSON).
   - `serializeInkDocument(doc: InkDocument): string` (rounds coordinates to 1 decimal place and pressures to 2 decimal places to keep JSON compact!).
   - `simplifyStrokePoints(points: InkPoint[], minDist?: number): InkPoint[]` (dedupes near-identical pointer samples).
   - `hitTestStroke(stroke: InkStroke, x: number, y: number, radius: number): boolean` (point-to-segment distance check for whole-stroke eraser).
   - `eraseStrokesAtPoint(strokes: InkStroke[], x: number, y: number, radius: number): { strokes: InkStroke[]; removedCount: number }`.
   - `addInkPage(doc: InkDocument, paper?: InkPaperStyle): InkDocument` & `deleteInkPage(doc: InkDocument, index: number): InkDocument` (never deletes the last remaining page; instead clears it).
   - `extractSketchIdFromPreviewUrl(url: string): string | null` (strictly matches `/api/notes/sketches/<uuid>/preview` with optional query string `?v=...`).
   - Canvas helpers (guarded for browser): `renderInkPageToCanvas(ctx, page, options)` (draws paper background + quadratic midpoint pressure strokes + theme-adaptive `'ink'` resolution) and `exportInkPageToPngBlob(page, { scale?: number }): Promise<Blob>` (always renders onto crisp white paper `#ffffff` with `#111827` for `'ink'` so Vision AI and previews are high contrast).
2. **`web/src/lib/sketchClient.ts`:**
   - `createNoteSketch(input)`, `getNoteSketch(id)`, `updateNoteSketch(id, input)`, `deleteNoteSketch(id)`
   - `getLearnScratchpad(sessionId)`, `saveLearnScratchpad(sessionId, input)`
   - `transcribeHandwriting(input: { sketchId?: string; imageBase64?: string })`
   - `blobToBase64(blob: Blob): Promise<string>` helper.
3. **`web/tests/ink-engine.test.mjs`:**
   - Test `parseInkDocument` fallback on empty/corrupt JSON, `serializeInkDocument` coordinate rounding, `simplifyStrokePoints`, `eraseStrokesAtPoint` hit/miss, `addInkPage`/`deleteInkPage` bounds, and `extractSketchIdFromPreviewUrl` valid/invalid URLs.

---

## Task 4 — Reusable Stylus-Aware `InkCanvas.tsx` Component

### Files to Create / Modify
- **Create:** `web/src/components/InkCanvas.tsx`
- **Modify:** `web/src/styles.css` (add `.ink-*` component styles + trailing mobile 16px anti-zoom overrides)

### Exact Specifications
1. **Props:**
   - `document: InkDocument`
   - `onChange: (next: InkDocument) => void`
   - `theme: ThemePreference`
   - `multiPage?: boolean` (default `false` for embedded sketches, `true` for full-page handwritten notes & scratchpad)
   - `compact?: boolean` (for Learn scratchpad drawer)
   - `extraActions?: ReactNode` (e.g., **"Send to Tutor (Vision)"** or **"✨ Transcribe"** buttons)
   - `onExportPngRef?: MutableRefObject<(() => Promise<Blob>) | null>` (lets parent grab a live PNG snapshot anytime)
2. **Interaction Details:**
   - HiDPI canvas sizing via `ResizeObserver` + `window.devicePixelRatio`.
   - `touch-action: none` on the `<canvas>` so browser scrolling/pinch-zoom never fights drawing.
   - **Auto-detect stylus:** When the first `pointerType === 'pen'` event arrives, optionally show a subtle badge and offer a **Stylus Only (Palm Rejection)** toggle. When enabled, `pointerType === 'touch'` pans/pinches the viewport instead of drawing.
   - **Tools:** Pen (widths `2, 4, 7`), Highlighter (`16`, opacity `0.32`), Stroke Eraser, Color swatches (`ink` theme-adaptive, `#2563eb`, `#dc2626`, `#16a34a`, `#d97706`, `#7c3aed`), Paper selector (`Blank`, `Dots`, `Grid`, `Ruled`), Undo (`Ctrl+Z`), Redo (`Ctrl+Y`/`Ctrl+Shift+Z`), Clear Page, Zoom (`-`, `100%`, `+`, `Fit`).
   - **Undo/Redo stack:** Kept per component mount (up to 80 snapshots); never leaks memory on unmount.

---

## Task 5 — Learn Workspace Scratchpad → Vision Tutor Integration

### Files to Modify
- **Modify:** `web/src/components/LearnWorkspace.tsx`
- **Modify:** `web/src/styles.css`

### Exact Specifications
1. Add a **✏️ Scratchpad** toggle button in the `LearnWorkspace` header bar.
2. When opened for the first time in a session, fetch `getLearnScratchpad(session.id)` (defaulting to a blank landscape `dots` document if `204`).
3. Debounce edits (1500ms) to `saveLearnScratchpad(session.id, { strokeJson, previewPngBase64, pageCount })` so work persists across reloads and page switches.
4. On desktop (`>= 768px`): render as a collapsible drawer/pane above or alongside the textbook/chat; on mobile (`< 768px`): render inside `<dialog className="atrium-dialog ink-modal-dialog" closedby="any">` with `attachClosedByFallback`.
5. **"Send Sketch to Tutor" action:**
   - Calls `exportInkPageToPngBlob(activePage)` → converts to `File('scratchpad.png', { type: 'image/png' })`.
   - Uploads via existing `uploadChatAttachment(session.chatThreadId, file)` (the exact same path used for chat image attachments, which automatically triggers `DefaultVisionModelId` on the next turn!).
   - Attaches the returned `ChatAttachment` to the Learn chat composer's pending attachments, closes the mobile dialog (if on mobile), and provides optional 1-click prompt chips (*"Check my steps"*, *"Where did I go wrong?"*, *"Give me a hint"*).

---

## Task 6 — Notes: Embedded Re-Editable Sketches, Full-Page Handwritten Notes, & Vision OCR

### Files to Modify
- **Modify:** `web/src/components/MarkdownEditor.tsx` (add `insertTextAtCursor(text: string)` to `MarkdownEditorHandle`)
- **Modify:** `web/src/lib/markdownReading.ts` (detect `/api/notes/sketches/<uuid>/preview` in custom `img` renderer and expose optional `onEditSketch(sketchId)` / `onTranscribeSketch(sketchId)` callbacks)
- **Modify:** `web/src/components/NotesSidebar.tsx` (add **✏️ New Handwritten Note** button + subtle pen badge on `noteKind === 'handwritten'` items)
- **Modify:** `web/src/components/NotesPage.tsx` (embedded sketch modal, edit/transcribe overlays, full-page handwritten note workspace + collapsible Transcript & Properties drawer)
- **Modify:** `web/src/lib/notesClient.ts` (pass `noteKind?: NoteKind` in `createNote`)
- **Modify:** `web/src/styles.css`

### Exact Specifications
1. **Embedded Sketches in Markdown Notes:**
   - Add **✏️ Sketch** button to `NotesPage` editor toolbar.
   - Opens an `<dialog className="atrium-dialog ink-modal-dialog" closedby="any">` hosting `InkCanvas`.
   - On **Save**: calls `createNoteSketch({ noteId: activeNote.id, strokeJson, previewPngBase64, pageCount })` and calls `editorRef.current?.insertImageMarkdown('Sketch', `${created.previewUrl}?v=${Date.now()}`)`.
   - When clicking **Edit Sketch** on an existing sketch image in Reading View (or a toolbar/inline action in Live Preview): fetches `getNoteSketch(sketchId)`, opens `InkCanvas` preloaded with `strokeJson`, and on Save calls `updateNoteSketch(...)` and busts the image cache query param (`?v=...`) so the preview updates immediately.
   - When clicking **✨ Transcribe**: calls `transcribeHandwriting({ sketchId })` and inserts the returned Markdown/LaTeX into the note (with a clear toast announcing the Vision model used or prompting the user to configure a Vision model if 400).
2. **Full-Page Handwritten Notes (`activeNote.noteKind === 'handwritten'`):**
   - Loads `getNoteSketch(activeNote.primarySketchId)` into full-pane multi-page `InkCanvas` with debounced auto-save (1500ms) + manual Save status indicator.
   - Includes a collapsible **"Transcript & Properties"** drawer containing:
     - `NotePropertiesBar` (title, tags, folder, `AllowAgentRead`, `Graph Sync` — unchanged, full parity!)
     - **"✨ Transcribe Page with Vision AI"** button: exports current page PNG, calls `transcribeHandwriting({ imageBase64 })`, appends/replaces into `activeNote.content`, and saves the note via `updateNote(...)` (which automatically updates full-text search and triggers Knowledge Map extraction if Graph Sync is enabled!).
     - Editable `<textarea>` / Markdown preview of `activeNote.content` so users can tweak the OCR output or add `[[wikilinks]]`.

---

## Final Verification Checklist (Milestone 4A)

Before opening a PR, run all checks and confirm 0 failures:
```bash
node scripts/check-suppressions.mjs
dotnet build -c Release -warnaserror api/Atrium.sln
dotnet test api/Atrium.sln --no-restore
npm --prefix web run typecheck && npm --prefix web run build
cd web && node --test tests/ink-engine.test.mjs tests/knowledge-graph.test.mjs tests/learn-harness.test.mjs tests/learning-core.test.mjs tests/mobile-ui.test.mjs tests/note-citations.test.mjs tests/explainer-and-svg.test.mjs tests/note-wikilinks.test.mjs
```

# Atrium Milestone 4 Design Spec — Scratchpad (Vision Tutor), Handwritten Notes, & App-Wide Voice

**Date:** 2026-12-13  
**Status:** Approved Design Spec  
**Scope:** Two independent, shippable milestones:
- **Milestone 4A:** Custom Stylus-Aware Ink Engine, Learn Workspace Scratchpad → Vision Tutor, Embedded Re-Editable Sketches in Markdown Notes, Full-Page Handwritten Notes, and On-Demand Vision AI Handwriting Transcription (OCR).
- **Milestone 4B:** App-Wide Voice — Speech-to-Text (Dictation) & Text-to-Speech (Read Aloud) with Free Zero-Setup Browser Defaults, ElevenLabs (TTS), OpenAI-Compatible APIs (OpenAI, Groq Whisper, local Kokoro/Piper/Faster-Whisper/Speaches), Household AI Sharing, and Voice Conversation Mode.

---

## 1. Goals & Non-Goals

### Goals
1. **Active Visual Thinking in Learn Mode:** Give learners a fast, stylus-friendly scratchpad right inside `LearnWorkspace` that snapshots directly into the Vision Tutor chat (`DefaultVisionModelId`) so the AI can critique hand-drawn algebra, derivations, circuits, graphs, or diagrams.
2. **First-Class Handwritten Notes (Both Embedded & Full-Page):** Reuse the exact same ink engine inside `NotesPage` so users can (a) embed re-editable vector sketches inside regular Markdown notes, and (b) create full-page multi-page handwritten/whiteboard notes.
3. **Zero-Friction Search & Knowledge Map Compatibility for Handwriting:** Provide an on-demand **"Transcribe with Vision AI"** action that converts handwritten pages/sketches into clean Markdown + LaTeX (`$...$`), automatically unlocking full-text search, `[[wikilinks]]`, AI agent reading, and Knowledge Map extraction without burning Vision tokens on every stroke.
4. **Effortless Voice Everywhere:** Add Dictation (🎤) to `LearnWorkspace`, `ChatSidebar`, and `NotesPage`, plus Read Aloud (🔊) to assistant replies and Learn textbook pages, and an optional hands-free **Voice Conversation Mode** with instant barge-in.
5. **Free-First, BYOK-Ready Voice Providers:** Work immediately out of the box with zero API keys using browser Web Speech APIs, while cleanly supporting **ElevenLabs** (TTS) and **OpenAI-compatible** (`/audio/speech` & `/audio/transcriptions`) endpoints — including local self-hosted TTS/STT servers — with encrypted keys and Household AI Sharing.

### Non-Goals
- Real-time multi-user collaborative whiteboarding (CRDT/WebSocket co-drawing).
- Full-blown vector CAD/diagramming (BPMN, UML auto-layout, infinite Figma-style canvas). Keep the ink engine focused, fast, and delightful for handwriting, math, and quick diagrams.
- Automatic background Vision OCR on every stroke save (explicitly on-demand to avoid unexpected Vision token spend).
- Bundling heavy third-party drawing frameworks (e.g., Excalidraw) or external CDN scripts.

---

## 2. Milestone 4A — Stylus Ink Engine, Scratchpad & Handwritten Notes

### 2.1 Shared Ink Document Format (`inkEngine.ts`)

All sketches (Learn scratchpads, embedded Markdown sketches, and full-page handwritten notes) share a single compact, versioned JSON format stored as `StrokeJson`:

```ts
export type InkPaperStyle = 'blank' | 'dots' | 'grid' | 'ruled';
export type InkToolKind = 'pen' | 'highlighter' | 'eraser';

export interface InkPoint {
  x: number;
  y: number;
  p: number; // normalized pressure 0..1 (0.5 fallback for mouse/touch)
}

export interface InkStroke {
  id: string;
  tool: 'pen' | 'highlighter';
  /**
   * Semantic color token ('ink' auto-adapts dark/light with Atrium theme)
   * or fixed hex accent ('#dc2626', '#2563eb', '#16a34a', '#d97706', '#7c3aed').
   */
  color: 'ink' | string;
  size: number; // base width in logical px (e.g. 2, 4, 8, 18)
  opacity: number; // 1 for pen, ~0.32 for highlighter
  points: InkPoint[];
}

export interface InkPage {
  id: string;
  width: number;  // logical px, default 1200
  height: number; // logical px, default 900 (or 1550 for A4-like portrait)
  paper: InkPaperStyle;
  strokes: InkStroke[];
}

export interface InkDocument {
  version: 1;
  activePageIndex: number;
  pages: InkPage[];
}
```

#### Rendering & Input Rules
- **Pointer Events + Coalesced Events:** Use `pointerdown` / `pointermove` / `pointerup` with `ev.getCoalescedEvents?.()` for silky high-frequency Apple Pencil / Wacom / Surface Pen curves.
- **Pressure-Sensitive Smoothing:** Render strokes using quadratic midpoint Bezier segments with pressure-modulated widths (`size * (0.45 + 0.9 * p)`).
- **Palm Rejection & Touch Ergonomics:**
  - When a `pointerType === 'pen'` event is observed (or when the user toggles **Stylus Only** mode), ignore `touch` for drawing and map single-finger/two-finger touch to pan/pinch-zoom (`touch-action: none` on the `<canvas>`).
  - Mouse and touch draw normally when **Stylus Only** is off.
- **Theme-Adaptive Ink:** Strokes with `color: 'ink'` render using `--text` (dark charcoal in Light mode, warm off-white in Dark mode) so handwritten notes remain legible across theme switches. When exporting a PNG for Vision AI or light-background previews, always render onto an explicit opaque paper background (`#ffffff` + subtle `#e5e7eb` grid/dots/lines, with `'ink'` rendered as `#111827`) so Vision models get maximum contrast.
- **Tools:** Pen (4 sizes), Highlighter, Stroke Eraser (removes whole intersected stroke on drag), Undo/Redo stack (per page, up to 100 steps), Clear Page (with Undo support), Pan/Zoom (`0.5x–3x` + Fit/Reset), Paper Style selector (`Blank`, `Dots`, `Grid`, `Ruled`), and multi-page bar (`+ Page`, `Prev / Next`, `Delete Page`) for full-page handwritten notes.
- **HiDPI PNG Export:** `exportInkPageToPngBlob(page, { scale: 2, theme: 'light' })` renders to an offscreen canvas and returns a PNG `Blob` for Vision upload and preview storage.

---

### 2.2 Backend Schema & Migration (Milestone 4A)

**Migration:** `20261214120000_AddNoteSketchesAndHandwrittenNotes.cs` (single-file `.cs` migration + `AppDbContextModelSnapshot.cs` update).

#### Entity Changes
1. **`Note` (`api/Atrium.Api/Data/Entities/Note.cs`):**
   - Add `NoteKind` (`string`, maxLength `24`, default `"markdown"`, `.ValueGeneratedNever()`): `"markdown"` | `"handwritten"`.
   - Add `PrimarySketchId` (`Guid?`, FK → `NoteSketch.Id`, `OnDelete(DeleteBehavior.SetNull)`): links a `"handwritten"` note to its primary multi-page `NoteSketch`.
2. **New Entity: `NoteSketch` (`api/Atrium.Api/Data/Entities/NoteSketch.cs`):**
   - `Id` (`Guid`, PK)
   - `UserId` (`Guid`, FK → `User.Id`, Cascade)
   - `NoteId` (`Guid?`, FK → `Note.Id`, Cascade) — null when owned by a `LearnSession`
   - `LearnSessionId` (`Guid?`, FK → `LearnSession.Id`, Cascade) — null when owned by a `Note`
   - `Title` (`string`, maxLength `160`, default `"Sketch"`)
   - `StrokeJson` (`string`, `text`, default `"{}"`) — bounded to max 5 MB UTF-8
   - `PreviewAttachmentId` (`Guid?`, FK → `Attachment.Id`, `OnDelete(DeleteBehavior.SetNull)`) — stored PNG preview (reuses existing `Attachment` storage service so backups, cleanup, and streaming work identically!)
   - `PageCount` (`int`, default `1`, `.ValueGeneratedNever()`)
   - `CreatedAt` (`DateTimeOffset`)
   - `UpdatedAt` (`DateTimeOffset`)
   - **Indexes:** `(UserId, NoteId)`, `(UserId, LearnSessionId)` (unique filtered/indexed lookup for a Learn session's scratchpad).

---

### 2.3 Backend Endpoints & Services (Milestone 4A)

New service `NoteSketchService` (`api/Atrium.Api/Notes/NoteSketchService.cs`) + endpoints in `NoteSketchEndpoints.cs` (`HumanJwtOnlyPolicy` for mutations; `HumanOrAgentPolicy` with `notes:read` and `AllowAgentRead` check for preview reads):

| Method & Route | Purpose |
|---|---|
| `POST /api/notes/sketches` | Create a `NoteSketch` (attached to `noteId` or `learnSessionId`). Accepts multipart or JSON (`title`, `strokeJson`, optional `previewPngBase64` or multipart `preview` file). Saves PNG preview via `Attachment` storage (`kind = "sketch_preview"`). Returns `NoteSketchDto`. |
| `GET /api/notes/sketches/{id}` | Fetch full `NoteSketchDto` (including `strokeJson`, `previewUrl`, `pageCount`, `updatedAt`). Owner-scoped. |
| `PUT /api/notes/sketches/{id}` | Update `title`, `strokeJson`, `pageCount`, and replace PNG preview attachment (deleting old preview file cleanly). |
| `DELETE /api/notes/sketches/{id}` | Delete `NoteSketch` and its preview attachment file. |
| `GET /api/notes/sketches/{id}/preview` | Stream the PNG preview image (`image/png`). Respects owner auth (and `AllowAgentRead` if accessed via PAT). |
| `GET /api/learn/sessions/{id}/scratchpad` | Get-or-return `null` for the Learn session's persisted `NoteSketch` scratchpad. |
| `PUT /api/learn/sessions/{id}/scratchpad` | Upsert the Learn session's persisted scratchpad (`strokeJson` + PNG preview). |
| `POST /api/ai/transcribe-handwriting` | Accepts `{ sketchId, pageIndex? }` (or raw PNG upload `multipart/form-data`, max 10 MB). Resolves `DefaultVisionModelId` via `AiConfigService.ResolveModelForChatAsync(userId, null, turnHasImages: true, ct)`. Sends PNG to the Vision model with a specialized transcription prompt returning clean Markdown + LaTeX (`$...$` / `$$...$$`) + diagram descriptions. Returns `{ markdown, modelDisplayName }`. Returns `400` with clear message if no Vision model is configured. |

#### Note Contracts Updates (`api/Atrium.Api/Notes/NoteContracts.cs`)
- Add `NoteKind` (`"markdown"` | `"handwritten"`) and `PrimarySketchId` (`Guid?`) to `NoteSummaryDto`, `NoteDetailDto`, and `CreateNoteRequest`.
- When `CreateNoteRequest.NoteKind == "handwritten"`, `POST /api/notes` atomically creates the `Note` and an empty initial `NoteSketch` linked via `PrimarySketchId`.

---

### 2.4 Frontend UX (Milestone 4A)

1. **`web/src/components/InkCanvas.tsx` + `web/src/lib/inkEngine.ts`:**
   - Pure helper module `inkEngine.ts` (unit-tested with `node --test`: stroke hit-testing for eraser, bounding box, undo/redo transitions, JSON serialization/validation, empty-document detection).
   - `InkCanvas.tsx` renders toolbar (tool selector, color swatches including theme-adaptive `Ink`, stroke size, paper style, stylus-only toggle, undo/redo, clear, zoom controls, page switcher when `multiPage` is enabled) + HiDPI `<canvas>`.
2. **`LearnWorkspace.tsx` — Scratchpad → Vision Tutor:**
   - Add a **✏️ Scratchpad** toggle button in the `LearnWorkspace` top toolbar.
   - On desktop: opens a resizable/dockable Scratchpad panel (or overlay drawer) alongside the chat pane so you can see the problem while writing. On mobile (`< 768px`): opens as a fullscreen `<dialog className="atrium-dialog">` with `closedby="any"`.
   - Debounced auto-save to `PUT /api/learn/sessions/{id}/scratchpad`.
   - **"Send to Tutor (Vision)"** button: exports current page to PNG, uploads to the Learn session's `ChatThread` via `uploadChatAttachment`, attaches it to the right-hand chat composer (with optional quick prompt chips: *"Check my steps"*, *"Give me a hint"*, *"Did I draw this right?"*), and focuses the composer or sends immediately.
3. **`NotesPage.tsx` — Embedded Sketches & Full-Page Handwritten Notes:**
   - **Embedded Sketches:**
     - Add **"Insert Sketch"** button to the Notes editor toolbar. Opens `InkCanvas` modal; on Save, creates `NoteSketch` and inserts `![Sketch](/api/notes/sketches/{id}/preview)` (with a `sketch` marker or detected `/api/notes/sketches/<uuid>/preview` URL pattern in `markdownReading.ts` and Live Preview).
     - In both Reading View and Live Preview, rendered sketch images show a subtle hover/tap action bar: **✏️ Edit Sketch** (re-opens `InkCanvas` with stored `strokeJson` and updates in place) and **✨ Transcribe to Markdown** (calls `POST /api/ai/transcribe-handwriting` and inserts the resulting Markdown/LaTeX right below the image).
   - **Full-Page Handwritten Notes:**
     - In `NotesSidebar.tsx`, add a **✏️ New Handwritten Note** button alongside **New Note** (or split dropdown) and show a small pen icon next to `noteKind === 'handwritten'` notes in the tree.
     - When a handwritten note is active in `NotesPage`, render full-pane multi-page `InkCanvas` directly in the workspace, with a collapsible **"Transcript & Properties"** side/bottom drawer showing `NotePropertiesBar` (title, tags, folder, `AllowAgentRead`, `Graph Sync`), a **"✨ Transcribe with Vision AI"** button (transcribes current page or all pages into `note.content`), and an editable Markdown preview of the transcript.
     - Saving the transcript updates `note.content`, automatically feeding Atrium's existing full-text search, `[[wikilinks]]`, AI agent context, and Knowledge Map extraction!

---

## 3. Milestone 4B — App-Wide Voice: Dictation (STT) & Read Aloud (TTS)

### 3.1 Provider Configuration & Schema (Milestone 4B)

**Migration:** `20261215120000_AddVoiceConfigPreferences.cs` (single-file `.cs` migration + snapshot update).

Add voice preference columns to `UserPreferences` (`api/Atrium.Api/Data/Entities/UserPreferences.cs`), mirroring `WebSearch*`:

| Column | Type | Default | Purpose |
|---|---|---|---|
| `tts_provider` | `varchar(32)` | `"browser"` | `"browser"` \| `"elevenlabs"` \| `"openai_compatible"` |
| `tts_base_url` | `varchar(500)` | `null` | Base URL for `openai_compatible` (e.g. `https://api.openai.com/v1` or `http://localhost:8880/v1` for Kokoro/Piper) |
| `tts_api_key_encrypted` | `text` | `null` | DataProtection-encrypted API key (ElevenLabs or OpenAI-compatible) |
| `tts_model` | `varchar(120)` | `null` | e.g. `eleven_turbo_v2_5`, `tts-1`, `kokoro` |
| `tts_voice` | `varchar(160)` | `null` | Browser voice URI, ElevenLabs `voice_id`, or OpenAI voice name (`alloy`, `nova`, etc.) |
| `tts_rate` | `numeric(3,2)` | `1.00m` (`.ValueGeneratedNever()`) | Playback rate `0.50`–`2.00` |
| `stt_provider` | `varchar(32)` | `"browser"` | `"browser"` \| `"openai_compatible"` |
| `stt_base_url` | `varchar(500)` | `null` | Base URL for `openai_compatible` (OpenAI, Groq, local Faster-Whisper / Speaches) |
| `stt_api_key_encrypted` | `text` | `null` | DataProtection-encrypted API key |
| `stt_model` | `varchar(120)` | `null` | e.g. `whisper-1`, `whisper-large-v3-turbo` |
| `stt_language` | `varchar(24)` | `null` | Optional BCP-47 / ISO-639-1 hint (e.g. `en`, `hu`, `de`; null = auto) |

#### Household AI Sharing
- Follow the exact same `AiConfigService.ResolveSharingContextAsync(userId, ct)` rules used for `WebSearchConfigDto`:
  - When `ctx.UsingOwnerConfig` is `true`, API-backed TTS/STT calls inherit the household owner's `TtsProvider`/`TtsBaseUrl`/`TtsApiKeyEncrypted`/`TtsModel`/`TtsVoice` and `SttProvider`/`SttBaseUrl`/`SttApiKeyEncrypted`/`SttModel` without ever exposing the owner's raw API keys or base URLs to the household member.
  - Browser-side preferences (`ttsRate`, `sttLanguage`, and `browser` voice choice) remain editable per user.

---

### 3.2 Backend Voice Proxy & Endpoints (Milestone 4B)

New service `VoiceService` (`api/Atrium.Api/Chat/VoiceService.cs`) + endpoints in `VoiceEndpoints.cs` (`HumanJwtOnlyPolicy`):

| Method & Route | Purpose |
|---|---|
| `GET /api/voice/config` | Returns `VoiceConfigDto` (`ttsProvider`, `ttsBaseUrl`, `hasTtsApiKey`, `ttsModel`, `ttsVoice`, `ttsRate`, `sttProvider`, `sttBaseUrl`, `hasSttApiKey`, `sttModel`, `sttLanguage`, `usingOwnerConfig`). Never returns decrypted keys. |
| `PUT /api/voice/config` | Updates voice settings with optional `clearTtsApiKey` / `clearSttApiKey` flags. Validates URLs (http/https; allows localhost/LAN for self-hosted Kokoro/Whisper just like `AiProvider`). |
| `GET /api/voice/elevenlabs/voices` | Proxies `GET https://api.elevenlabs.io/v1/voices` using the resolved encrypted key and returns `[{ voiceId, name, category, previewUrl }]` for the Settings dropdown. |
| `POST /api/voice/speak` | Accepts `{ text, voiceOverride?, rateOverride? }` (max 5,000 chars per request). Calls either ElevenLabs (`POST https://api.elevenlabs.io/v1/text-to-speech/{voiceId}/stream`, `xi-api-key` header, `audio/mpeg`) or OpenAI-compatible (`POST {baseUrl}/audio/speech`, `Bearer` header, `audio/mpeg`). Streams audio bytes back to the browser (`audio/mpeg`). Returns `400` if provider is `"browser"` or misconfigured. |
| `POST /api/voice/transcribe` | Accepts `multipart/form-data` with `audio` file (max 25 MB; `audio/webm`, `audio/mp4`, `audio/ogg`, `audio/wav`, `audio/mpeg`) and optional `language`. Forwards multipart form (`file`, `model`, optional `language`) to `{baseUrl}/audio/transcriptions` with `Bearer` auth and returns `{ text }`. |

#### Security & Reliability Guardrails
- **No Key Exposure:** All ElevenLabs & OpenAI-compatible API calls are server-proxied; keys stay encrypted at rest via `IDataProtectionProvider`.
- **Size & Timeout Caps:** Enforce 5,000-char limit on `/api/voice/speak`, 25 MB file cap on `/api/voice/transcribe`, and 60s HTTP timeout on upstream voice requests.
- **No Secrets in Logs:** Never log `xi-api-key`, `Authorization`, or raw upstream error bodies containing headers.

---

### 3.3 Frontend Voice Architecture & UX (Milestone 4B)

#### 1. Shared Speech Text Cleaner (`web/src/lib/voiceHelpers.ts`, pure + unit-tested)
Before speaking Markdown/textbook content aloud:
- Strip fenced code blocks (` ```...``` `) → replace with brief `"code block"` or omit if inside an `explainer`/`svg` block.
- Strip inline Markdown syntax (`**bold**`, `*italic*`, `` `code` ``, `[label](url)` → `label`, `[[Note|Alias]]` → `Alias`, headings `#`).
- Clean LaTeX (`$x^2$` / `$$...$$`) into readable plain text or skip raw backslashes so TTS doesn't read *"backslash frac open brace"*.
- Split long passages into sentence chunks (~220 chars max) for `window.speechSynthesis` (preventing Chromium's ~15-second utterance truncation bug) and smooth sequential playback for API TTS.

#### 2. Unified Voice Hook (`web/src/lib/useVoice.ts`)
Exposes a single, clean API used across `LearnWorkspace`, `ChatSidebar`, and `NotesPage`:
- **TTS (`speak(text, id)`, `stopSpeaking()`, `speakingId`, `ttsLoading`):**
  - If `ttsProvider === 'browser'`: drives `window.speechSynthesis` sentence queue with selected voice & `ttsRate`.
  - If `ttsProvider === 'elevenlabs' | 'openai_compatible'`: posts chunks to `POST /api/voice/speak`, plays via `HTMLAudioElement` (`URL.createObjectURL`), revokes blob URLs on end/stop, and supports instant cancel (`AbortController`).
- **STT (`startListening(onTranscript)`, `stopListening()`, `isListening`, `interimText`, `sttError`):**
  - If `sttProvider === 'browser'`: uses `SpeechRecognition || webkitSpeechRecognition` with `interimResults = true`, streaming live interim text into the UI and committing final segments. Gracefully detects unsupported browsers (e.g. Firefox without Web Speech) and prompts the user to configure an OpenAI-compatible STT endpoint in Settings.
  - If `sttProvider === 'openai_compatible'`: records via `MediaRecorder`, shows live recording timer + Stop/Send button, uploads to `POST /api/voice/transcribe`, and delivers the returned transcript.

#### 3. UI Touchpoints
- **Account → AI & Voice Settings (`AccountPage.tsx`):**
  - New **Voice (Text-to-Speech & Dictation)** card below AI Defaults.
  - **TTS section:** Provider select (`Free Browser Speech`, `ElevenLabs`, `OpenAI-Compatible`), conditional Base URL / API Key / Model / Voice picker (with **Fetch Voices** button for ElevenLabs and native voice list for Browser), Speed slider (`0.75x–2.0x`), and **🔊 Test Voice** button.
  - **STT section:** Provider select (`Free Browser Dictation`, `OpenAI-Compatible Whisper`), conditional Base URL / API Key / Model, Language input, and **🎤 Test Mic** button.
- **`LearnWorkspace.tsx`:**
  - **🎤 Dictate** button inside the right-hand chat composer (appends spoken text cleanly to the input).
  - **🔊 Listen** button on every assistant message and a **🔊 Read Page** button in the textbook page header.
  - **🎙️ Voice Mode** toggle in the chat header: when active, auto-speaks each completed tutor reply and automatically starts listening when playback finishes; tapping the mic or typing immediately interrupts playback (barge-in).
- **`ChatSidebar.tsx`:**
  - **🎤 Dictate** button in the composer, **🔊 Listen** on assistant messages, and **🎙️ Voice Mode** toggle.
- **`NotesPage.tsx`:**
  - **🎤 Dictate** button in the Markdown editor toolbar: inserts dictated text directly at the CodeMirror cursor position (works in both Live Preview and Source mode).
- **Mobile & Accessibility:**
  - All new selects/inputs include `font-size: 16px` inside the trailing `@media (max-width: 767px)` block in `web/src/styles.css` (preventing iOS Safari auto-zoom).
  - Clear `aria-label` / `aria-pressed` / `aria-live="polite"` states for recording, speaking, and barge-in.

---

## 4. Verification & Testing Plan

### Milestone 4A Tests
- **Backend (`api/Atrium.Api.Tests/`):**
  - `MigrationModelTests`: Npgsql model snapshot parity (`0` pending changes).
  - `NoteSketchTests`: CRUD ownership isolation, PNG preview streaming + `AllowAgentRead` PAT enforcement, handwritten note creation (`noteKind = "handwritten"` + `PrimarySketchId`), Learn session scratchpad upsert/cascade delete, and `POST /api/ai/transcribe-handwriting` (mocked Vision HTTP response + 400 when no Vision model configured).
- **Frontend (`web/tests/ink-engine.test.mjs`):**
  - Pure unit tests for `inkEngine.ts`: stroke smoothing/bounds, eraser hit-testing, undo/redo stack limits, multi-page add/delete, JSON serialization/deserialization, and sketch Markdown URL detection.

### Milestone 4B Tests
- **Backend (`api/Atrium.Api.Tests/`):**
  - `MigrationModelTests`: Npgsql model snapshot parity.
  - `VoiceEndpointsTests`: `GET`/`PUT /api/voice/config` encrypted key storage + key clearing, Household AI Sharing inheritance (member uses owner's ElevenLabs/Whisper config without leaking keys/URLs), mocked `POST /api/voice/speak` (ElevenLabs + OpenAI-compatible + 400 on oversized text or browser mode), mocked `GET /api/voice/elevenlabs/voices`, and mocked `POST /api/voice/transcribe` (multipart forward + 413/400 validation).
- **Frontend (`web/tests/voice-helpers.test.mjs`):**
  - Pure unit tests for `voiceHelpers.ts`: Markdown/LaTeX/wikilink stripping for clean speech, sentence chunking length limits, and ElevenLabs/OpenAI provider capability helpers.

### Full Gate (Both Milestones)
```bash
node scripts/check-suppressions.mjs
dotnet build -c Release -warnaserror api/Atrium.sln
dotnet test api/Atrium.sln --no-restore
npm --prefix web run typecheck && npm --prefix web run build
cd web && node --test tests/*.test.mjs
```

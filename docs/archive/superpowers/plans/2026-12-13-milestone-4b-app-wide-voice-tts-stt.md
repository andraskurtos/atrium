# Milestone 4B Implementation Plan — App-Wide Voice: Dictation (STT) & Read Aloud (TTS)

**Design Spec:** `docs/superpowers/specs/2026-12-13-scratchpad-handwritten-notes-and-voice-design.md` (Section 3)  
**Target Branch:** `feature/app-wide-voice-tts-stt` (branch cleanly off `main`; note `scripts/check-branch-name.mjs` enforces `^(feature|bugfix)\/[a-z0-9][a-z0-9._-]*$`)  
**Prerequisite:** Independent of Milestone 4A (can be implemented in parallel or right after 4A).

---

## Standalone Handoff Context & Global Constraints

An implementing agent should be able to execute this entire plan without prior conversation history. Obey these repo-wide invariants on every task:

1. **Zero Warnings (`-warnaserror`):** `api/Directory.Build.props` treats all C# compiler & analyzer warnings as errors.
2. **Suppression Audit (`node scripts/check-suppressions.mjs`):** Every `#pragma warning disable` (including in `AppDbContextModelSnapshot.cs`) and every `eslint-disable` comment MUST include an explicit `Justification: <reason>` comment.
3. **Single-File EF Core Migrations:** Single-file `.cs` migration in `api/Atrium.Api/Data/Migrations/` (no `.Designer.cs`), `[DbContext(typeof(AppDbContext))]` + `[Migration("20261215120000_AddVoiceConfigPreferences")]`. Update `AppDbContextModelSnapshot.cs` so `MigrationModelTests.NpgsqlModel_HasNoPendingModelChanges_AgainstMigrationSnapshot()` passes.
4. **EF Core Defaults:** Non-zero numeric or non-empty string defaults (`tts_provider = "browser"`, `stt_provider = "browser"`, `tts_rate = 1.00m`) MUST include `.ValueGeneratedNever()`.
5. **Security & Household Sharing Invariants:**
   - All Voice API keys (`TtsApiKeyEncrypted`, `SttApiKeyEncrypted`) MUST be encrypted at rest using the same `IDataProtectionProvider` / `SecretProtector` pattern used for `WebSearchApiKeyEncrypted` and `AiProvider.ApiKeyEncrypted`.
   - **Never** return decrypted API keys to the client. When `UsingOwnerConfig == true` (household sharing), also **never** return the owner's `TtsBaseUrl` or `SttBaseUrl` to the household member (return `null` and `usingOwnerConfig: true`, matching `WebSearchConfigDto`).
   - All ElevenLabs and OpenAI-compatible HTTP requests MUST be proxied through the Atrium backend so API keys never enter browser memory.
   - Allow `http://` or `https://` for `openai_compatible` base URLs (including `localhost` / LAN IPs so self-hosted Kokoro-FastAPI, Piper-HTTP, Faster-Whisper, and Speaches work out of the box, matching `AiProvider`). Reject non-http(s) schemes (`file://`, `javascript:`, etc.).
   - Enforce strict payload caps: max **5,000 chars** on `POST /api/voice/speak`, max **25 MB** audio upload on `POST /api/voice/transcribe`, and **60s** timeout on upstream HTTP calls.
6. **Zero New Runtime Dependencies:** Browser Web Speech API + `MediaRecorder` + `HTMLAudioElement` are standard browser APIs.
7. **Mobile & Anti-Zoom Standards:** Any new `<input>`/`<select>` classes in `AccountPage` or voice toolbars MUST have `font-size: 16px` inside the trailing `@media (max-width: 767px)` block in `web/src/styles.css`. `MobileTabBar.tsx` stays strictly at 5 slots.

---

## Task 1 — Voice Preferences Schema, EF Migration, & Contracts

### Files to Create / Modify
- **Modify:** `api/Atrium.Api/Data/Entities/UserPreferences.cs`
- **Modify:** `api/Atrium.Api/Data/AppDbContext.cs`
- **Create:** `api/Atrium.Api/Data/Migrations/20261215120000_AddVoiceConfigPreferences.cs`
- **Modify:** `api/Atrium.Api/Data/Migrations/AppDbContextModelSnapshot.cs`
- **Create:** `api/Atrium.Api/Chat/VoiceContracts.cs`

### Exact Specifications
1. **Add to `UserPreferences.cs`:**
   - `string TtsProvider { get; set; } = "browser";` (`tts_provider`, maxLength 32, default `"browser"`, `.ValueGeneratedNever()`)
   - `string? TtsBaseUrl { get; set; }` (`tts_base_url`, maxLength 500)
   - `string? TtsApiKeyEncrypted { get; set; }` (`tts_api_key_encrypted`, `text`)
   - `string? TtsModel { get; set; }` (`tts_model`, maxLength 120)
   - `string? TtsVoice { get; set; }` (`tts_voice`, maxLength 160)
   - `decimal TtsRate { get; set; } = 1.00m;` (`tts_rate`, precision `(3, 2)`, default `1.00m`, `.ValueGeneratedNever()`)
   - `string SttProvider { get; set; } = "browser";` (`stt_provider`, maxLength 32, default `"browser"`, `.ValueGeneratedNever()`)
   - `string? SttBaseUrl { get; set; }` (`stt_base_url`, maxLength 500)
   - `string? SttApiKeyEncrypted { get; set; }` (`stt_api_key_encrypted`, `text`)
   - `string? SttModel { get; set; }` (`stt_model`, maxLength 120)
   - `string? SttLanguage { get; set; }` (`stt_language`, maxLength 24)
2. **`VoiceContracts.cs`:**
   - `VoiceConstants`:
     - `TtsBrowser = "browser"`, `TtsElevenLabs = "elevenlabs"`, `TtsOpenAiCompatible = "openai_compatible"`
     - `SttBrowser = "browser"`, `SttOpenAiCompatible = "openai_compatible"`
     - `MaxSpeakChars = 5_000`, `MaxTranscribeBytes = 25 * 1024 * 1024`
     - `HttpClientName = "AtriumVoice"`
   - `VoiceConfigDto(string TtsProvider, string? TtsBaseUrl, bool HasTtsApiKey, string? TtsModel, string? TtsVoice, decimal TtsRate, string SttProvider, string? SttBaseUrl, bool HasSttApiKey, string? SttModel, string? SttLanguage, bool UsingOwnerConfig)`
   - `UpdateVoiceConfigRequest(string? TtsProvider, string? TtsBaseUrl, string? TtsApiKey, bool ClearTtsApiKey, string? TtsModel, string? TtsVoice, decimal? TtsRate, string? SttProvider, string? SttBaseUrl, string? SttApiKey, bool ClearSttApiKey, string? SttModel, string? SttLanguage)`
   - `SpeakRequest(string Text, string? VoiceOverride = null, decimal? RateOverride = null)`
   - `ElevenLabsVoiceDto(string VoiceId, string Name, string? Category, string? PreviewUrl)`
   - `TranscribeAudioResponse(string Text)`

### Verification
- Run `dotnet test api/Atrium.sln --no-restore --filter MigrationModelTests` and verify 0 pending model changes.

---

## Task 2 — `VoiceService`, Household Sharing Resolution, & `VoiceEndpoints`

### Files to Create / Modify
- **Create:** `api/Atrium.Api/Chat/VoiceService.cs`
- **Create:** `api/Atrium.Api/Endpoints/VoiceEndpoints.cs`
- **Modify:** `api/Atrium.Api/Chat/AiConfigService.cs` (expose a small internal/public helper `GetEffectiveVoiceOwnerAsync(Guid userId, CancellationToken ct)` reusing `ResolveSharingContextAsync` so household sharing logic is never duplicated!)
- **Modify:** `api/Atrium.Api/Program.cs` (register `AddHttpClient(VoiceConstants.HttpClientName, c => c.Timeout = TimeSpan.FromSeconds(60))`, `AddScoped<VoiceService>()`, and `app.MapVoiceEndpoints()`)

### Exact Specifications
1. **Config Read (`GetConfigAsync`):**
   - Uses `AiConfigService` sharing context:
     - If `usingOwnerConfig`: returns owner's `TtsProvider`/`TtsModel`/`TtsVoice`/`HasTtsApiKey` and `SttProvider`/`SttModel`/`HasSttApiKey`, masks `TtsBaseUrl = null` and `SttBaseUrl = null`, and keeps caller's own `TtsRate` and `SttLanguage` (plus caller's browser `TtsVoice` when `TtsProvider == "browser"`).
     - Otherwise returns caller's own values (`HasTtsApiKey = !string.IsNullOrWhiteSpace(prefs.TtsApiKeyEncrypted)`).
2. **Config Update (`UpdateConfigAsync`):**
   - Validates `TtsProvider` in `{"browser", "elevenlabs", "openai_compatible"}` and `SttProvider` in `{"browser", "openai_compatible"}`.
   - Clamps `TtsRate` to `0.50m..2.00m`.
   - Validates `TtsBaseUrl` / `SttBaseUrl` with `Uri.TryCreate(..., UriKind.Absolute, out var u)` and `u.Scheme is "http" or "https"`.
   - When `usingOwnerConfig`, only updates caller's personal `TtsRate`, `SttLanguage`, and (if browser) `TtsVoice` without overwriting owner credentials.
   - Encrypts non-empty `TtsApiKey` / `SttApiKey` via `SecretProtector`; clears when `ClearTtsApiKey` / `ClearSttApiKey` is true.
3. **ElevenLabs Voices (`ListElevenLabsVoicesAsync`):**
   - Resolves effective TTS credentials (owner's if `usingOwnerConfig`, else caller's).
   - Requires non-empty decrypted API key (returns `400` if missing).
   - Calls `GET https://api.elevenlabs.io/v1/voices` with `xi-api-key: <key>` header.
   - Parses `voices[]` → `IReadOnlyList<ElevenLabsVoiceDto>` sorted alphabetically by `Name`.
4. **Text-to-Speech Proxy (`SpeakAsync`):**
   - Validates `Text` is non-empty and `<= 5,000` chars.
   - Resolves effective TTS config. If `TtsProvider == "browser"`, returns `400` (`"Browser TTS runs locally on the client."`).
   - **If `elevenlabs`:**
     - Requires `voiceId` (`request.VoiceOverride ?? effectiveVoice`) and API key.
     - Posts to `https://api.elevenlabs.io/v1/text-to-speech/{Uri.EscapeDataString(voiceId)}/stream` with header `xi-api-key`, `Accept: audio/mpeg`, and JSON body `{ text, model_id: effectiveModel ?? "eleven_turbo_v2_5" }`.
   - **If `openai_compatible`:**
     - Requires `TtsBaseUrl`. Builds `{trimmedBaseUrl}/audio/speech` (avoiding double `/audio/speech` if already present).
     - Attaches `Authorization: Bearer <key>` if key is configured (optional so keyless local Kokoro/Piper servers work!).
     - Posts JSON `{ model: effectiveModel ?? "tts-1", input: text, voice: request.VoiceOverride ?? effectiveVoice ?? "alloy", speed: Math.Clamp(rate, 0.5m, 2.0m), response_format: "mp3" }`.
   - Returns `audio/mpeg` (or upstream `Content-Type` if `audio/*`) byte stream to client. Returns `502` with clean sanitized error message if upstream fails.
5. **Speech-to-Text Proxy (`TranscribeAsync`):**
   - Accepts `multipart/form-data` (`IFormFile audio`, optional `string? language`) on `POST /api/voice/transcribe` (`.DisableAntiforgery()` matching `AttachmentEndpoints`, with `MaxTranscribeBytes = 25 MB` check).
   - Validates content-type starts with `audio/` or `video/webm` (Chrome `MediaRecorder` sometimes tags WebM audio as `video/webm`).
   - Resolves effective STT config. If `SttProvider == "browser"`, returns `400`. Requires `SttBaseUrl`.
   - Builds `{trimmedBaseUrl}/audio/transcriptions` (avoiding duplicate suffix).
   - Forwards `MultipartFormDataContent` with `file` (`StreamContent`), `model` (`effectiveModel ?? "whisper-1"`), and optional `language`. Attaches `Authorization: Bearer <key>` if key is configured (optional for keyless local Faster-Whisper / Speaches / whisper.cpp!).
   - Parses `{ "text": "..." }` from JSON response and returns `TranscribeAudioResponse(text)`.

### Verification Tests (`api/Atrium.Api.Tests/VoiceEndpointsTests.cs`)
Add integration tests covering:
1. `GET`/`PUT /api/voice/config`: defaults to `"browser"`, persists encrypted keys (`HasTtsApiKey`/`HasSttApiKey` true, raw key never returned), clears keys via `ClearTtsApiKey`/`ClearSttApiKey`, rejects invalid provider/scheme.
2. Household AI Sharing: member using owner's shared AI config inherits owner's ElevenLabs/OpenAI-compatible voice config (`usingOwnerConfig == true`, `ttsBaseUrl == null`, `sttBaseUrl == null`) and can invoke `POST /api/voice/speak` & `POST /api/voice/transcribe` using mocked upstream HTTP handlers.
3. `POST /api/voice/speak`: ElevenLabs request sends `xi-api-key` and returns `audio/mpeg`; OpenAI-compatible works both with key and keyless (for local Kokoro/Piper); rejects `> 5000` chars with `400`.
4. `GET /api/voice/elevenlabs/voices`: parses mocked ElevenLabs JSON into sorted `ElevenLabsVoiceDto[]`.
5. `POST /api/voice/transcribe`: forwards multipart audio to mocked Whisper endpoint and returns `{ text }`; rejects empty or invalid content-type with `400`.

---

## Task 3 — Frontend Voice Helpers (`voiceHelpers.ts`), Client (`voiceClient.ts`), & Unified Hook (`useVoice.ts`)

### Files to Create / Modify
- **Modify:** `web/src/types/atrium.ts` (add `TtsProviderKind`, `SttProviderKind`, `VoiceConfig`, `ElevenLabsVoice`)
- **Create:** `web/src/lib/voiceHelpers.ts`
- **Create:** `web/src/lib/voiceClient.ts`
- **Create:** `web/src/lib/useVoice.ts`
- **Create:** `web/tests/voice-helpers.test.mjs`

### Exact Specifications
1. **`web/src/lib/voiceHelpers.ts` (pure TypeScript, unit-tested in Node):**
   - `prepareTextForSpeech(markdown: string): string`:
     - Strips fenced `explainer` / `svg` / code blocks (replaces code blocks with `" "` or brief pause).
     - Converts Markdown links `[text](url)` → `text`, images `![alt](url)` → `""`, wikilinks `[[Note|Display]]` → `Display` and `[[Note]]` → `Note`.
     - Strips heading `#`, blockquote `>`, bold/italic `*`/`_`, inline code backticks, and table pipes.
     - Cleans simple LaTeX delimiters (`$x + y$` → `x + y`, removes `\frac`, `\text`, etc. cleanly without reading raw backslashes).
     - Collapses excessive whitespace.
   - `chunkTextForSpeech(text: string, maxChunkChars = 220): string[]`:
     - Splits at sentence boundaries (`. `, `! `, `? `, `\n`), falling back to word boundaries for very long sentences so `window.speechSynthesis` never hits Chromium's ~15-second utterance cutoff.
   - `isBrowserSpeechRecognitionSupported(): boolean` & `isBrowserSpeechSynthesisSupported(): boolean`.
2. **`web/src/lib/voiceClient.ts`:**
   - `getVoiceConfig()`, `updateVoiceConfig(input)`
   - `listElevenLabsVoices()`
   - `fetchSpeechAudioBlob(input: { text: string; voiceOverride?: string | null; rateOverride?: number | null }, signal?: AbortSignal): Promise<Blob>` (uses `apiFetch` auth headers and returns `Blob`)
   - `transcribeAudioBlob(blob: Blob, language?: string | null): Promise<{ text: string }>` (uploads `FormData` with `audio` file)
3. **`web/src/lib/useVoice.ts`:**
   - Loads/accepts `voiceConfig: VoiceConfig | null`.
   - **TTS API:** `speak(markdownOrText: string, itemId: string, onDone?: () => void)`, `stopSpeaking()`, `speakingId: string | null`, `ttsLoadingId: string | null`, `ttsError: string | null`.
     - Cleans text with `prepareTextForSpeech`, chunks with `chunkTextForSpeech`.
     - `browser` mode: plays sequential `SpeechSynthesisUtterance` queue with `rate = voiceConfig.ttsRate` and matched voice; cancels cleanly on `stopSpeaking()` or unmount.
     - `elevenlabs` / `openai_compatible` mode: fetches audio blobs sequentially (or prefetches next chunk while current chunk plays!), plays via `HTMLAudioElement`, revokes `URL.createObjectURL` on finish/abort/unmount, and respects `AbortController` for instant barge-in.
   - **STT API:** `startListening(onFinalText: (text: string) => void)`, `stopListening()`, `isListening: boolean`, `interimText: string`, `sttBusy: boolean`, `sttError: string | null`.
     - `browser` mode: `SpeechRecognition` / `webkitSpeechRecognition` with `interimResults = true`, `lang = voiceConfig.sttLanguage || navigator.language`.
     - `openai_compatible` mode: requests `navigator.mediaDevices.getUserMedia({ audio: true })`, records via `MediaRecorder` (`audio/webm` fallback `audio/mp4`), stops mic tracks immediately on `stopListening()` or unmount, uploads blob to `transcribeAudioBlob`, and calls `onFinalText(res.text)`.
4. **`web/tests/voice-helpers.test.mjs`:**
   - Tests `prepareTextForSpeech` (Markdown links, wikilinks with/without alias, fenced code/explainer stripping, LaTeX cleanup, tables) and `chunkTextForSpeech` (sentence boundaries, long-sentence word split, empty input).

---

## Task 4 — Account Settings: Voice Configuration Card

### Files to Modify
- **Modify:** `web/src/components/AccountPage.tsx`
- **Modify:** `web/src/App.tsx` (load `voiceConfig` alongside `aiConfig` and pass down to `LearnWorkspace`, `ChatSidebar`, `NotesPage`, and `AccountPage`)
- **Modify:** `web/src/styles.css`

### Exact Specifications
1. Add a **Voice (Text-to-Speech & Dictation)** card inside the AI Settings section of `AccountPage.tsx`:
   - When `voiceConfig.usingOwnerConfig` is `true`, show a clear info banner (*"Using household owner's Voice API settings; speed and language are personal"*), hide API key/URL inputs, and keep Speed + Language editable.
   - **Read Aloud (TTS):**
     - Provider dropdown: `Free Browser Speech (No API Key)`, `ElevenLabs`, `OpenAI-Compatible (OpenAI / Kokoro / Piper)`.
     - Conditional fields:
       - `browser`: native browser voice `<select>` populated via `window.speechSynthesis.getVoices()` (listening to `voiceschanged`).
       - `elevenlabs`: API Key input (with masked "Configured" badge + Clear button), Model input (default `eleven_turbo_v2_5`), Voice ID `<select>` + **"Fetch Voices"** button (falls back to text input if voices not fetched yet).
       - `openai_compatible`: Base URL input (placeholder `https://api.openai.com/v1 or http://localhost:8880/v1`), optional API Key input, Model input (placeholder `tts-1` or `kokoro`), Voice input (placeholder `alloy`).
     - Speed slider (`0.5x`–`2.0x`) + **🔊 Test Voice** button (speaks *"Hello from Atrium. Your voice settings are ready."*).
   - **Dictation (STT):**
     - Provider dropdown: `Free Browser Dictation (No API Key)`, `OpenAI-Compatible Whisper (OpenAI / Groq / Local)`.
     - Conditional fields for `openai_compatible`: Base URL, optional API Key, Model (placeholder `whisper-1` or `whisper-large-v3-turbo`).
     - Optional Language input (e.g. `en`, `hu`, `de`, blank = auto) + **🎤 Test Mic** button showing live/transcribed snippet.
   - **Save Voice Settings** button calling `updateVoiceConfig(...)` and updating `App.tsx` state.

---

## Task 5 — App-Wide Voice Controls: `LearnWorkspace`, `ChatSidebar`, & `NotesPage`

### Files to Modify
- **Modify:** `web/src/components/LearnWorkspace.tsx`
- **Modify:** `web/src/components/ChatSidebar.tsx`
- **Modify:** `web/src/components/NotesPage.tsx`
- **Modify:** `web/src/components/MarkdownEditor.tsx` (if `insertTextAtCursor` wasn't added yet in 4A, add it here)
- **Modify:** `web/src/styles.css` (voice buttons, recording pulse indicator, Voice Mode active pill, trailing `@media (max-width: 767px)` 16px anti-zoom rules)

### Exact Specifications
1. **`LearnWorkspace.tsx`:**
   - **🎤 Dictate** button inside the right-hand chat composer (shows live recording state + `interimText` preview; clicking while recording stops and commits text into the composer).
   - **🔊 Listen / Stop** button on every assistant message in the chat pane, plus **🔊 Read Page / Stop** in the active textbook page header.
   - **🎙️ Voice Mode** toggle button in the chat header:
     - When enabled, tracks the latest completed assistant message ID (only triggers when streaming finishes, never mid-stream!).
     - Automatically calls `speak(assistantMessage.content, assistantMessage.id, () => { if (voiceModeRef.current) startListening(handleVoiceTurnTranscript); })`.
     - **Barge-in:** Typing in the composer, pressing Enter, or tapping the mic immediately calls `stopSpeaking()`.
     - In `handleVoiceTurnTranscript`, appends/submits the transcribed response cleanly (with a brief visual transcript banner so the user sees what was heard).
2. **`ChatSidebar.tsx`:**
   - **🎤 Dictate** button in the composer, **🔊 Listen / Stop** on assistant messages, and **🎙️ Voice Mode** toggle with identical auto-speak + barge-in behavior.
3. **`NotesPage.tsx`:**
   - **🎤 Dictate** button in the Markdown editor toolbar (disabled in read-only mode): inserts transcribed text directly at the current cursor via `editorRef.current?.insertTextAtCursor(text)`.
   - Clean up active speech/recording automatically when navigating away or unmounting.

---

## Final Verification Checklist (Milestone 4B)

Before opening a PR, run all checks and confirm 0 failures:
```bash
node scripts/check-suppressions.mjs
dotnet build -c Release -warnaserror api/Atrium.sln
dotnet test api/Atrium.sln --no-restore
npm --prefix web run typecheck && npm --prefix web run build
cd web && node --test tests/voice-helpers.test.mjs tests/knowledge-graph.test.mjs tests/learn-harness.test.mjs tests/learning-core.test.mjs tests/mobile-ui.test.mjs tests/note-citations.test.mjs tests/explainer-and-svg.test.mjs tests/note-wikilinks.test.mjs
```

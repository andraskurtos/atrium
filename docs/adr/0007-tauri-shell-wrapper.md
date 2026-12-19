# Tauri Wrapper for Desktop and Mobile Clients

Atrium is adding Tauri v2 native shells for Linux, macOS, iOS, and Android that bundle the existing SPA, with the web client unchanged in the browser PWA. The wrapper exists mainly to avoid running a full Chromium-based browser on desktop and to gain native filesystem access for a possible future Markdown **Vault** feature; it shares the local-first offline store from ADR 0006 behind a repository interface. Because a bundled SPA is a different origin from the self-hosted server, native clients authenticate with a bearer refresh token held in the OS keychain (server-side rotation and reuse detection reused), while the web client keeps its HttpOnly cookie flow and the server adds a CORS allowlist for the Tauri origins. Push notifications stay on Web Push in the installed PWA for now; the wrapper ships without notifications because APNs/FCM would require a paid Apple Developer Program account and a new server delivery channel. Distribution is personal-use only and costs nothing: free Apple ID provisioning for iOS (weekly re-sign from a Mac), sideloaded Android APK, locally built ad-hoc signed macOS app, and Linux AppImage/deb, with manual updates.

## Considered Options

- **PWA-only**: rejected as the end state — works offline via the shared store, but on desktop it still runs a browser engine and on iOS a PWA cannot access a user-visible folder, which blocks the deferred Vault.
- **Native rewrite per platform**: rejected — the SPA carries the whole UI; a wrapper keeps one codebase.
- **Loading the remote server URL in the wrapper webview**: rejected — an offline app must bundle its own shell; the API is called cross-origin.
- **Cross-origin cookie auth in the wrapper**: rejected in favour of native bearer tokens because of custom-scheme cookie quirks and CORS credential complexity.

## Consequences

- The server adds native-client auth endpoints that return the rotating refresh token in the response body (hash-only storage), plus CORS for the desktop/mobile shell origins.
- Wrapper v1 is offline + native shell only: no push, no auto-updater, no Vault, no App Store/TestFlight.
- The web client's auth and storage are accessed through small interfaces so the Tauri webview can swap in keychain-backed tokens.

# Self-Hosted Server Setup Guide

Atrium runs as a **single-origin self-hosted stack** in Docker containers — the built React PWA frontend, the `.NET 10` API, PostgreSQL 17 database, and an isolated Python Matplotlib `plot-runner` sidecar all run together via one setup, with zero CORS configuration and optional automatic HTTPS.

```mermaid
flowchart LR
    Browser["Browser / Installed PWA"]
    Proxy["Optional Caddy HTTPS\n(ports 80 / 443)"]
    App["Atrium Container (atrium-app)\nFrontend PWA + .NET 10 API\n(port 8080 internal)"]
    DB["PostgreSQL 17 Container\n(atrium_pgdata volume)"]
    Plot["Isolated Plot Runner\n(atrium-plot-runner, internal_plot net,\nread-only rootfs, no egress)"]

    Browser -- "HTTP / HTTPS" --> Proxy
    Proxy -- "Reverse proxy" --> App
    App -- "Default Docker network" --> DB
    App -- "internal_plot network (:8090)" --> Plot
```

---

## Part 1: One-Click Setup (Recommended)

Use [`scripts/setup-server.sh`](../scripts/setup-server.sh) on any Linux server (VPS, Raspberry Pi, homelab, or your local Linux/macOS machine with Docker).

### What the script does automatically
1. Checks for Docker Engine + Docker Compose v2 (and offers to install them automatically on Linux if missing).
2. Uses your current Atrium checkout (or clones the repo into `~/atrium`).
3. Generates a strong random 32-character `POSTGRES_PASSWORD` and a random `ATRIUM_JWT_SECRET` (`>= 32` chars), writing `.env` with `chmod 600` (preserving existing secrets on re-runs so your database volume and encrypted AI/voice keys are never invalidated).
4. Optionally enables **automatic HTTPS via Caddy** (Let's Encrypt) if you provide a domain name.
5. Builds the multi-stage Docker images (`atrium` React PWA + `.NET 10` API, and `atrium-plot-runner` sandboxed Python Matplotlib sidecar) and starts `postgres`, `plot-runner`, `atrium` (and optional `caddy`).
6. Verifies both `/api/health` (`{"status":"ok","database":"connected"}`) and the frontend PWA (`/`) are responding cleanly.

### Run from a cloned repository
```bash
git clone git@github.com:andraskurtos/atrium.git
cd atrium
./scripts/setup-server.sh
```

### Non-interactive / automated examples
**Local / LAN / Tailscale / Cloudflare Tunnel (HTTP on port 5000):**
```bash
./scripts/setup-server.sh -y --port 5000
```

**Public VPS with automatic HTTPS (Let's Encrypt via Caddy):**
```bash
./scripts/setup-server.sh -y --domain atrium.example.com
```

Run `./scripts/setup-server.sh --help` to see all options (`--dir`, `--branch`, `--bind`, `--skip-docker-install`, etc.).

---

## Part 2: Manual Setup (Step-by-Step)

### Prerequisites
- [Docker Engine](https://docs.docker.com/engine/install/) + Docker Compose v2 (`docker compose`)
- `git`

### Steps
1. **Clone the repository:**
   ```bash
   git clone git@github.com:andraskurtos/atrium.git
   cd atrium
   ```

2. **Create and lock down `.env`:**
   ```bash
   cp .env.example .env
   chmod 600 .env
   ```
   Edit `.env` and set:
   - `POSTGRES_PASSWORD`: strong alphanumeric password (e.g. `openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | head -c 32`)
   - `ATRIUM_JWT_SECRET`: **required in Production** (`>= 32` random chars, e.g. `openssl rand -base64 48`). Also derives the AES-GCM key for encrypted AI provider, web-search, and voice API keys.
   - `API_PORT`: host port to serve Atrium on (default `5000`)
   - `ATRIUM_DOMAIN` *(optional)*: your domain if enabling automatic HTTPS with Caddy (also set `API_BIND_ADDRESS=127.0.0.1` so raw port `5000` is not exposed publicly)
   - `ATRIUM_UPLOADS_PATH` *(optional)*: host directory for uploaded PDFs, images, sketches, plots, and chat attachments (defaults to the `atrium_uploads` Docker volume). If using a host directory, make it writable by UID `1654`: `sudo chown -R 1654:1654 /srv/atrium/uploads`.

3. **Build and start the containers:**
   - **Local / LAN / Tunnel (Frontend + API + PostgreSQL + Plot Runner):**
     ```bash
     docker compose up -d --build
     ```
   - **With automatic HTTPS (Caddy + Frontend + API + PostgreSQL + Plot Runner):**
     ```bash
     docker compose --profile https up -d --build
     ```

4. **Verify Atrium is running:**
   ```bash
   curl -s http://127.0.0.1:5000/api/health
   # Expected: {"status":"ok","database":"connected","timestamp":"..."}
   ```
   Then open `http://localhost:5000` (or `https://<your-domain>`) in your browser to create the initial Owner account.

---

## Part 3: HTTPS & Remote Access Options

For installing Atrium as a **PWA** on mobile/desktop outside `localhost` (and for microphone/STT Web APIs on iOS/Android), serve Atrium over **HTTPS**.

### Option A: Localhost / Home LAN (Fastest)
- Leave `ATRIUM_DOMAIN` blank and run `docker compose up -d --build`.
- Open `http://localhost:5000` on the host machine (or `http://<server-lan-ip>:5000` on your local network).

### Option B: Built-in Automatic HTTPS with Caddy (Public VPS + Domain)
1. Point a DNS `A` (and/or `AAAA`) record for your domain (e.g. `atrium.example.com`) to your server's public IP.
2. Open TCP ports `80` and `443` in your firewall (e.g. `sudo ufw allow 80,443/tcp`). Keep ports `5000` and `5433` closed.
3. Run `./scripts/setup-server.sh --domain atrium.example.com` (or set `ATRIUM_DOMAIN=atrium.example.com` and `API_BIND_ADDRESS=127.0.0.1` in `.env` and run `docker compose --profile https up -d --build`).

Caddy automatically obtains and renews Let's Encrypt TLS certificates using [`deploy/Caddyfile`](../deploy/Caddyfile).

### Option C: Zero Open Ports (Tailscale Serve or Cloudflare Tunnel)
Ideal for a home server or Raspberry Pi behind NAT — no port forwarding required:
- Run `./scripts/setup-server.sh -y --bind 127.0.0.1 --port 5000` so Atrium listens only on loopback.
- **Tailscale Serve** (private HTTPS accessible only from your Tailscale devices):
  ```bash
  tailscale serve --bg http://127.0.0.1:5000
  ```
- **Cloudflare Tunnel** (public HTTPS on your domain): point a tunnel hostname to `http://127.0.0.1:5000`.

### Option D: Existing Reverse Proxy (Nginx / Traefik)
Set `API_BIND_ADDRESS=127.0.0.1` and proxy HTTPS traffic to `http://127.0.0.1:5000`. Atrium enables ASP.NET Core `ForwardedHeaders` (`X-Forwarded-For`, `X-Forwarded-Proto`) when `Atrium__TrustForwardedHeaders=true` (default in Docker Compose).

> **Streaming note:** AI chat and Learn workspace endpoints stream Server-Sent Events (SSE). Disable proxy buffering on `/api/chat` and `/api/learn` (`proxy_buffering off;` in Nginx) for smooth token streaming.

```nginx
server {
    listen 443 ssl http2;
    server_name atrium.example.com;

    client_max_body_size 50M;

    location / {
        proxy_pass http://127.0.0.1:5000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;
        proxy_read_timeout 300s;
    }
}
```

---

## Part 4: Day-2 Operations & Maintenance

Run these commands inside your Atrium directory (add `--profile https` when using Caddy):

| Task | Command |
| :--- | :--- |
| Safe upgrade (backup + pull + rebuild + health check) | `./scripts/update.sh` (or `npm run update`) |
| Check container status | `docker compose ps` |
| Stream live logs | `docker compose logs -f atrium postgres plot-runner` |
| Verified backup (DB + uploads + checksums) | `./scripts/backup.sh` (or `npm run backup`) — see [backups-and-restore.md](./engineering/backups-and-restore.md) |
| Verified restore | `./scripts/restore.sh --latest` (or `npm run restore -- --latest`) |
| Restart containers | `docker compose restart` |
| Stop containers (keeps DB & upload volumes) | `docker compose down` |

---

## Native Clients (CORS allowlist & native auth)

Native desktop/mobile clients (Tauri webview origins differ per platform, e.g. `tauri://localhost`, `http://tauri.localhost`, `https://tauri.localhost`) use the bearer-token native auth endpoints (`POST /api/auth/native/login`, `/api/auth/native/refresh`, `/api/auth/native/logout`), which return the rotating refresh token in the response body and never set cookies. The web cookie + CSRF flow is unchanged.

The CORS allowlist is empty by default (no CORS headers are emitted). Add the webview origins you use to enable cross-origin bearer requests; credentials/cookies are never allowed (`Access-Control-Allow-Origin` is only echoed for allowlisted origins; allowed headers are `Authorization` and `Content-Type`):

| Variable | Default | Notes |
| :--- | :--- | :--- |
| `Atrium__Cors__AllowedOrigins__0` | *(empty)* | Docker Compose maps `ATRIUM_CORS_ALLOWED_ORIGINS` here (comma-separated origins are accepted). Additional origins can be supplied as `Atrium__Cors__AllowedOrigins__1`, `__2`, … |

### Tauri Wrapper (Linux, macOS, iOS & Android)

The wrapper lives in `src-tauri/` at the repository root. It bundles the built SPA from `web/dist` and calls the Atrium API cross-origin with a bearer access token in memory and the rotating refresh token stored in the OS keychain (`keyring` service `atrium`, account `refresh-token`: macOS/iOS Apple Keychain, Linux Secret Service via gnome-keyring/KWallet, Android Keystore-encrypted SharedPreferences). All platforms share the same bundle id `dev.atrium.app`, the same native auth endpoints, and the same offline mirror/outbox behaviour as the PWA. No Web Push, Vault, or auto-updater is included.

**1. Allow the webview origin(s) on the server.** The app needs CORS on the Atrium server; set in the server `.env` (the origins Tauri uses differ by platform — Linux/macOS/iOS use `tauri://localhost`, Android/Windows use `http://tauri.localhost` or `https://tauri.localhost`):

```bash
ATRIUM_CORS_ALLOWED_ORIGINS=tauri://localhost,http://tauri.localhost,https://tauri.localhost
```

For local development (`tauri dev`) the webview loads the Vite dev server, so add its origin too: `ATRIUM_CORS_ALLOWED_ORIGINS=http://localhost:5173,tauri://localhost,http://tauri.localhost,https://tauri.localhost`. The API reads `ATRIUM_CORS_ALLOWED_ORIGINS` directly and `npm run dev` also maps it from `.env` to `Atrium__Cors__AllowedOrigins__0`; if you start the API with a bare `dotnet watch`, it does not load `.env`, so export `ATRIUM_CORS_ALLOWED_ORIGINS` in that shell first. Without a matching CORS allowlist the Tauri webview's cross-origin `/api/*` calls are blocked and the app shows "API offline" even though the API is running.

**2. Point the app at your server.** The base URL is resolved in this order:

1. runtime `ATRIUM_SERVER_URL` environment variable (desktop launches),
2. `config.json` (`{"serverUrl":"https://atrium.example.com"}`) in the Tauri app config directory — `~/.config/dev.atrium.app/config.json` on Linux, `~/Library/Application Support/dev.atrium.app/config.json` on macOS,
3. `ATRIUM_SERVER_URL` supplied at **build time** (baked into mobile builds via `option_env!`; required for iOS/Android since device builds have no launch environment),
4. default `http://127.0.0.1:5000`.

```bash
ATRIUM_SERVER_URL=https://atrium.example.com ./Atrium_0.1.0_amd64.AppImage
```

For mobile builds always pass `ATRIUM_SERVER_URL=https://atrium.example.com` (or your `http://` LAN URL) on the build command; the value is compiled into the wrapper. Prefer HTTPS (especially on iOS, which enforces App Transport Security for plain HTTP by default).

Sign-in uses the native auth endpoints (`POST /api/auth/native/login` → refresh token stored in the OS keychain; `/api/auth/native/refresh` rotates it; `/api/auth/native/logout` revokes the session family). First-time owner setup and invite registration still use the browser PWA; afterwards sign in from the app. After one online sign-in the offline mirror and session marker behave identically to the PWA.

#### Desktop (Linux & macOS)

**Build on Linux** (Rust toolchain, `webkit2gtk-4.1`, `gtk3`, `libsoup3`; AppImage/deb tooling is downloaded by the Tauri CLI on first bundle):

```bash
npm --prefix web run build
cd src-tauri && npm install && npm run tauri build
```

Outputs: `src-tauri/target/release/bundle/deb/atrium_0.1.0_amd64.deb` and `src-tauri/target/release/bundle/appimage/Atrium_0.1.0_amd64.AppImage`. `tauri.linux.conf.json` selects the `deb` and `appimage` targets. The window applies a 1.25 webview zoom by default (matching the 125% browser zoom the UI is tuned for); override with `ATRIUM_UI_ZOOM` (valid range 0.5–3.0).

**Build on macOS** (Xcode Command Line Tools + Rust; locally built ad-hoc signed app, no notarization and no Apple Developer membership):

```bash
npm --prefix web run build
cd src-tauri && npm install && npm run tauri build
```

`tauri.macos.conf.json` selects the `app` and `dmg` targets with ad-hoc signing (`signingIdentity: "-"`). Outputs: `src-tauri/target/release/bundle/macos/Atrium.app` and `src-tauri/target/release/bundle/dmg/Atrium_0.1.0_<arch>.dmg`. Finder may show the app as locally built; open it directly (right-click → Open if Gatekeeper prompts). This build step must be run on a Mac — it cannot be cross-compiled or verified from Linux.

#### Android (sideloaded debug/release APK, no Play account)

Prerequisites on the build machine: JDK (`JAVA_HOME`), Android SDK Platform + Platform-Tools + Build-Tools + NDK (`ANDROID_HOME`/`NDK_HOME`), and Rust (the Tauri CLI installs the Android Rust targets on first init). The generated Android project is committed at `src-tauri/gen/android/` (`tauri.android.conf.json` sets `minSdkVersion: 24`), with build outputs, `local.properties`, `keystore.properties`, and bundled `.so`/asset files ignored; do not commit your keystore or `keystore.properties`. If you regenerate it, run `npm run android:init` and re-apply the release signing block in `gen/android/app/build.gradle.kts` (documented below).

**Debug APK** (signed with the Android debug key, cleartext HTTP allowed, good for first device test):

```bash
cd src-tauri && npm install
ATRIUM_SERVER_URL=https://atrium.example.com npm run android:build:debug
adb install -r gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk
```

**Release APK with a self-signed keystore** (zero-cost sideloading, no Play Console):

```bash
keytool -genkeypair -v -keystore ~/.android/atrium-release.jks -alias atrium -keyalg RSA -keysize 2048 -validity 10000
cat > src-tauri/gen/android/keystore.properties <<'EOF'
storeFile=/home/you/.android/atrium-release.jks
keyAlias=atrium
password=YOUR_KEYSTORE_PASSWORD
EOF
chmod 600 src-tauri/gen/android/keystore.properties
cd src-tauri
ATRIUM_SERVER_URL=https://atrium.example.com npm run android:build:apk
adb install -r gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk
```

Keep `~/.android/atrium-release.jks` and its password backed up and stable: Android only accepts an in-place update over the same `dev.atrium.app` application id when signed with the same key. Release builds set `usesCleartextTraffic=false`; use an HTTPS server URL, or for a plain HTTP LAN server set `manifestPlaceholders["usesCleartextTraffic"] = "true"` in the release build type (or use the debug APK). No Play Console, Play Services, or account is required — the APK is sideloaded directly over USB/ADB or copied to the device.

**How keychain auth and offline sync behave on Android:** the Rust keychain commands use `android-native-keyring-store` + `keyring-core` on `target_os = "android"` (Tauri/tao initializes `ndk-context`), storing the refresh token in SharedPreferences encrypted with a key held by the Android Keystore — the token survives app restarts and is sent only to `/api/auth/native/*`. Notes/calendar reads/writes use the same IndexedDB mirror, outbox, conflict resolution, and pull-on-reconnect sync engine as the PWA. Push notifications are not available in the wrapper (Web Push stays in the installed PWA).

#### iOS (free Apple ID personal team, weekly re-sign)

Prerequisites on the Mac: Xcode, an Apple ID added in **Xcode → Settings → Accounts** (no paid membership), a connected and trusted iPhone/iPad, Rust, and Node. `tauri.ios.conf.json` sets iOS 15.0; the development team is supplied per build with `APPLE_DEVELOPMENT_TEAM` (10-character personal team id from Xcode → Settings → Accounts) and is never committed. The Xcode project in `src-tauri/gen/apple/` is generated on the Mac on first init by `tauri ios init` (this command is macOS-only).

**First build and install** (creates `gen/apple` if needed; the script also runs `ios init`):

```bash
cd src-tauri && npm install
npm run ios:init
ATRIUM_SERVER_URL=https://atrium.example.com \
APPLE_DEVELOPMENT_TEAM=ABCDE12345 \
npm run tauri -- ios run "My iPhone"
```

**Weekly re-sign and reinstall (one line, keeps local app data):**

```bash
ATRIUM_SERVER_URL=https://atrium.example.com APPLE_DEVELOPMENT_TEAM=ABCDE12345 ./scripts/ios-resign.sh "My iPhone"
```

`scripts/ios-resign.sh` checks macOS and the two environment variables, runs `tauri ios init` on first use, then `tauri ios run --no-watch` (debug build + development export) which installs the `.app` via `xcrun devicectl device install app` over the same bundle id `dev.atrium.app` and launches it. Because the bundle id is unchanged and the app is not uninstalled, the on-device app container (the offline notes/calendar mirror and outbox) is preserved; the Apple Keychain item (service `atrium`, account `refresh-token`, via `keyring`'s `apple-native` store) persists across re-signs/reinstalls as well, so you normally stay signed in. If a reinstall does drop the keychain item, sign in again: queued outbox mutations remain in the container and replay for the same user, and the server re-populates anything missing. Deleting the app wipes local-only state — the server is the source of truth.

**Free personal-team limitations (honest list):** the development provisioning profile expires after **7 days**, at which point the app stops launching until you run the re-sign command again (the same command refreshes the profile); there is **no TestFlight, no App Store submission, no APNs/push notifications**, and no iCloud/enterprise entitlements; a free Apple ID is limited by Apple to a few app ids and registered devices per rolling 7 days; builds and re-signing require a Mac with Xcode and the device connected/paired. The wrapper is personal-testing only.

**How keychain auth and offline sync behave on iOS:** the same keychain commands use `keyring` with the `apple-native` feature (iOS Keychain), and the same SPA offline layer (IndexedDB mirror/outbox/conflict resolution) runs in the WKWebView. After one online sign-in, notes and standalone calendar events are readable/writable offline and sync on reconnect/foreground/manual sync, identical to the PWA. No native push; Web Push remains available in the installed PWA.

#### Verification checklist

The iOS device flow cannot be built or run without macOS/Xcode, and the Android APK requires an Android SDK/NDK toolchain that is not present on a plain Linux dev box; the repository checks here verify configuration and the shared web/Rust code (`cargo check`, Node config tests), not device installs. On a machine/device with the toolchain, verify:

- [ ] **iOS** — `ios run` from the Mac installs on the device with the free personal team; app launches, sign-in succeeds via `/api/auth/native/login`, and after force-quit/relaunch you are still signed in (Keychain token).
- [ ] **iOS** — enable Airplane Mode, open the app from cached data, create/edit/delete a **Note** and a standalone calendar event, see the pending/offline indicator; force-quit and relaunch offline and confirm the mirror/outbox survive.
- [ ] **iOS** — re-enable connectivity; sync runs (boot/foreground/online/manual) and the server shows the changes. Run `./scripts/ios-resign.sh` after the 7-day profile expiry and confirm the app still has the same local notes/outbox and session over `dev.atrium.app`.
- [ ] **Android** — `adb install -r` the debug and self-signed release APKs; sign-in succeeds and survives an app restart (Android Keystore-backed token). Repeat the Airplane Mode offline notes/calendar write, offline relaunch, and reconnect sync checks; confirm the release APK updates in place over the same signing key.
- [ ] **Both** — offline-only features (AI chat, Learn/quizzes, university, email, knowledge graph, recipes, attachments/sketches, recurring-event editing) show the needs-connection state while offline, and push notifications are absent from the wrapper (PWA Web Push unchanged). If anything fails, capture `adb logcat` (Android) or Safari Web Inspector console (iOS) and the Tauri build output.

---

## Push Notifications (Web Push / VAPID)

Push notifications use a self-hosted VAPID key pair (no FCM/APNs). Set these on the `atrium` container (or in `appsettings`):

| Variable | Default | Notes |
| :--- | :--- | :--- |
| `Atrium__Push__VapidPublicKey` | *(empty)* | Base64url P-256 public key; served to authenticated clients by `GET /api/push/public-key`. |
| `Atrium__Push__VapidPrivateKey` | *(empty)* | Base64url private key; never leaves the server. |
| `Atrium__Push__VapidSubject` | `mailto:admin@example.com` | Contact subject sent in VAPID headers. Must be a real `mailto:`/`https://` value — Apple's push service rejects `.local` subjects (`403 BadJwtToken`). |
| `Atrium__Push__EnableDispatcher` | `true` | Set to `false` to disable the background `NotificationDispatcher` worker (for tests or maintenance) while keeping the push endpoints available. |

Generate a key pair once and keep it stable (rotating keys invalidates existing device subscriptions). When the keys are unset, the API reports `enabled: false` and push endpoints skip sending. iOS delivers Web Push only when the PWA is installed to the Home Screen, and HTTPS is required on all platforms.

---

## Troubleshooting

### Status pill shows `API online · Postgres unreachable` (`503`)
Check `docker compose logs postgres atrium`. If you edited `POSTGRES_PASSWORD` in `.env` after the `atrium_pgdata` volume was already initialized, PostgreSQL keeps the original password stored inside the volume. Either restore the previous password in `.env` or update it inside Postgres (`ALTER USER atrium WITH PASSWORD '...';`).

### Startup fails with JWT signing key error
In `Production` mode, `AuthOptions.ValidateForEnvironment` requires `ATRIUM_JWT_SECRET` (mapped to `Atrium__Auth__JwtSigningKey`) to be at least 32 characters. Generate one with `openssl rand -base64 48`, set it in `.env`, and keep a secure backup of `.env` (stored AI and voice API keys are encrypted with a key derived from this secret).

### Plot generation (`render_plot`) fails or returns unavailable
Check `docker compose logs plot-runner`. The `atrium-plot-runner` container runs on an internal-only Docker network (`internal_plot`) with a read-only filesystem, dropped Linux capabilities, and strict memory/PID limits. Confirm `atrium-plot-runner` is healthy and `Atrium__PlotRunner__Mode=sidecar` is set on the `atrium` container.

### Port `5000` is already in use
Re-run `./scripts/setup-server.sh --port 8080` (or change `API_PORT=8080` in `.env` and run `docker compose up -d`).

### Caddy fails to obtain a TLS certificate
Confirm that:
1. Your domain's DNS `A`/`AAAA` record resolves to this server's public IP.
2. Both TCP ports `80` and `443` are open in your server firewall and cloud security group.
3. Check details with `docker compose --profile https logs caddy`.

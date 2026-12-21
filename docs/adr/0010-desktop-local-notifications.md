# Desktop Local Notifications Without Remote Push

Desktop Tauri notifications are delivered by a client-side scheduler using the pure TypeScript **Notification Trigger** rules ported in the foundation spec, not by a remote push service. The app keeps a tray/background lifecycle (close-to-tray by default, opt-in autostart) with a Rust heartbeat that drives tick evaluation and background sync; the SPA evaluates the six trigger types against local data and fires OS notifications through the Tauri notification plugin with dedup keys mirroring the server's per-trigger/item/schedule-tick semantics. Standalone Mode evaluates the four local-data triggers (calendar alerts, deadlines, exam risk, study-next); Connected Mode additionally pulls server-produced Notification records (email digest, agent proposal — the server's notification table already carries trigger type, dedup key, title, body, and target URL) through a per-user device feed endpoint on background sync, and delivers them locally with the same dedup discipline. Clicking a notification focuses the window and routes to its target. No notifications fire once the app is fully quit, and mobile push (APNs/FCM) remains out of scope; PWA Web Push is unchanged.

## Considered Options

- **Remote push to desktop (APNs/FCM/Web Push)**: rejected for now — desktop Web Push is unreliable and APNs/FCM need third-party services or paid accounts; a local scheduler covers the personal/standalone case.
- **Server-only notification generation delivered by persistent WebSocket push**: rejected — requires inbound connectivity/reconnection machinery and duplicates trigger logic that must run locally anyway for Standalone Mode.
- **Delivering desktop notifications through the installed PWA**: rejected — the desktop Tauri app should not depend on a browser PWA being installed/running.
- **Client-side evaluation only for all triggers**: not possible for email digest and agent proposals, which need server-held email/agent state — hence the pulled server device feed for those two.

## Consequences

- The app must stay running (tray/background) to notify; closing/quit stops notifications.
- Server gains a device-scoped notification feed endpoint for Connected Mode; existing Web Push delivery and triggers are untouched.
- Dedup/delivered state is device-local; the same logical notification may also arrive on the PWA via Web Push, which is acceptable.
- Desktop-only (Linux/macOS); mobile notifications remain deferred.

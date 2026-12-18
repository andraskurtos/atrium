# Self-Hosted Web Push (VAPID) for PWA Notifications

Atrium is a self-hosted, single-tenant app, so push notifications are delivered via Web Push with a locally generated VAPID key pair rather than Firebase Cloud Messaging or Apple Push Notification service. This keeps notification delivery fully self-contained (no Google/Apple account, no third-party data path).

## Considered Options

- **FCM / APNs**: rejected — external accounts, telemetry, and a non-self-hosted delivery path that conflicts with Atrium's private-by-design posture.
- **Native app + APNs**: rejected as out of scope for a PWA-only client.

## Consequences

- iOS Web Push is delivered only when the user has installed the PWA to the Home Screen (standalone); tab-only users receive no push on iOS. There is no web-push workaround for this.
- VAPID keys must be regenerated and re-published if rotated; subscriptions are tied to the key pair.

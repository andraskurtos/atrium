import { resolveNotificationRoute } from './notificationRoutes.ts';

export const PUSH_SUBSCRIPTION_STORAGE_KEY = 'atrium.pushSubscriptionId';
export const PUSH_DEVICE_LABEL_STORAGE_KEY = 'atrium.pushDeviceLabel';
export const DEFAULT_DEVICE_LABEL = 'This device';

export interface PushSubscriptionJsonLike {
  endpoint?: string;
  keys?: Record<string, string>;
}

export interface PushSubscriptionPayload {
  endpoint: string;
  p256dh: string;
  auth: string;
  deviceLabel: string;
}

export interface PushSubscriptionSummary {
  id: string;
  deviceLabel: string;
}

export interface PushDeviceRow {
  id: string;
  deviceLabel: string;
  isCurrent: boolean;
  canRemove: boolean;
}

/**
 * Pure projection of the server's subscription list for the per-device management
 * UI: marks the current device and allows removing every other registered device.
 */
export function listPushDeviceRows(
  subscriptions: readonly PushSubscriptionSummary[],
  currentSubscriptionId: string | null,
): PushDeviceRow[] {
  return subscriptions.map((subscription) => {
    const isCurrent = Boolean(currentSubscriptionId) && subscription.id === currentSubscriptionId;
    return {
      id: subscription.id,
      deviceLabel: subscription.deviceLabel || DEFAULT_DEVICE_LABEL,
      isCurrent,
      canRemove: !isCurrent,
    };
  });
}

export interface PushSupportInput {
  hasNotification: boolean;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
}

export interface PushSupportDescription {
  supported: boolean;
  reason: string | null;
}

export type PermissionStep = 'request' | 'subscribe' | 'blocked';

export function decodeVapidPublicKey(base64Url: string): Uint8Array<ArrayBuffer> {
  const normalized = base64Url.trim();
  if (!normalized) {
    throw new Error('VAPID public key is empty.');
  }
  const standard = normalized.replace(/-/g, '+').replace(/_/g, '/');
  const padded = standard.padEnd(standard.length + ((4 - (standard.length % 4)) % 4), '=');
  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    throw new Error('VAPID public key is not valid base64url.');
  }
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function buildPushSubscriptionPayload(
  json: PushSubscriptionJsonLike | null | undefined,
  deviceLabel: string,
): PushSubscriptionPayload {
  const endpoint = (json?.endpoint ?? '').trim();
  if (!endpoint) {
    throw new Error('Push subscription is missing its endpoint.');
  }
  const p256dh = (json?.keys?.p256dh ?? '').trim();
  const auth = (json?.keys?.auth ?? '').trim();
  if (!p256dh || !auth) {
    throw new Error('Push subscription is missing encryption keys.');
  }
  const label = deviceLabel.trim() || DEFAULT_DEVICE_LABEL;
  return { endpoint, p256dh, auth, deviceLabel: label };
}

export function resolveNotificationClickUrl(data: unknown, origin: string): string {
  const base = origin.replace(/\/+$/, '');
  const baseOrigin = new URL(base).origin;
  let raw = '';
  if (typeof data === 'string') {
    raw = data;
  } else if (data && typeof data === 'object') {
    const { url, triggerType } = data as { url?: unknown; triggerType?: unknown };
    if (typeof url === 'string') {
      raw = url.trim();
    }
    // Runtime source of truth is the backend-supplied payload `url`; the trigger
    // mapping is a client-side fallback when only the trigger type is present.
    if (!raw && typeof triggerType === 'string') {
      raw = resolveNotificationRoute(triggerType);
    }
  }
  if (!raw) {
    return `${base}/`;
  }
  try {
    if (raw.startsWith('#')) {
      return `${base}/${raw}`;
    }
    const resolved = raw.startsWith('/') ? new URL(raw, `${base}/`) : new URL(raw);
    return resolved.origin === baseOrigin ? resolved.href : `${base}/`;
  } catch {
    return `${base}/`;
  }
}

export function isIosStandaloneRequired(userAgent: string, standalone: boolean): boolean {
  if (standalone) {
    return false;
  }
  const isIos =
    /iPad|iPhone|iPod/.test(userAgent) ||
    (/Macintosh/.test(userAgent) && /Mobile/.test(userAgent));
  return isIos;
}

export function describePushSupport(input: PushSupportInput): PushSupportDescription {
  if (!input.hasNotification) {
    return { supported: false, reason: 'This browser does not support notifications.' };
  }
  if (!input.hasServiceWorker) {
    return { supported: false, reason: 'This browser does not support service workers.' };
  }
  if (!input.hasPushManager) {
    return { supported: false, reason: 'This browser does not support push messaging.' };
  }
  return { supported: true, reason: null };
}

export function nextPermissionStep(permission: string): PermissionStep {
  if (permission === 'granted') {
    return 'subscribe';
  }
  if (permission === 'default') {
    return 'request';
  }
  return 'blocked';
}

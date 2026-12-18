import { apiFetch, ApiError } from '../account/authClient';
import {
  DEFAULT_DEVICE_LABEL,
  PUSH_DEVICE_LABEL_STORAGE_KEY,
  PUSH_SUBSCRIPTION_STORAGE_KEY,
  buildPushSubscriptionPayload,
  decodeVapidPublicKey,
  describePushSupport,
  isIosStandaloneRequired,
  nextPermissionStep,
  type PushSubscriptionPayload,
} from './pushHelpers';

export interface PushPublicKeyResponse {
  enabled: boolean;
  publicKey: string | null;
}

export interface PushSubscriptionRecord {
  id: string;
  deviceLabel: string;
  createdAt: string;
  updatedAt: string;
}

export interface TestPushResult {
  enabled: boolean;
  subscriptionCount: number;
  sent: number;
  removed: number;
  failed: number;
}

export interface PushState {
  supported: boolean;
  supportReason: string | null;
  permission: NotificationPermission | 'unsupported';
  standalone: boolean;
  iosNeedsInstall: boolean;
  serverEnabled: boolean;
  publicKey: string | null;
  subscriptionId: string | null;
  deviceLabel: string;
  browserSubscribed: boolean;
  subscriptions: PushSubscriptionRecord[];
}

function browserSupportInput() {
  const hasWindow = typeof window !== 'undefined';
  const hasNotification = hasWindow && 'Notification' in window;
  const hasServiceWorker =
    typeof navigator !== 'undefined' && 'serviceWorker' in navigator && navigator.serviceWorker !== undefined;
  const hasPushManager = hasWindow && 'PushManager' in window;
  return { hasNotification, hasServiceWorker, hasPushManager };
}

function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const matchMedia = typeof window.matchMedia === 'function' ? window.matchMedia('(display-mode: standalone)') : null;
  const standaloneNavigator = navigator as Navigator & { standalone?: boolean };
  return Boolean(matchMedia?.matches) || standaloneNavigator.standalone === true;
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Storage may be unavailable in private browsing; subscription still works for this session.
  }
}

function readSubscriptionId(): string | null {
  return readStorage(PUSH_SUBSCRIPTION_STORAGE_KEY);
}

function readDeviceLabel(): string {
  return readStorage(PUSH_DEVICE_LABEL_STORAGE_KEY) ?? '';
}

export async function getPushPublicKey(): Promise<PushPublicKeyResponse> {
  return apiFetch<PushPublicKeyResponse>('/api/push/public-key', { method: 'GET' });
}

export async function listPushSubscriptions(): Promise<PushSubscriptionRecord[]> {
  return apiFetch<PushSubscriptionRecord[]>('/api/push/subscriptions', { method: 'GET' });
}

export async function createPushSubscription(
  payload: PushSubscriptionPayload,
): Promise<PushSubscriptionRecord> {
  return apiFetch<PushSubscriptionRecord>('/api/push/subscriptions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deletePushSubscription(id: string): Promise<void> {
  await apiFetch<void>(`/api/push/subscriptions/${id}`, { method: 'DELETE' });
}

export async function sendTestPush(): Promise<TestPushResult> {
  return apiFetch<TestPushResult>('/api/push/test', { method: 'POST' });
}

async function getBrowserSubscription(): Promise<PushSubscription | null> {
  const input = browserSupportInput();
  if (!input.hasServiceWorker || !input.hasPushManager) {
    return null;
  }
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) {
    return null;
  }
  return registration.pushManager.getSubscription();
}

export async function loadPushState(): Promise<PushState> {
  const input = browserSupportInput();
  const support = describePushSupport(input);
  const permission: NotificationPermission | 'unsupported' = input.hasNotification
    ? Notification.permission
    : 'unsupported';
  const standalone = isStandaloneDisplay();
  const iosNeedsInstall = isIosStandaloneRequired(
    typeof navigator !== 'undefined' ? navigator.userAgent : '',
    standalone,
  );

  let serverEnabled = false;
  let publicKey: string | null = null;
  try {
    const response = await getPushPublicKey();
    serverEnabled = response.enabled && Boolean(response.publicKey);
    publicKey = response.publicKey;
  } catch {
    // Leave defaults (disabled) when the endpoint cannot be reached.
  }

  let subscriptionId = readSubscriptionId();
  let browserSubscribed = false;
  if (support.supported && permission === 'granted') {
    try {
      const browserSubscription = await getBrowserSubscription();
      browserSubscribed = browserSubscription !== null;
    } catch {
      browserSubscribed = false;
    }
  }

  // Reconcile stale local identifiers and list all devices for per-device management.
  let subscriptions: PushSubscriptionRecord[] = [];
  try {
    subscriptions = await listPushSubscriptions();
    if (subscriptionId && !subscriptions.some((item) => item.id === subscriptionId)) {
      subscriptionId = null;
      writeStorage(PUSH_SUBSCRIPTION_STORAGE_KEY, null);
    }
  } catch {
    // Keep the stored id and empty list if the list cannot be fetched.
  }

  return {
    supported: support.supported,
    supportReason: support.reason,
    permission,
    standalone,
    iosNeedsInstall,
    serverEnabled,
    publicKey,
    subscriptionId,
    deviceLabel: readDeviceLabel() || DEFAULT_DEVICE_LABEL,
    browserSubscribed,
    subscriptions,
  };
}

/**
 * Explicit user-gesture flow: requests notification permission (only when called
 * from a click/tap), subscribes the device through the service-worker push
 * manager, and registers the subscription with the Atrium backend.
 */
export async function enablePush(deviceLabelInput?: string): Promise<PushSubscriptionRecord> {
  const input = browserSupportInput();
  const support = describePushSupport(input);
  if (!support.supported) {
    throw new Error(support.reason ?? 'Push notifications are not supported in this browser.');
  }

  const step = nextPermissionStep(Notification.permission);
  if (step === 'blocked') {
    throw new Error('Notifications are blocked for this site. Allow them in your browser settings first.');
  }
  if (step === 'request') {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      throw new Error('Notification permission was not granted.');
    }
  }

  const keyResponse = await getPushPublicKey();
  if (!keyResponse.enabled || !keyResponse.publicKey) {
    throw new Error('Push notifications are not configured on this server.');
  }

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    const applicationServerKey = decodeVapidPublicKey(keyResponse.publicKey);
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    });
  }

  const deviceLabel = (deviceLabelInput ?? readDeviceLabel()) || DEFAULT_DEVICE_LABEL;
  const payload = buildPushSubscriptionPayload(subscription.toJSON(), deviceLabel);
  const saved = await createPushSubscription(payload);
  writeStorage(PUSH_SUBSCRIPTION_STORAGE_KEY, saved.id);
  writeStorage(PUSH_DEVICE_LABEL_STORAGE_KEY, saved.deviceLabel);
  return saved;
}

export async function disablePush(): Promise<void> {
  const storedId = readSubscriptionId();
  if (storedId) {
    try {
      await deletePushSubscription(storedId);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 404) {
        throw error;
      }
    }
  }

  const browserSubscription = await getBrowserSubscription().catch(() => null);
  if (browserSubscription) {
    await browserSubscription.unsubscribe();
  }

  writeStorage(PUSH_SUBSCRIPTION_STORAGE_KEY, null);
  writeStorage(PUSH_DEVICE_LABEL_STORAGE_KEY, null);
}

import type { UserProfile } from '../../types/atrium';
import type { OfflineKeyValueStore, OfflineSessionMarker } from './types.ts';

export const OFFLINE_SESSION_STORAGE_KEY = 'atrium.offline.session';

export function createSessionMarker(user: {
  id: string;
  email: string;
  displayName: string;
}): OfflineSessionMarker {
  return {
    userId: user.id,
    email: user.email ?? '',
    displayName: user.displayName ?? '',
  };
}

export function parseSessionMarker(raw: string | null): OfflineSessionMarker | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const record = parsed as { userId?: unknown; email?: unknown; displayName?: unknown };
    if (typeof record.userId !== 'string' || record.userId.trim().length === 0) return null;
    return {
      userId: record.userId,
      email: typeof record.email === 'string' ? record.email : '',
      displayName: typeof record.displayName === 'string' ? record.displayName : '',
    };
  } catch {
    return null;
  }
}

export function serializeSessionMarker(marker: OfflineSessionMarker): string {
  return JSON.stringify({
    userId: marker.userId,
    email: marker.email,
    displayName: marker.displayName,
  });
}

export function readSessionMarker(store: OfflineKeyValueStore | null): OfflineSessionMarker | null {
  if (!store) return null;
  return parseSessionMarker(store.getItem(OFFLINE_SESSION_STORAGE_KEY));
}

export function writeSessionMarker(
  store: OfflineKeyValueStore | null,
  marker: OfflineSessionMarker,
): void {
  if (!store) return;
  store.setItem(OFFLINE_SESSION_STORAGE_KEY, serializeSessionMarker(marker));
}

export function clearSessionMarker(store: OfflineKeyValueStore | null): void {
  if (!store) return;
  store.removeItem(OFFLINE_SESSION_STORAGE_KEY);
}

/** Minimal profile shell used to render the app from cached data. */
export function offlineProfileFromMarker(marker: OfflineSessionMarker): UserProfile {
  const emailLocal = marker.email.split('@')[0]?.trim() ?? '';
  const displayName = marker.displayName.trim() || emailLocal || 'Offline user';
  const username = emailLocal || displayName.toLowerCase().replace(/\s+/g, '');
  return {
    id: marker.userId,
    displayName,
    username,
    email: marker.email,
    bio: '',
    timezone: '',
    avatarDataUrl: null,
    role: 'Member',
    passwordUpdatedAt: '',
    createdAt: '',
  };
}

export type OfflineBootMode = 'online' | 'offline-mirror' | 'signed-out';

export interface OfflineBootInput {
  /** Online refresh + account fetch succeeded. */
  sessionValid: boolean;
  /** Auth status endpoint responded (server reachable). */
  serverReachable: boolean;
  marker: OfflineSessionMarker | null;
  mirrorHasData: boolean;
}

export function decideOfflineBoot(input: OfflineBootInput): OfflineBootMode {
  if (input.sessionValid) return 'online';
  // Only an unreachable server justifies falling back to the local mirror.
  // A reachable server with an invalid session means the session expired:
  // prompt sign-in instead of silently reading a stale mirror.
  if (!input.serverReachable && input.marker && input.mirrorHasData) {
    return 'offline-mirror';
  }
  return 'signed-out';
}

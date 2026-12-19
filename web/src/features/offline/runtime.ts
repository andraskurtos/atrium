import type { OfflineKeyValueStore, OfflineRepository, OfflineSessionMarker, OfflineStorageFactory } from './types.ts';
import { createIndexedDbStorageFactory } from './indexedDbStorage.ts';
import { createOfflineRepository } from './repository.ts';
import { createInMemoryStorageFactory } from './storage.ts';
import {
  clearSessionMarker,
  createSessionMarker,
  readSessionMarker,
  writeSessionMarker,
} from './sessionMarker.ts';

let configuredStorageFactory: OfflineStorageFactory | null = null;
let configuredSessionStore: OfflineKeyValueStore | null | undefined;
let resolvedStorageFactory: OfflineStorageFactory | null = null;
let activeUserId: string | null = null;
let activeRepository: OfflineRepository | null = null;
let offlineMirrorSession = false;

export interface OfflineRuntimeConfig {
  storageFactory?: OfflineStorageFactory | null;
  sessionStore?: OfflineKeyValueStore | null;
}

/** Test/boot seam: inject the storage partition factory and marker store. */
export function configureOfflineRuntime(config: OfflineRuntimeConfig = {}): void {
  configuredStorageFactory = config.storageFactory ?? null;
  configuredSessionStore = config.sessionStore;
  resolvedStorageFactory = null;
  activeUserId = null;
  activeRepository = null;
  offlineMirrorSession = false;
}

function getStorageFactory(): OfflineStorageFactory {
  if (configuredStorageFactory) return configuredStorageFactory;
  if (!resolvedStorageFactory) {
    resolvedStorageFactory =
      typeof indexedDB !== 'undefined'
        ? createIndexedDbStorageFactory(indexedDB)
        : createInMemoryStorageFactory();
  }
  return resolvedStorageFactory;
}

function getSessionStore(): OfflineKeyValueStore | null {
  if (configuredSessionStore !== undefined) return configuredSessionStore;
  return typeof localStorage !== 'undefined' ? localStorage : null;
}

export function getOfflineRepository(userId: string): OfflineRepository {
  return createOfflineRepository(getStorageFactory().open(userId));
}

export function getActiveOfflineRepository(): OfflineRepository | null {
  return activeRepository;
}

export function setActiveOfflineUser(userId: string | null): void {
  activeUserId = userId;
  activeRepository = userId ? getOfflineRepository(userId) : null;
}

export function getActiveOfflineUserId(): string | null {
  return activeUserId;
}

export function setOfflineMirrorSession(active: boolean): void {
  offlineMirrorSession = active;
}

export function isOfflineMirrorSession(): boolean {
  return offlineMirrorSession;
}

export function readStoredSessionMarker(): OfflineSessionMarker | null {
  return readSessionMarker(getSessionStore());
}

export function storeSessionMarker(marker: OfflineSessionMarker): void {
  writeSessionMarker(getSessionStore(), marker);
}

/** Persists the discoverable marker plus the partition's metadata marker. */
export async function rememberOfflineSession(user: {
  id: string;
  email: string;
  displayName: string;
}): Promise<void> {
  const marker = createSessionMarker(user);
  storeSessionMarker(marker);
  try {
    await getOfflineRepository(marker.userId).setSessionMarker(marker);
  } catch {
    // Marker persistence in the partition is best-effort.
  }
}

export async function readOfflineLastSyncedAt(userId: string): Promise<string | null> {
  try {
    const metadata = await getOfflineRepository(userId).getMetadata();
    return metadata.lastSyncedAt;
  } catch {
    return null;
  }
}

export interface OfflineBootSession {
  marker: OfflineSessionMarker;
  lastSyncedAt: string | null;
}

/**
 * Loads the stored session marker and verifies the user's mirror has data,
 * activating that partition for mirror reads.
 */
export async function loadOfflineMirrorSession(): Promise<OfflineBootSession | null> {
  const marker = readStoredSessionMarker();
  if (!marker) return null;
  const repository = getOfflineRepository(marker.userId);
  const hasData = await repository.hasMirrorData().catch(() => false);
  if (!hasData) return null;
  setActiveOfflineUser(marker.userId);
  setOfflineMirrorSession(true);
  const metadata = await repository.getMetadata().catch(() => null);
  const lastSyncedAt = metadata?.lastSyncedAt ?? null;
  return { marker, lastSyncedAt };
}

/**
 * Clears a user's mirror, metadata, and session marker. Other users'
 * partitions remain untouched.
 */
export async function clearOfflineUserData(userId: string): Promise<void> {
  try {
    await getOfflineRepository(userId).clear();
  } finally {
    if (activeUserId === userId) {
      setActiveOfflineUser(null);
    }
    const store = getSessionStore();
    const marker = readSessionMarker(store);
    if (!marker || marker.userId === userId) {
      clearSessionMarker(store);
    }
  }
}

export async function recordMirrorSync(
  repository: OfflineRepository | null = activeRepository,
): Promise<void> {
  if (!repository) return;
  try {
    await repository.updateMetadata({ lastSyncedAt: new Date().toISOString() });
  } catch {
    // Best-effort timestamp update.
  }
}

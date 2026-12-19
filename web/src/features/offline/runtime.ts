import type { OfflineKeyValueStore, OfflineRepository, OfflineSessionMarker, OfflineStorageAdapter, OfflineStorageFactory } from './types.ts';
import { createIndexedDbStorageFactory } from './indexedDbStorage.ts';
import { createOfflineRepository } from './repository.ts';
import { createInMemoryStorageFactory } from './storage.ts';
import {
  clearSessionMarker,
  createSessionMarker,
  readSessionMarker,
  writeSessionMarker,
} from './sessionMarker.ts';
import { createSyncEngine, type SyncEngine, type SyncRunResult } from './syncEngine.ts';
import { createHttpSyncTransport } from './syncTransport.ts';
import {
  createSyncTriggerController,
  type SyncTriggerController,
  type SyncTriggerReason,
} from './syncTriggers.ts';
import { entityOperationKey, readOutboxOperations } from './outbox.ts';
import {
  getEntityConflict,
  readEntityConflicts,
  type OfflineConflictState,
} from './conflicts.ts';
import {
  resolveConflict as resolveConflictState,
  type ConflictResolutionChoice,
  type ConflictResolutionResult,
} from './conflictResolution.ts';
import type { OfflineEntityType } from './outbox.ts';
import { reconcileLegacyNotesDraft } from './draftReconciliation.ts';

let configuredStorageFactory: OfflineStorageFactory | null = null;
let configuredSessionStore: OfflineKeyValueStore | null | undefined;
let configuredIsOnline: (() => boolean) | null = null;
let resolvedStorageFactory: OfflineStorageFactory | null = null;
let activeUserId: string | null = null;
let activeRepository: OfflineRepository | null = null;
let activeStorage: OfflineStorageAdapter | null = null;
let activeEngine: SyncEngine | null = null;
let triggerController: SyncTriggerController | null = null;
let offlineMirrorSession = false;

export interface OfflineSyncStatus {
  syncing: boolean;
  pendingCount: number;
  conflictCount: number;
  pendingEntityKeys: string[];
  conflictedEntityKeys: string[];
  lastSyncedAt: string | null;
  lastError: string | null;
  nextRetryAt: number | null;
}

function createEmptySyncStatus(): OfflineSyncStatus {
  return {
    syncing: false,
    pendingCount: 0,
    conflictCount: 0,
    pendingEntityKeys: [],
    conflictedEntityKeys: [],
    lastSyncedAt: null,
    lastError: null,
    nextRetryAt: null,
  };
}

let syncStatusSnapshot: OfflineSyncStatus = createEmptySyncStatus();
let syncRunningCount = 0;
const syncStatusListeners = new Set<() => void>();

function setSyncStatusSnapshot(next: OfflineSyncStatus): void {
  syncStatusSnapshot = next;
  for (const listener of syncStatusListeners) {
    try {
      listener();
    } catch {
      // Status listeners must never break sync or mutations.
    }
  }
}

export interface OfflineRuntimeConfig {
  storageFactory?: OfflineStorageFactory | null;
  sessionStore?: OfflineKeyValueStore | null;
  isOnline?: (() => boolean) | null;
}

/** Test/boot seam: inject the storage partition factory and marker store. */
export function configureOfflineRuntime(config: OfflineRuntimeConfig = {}): void {
  configuredStorageFactory = config.storageFactory ?? null;
  configuredSessionStore = config.sessionStore;
  configuredIsOnline = config.isOnline ?? null;
  resolvedStorageFactory = null;
  activeUserId = null;
  activeRepository = null;
  activeStorage = null;
  activeEngine = null;
  triggerController = null;
  offlineMirrorSession = false;
  syncRunningCount = 0;
  setSyncStatusSnapshot(createEmptySyncStatus());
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

export function getActiveOfflineStorage(): OfflineStorageAdapter | null {
  return activeStorage;
}

export function getActiveSyncEngine(): SyncEngine | null {
  return activeEngine;
}

export function setActiveOfflineUser(userId: string | null): void {
  activeUserId = userId;
  if (!userId) {
    activeRepository = null;
    activeStorage = null;
    activeEngine = null;
    setSyncStatusSnapshot(createEmptySyncStatus());
    return;
  }
  const adapter = getStorageFactory().open(userId);
  activeStorage = adapter;
  activeRepository = createOfflineRepository(adapter);
  activeEngine = createSyncEngine({
    storage: adapter,
    transport: createHttpSyncTransport(),
    onStatusChange: () => {
      void refreshOfflineSyncStatus();
    },
  });
  setSyncStatusSnapshot(createEmptySyncStatus());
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
  await refreshOfflineSyncStatus();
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
    await refreshOfflineSyncStatus();
  }
}

export async function recordMirrorSync(
  repository: OfflineRepository | null = activeRepository,
): Promise<void> {
  if (!repository) return;
  try {
    await repository.updateMetadata({ lastSyncedAt: new Date().toISOString() });
    await refreshOfflineSyncStatus();
  } catch {
    // Best-effort timestamp update.
  }
}

// --- Tickets #123: sync engine runtime wiring, status, and triggers ---

export function subscribeOfflineSyncStatus(listener: () => void): () => void {
  syncStatusListeners.add(listener);
  return () => {
    syncStatusListeners.delete(listener);
  };
}

export function getOfflineSyncStatusSnapshot(): OfflineSyncStatus {
  return syncStatusSnapshot;
}

export async function refreshOfflineSyncStatus(): Promise<OfflineSyncStatus> {
  const adapter = activeStorage;
  if (!adapter) {
    const empty = createEmptySyncStatus();
    setSyncStatusSnapshot(empty);
    return empty;
  }
  try {
    const [operations, conflicts, metadata, engineStatus] = await Promise.all([
      readOutboxOperations(adapter),
      readEntityConflicts(adapter),
      activeRepository?.getMetadata() ?? Promise.resolve(null),
      activeEngine?.getStatus() ?? Promise.resolve(null),
    ]);
    const pendingEntityKeys = Array.from(
      new Set(
        operations.map((op) => entityOperationKey(op.entityType, op.entityId)),
      ),
    );
    const conflictedEntityKeys = conflicts.map((conflict) =>
      entityOperationKey(conflict.entityType, conflict.entityId),
    );
    const next: OfflineSyncStatus = {
      syncing: syncRunningCount > 0 || Boolean(engineStatus?.syncing),
      pendingCount: operations.length,
      conflictCount: conflicts.length,
      pendingEntityKeys,
      conflictedEntityKeys,
      lastSyncedAt: metadata?.lastSyncedAt ?? null,
      lastError: engineStatus?.lastError ?? null,
      nextRetryAt: engineStatus?.nextRetryAt ?? null,
    };
    setSyncStatusSnapshot(next);
    return next;
  } catch {
    return syncStatusSnapshot;
  }
}

export async function syncOfflineNow(
  options: { force?: boolean } = {},
): Promise<SyncRunResult | null> {
  const engine = activeEngine;
  if (!engine) return null;
  syncRunningCount += 1;
  setSyncStatusSnapshot({ ...syncStatusSnapshot, syncing: true });
  let result: SyncRunResult | null = null;
  try {
    result = await engine.sync({ force: options.force });
    return result;
  } catch (error) {
    result = {
      status: 'retry',
      pushed: 0,
      applied: 0,
      pendingCount: syncStatusSnapshot.pendingCount,
      conflictCount: syncStatusSnapshot.conflictCount,
      error,
    };
    return result;
  } finally {
    syncRunningCount = Math.max(0, syncRunningCount - 1);
    await refreshOfflineSyncStatus();
    if (
      result?.status === 'synced' &&
      activeStorage &&
      syncRunningCount === 0
    ) {
      const remaining = await readOutboxOperations(activeStorage);
      if (remaining.some((op) => !op.parked)) {
        // A mutation landed while the sync pass was finishing; drain it next.
        queueMicrotask(() => {
          void syncOfflineNow();
        });
      }
    }
  }
}

function defaultIsOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

export function getOfflineSyncTriggerController(): SyncTriggerController {
  if (!triggerController) {
    triggerController = createSyncTriggerController({
      isOnline: () => (configuredIsOnline ?? defaultIsOnline)(),
      runSync: async (reason: SyncTriggerReason) => {
        await syncOfflineNow({ force: reason === 'manual' });
        return true;
      },
    });
  }
  return triggerController;
}

/** Triggers a post-mutation sync attempt only when the browser is online. */
export async function notifyOfflineLocalMutation(): Promise<boolean> {
  await refreshOfflineSyncStatus();
  return getOfflineSyncTriggerController().handleLocalMutation();
}

export function requestOfflineSyncNow(): Promise<boolean> {
  return getOfflineSyncTriggerController().syncNow();
}

// --- Ticket #124: conflict resolution API for notes, folders, and calendar events ---

export async function listActiveConflicts(): Promise<OfflineConflictState[]> {
  if (!activeStorage) return [];
  return readEntityConflicts(activeStorage);
}

export async function getActiveConflict(
  entityType: OfflineEntityType,
  entityId: string,
): Promise<OfflineConflictState | null> {
  if (!activeStorage) return null;
  return getEntityConflict(activeStorage, entityType, entityId);
}

/**
 * Resolves an unresolved conflict on the active user partition:
 * - `keep-mine` overwrites/rebases the parked ops onto the server's version
 * - `keep-server` discards local ops and adopts the server copy (or tombstone)
 * - `keep-both` duplicates the local content (new note / event with
 *   "(conflicted copy)") and adopts the server copy for the original.
 * Parked ops are resumed or discarded accordingly, and a sync is triggered when
 * online (offline resolutions stay queued in the outbox until the next trigger).
 */
export async function resolveConflict(
  entityType: OfflineEntityType,
  entityId: string,
  choice: ConflictResolutionChoice,
): Promise<ConflictResolutionResult> {
  const adapter = activeStorage;
  if (!adapter) {
    throw new Error('No active offline partition is available.');
  }
  const result = await resolveConflictState(
    {
      storage: adapter,
      engine: activeEngine,
      requestSync: () => notifyOfflineLocalMutation(),
    },
    entityType,
    entityId,
    choice,
  );
  await refreshOfflineSyncStatus();
  return result;
}

export async function reconcileLegacyNotesDraftForActiveUser(
  userId: string,
): Promise<boolean> {
  const adapter = activeStorage;
  if (!adapter || activeUserId !== userId) return false;
  try {
    const result = await reconcileLegacyNotesDraft(adapter, userId);
    if (result.adopted) {
      await refreshOfflineSyncStatus();
      void notifyOfflineLocalMutation();
    }
    return result.adopted;
  } catch {
    return false;
  }
}

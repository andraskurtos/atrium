import type { NoteDetail, NoteFolder, CalendarEvent, UserCalendar } from '../../types/atrium';
import type { OfflineStorageAdapter } from './types.ts';
import { createOfflineRepository, eventMirrorKey } from './repository.ts';
import {
  entityOperationKey,
  parkEntityOperations,
  readOutboxOperations,
  removeEntityOperations,
  removeOutboxOperation,
  unparkEntityOperations,
  type OfflineEntityType,
  type OutboxOperation,
} from './outbox.ts';
import {
  clearEntityConflict,
  getEntityConflict,
  readConflictKeys,
  readEntityConflicts,
  setEntityConflict,
  type OfflineConflictState,
} from './conflicts.ts';

export type SyncChangeEntityType =
  | 'note'
  | 'noteFolder'
  | 'calendar'
  | 'calendarEvent';

export interface SyncChange {
  entityType: SyncChangeEntityType;
  id: string;
  deleted: boolean;
  updatedAt: string;
  version: number;
  payload: unknown;
}

export interface SyncChangesResponse {
  cursor: string;
  hasMore: boolean;
  changes: SyncChange[];
}

export type PushResult =
  | {
      status: 'ok';
      entity?: unknown;
      version?: number | null;
      deleted?: boolean;
    }
  | {
      status: 'conflict';
      serverCopy: unknown;
    };

/**
 * Adapter between the pure sync engine and the concrete HTTP API. Implementations
 * map queued operations to note/folder requests (create includes the client id;
 * update/delete include expectedVersion) and 409 bodies to `conflict`.
 */
export interface SyncTransport {
  push(
    operation: OutboxOperation,
    expectedVersion: number | null,
  ): Promise<PushResult>;
  pull(cursor: string | null): Promise<SyncChangesResponse>;
}

export interface SyncEngineOptions {
  storage: OfflineStorageAdapter;
  transport: SyncTransport;
  now?: () => number;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  onStatusChange?: () => void;
}

export interface SyncRunResult {
  status: 'synced' | 'backed-off' | 'retry';
  pushed: number;
  applied: number;
  pendingCount: number;
  conflictCount: number;
  error?: unknown;
  nextRetryAt?: number | null;
  cursor?: string | null;
}

export interface SyncEngineStatus {
  syncing: boolean;
  pendingCount: number;
  conflictCount: number;
  lastSyncedAt: string | null;
  lastError: string | null;
  consecutiveFailures: number;
  nextRetryAt: number | null;
}

export interface SyncEngine {
  sync(options?: { force?: boolean }): Promise<SyncRunResult>;
  getStatus(): Promise<SyncEngineStatus>;
  listConflicts(): Promise<OfflineConflictState[]>;
  getConflict(
    entityType: OfflineEntityType,
    entityId: string,
  ): Promise<OfflineConflictState | null>;
  /**
   * Resolution building block for #124: clears the persisted conflict and
   * either drops queued ops (Keep server) or unparks them for resubmission
   * (Keep mine / Keep both after rebasing versions).
   */
  clearConflict(
    entityType: OfflineEntityType,
    entityId: string,
    options?: { dropPendingOps?: boolean },
  ): Promise<void>;
  resetBackoff(): void;
}

const DEFAULT_BACKOFF_BASE_MS = 1_000;
const MAX_BACKOFF_MS = 5 * 60 * 1_000;
const SYNC_CURSOR_KEY = 'syncCursor';
const LAST_SYNCED_AT_KEY = 'lastSyncedAt';

export function computeBackoffDelayMs(
  consecutiveFailures: number,
  baseMs = DEFAULT_BACKOFF_BASE_MS,
  maxMs = MAX_BACKOFF_MS,
): number {
  const exponent = Math.max(0, Math.min(consecutiveFailures - 1, 20));
  return Math.min(maxMs, baseMs * 2 ** exponent);
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  return 'Sync failed';
}

async function applyUpsert(
  storage: OfflineStorageAdapter,
  entityType: OfflineEntityType,
  entity: unknown,
): Promise<void> {
  if (!entity || typeof entity !== 'object') return;
  switch (entityType) {
    case 'note': {
      const detail = entity as NoteDetail;
      await createOfflineRepository(storage).saveNote(detail);
      return;
    }
    case 'noteFolder': {
      const folder = entity as NoteFolder;
      await storage.put('noteFolders', folder.id, folder);
      return;
    }
    case 'calendar': {
      const calendar = entity as UserCalendar;
      await storage.put('calendars', calendar.id, calendar);
      return;
    }
    case 'calendarEvent': {
      const event = entity as CalendarEvent;
      await storage.put('calendarEvents', eventMirrorKey(event), event);
      return;
    }
  }
}

async function applyTombstone(
  storage: OfflineStorageAdapter,
  entityType: SyncChangeEntityType,
  entityId: string,
): Promise<void> {
  switch (entityType) {
    case 'note':
      await storage.delete('notes', entityId);
      return;
    case 'noteFolder':
      await storage.delete('noteFolders', entityId);
      return;
    case 'calendar':
      await storage.delete('calendars', entityId);
      return;
    case 'calendarEvent': {
      const events = await storage.getAll<CalendarEvent>('calendarEvents');
      const doomed = events.filter(
        (event) => event.id === entityId || event.seriesMasterId === entityId,
      );
      await Promise.all(
        doomed.map((event) =>
          storage.delete('calendarEvents', eventMirrorKey(event)),
        ),
      );
      return;
    }
  }
}

export function createSyncEngine(options: SyncEngineOptions): SyncEngine {
  const { storage, transport } = options;
  const now = options.now ?? (() => Date.now());
  const backoffBaseMs = options.backoffBaseMs ?? DEFAULT_BACKOFF_BASE_MS;
  const backoffMaxMs = options.backoffMaxMs ?? MAX_BACKOFF_MS;

  let consecutiveFailures = 0;
  let nextRetryAt: number | null = null;
  let lastError: string | null = null;
  let syncing = false;
  let inFlight: Promise<SyncRunResult> | null = null;

  function emit(): void {
    try {
      options.onStatusChange?.();
    } catch {
      // Status observers must not affect sync.
    }
  }

  async function readMetadataValue<T>(key: string): Promise<T | null> {
    return storage.get<T>('metadata', key);
  }

  async function writeMetadataValue(key: string, value: string): Promise<void> {
    await storage.put('metadata', key, value);
  }

  async function counts(): Promise<{ pendingCount: number; conflictCount: number }> {
    const [pending, conflicts] = await Promise.all([
      readOutboxOperations(storage),
      readEntityConflicts(storage),
    ]);
    return { pendingCount: pending.length, conflictCount: conflicts.length };
  }

  function recordFailure(error: unknown, startedAt: number): SyncRunResult {
    consecutiveFailures += 1;
    nextRetryAt =
      startedAt + computeBackoffDelayMs(consecutiveFailures, backoffBaseMs, backoffMaxMs);
    lastError = errorMessage(error);
    emit();
    return {
      status: 'retry',
      pushed: 0,
      applied: 0,
      pendingCount: 0,
      conflictCount: 0,
      error,
      nextRetryAt,
    };
  }

  async function runSync(force: boolean): Promise<SyncRunResult> {
    const startedAt = now();
    if (!force && nextRetryAt !== null && startedAt < nextRetryAt) {
      const { pendingCount, conflictCount } = await counts();
      return {
        status: 'backed-off',
        pushed: 0,
        applied: 0,
        pendingCount,
        conflictCount,
        nextRetryAt,
        error: lastError,
      };
    }

    syncing = true;
    emit();
    let pushed = 0;
    let applied = 0;

    try {
      // --- Push: one op at a time, in sequence order ---
      // Re-read the queue each iteration so mutations queued while this sync
      // is in flight are drained in the same pass without duplicating ops.
      const attemptedSeqs = new Set<number>();
      const parkedKeys = await readConflictKeys(storage);
      const resolvedVersions = new Map<string, number>();

      for (;;) {
        const operations = await readOutboxOperations(storage);
        const operation = operations.find((candidate) => {
          if (candidate.parked || attemptedSeqs.has(candidate.seq)) return false;
          const key = entityOperationKey(
            candidate.entityType,
            candidate.entityId,
          );
          return !parkedKeys.has(key);
        });
        if (!operation) break;
        attemptedSeqs.add(operation.seq);
        const key = entityOperationKey(
          operation.entityType,
          operation.entityId,
        );

        const expectedVersion =
          operation.kind === 'create'
            ? null
            : resolvedVersions.get(key) ?? operation.baseVersion;

        const result = await transport.push(operation, expectedVersion);

        if (result.status === 'conflict') {
          const entityOps = (await readOutboxOperations(storage)).filter(
            (op) =>
              op.entityType === operation.entityType &&
              op.entityId === operation.entityId,
          );
          const latestOp = entityOps[entityOps.length - 1] ?? operation;
          const conflict: OfflineConflictState = {
            entityType: operation.entityType,
            entityId: operation.entityId,
            kind: operation.kind,
            serverCopy: result.serverCopy,
            operationIdempotencyKey: operation.idempotencyKey,
            detectedAt: new Date(startedAt).toISOString(),
            localPayload: latestOp.payload,
            localBaseVersion: expectedVersion ?? operation.baseVersion,
          };
          await setEntityConflict(storage, conflict);
          await parkEntityOperations(
            storage,
            operation.entityType,
            operation.entityId,
          );
          parkedKeys.add(key);
          emit();
          continue;
        }

        await removeOutboxOperation(storage, operation.seq);
        pushed += 1;

        if (typeof result.version === 'number') {
          resolvedVersions.set(key, result.version);
        }

        if (result.entity !== undefined && result.entity !== null) {
          const remaining = await readOutboxOperations(storage);
          const hasQueuedOps = remaining.some(
            (op) =>
              op.entityType === operation.entityType &&
              op.entityId === operation.entityId,
          );
          if (!hasQueuedOps) {
            await applyUpsert(
              storage,
              operation.entityType,
              result.entity,
            );
          }
        }
      }

      // --- Pull: apply change feed pages and advance cursor only on success ---
      let cursor = await readMetadataValue<string>(SYNC_CURSOR_KEY);
      for (;;) {
        const previousCursor = cursor;
        const response = await transport.pull(cursor);
        const conflictKeys = await readConflictKeys(storage);
        for (const change of response.changes) {
          const key = entityOperationKey(change.entityType, change.id);
          if (conflictKeys.has(key)) continue;
          if (change.deleted) {
            await applyTombstone(storage, change.entityType, change.id);
          } else {
            await applyUpsert(
              storage,
              change.entityType,
              change.payload,
            );
          }
          applied += 1;
        }
        if (response.cursor && response.cursor !== cursor) {
          cursor = response.cursor;
          await writeMetadataValue(SYNC_CURSOR_KEY, response.cursor);
        }
        if (!response.hasMore) break;
        if (!response.cursor) break;
        if (response.cursor === previousCursor) {
          throw new Error('Sync cursor did not advance across pages.');
        }
      }

      consecutiveFailures = 0;
      nextRetryAt = null;
      lastError = null;
      await writeMetadataValue(
        LAST_SYNCED_AT_KEY,
        new Date(startedAt).toISOString(),
      );
      const { pendingCount, conflictCount } = await counts();
      emit();
      return {
        status: 'synced',
        pushed,
        applied,
        pendingCount,
        conflictCount,
        cursor,
      };
    } catch (error) {
      const failed = recordFailure(error, startedAt);
      const { pendingCount, conflictCount } = await counts();
      return { ...failed, pendingCount, conflictCount };
    } finally {
      syncing = false;
      emit();
    }
  }

  return {
    sync(syncOptions = {}) {
      if (inFlight) return inFlight;
      inFlight = runSync(Boolean(syncOptions.force)).finally(() => {
        inFlight = null;
      });
      return inFlight;
    },

    async getStatus(): Promise<SyncEngineStatus> {
      const [pendingCount, conflicts, lastSyncedAt] = await Promise.all([
        readOutboxOperations(storage).then((ops) => ops.length),
        readEntityConflicts(storage),
        readMetadataValue<string>(LAST_SYNCED_AT_KEY),
      ]);
      return {
        syncing,
        pendingCount,
        conflictCount: conflicts.length,
        lastSyncedAt: lastSyncedAt ?? null,
        lastError,
        consecutiveFailures,
        nextRetryAt,
      };
    },

    listConflicts() {
      return readEntityConflicts(storage);
    },

    getConflict(entityType, entityId) {
      return getEntityConflict(storage, entityType, entityId);
    },

    async clearConflict(entityType, entityId, clearOptions = {}) {
      await clearEntityConflict(storage, entityType, entityId);
      if (clearOptions.dropPendingOps) {
        await removeEntityOperations(storage, entityType, entityId);
      } else {
        await unparkEntityOperations(storage, entityType, entityId);
      }
      emit();
    },

    resetBackoff() {
      consecutiveFailures = 0;
      nextRetryAt = null;
      lastError = null;
      emit();
    },
  };
}

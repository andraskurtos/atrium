import type { OfflineStorageAdapter } from './types.ts';
import {
  entityOperationKey,
  type OfflineEntityType,
  type OutboxOperationKind,
} from './outbox.ts';

const METADATA_STORE = 'metadata' as const;
const CONFLICTS_KEY = 'conflicts';

/**
 * Persisted per-entity conflict state produced when the server rejects a
 * queued mutation with a 409. Ticket #124 resolves these; ticket #123 only
 * exposes the state for badges and API stability.
 */
export interface OfflineConflictState {
  entityType: OfflineEntityType;
  entityId: string;
  /** Operation kind that triggered the 409 (update vs delete conflicts). */
  kind: OutboxOperationKind;
  /** Current server copy carried by the 409 body (null for tombstones). */
  serverCopy: unknown;
  operationIdempotencyKey: string;
  detectedAt: string;
  /** Latest queued local patch for the entity (used by Keep mine / Keep both). */
  localPayload: Record<string, unknown> | null;
  localBaseVersion: number | null;
}

type ConflictMap = Record<string, OfflineConflictState>;

async function readConflictMap(
  adapter: OfflineStorageAdapter,
): Promise<ConflictMap> {
  const stored = await adapter.get<ConflictMap>(METADATA_STORE, CONFLICTS_KEY);
  return stored ?? {};
}

async function writeConflictMap(
  adapter: OfflineStorageAdapter,
  map: ConflictMap,
): Promise<void> {
  if (Object.keys(map).length === 0) {
    await adapter.delete(METADATA_STORE, CONFLICTS_KEY);
    return;
  }
  await adapter.put(METADATA_STORE, CONFLICTS_KEY, map);
}

export async function readEntityConflicts(
  adapter: OfflineStorageAdapter,
): Promise<OfflineConflictState[]> {
  const map = await readConflictMap(adapter);
  return Object.values(map).sort(
    (a, b) =>
      a.detectedAt.localeCompare(b.detectedAt) ||
      a.entityType.localeCompare(b.entityType) ||
      a.entityId.localeCompare(b.entityId),
  );
}

export async function getEntityConflict(
  adapter: OfflineStorageAdapter,
  entityType: OfflineEntityType,
  entityId: string,
): Promise<OfflineConflictState | null> {
  const map = await readConflictMap(adapter);
  return map[entityOperationKey(entityType, entityId)] ?? null;
}

export async function setEntityConflict(
  adapter: OfflineStorageAdapter,
  conflict: OfflineConflictState,
): Promise<void> {
  const map = await readConflictMap(adapter);
  map[entityOperationKey(conflict.entityType, conflict.entityId)] = conflict;
  await writeConflictMap(adapter, map);
}

export async function clearEntityConflict(
  adapter: OfflineStorageAdapter,
  entityType: OfflineEntityType,
  entityId: string,
): Promise<void> {
  const map = await readConflictMap(adapter);
  delete map[entityOperationKey(entityType, entityId)];
  await writeConflictMap(adapter, map);
}

export async function readConflictKeys(
  adapter: OfflineStorageAdapter,
): Promise<Set<string>> {
  const map = await readConflictMap(adapter);
  return new Set(Object.keys(map));
}

/** Extracts entity ids of one type from pending/conflicted operation keys. */
export function entityIdsFromKeys(
  keys: readonly string[],
  entityType: OfflineEntityType,
): ReadonlySet<string> {
  const prefix = `${entityType}:`;
  return new Set(
    keys
      .filter((key) => key.startsWith(prefix))
      .map((key) => key.slice(prefix.length)),
  );
}

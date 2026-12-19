import type { OfflineStorageAdapter } from './types.ts';

export type OfflineEntityType =
  | 'note'
  | 'noteFolder'
  | 'calendar'
  | 'calendarEvent';

export type OutboxOperationKind = 'create' | 'update' | 'delete';

export interface OutboxOperation {
  seq: number;
  idempotencyKey: string;
  entityType: OfflineEntityType;
  entityId: string;
  kind: OutboxOperationKind;
  payload: Record<string, unknown>;
  baseVersion: number | null;
  createdAt: string;
  parked: boolean;
}

export interface AppendOutboxOperationInput {
  entityType: OfflineEntityType;
  entityId: string;
  kind: OutboxOperationKind;
  payload: Record<string, unknown>;
  baseVersion: number | null;
  idempotencyKey?: string;
  createdAt?: string;
}

export interface OutboxClockOptions {
  now?: () => string;
  newId?: () => string;
}

const OUTBOX_STORE = 'outbox' as const;

export function generateClientId(): string {
  const cryptoObj = globalThis.crypto as Crypto | undefined;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  // RFC 4122 v4 fallback for environments without crypto.randomUUID.
  const bytes = new Uint8Array(16);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'));
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex
    .slice(6, 8)
    .join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10, 16).join('')}`;
}

export function entityOperationKey(
  entityType: OfflineEntityType,
  entityId: string,
): string {
  return `${entityType}:${entityId}`;
}

function outboxStorageKey(seq: number): string {
  return String(seq).padStart(12, '0');
}

function sortOperations(operations: OutboxOperation[]): OutboxOperation[] {
  return [...operations].sort((a, b) => a.seq - b.seq);
}

// Serialize read-modify-write cycles per adapter so rapid mutations cannot
// allocate the same sequence number or drop each other's writes.
const outboxLocks = new WeakMap<OfflineStorageAdapter, Promise<void>>();

async function withOutboxLock<T>(
  adapter: OfflineStorageAdapter,
  task: () => Promise<T>,
): Promise<T> {
  const previous = outboxLocks.get(adapter) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = previous.catch(() => undefined).then(() => gate);
  outboxLocks.set(adapter, chained);
  await previous.catch(() => undefined);
  try {
    return await task();
  } finally {
    release();
    if (outboxLocks.get(adapter) === chained) {
      outboxLocks.delete(adapter);
    }
  }
}

export async function readOutboxOperations(
  adapter: OfflineStorageAdapter,
): Promise<OutboxOperation[]> {
  const operations = await adapter.getAll<OutboxOperation>(OUTBOX_STORE);
  return sortOperations(operations);
}

export async function appendOutboxOperation(
  adapter: OfflineStorageAdapter,
  input: AppendOutboxOperationInput,
  options: OutboxClockOptions = {},
): Promise<OutboxOperation> {
  return withOutboxLock(adapter, async () => {
    const existing = await readOutboxOperations(adapter);
    const seq = existing.reduce((max, op) => Math.max(max, op.seq), 0) + 1;
    const operation: OutboxOperation = {
      seq,
      idempotencyKey:
        input.idempotencyKey ?? options.newId?.() ?? generateClientId(),
      entityType: input.entityType,
      entityId: input.entityId,
      kind: input.kind,
      payload: input.payload,
      baseVersion: input.baseVersion,
      createdAt: input.createdAt ?? options.now?.() ?? new Date().toISOString(),
      parked: false,
    };
    await adapter.put(OUTBOX_STORE, outboxStorageKey(seq), operation);
    return operation;
  });
}

export async function replaceOutboxOperation(
  adapter: OfflineStorageAdapter,
  operation: OutboxOperation,
): Promise<void> {
  await withOutboxLock(adapter, async () => {
    await adapter.put(OUTBOX_STORE, outboxStorageKey(operation.seq), operation);
  });
}

export async function removeOutboxOperation(
  adapter: OfflineStorageAdapter,
  seq: number,
): Promise<void> {
  await withOutboxLock(adapter, async () => {
    await adapter.delete(OUTBOX_STORE, outboxStorageKey(seq));
  });
}

export async function updateEntityOperations(
  adapter: OfflineStorageAdapter,
  entityType: OfflineEntityType,
  entityId: string,
  update: (operation: OutboxOperation) => OutboxOperation,
): Promise<OutboxOperation[]> {
  return withOutboxLock(adapter, async () => {
    const operations = await readOutboxOperations(adapter);
    const changed: OutboxOperation[] = [];
    for (const operation of operations) {
      if (
        operation.entityType === entityType &&
        operation.entityId === entityId
      ) {
        const next = update(operation);
        changed.push(next);
        await adapter.put(OUTBOX_STORE, outboxStorageKey(next.seq), next);
      }
    }
    return changed;
  });
}

export async function parkEntityOperations(
  adapter: OfflineStorageAdapter,
  entityType: OfflineEntityType,
  entityId: string,
): Promise<OutboxOperation[]> {
  return updateEntityOperations(adapter, entityType, entityId, (operation) => ({
    ...operation,
    parked: true,
  }));
}

export async function unparkEntityOperations(
  adapter: OfflineStorageAdapter,
  entityType: OfflineEntityType,
  entityId: string,
): Promise<OutboxOperation[]> {
  return updateEntityOperations(adapter, entityType, entityId, (operation) => ({
    ...operation,
    parked: false,
  }));
}

export async function removeEntityOperations(
  adapter: OfflineStorageAdapter,
  entityType: OfflineEntityType,
  entityId: string,
): Promise<void> {
  await withOutboxLock(adapter, async () => {
    const operations = await readOutboxOperations(adapter);
    const doomed = operations.filter(
      (operation) =>
        operation.entityType === entityType &&
        operation.entityId === entityId,
    );
    await Promise.all(
      doomed.map((operation) =>
        adapter.delete(OUTBOX_STORE, outboxStorageKey(operation.seq)),
      ),
    );
  });
}

export async function countPendingOperations(
  adapter: OfflineStorageAdapter,
): Promise<number> {
  const operations = await readOutboxOperations(adapter);
  return operations.length;
}

export async function hasPendingEntityOperation(
  adapter: OfflineStorageAdapter,
  entityType: OfflineEntityType,
  entityId: string,
): Promise<boolean> {
  const operations = await readOutboxOperations(adapter);
  return operations.some(
    (operation) =>
      operation.entityType === entityType && operation.entityId === entityId,
  );
}

export async function hasPendingOperations(
  adapter: OfflineStorageAdapter,
): Promise<boolean> {
  return (await countPendingOperations(adapter)) > 0;
}

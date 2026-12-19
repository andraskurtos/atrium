import { ApiError, apiFetch } from '../account/authClient.ts';
import type { CalendarEvent, NoteDetail, NoteFolder } from '../../types/atrium';
import type { OutboxOperation } from './outbox.ts';
import { conflictServerCopyFromBody } from './entityAdapters.ts';
import type {
  PushResult,
  SyncChangesResponse,
  SyncTransport,
} from './syncEngine.ts';

function withExpectedVersion(
  payload: Record<string, unknown>,
  expectedVersion: number | null,
): Record<string, unknown> {
  if (expectedVersion === null || expectedVersion === undefined) {
    return { ...payload };
  }
  return { ...payload, expectedVersion };
}

function deleteSuffix(expectedVersion: number | null): string {
  return expectedVersion === null || expectedVersion === undefined
    ? ''
    : `?expectedVersion=${encodeURIComponent(String(expectedVersion))}`;
}

function conflictFromError(
  error: unknown,
  operation: OutboxOperation,
): PushResult | null {
  if (!(error instanceof ApiError)) return null;
  if (error.status === 404 && operation.kind !== 'create') {
    // Update/delete against an item the server no longer has is a
    // delete-vs-edit conflict for #124 (serverCopy stays null = tombstone).
    return { status: 'conflict', serverCopy: null };
  }
  if (error.status !== 409) return null;
  const body = error.body as
    | {
        currentNote?: unknown;
        currentFolder?: unknown;
        currentEvent?: unknown;
      }
    | undefined;
  const serverCopy = conflictServerCopyFromBody(operation.entityType, body);
  return { status: 'conflict', serverCopy };
}

interface EntityPushAdapter {
  create(operation: OutboxOperation): Promise<PushResult>;
  update(
    operation: OutboxOperation,
    expectedVersion: number | null,
  ): Promise<PushResult>;
  remove(
    operation: OutboxOperation,
    expectedVersion: number | null,
  ): Promise<PushResult>;
}

function createCrudPushAdapter<T extends { version?: number }>(config: {
  collectionPath: string;
  itemPath: (id: string) => string;
}): EntityPushAdapter {
  return {
    async create(operation) {
      const entity = await apiFetch<T>(config.collectionPath, {
        method: 'POST',
        body: JSON.stringify({ ...operation.payload, id: operation.entityId }),
      });
      return { status: 'ok', entity, version: entity.version ?? null };
    },
    async update(operation, expectedVersion) {
      const id = encodeURIComponent(operation.entityId);
      const entity = await apiFetch<T>(config.itemPath(id), {
        method: 'PUT',
        body: JSON.stringify(
          withExpectedVersion(operation.payload, expectedVersion),
        ),
      });
      return { status: 'ok', entity, version: entity.version ?? null };
    },
    async remove(operation, expectedVersion) {
      const id = encodeURIComponent(operation.entityId);
      await apiFetch<void>(`${config.itemPath(id)}${deleteSuffix(expectedVersion)}`, {
        method: 'DELETE',
      });
      return { status: 'ok', deleted: true };
    },
  };
}

const ENTITY_PUSH_ADAPTERS: Record<string, EntityPushAdapter | null> = {
  note: createCrudPushAdapter<NoteDetail>({
    collectionPath: '/api/notes',
    itemPath: (id) => `/api/notes/${id}`,
  }),
  noteFolder: createCrudPushAdapter<NoteFolder>({
    collectionPath: '/api/notes/folders',
    itemPath: (id) => `/api/notes/folders/${id}`,
  }),
  calendarEvent: createCrudPushAdapter<CalendarEvent>({
    collectionPath: '/api/events',
    itemPath: (id) => `/api/events/${id}`,
  }),
};

async function pushOperation(
  operation: OutboxOperation,
  expectedVersion: number | null,
): Promise<PushResult> {
  const adapter = ENTITY_PUSH_ADAPTERS[operation.entityType];
  if (!adapter) {
    throw new Error(
      `Unsupported offline sync entity: ${operation.entityType}`,
    );
  }
  if (operation.kind === 'create') return adapter.create(operation);
  if (operation.kind === 'update') return adapter.update(operation, expectedVersion);
  return adapter.remove(operation, expectedVersion);
}

export function createHttpSyncTransport(): SyncTransport {
  return {
    async push(operation, expectedVersion) {
      try {
        return await pushOperation(operation, expectedVersion);
      } catch (error) {
        const conflict = conflictFromError(error, operation);
        if (conflict) return conflict;
        throw error;
      }
    },
    async pull(cursor) {
      const query = cursor ? `?since=${encodeURIComponent(cursor)}` : '';
      return apiFetch<SyncChangesResponse>(`/api/sync/changes${query}`, {
        method: 'GET',
      });
    },
  };
}

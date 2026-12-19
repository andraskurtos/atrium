import { ApiError, apiFetch } from '../account/authClient.ts';
import type { CalendarEvent, NoteDetail, NoteFolder } from '../../types/atrium';
import type { OutboxOperation } from './outbox.ts';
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
  let serverCopy: unknown = null;
  if (operation.entityType === 'note') {
    serverCopy = body?.currentNote ?? null;
  } else if (operation.entityType === 'noteFolder') {
    serverCopy = body?.currentFolder ?? null;
  } else if (operation.entityType === 'calendarEvent') {
    serverCopy = body?.currentEvent ?? null;
  }
  return { status: 'conflict', serverCopy };
}

async function pushOperation(
  operation: OutboxOperation,
  expectedVersion: number | null,
): Promise<PushResult> {
  const id = encodeURIComponent(operation.entityId);
  switch (operation.entityType) {
    case 'note': {
      if (operation.kind === 'create') {
        const detail = await apiFetch<NoteDetail>('/api/notes', {
          method: 'POST',
          body: JSON.stringify({ ...operation.payload, id: operation.entityId }),
        });
        return { status: 'ok', entity: detail, version: detail.version };
      }
      if (operation.kind === 'update') {
        const detail = await apiFetch<NoteDetail>(`/api/notes/${id}`, {
          method: 'PUT',
          body: JSON.stringify(
            withExpectedVersion(operation.payload, expectedVersion),
          ),
        });
        return { status: 'ok', entity: detail, version: detail.version };
      }
      await apiFetch<void>(`/api/notes/${id}${deleteSuffix(expectedVersion)}`, {
        method: 'DELETE',
      });
      return { status: 'ok', deleted: true };
    }
    case 'noteFolder': {
      if (operation.kind === 'create') {
        const folder = await apiFetch<NoteFolder>('/api/notes/folders', {
          method: 'POST',
          body: JSON.stringify({ ...operation.payload, id: operation.entityId }),
        });
        return { status: 'ok', entity: folder, version: folder.version };
      }
      if (operation.kind === 'update') {
        const folder = await apiFetch<NoteFolder>(
          `/api/notes/folders/${id}`,
          {
            method: 'PUT',
            body: JSON.stringify(
              withExpectedVersion(operation.payload, expectedVersion),
            ),
          },
        );
        return { status: 'ok', entity: folder, version: folder.version };
      }
      await apiFetch<void>(
        `/api/notes/folders/${id}${deleteSuffix(expectedVersion)}`,
        { method: 'DELETE' },
      );
      return { status: 'ok', deleted: true };
    }
    case 'calendarEvent': {
      if (operation.kind === 'create') {
        const event = await apiFetch<CalendarEvent>('/api/events', {
          method: 'POST',
          body: JSON.stringify({ ...operation.payload, id: operation.entityId }),
        });
        return { status: 'ok', entity: event, version: event.version };
      }
      if (operation.kind === 'update') {
        const event = await apiFetch<CalendarEvent>(`/api/events/${id}`, {
          method: 'PUT',
          body: JSON.stringify(
            withExpectedVersion(operation.payload, expectedVersion),
          ),
        });
        return { status: 'ok', entity: event, version: event.version };
      }
      await apiFetch<void>(`/api/events/${id}${deleteSuffix(expectedVersion)}`, {
        method: 'DELETE',
      });
      return { status: 'ok', deleted: true };
    }
    default:
      throw new Error(
        `Unsupported offline sync entity: ${operation.entityType}`,
      );
  }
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

import type { CalendarEvent, NoteDetail, NoteFolder, UserCalendar } from '../../types/atrium';
import type { MirroredNote, OfflineStorageAdapter } from './types.ts';
import { createOfflineRepository, eventMirrorKey } from './repository.ts';
import type { OfflineEntityType } from './outbox.ts';

/**
 * Small per-entity adapter table so the sync engine, conflict resolver, and
 * sync transport apply the same mirror/tombstone/conflict-copy rules for each
 * offline entity type without repeating switches.
 */
export interface OfflineEntityAdapter {
  readonly conflictCopyField: 'currentNote' | 'currentFolder' | 'currentEvent' | null;
  applyUpsert(storage: OfflineStorageAdapter, entity: unknown): Promise<void>;
  applyTombstone(storage: OfflineStorageAdapter, id: string): Promise<void>;
  removeMirrorItem(storage: OfflineStorageAdapter, id: string): Promise<void>;
  updateMirrorVersion(
    storage: OfflineStorageAdapter,
    id: string,
    version: number,
  ): Promise<void>;
  adoptServerCopy(storage: OfflineStorageAdapter, serverCopy: unknown): Promise<void>;
}

const noteAdapter: OfflineEntityAdapter = {
  conflictCopyField: 'currentNote',
  async applyUpsert(storage, entity) {
    await createOfflineRepository(storage).saveNote(entity as NoteDetail);
  },
  async applyTombstone(storage, id) {
    await storage.delete('notes', id);
  },
  async removeMirrorItem(storage, id) {
    await storage.delete('notes', id);
  },
  async updateMirrorVersion(storage, id, version) {
    const record = await storage.get<MirroredNote>('notes', id);
    if (!record) return;
    if (record.detail) {
      await createOfflineRepository(storage).saveNote({
        ...record.detail,
        version,
      });
    } else {
      await storage.put('notes', id, {
        ...record,
        summary: { ...record.summary, version },
      });
    }
  },
  async adoptServerCopy(storage, serverCopy) {
    await createOfflineRepository(storage).saveNote(serverCopy as NoteDetail);
  },
};

const noteFolderAdapter: OfflineEntityAdapter = {
  conflictCopyField: 'currentFolder',
  async applyUpsert(storage, entity) {
    const folder = entity as NoteFolder;
    await storage.put('noteFolders', folder.id, folder);
  },
  async applyTombstone(storage, id) {
    await storage.delete('noteFolders', id);
  },
  async removeMirrorItem(storage, id) {
    await storage.delete('noteFolders', id);
  },
  async updateMirrorVersion(storage, id, version) {
    const folder = await storage.get<NoteFolder>('noteFolders', id);
    if (!folder) return;
    await storage.put('noteFolders', id, { ...folder, version });
  },
  async adoptServerCopy(storage, serverCopy) {
    const folder = serverCopy as NoteFolder;
    await storage.put('noteFolders', folder.id, folder);
  },
};

const calendarAdapter: OfflineEntityAdapter = {
  conflictCopyField: null,
  async applyUpsert(storage, entity) {
    const calendar = entity as UserCalendar;
    await storage.put('calendars', calendar.id, calendar);
  },
  async applyTombstone(storage, id) {
    await storage.delete('calendars', id);
  },
  async removeMirrorItem(storage, id) {
    await storage.delete('calendars', id);
  },
  async updateMirrorVersion() {
    // Calendars are read-only mirror metadata and carry no optimistic version
    // (the sync feed emits version 0), so there is nothing to update.
  },
  async adoptServerCopy(storage, serverCopy) {
    const calendar = serverCopy as UserCalendar;
    await storage.put('calendars', calendar.id, calendar);
  },
};

const calendarEventAdapter: OfflineEntityAdapter = {
  conflictCopyField: 'currentEvent',
  async applyUpsert(storage, entity) {
    const event = entity as CalendarEvent;
    await storage.put('calendarEvents', eventMirrorKey(event), event);
  },
  async applyTombstone(storage, id) {
    const events = await storage.getAll<CalendarEvent>('calendarEvents');
    const doomed = events.filter(
      (event) => event.id === id || event.seriesMasterId === id,
    );
    await Promise.all(
      doomed.map((event) =>
        storage.delete('calendarEvents', eventMirrorKey(event)),
      ),
    );
  },
  async removeMirrorItem(storage, id) {
    const events = await storage.getAll<CalendarEvent>('calendarEvents');
    const doomed = events.filter((event) => event.id === id);
    await Promise.all(
      doomed.map((event) =>
        storage.delete('calendarEvents', eventMirrorKey(event)),
      ),
    );
  },
  async updateMirrorVersion(storage, id, version) {
    const events = await storage.getAll<CalendarEvent>('calendarEvents');
    const match = events.find((event) => event.id === id);
    if (!match) return;
    await storage.put('calendarEvents', eventMirrorKey(match), {
      ...match,
      version,
    });
  },
  async adoptServerCopy(storage, serverCopy) {
    const event = serverCopy as CalendarEvent;
    await storage.put('calendarEvents', eventMirrorKey(event), event);
  },
};

export const OFFLINE_ENTITY_ADAPTERS: Record<OfflineEntityType, OfflineEntityAdapter> = {
  note: noteAdapter,
  noteFolder: noteFolderAdapter,
  calendar: calendarAdapter,
  calendarEvent: calendarEventAdapter,
};

export function getOfflineEntityAdapter(
  entityType: OfflineEntityType,
): OfflineEntityAdapter {
  return OFFLINE_ENTITY_ADAPTERS[entityType];
}

export function conflictServerCopyFromBody(
  entityType: OfflineEntityType,
  body:
    | {
        currentNote?: unknown;
        currentFolder?: unknown;
        currentEvent?: unknown;
      }
    | undefined,
): unknown {
  const field = OFFLINE_ENTITY_ADAPTERS[entityType].conflictCopyField;
  return field ? body?.[field] ?? null : null;
}

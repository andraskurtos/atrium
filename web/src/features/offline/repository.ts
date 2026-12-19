import type {
  CalendarEvent,
  NoteDetail,
  NoteFolder,
  NoteSummary,
  NoteTagCount,
  NotesTreeResponse,
  UserCalendar,
} from '../../types/atrium';
import type {
  MirroredEventQuery,
  MirroredNote,
  MirroredNoteSearchParams,
  NotesTreeExtras,
  OfflineMetadata,
  OfflineRepository,
  OfflineSessionMarker,
  OfflineStorageAdapter,
} from './types.ts';
import { expandRecurrenceOccurrences } from './recurrence.ts';
import { hasRecurrenceRule } from './offlineScope.ts';

const METADATA_KEYS = {
  syncCursor: 'syncCursor',
  lastSyncedAt: 'lastSyncedAt',
  sessionMarker: 'sessionMarker',
  notesTreeExtras: 'notesTreeExtras',
} as const;

const MIRRORED_STORES = ['notes', 'noteFolders', 'calendars', 'calendarEvents'] as const;

export function noteDetailToSummary(detail: NoteDetail): NoteSummary {
  return {
    id: detail.id,
    folderId: detail.folderId,
    title: detail.title,
    tags: detail.tags,
    excerpt: buildExcerpt(detail.content),
    allowAgentRead: detail.allowAgentRead,
    effectiveAllowAgentRead: detail.effectiveAllowAgentRead,
    version: detail.version,
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
    universityCourseId: detail.universityCourseId,
    universityActivityItemId: detail.universityActivityItemId,
    calendarEventId: detail.calendarEventId,
    calendarOccurrenceStartAt: detail.calendarOccurrenceStartAt,
    dailyDate: detail.dailyDate,
    recipeId: detail.recipeId,
    linkKind: detail.linkKind,
    linkLabel: detail.linkLabel,
    learningCurriculumId: detail.learningCurriculumId,
    learningTopicId: detail.learningTopicId,
    syncToKnowledgeGraph: detail.syncToKnowledgeGraph,
    effectiveSyncToKnowledgeGraph: detail.effectiveSyncToKnowledgeGraph,
    noteKind: detail.noteKind,
    primarySketchId: detail.primarySketchId,
  };
}

export function buildExcerpt(content: string): string {
  const normalized = content.replace(/\s+/g, ' ').trim();
  if (normalized.length <= 160) return normalized;
  return `${normalized.slice(0, 157)}…`;
}

export function eventMirrorKey(event: CalendarEvent): string {
  return event.occurrenceStartAt ? `${event.id}@${event.occurrenceStartAt}` : event.id;
}

function countTags(summaries: NoteSummary[]): NoteTagCount[] {
  const counts = new Map<string, number>();
  for (const summary of summaries) {
    for (const tag of summary.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

function normalizeExtras(extras: NotesTreeExtras | null): NotesTreeExtras {
  return {
    tags: extras?.tags ?? [],
    university: extras?.university ?? [],
    events: extras?.events ?? [],
    daily: extras?.daily ?? [],
    recipes: extras?.recipes ?? [],
    learningCurriculums: extras?.learningCurriculums ?? [],
  };
}

function compareFolders(a: NoteFolder, b: NoteFolder): number {
  return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);
}

function timestamp(value: string): number | null {
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

export function filterMirroredEvents(
  events: CalendarEvent[],
  params: MirroredEventQuery | undefined,
  visibleCalendarIds: Set<string> | null,
): CalendarEvent[] {
  const fromMs = params?.from ? timestamp(params.from) : null;
  const toMs = params?.to ? timestamp(params.to) : null;
  const calendarIds =
    params?.calendarIds && params.calendarIds.length > 0 ? new Set(params.calendarIds) : null;

  return events.filter((event) => {
    if (calendarIds && !calendarIds.has(event.calendarId)) return false;
    if (params?.visibleOnly && visibleCalendarIds && !visibleCalendarIds.has(event.calendarId)) {
      return false;
    }
    const startMs = timestamp(event.startAt);
    const endMs = timestamp(event.endAt);
    if (fromMs !== null) {
      if (endMs !== null && startMs !== null) {
        const pointEvent = startMs === endMs;
        if (pointEvent ? startMs < fromMs : endMs <= fromMs) return false;
      }
    }
    if (toMs !== null && startMs !== null && startMs >= toMs) return false;
    return true;
  });
}

export function collectSubtreeFolderIds(
  folders: NoteFolder[],
  rootId: string,
): Set<string> {
  const result = new Set<string>([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const folder of folders) {
      if (folder.parentFolderId && result.has(folder.parentFolderId) && !result.has(folder.id)) {
        result.add(folder.id);
        changed = true;
      }
    }
  }
  return result;
}

export function filterMirroredNotes(
  records: MirroredNote[],
  folders: NoteFolder[],
  params: MirroredNoteSearchParams,
): NoteSummary[] {
  const query = params.q?.trim().toLowerCase() ?? '';
  const searchIn = params.searchIn ?? 'all';
  const tagFilter = params.tag?.trim().toLowerCase() ?? '';
  let allowedFolderIds: Set<string> | null = null;
  if (params.folderId) {
    allowedFolderIds =
      params.includeSubfolders === false
        ? new Set([params.folderId])
        : collectSubtreeFolderIds(folders, params.folderId);
  }

  return records
    .filter((record) => {
      const summary = record.summary;
      if (allowedFolderIds) {
        if (!summary.folderId || !allowedFolderIds.has(summary.folderId)) return false;
      }
      if (tagFilter && !summary.tags.some((tag) => tag.toLowerCase() === tagFilter)) {
        return false;
      }
      if (!query) return true;
      if (searchIn === 'titles' || searchIn === 'all') {
        if (summary.title.toLowerCase().includes(query)) return true;
      }
      if (searchIn === 'content' || searchIn === 'all') {
        if (record.detail?.content.toLowerCase().includes(query)) return true;
      }
      if (searchIn === 'tags' || searchIn === 'all') {
        if (summary.tags.some((tag) => tag.toLowerCase().includes(query))) return true;
      }
      return false;
    })
    .map((record) => record.summary);
}

export function expandStoredEvents(
  events: CalendarEvent[],
  params?: MirroredEventQuery,
): CalendarEvent[] {
  const parsedFrom = params?.from ? Date.parse(params.from) : null;
  const parsedTo = params?.to ? Date.parse(params.to) : null;
  const rangeFrom = parsedFrom !== null && !Number.isNaN(parsedFrom) ? parsedFrom : null;
  const rangeTo = parsedTo !== null && !Number.isNaN(parsedTo) ? parsedTo : null;

  const mastersById = new Map<string, CalendarEvent>();
  const exceptionsByMaster = new Map<string, CalendarEvent[]>();
  const standalone: CalendarEvent[] = [];

  for (const event of events) {
    const isException =
      Boolean(event.isRecurrenceException) ||
      (event.seriesMasterId !== null &&
        event.seriesMasterId !== undefined &&
        event.seriesMasterId !== event.id);
    if (isException) {
      const masterId = event.seriesMasterId ?? event.id;
      const list = exceptionsByMaster.get(masterId) ?? [];
      list.push(event);
      exceptionsByMaster.set(masterId, list);
      continue;
    }
    if (event.isRecurrenceExceptionDeleted) {
      continue;
    }
    if (hasRecurrenceRule(event.recurrenceRule)) {
      const current = mastersById.get(event.id);
      if (
        !current ||
        Date.parse(event.startAt) < Date.parse(current.startAt)
      ) {
        mastersById.set(event.id, event);
      }
      continue;
    }
    standalone.push(event);
  }

  const output = new Map<string, CalendarEvent>();
  const addEvent = (event: CalendarEvent) => {
    output.set(`${event.id}:${event.occurrenceStartAt ?? event.startAt}`, event);
  };
  for (const event of standalone) addEvent(event);

  for (const [masterId, exceptions] of exceptionsByMaster) {
    if (!mastersById.has(masterId)) {
      // Orphaned exception rows are still readable standalone events.
      for (const exception of exceptions) {
        if (!exception.isRecurrenceExceptionDeleted) addEvent(exception);
      }
    }
  }

  for (const [masterId, master] of mastersById) {
    const exceptions = exceptionsByMaster.get(masterId) ?? [];
    const suppressedStarts = new Set<number>();
    for (const exception of exceptions) {
      const original = exception.occurrenceStartAt ?? exception.startAt;
      const originalMs = Date.parse(original);
      if (!Number.isNaN(originalMs)) suppressedStarts.add(originalMs);
      if (!exception.isRecurrenceExceptionDeleted) {
        addEvent(exception);
      }
    }

    const masterStartMs = Date.parse(master.startAt);
    if (Number.isNaN(masterStartMs)) {
      addEvent(master);
      continue;
    }
    const fallbackTo = Math.max(Date.now(), masterStartMs) + 365 * 24 * 60 * 60 * 1000;
    const expandFrom = rangeFrom ?? masterStartMs;
    const expandTo = rangeTo ?? fallbackTo;
    if (expandTo <= expandFrom) continue;

    const expanded = expandRecurrenceOccurrences(master, {
      from: new Date(expandFrom).toISOString(),
      to: new Date(expandTo).toISOString(),
    });
    if (expanded.length === 0) {
      if (!hasRecurrenceRule(master.recurrenceRule)) addEvent(master);
      continue;
    }
    for (const occurrence of expanded) {
      const occStartMs = Date.parse(occurrence.occurrenceStartAt);
      if (!Number.isNaN(occStartMs) && suppressedStarts.has(occStartMs)) {
        continue;
      }
      addEvent({
        ...master,
        startAt: occurrence.startAt,
        endAt: occurrence.endAt,
        occurrenceStartAt: occurrence.occurrenceStartAt,
        seriesMasterId: master.id,
        isRecurring: true,
        isRecurrenceException: false,
      });
    }
  }

  return Array.from(output.values()).sort(
    (a, b) =>
      Date.parse(a.startAt) - Date.parse(b.startAt) ||
      Date.parse(a.endAt) - Date.parse(b.endAt) ||
      a.title.localeCompare(b.title),
  );
}

export function createOfflineRepository(adapter: OfflineStorageAdapter): OfflineRepository {
  async function readMetadataValue<T>(key: string): Promise<T | null> {
    return adapter.get<T>('metadata', key);
  }

  async function readMetadata(): Promise<OfflineMetadata> {
    const [syncCursor, lastSyncedAt, sessionMarker] = await Promise.all([
      readMetadataValue<string>(METADATA_KEYS.syncCursor),
      readMetadataValue<string>(METADATA_KEYS.lastSyncedAt),
      readMetadataValue<OfflineSessionMarker>(METADATA_KEYS.sessionMarker),
    ]);
    return {
      syncCursor: syncCursor ?? null,
      lastSyncedAt: lastSyncedAt ?? null,
      sessionMarker: sessionMarker ?? null,
    };
  }

  async function replaceStore<T extends { id: string }>(
    store: 'noteFolders' | 'calendars',
    nextItems: T[],
  ): Promise<void> {
    const existing = await adapter.getAll<T>(store);
    const nextIds = new Set(nextItems.map((item) => item.id));
    await Promise.all(
      existing
        .filter((item) => !nextIds.has(item.id))
        .map((item) => adapter.delete(store, item.id)),
    );
    await Promise.all(nextItems.map((item) => adapter.put(store, item.id, item)));
  }

  return {
    async getNotesTree(): Promise<NotesTreeResponse> {
      const [folders, records, extrasRaw] = await Promise.all([
        adapter.getAll<NoteFolder>('noteFolders'),
        adapter.getAll<MirroredNote>('notes'),
        readMetadataValue<NotesTreeExtras>(METADATA_KEYS.notesTreeExtras),
      ]);
      const sortedRecords = [...records].sort((a, b) => a.order - b.order);
      const summaries = sortedRecords.map((record) => record.summary);
      const extras = normalizeExtras(extrasRaw);
      return {
        folders: [...folders].sort(compareFolders),
        notes: summaries,
        tags: extras.tags && extras.tags.length > 0 ? extras.tags : countTags(summaries),
        university: extras.university,
        events: extras.events,
        daily: extras.daily,
        recipes: extras.recipes,
        learningCurriculums: extras.learningCurriculums,
      };
    },

    async saveNotesTree(tree: NotesTreeResponse): Promise<void> {
      const [existingFolders, existingNotes] = await Promise.all([
        adapter.getAll<NoteFolder>('noteFolders'),
        adapter.getAll<MirroredNote>('notes'),
      ]);
      const nextFolderIds = new Set(tree.folders.map((folder) => folder.id));
      const nextNoteIds = new Set(tree.notes.map((note) => note.id));
      const existingNoteById = new Map(existingNotes.map((record) => [record.summary.id, record]));

      await Promise.all([
        ...existingFolders
          .filter((folder) => !nextFolderIds.has(folder.id))
          .map((folder) => adapter.delete('noteFolders', folder.id)),
        ...existingNotes
          .filter((record) => !nextNoteIds.has(record.summary.id))
          .map((record) => adapter.delete('notes', record.summary.id)),
      ]);

      await Promise.all(tree.folders.map((folder) => adapter.put('noteFolders', folder.id, folder)));

      const records: MirroredNote[] = tree.notes.map((summary, index) => {
        const existing = existingNoteById.get(summary.id);
        return {
          summary,
          detail: existing?.detail ?? null,
          order: index,
        };
      });
      await Promise.all(
        records.map((record) => adapter.put('notes', record.summary.id, record)),
      );

      const extras: NotesTreeExtras = {
        tags: tree.tags,
        university: tree.university,
        events: tree.events,
        daily: tree.daily,
        recipes: tree.recipes,
        learningCurriculums: tree.learningCurriculums,
      };
      await adapter.put('metadata', METADATA_KEYS.notesTreeExtras, extras);
    },

    async getNote(id: string): Promise<NoteDetail | null> {
      const record = await adapter.get<MirroredNote>('notes', id);
      return record?.detail ?? null;
    },

    async saveNote(detail: NoteDetail): Promise<void> {
      const existing = await adapter.get<MirroredNote>('notes', detail.id);
      const nextOrder =
        existing?.order ??
        (await adapter.getAll<MirroredNote>('notes')).reduce(
          (max, record) => Math.max(max, record.order + 1),
          0,
        );
      const record: MirroredNote = {
        summary: noteDetailToSummary(detail),
        detail,
        order: nextOrder,
      };
      await adapter.put('notes', detail.id, record);
    },

    async searchNotes(params: MirroredNoteSearchParams): Promise<NoteSummary[]> {
      const [records, folders] = await Promise.all([
        adapter.getAll<MirroredNote>('notes'),
        adapter.getAll<NoteFolder>('noteFolders'),
      ]);
      const sorted = [...records].sort((a, b) => a.order - b.order);
      return filterMirroredNotes(sorted, folders, params);
    },

    async listCalendars(): Promise<UserCalendar[]> {
      return adapter.getAll<UserCalendar>('calendars');
    },

    async saveCalendars(calendars: UserCalendar[]): Promise<void> {
      await replaceStore('calendars', calendars);
    },

    async listEvents(params?: MirroredEventQuery): Promise<CalendarEvent[]> {
      const events = await adapter.getAll<CalendarEvent>('calendarEvents');
      let visibleIds: Set<string> | null = null;
      if (params?.visibleOnly) {
        const calendars = await adapter.getAll<UserCalendar>('calendars');
        visibleIds = new Set(calendars.filter((calendar) => calendar.isVisible).map((c) => c.id));
      }
      if (!params?.from && !params?.to) {
        return filterMirroredEvents(events, params, visibleIds);
      }
      return filterMirroredEvents(
        expandStoredEvents(events, params),
        params,
        visibleIds,
      );
    },

    async saveEvents(events: CalendarEvent[]): Promise<void> {
      await Promise.all(
        events.map((event) => adapter.put('calendarEvents', eventMirrorKey(event), event)),
      );
    },

    async getMetadata(): Promise<OfflineMetadata> {
      return readMetadata();
    },

    async updateMetadata(
      patch: Partial<Omit<OfflineMetadata, 'sessionMarker'>>,
    ): Promise<OfflineMetadata> {
      const writes: Promise<void>[] = [];
      if (patch.syncCursor !== undefined) {
        writes.push(
          patch.syncCursor === null
            ? adapter.delete('metadata', METADATA_KEYS.syncCursor)
            : adapter.put('metadata', METADATA_KEYS.syncCursor, patch.syncCursor),
        );
      }
      if (patch.lastSyncedAt !== undefined) {
        writes.push(
          patch.lastSyncedAt === null
            ? adapter.delete('metadata', METADATA_KEYS.lastSyncedAt)
            : adapter.put('metadata', METADATA_KEYS.lastSyncedAt, patch.lastSyncedAt),
        );
      }
      await Promise.all(writes);
      return readMetadata();
    },

    async setSessionMarker(marker: OfflineSessionMarker): Promise<void> {
      await adapter.put('metadata', METADATA_KEYS.sessionMarker, marker);
    },

    async hasMirrorData(): Promise<boolean> {
      const counts = await Promise.all(
        MIRRORED_STORES.map(async (store) => (await adapter.getAll<unknown>(store)).length),
      );
      return counts.some((count) => count > 0);
    },

    async clear(): Promise<void> {
      await adapter.clear();
    },
  };
}

import type {
  CalendarEvent,
  EventNotesGroup,
  LearningCurriculumNotesTree,
  NoteDetail,
  NoteSummary,
  NoteTagCount,
  NotesTreeResponse,
  RecipeSummary,
  UniversitySemesterNotesTree,
  UserCalendar,
} from '../../types/atrium';

export interface OfflineSessionMarker {
  userId: string;
  email: string;
  displayName: string;
}

export interface OfflineMetadata {
  syncCursor: string | null;
  lastSyncedAt: string | null;
  sessionMarker: OfflineSessionMarker | null;
}

export interface MirroredNote {
  summary: NoteSummary;
  detail: NoteDetail | null;
  order: number;
}

export interface NotesTreeExtras {
  tags?: NoteTagCount[];
  university: UniversitySemesterNotesTree[];
  events: EventNotesGroup[];
  daily: NoteSummary[];
  recipes?: RecipeSummary[];
  learningCurriculums?: LearningCurriculumNotesTree[];
}

export type OfflineStoreName =
  | 'notes'
  | 'noteFolders'
  | 'calendars'
  | 'calendarEvents'
  | 'metadata'
  | 'outbox';

export const OFFLINE_STORE_NAMES: readonly OfflineStoreName[] = [
  'notes',
  'noteFolders',
  'calendars',
  'calendarEvents',
  'metadata',
  'outbox',
];

/**
 * Thin key/value storage seam scoped to one user partition. The IndexedDB
 * adapter implements this per-user database; tests inject an in-memory one.
 */
export interface OfflineStorageAdapter {
  getAll<T>(store: OfflineStoreName): Promise<T[]>;
  get<T>(store: OfflineStoreName, key: string): Promise<T | null>;
  put<T>(store: OfflineStoreName, key: string, value: T): Promise<void>;
  delete(store: OfflineStoreName, key: string): Promise<void>;
  clearStore(store: OfflineStoreName): Promise<void>;
  clear(): Promise<void>;
}

/** Opens one storage partition per user id. */
export interface OfflineStorageFactory {
  open(userId: string): OfflineStorageAdapter;
}

/** Offline key/value used for the discoverable session marker. */
export interface OfflineKeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface MirroredEventQuery {
  from?: string;
  to?: string;
  calendarIds?: string[];
  visibleOnly?: boolean;
}

export interface MirroredNoteSearchParams {
  q?: string;
  searchIn?: 'all' | 'titles' | 'content' | 'tags';
  tag?: string;
  folderId?: string;
  includeSubfolders?: boolean;
}

export interface OfflineRepository {
  getNotesTree(): Promise<NotesTreeResponse>;
  saveNotesTree(tree: NotesTreeResponse): Promise<void>;
  getNote(id: string): Promise<NoteDetail | null>;
  saveNote(detail: NoteDetail): Promise<void>;
  searchNotes(params: MirroredNoteSearchParams): Promise<NoteSummary[]>;
  listCalendars(): Promise<UserCalendar[]>;
  saveCalendars(calendars: UserCalendar[]): Promise<void>;
  listEvents(params?: MirroredEventQuery): Promise<CalendarEvent[]>;
  saveEvents(events: CalendarEvent[]): Promise<void>;
  getMetadata(): Promise<OfflineMetadata>;
  updateMetadata(patch: Partial<Omit<OfflineMetadata, 'sessionMarker'>>): Promise<OfflineMetadata>;
  setSessionMarker(marker: OfflineSessionMarker): Promise<void>;
  hasMirrorData(): Promise<boolean>;
  clear(): Promise<void>;
}

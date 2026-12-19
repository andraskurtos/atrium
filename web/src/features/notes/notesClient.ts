import { ApiError, apiFetch } from '../account/authClient';
import { populateNoteDetails, readThroughMirror } from '../offline/mirrorSync';
import {
  canMutateNoteOffline,
  createFolderLocally,
  createNoteLocally,
  deleteFolderLocally,
  deleteNoteLocally,
  OfflineMutationMissError,
  OfflineMutationUnsupportedError,
  updateFolderLocally,
  updateNoteLocally,
} from '../offline/optimisticMutations';
import { getEntityConflict } from '../offline/conflicts';
import { readOutboxOperations } from '../offline/outbox';
import {
  getActiveOfflineRepository,
  getActiveOfflineStorage,
  isOfflineMirrorSession,
  notifyOfflineLocalMutation,
  recordMirrorSync,
} from '../offline/runtime';
import type { OfflineRepository, OfflineStorageAdapter } from '../offline/types';
import { buildCreateNoteBody } from './notesPayload';
import type {
  NoteDetail,
  NoteFolder,
  NoteKind,
  NoteSummary,
  NotesTreeResponse,
} from '../../types/atrium';

export class NoteConflictError extends Error {
  readonly currentNote: NoteDetail;

  constructor(message: string, currentNote: NoteDetail) {
    super(message);
    this.name = 'NoteConflictError';
    this.currentNote = currentNote;
  }
}

const inFlightNoteDetails = new Set<string>();

function mirrorNoteDetailsInBackground(
  summaries: NoteSummary[],
  repository: OfflineRepository,
): void {
  const pending = summaries.filter((summary) => !inFlightNoteDetails.has(summary.id));
  if (pending.length === 0) return;
  for (const summary of pending) inFlightNoteDetails.add(summary.id);
  void populateNoteDetails({
    summaries: pending,
    concurrency: 4,
    fetchNote: (id) => apiFetch<NoteDetail>(`/api/notes/${encodeURIComponent(id)}`),
    saveNote: async (detail) => {
      await repository.saveNote(detail);
    },
  }).finally(() => {
    for (const summary of pending) inFlightNoteDetails.delete(summary.id);
  });
}

async function hasQueuedOfflineWork(
  storage: OfflineStorageAdapter,
): Promise<boolean> {
  // Conflicts always leave parked outbox operations behind, so pending ops
  // cover both queued mutations and unresolved conflict state.
  return (await readOutboxOperations(storage)).length > 0;
}

async function hasQueuedOfflineEntity(
  storage: OfflineStorageAdapter,
  entityType: 'note' | 'noteFolder',
  entityId: string,
): Promise<boolean> {
  const [operations, conflict] = await Promise.all([
    readOutboxOperations(storage),
    getEntityConflict(storage, entityType, entityId),
  ]);
  if (conflict) return true;
  return operations.some(
    (operation) =>
      operation.entityType === entityType && operation.entityId === entityId,
  );
}

function isOfflineEligibleNoteCreate(input: {
  noteKind?: NoteKind | null;
  universityCourseId?: string | null;
  universityActivityItemId?: string | null;
  learningCurriculumId?: string | null;
  learningTopicId?: string | null;
}): boolean {
  if (input.noteKind === 'handwritten') return false;
  if (
    input.universityCourseId ||
    input.universityActivityItemId ||
    input.learningCurriculumId ||
    input.learningTopicId
  ) {
    return false;
  }
  return true;
}

function triggerLocalMutationSync(): void {
  void notifyOfflineLocalMutation().catch(() => undefined);
}

export async function getNotesTree(): Promise<NotesTreeResponse> {
  const repository = getActiveOfflineRepository();
  if (!repository) return apiFetch<NotesTreeResponse>('/api/notes/tree');
  const storage = getActiveOfflineStorage();
  if (
    storage &&
    (isOfflineMirrorSession() || (await hasQueuedOfflineWork(storage)))
  ) {
    return repository.getNotesTree();
  }
  return readThroughMirror({
    fetchOnline: () => apiFetch<NotesTreeResponse>('/api/notes/tree'),
    readMirror: () => repository.getNotesTree(),
    saveMirror: async (fresh) => {
      const pending = storage ? await hasQueuedOfflineWork(storage) : false;
      if (pending) return;
      await repository.saveNotesTree(fresh);
      await recordMirrorSync(repository);
      mirrorNoteDetailsInBackground(fresh.notes, repository);
    },
    preferMirror: isOfflineMirrorSession(),
  });
}

export type NoteSearchMode = 'titles' | 'content' | 'tags';

export async function searchNotes(params: {
  q?: string;
  searchIn?: 'all' | NoteSearchMode;
  tag?: string;
  folderId?: string;
  includeSubfolders?: boolean;
}): Promise<NoteSummary[]> {
  const qs = new URLSearchParams();
  if (params.q && params.q.trim()) qs.set('q', params.q.trim());
  if (params.searchIn && params.searchIn !== 'all') {
    qs.set('searchIn', params.searchIn);
  }
  if (params.tag && params.tag.trim()) qs.set('tag', params.tag.trim());
  if (params.folderId) qs.set('folderId', params.folderId);
  if (params.includeSubfolders === false) qs.set('includeSubfolders', 'false');
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const repository = getActiveOfflineRepository();
  if (!repository) return apiFetch<NoteSummary[]>(`/api/notes${suffix}`);
  const storage = getActiveOfflineStorage();
  if (
    storage &&
    (isOfflineMirrorSession() || (await hasQueuedOfflineWork(storage)))
  ) {
    return repository.searchNotes(params);
  }
  return readThroughMirror({
    fetchOnline: () => apiFetch<NoteSummary[]>(`/api/notes${suffix}`),
    readMirror: () => repository.searchNotes(params),
    preferMirror: isOfflineMirrorSession(),
  });
}

export async function getNote(id: string): Promise<NoteDetail> {
  const repository = getActiveOfflineRepository();
  if (!repository) {
    return apiFetch<NoteDetail>(`/api/notes/${encodeURIComponent(id)}`);
  }
  const storage = getActiveOfflineStorage();
  if (
    storage &&
    (isOfflineMirrorSession() ||
      (await hasQueuedOfflineEntity(storage, 'note', id)))
  ) {
    const mirrored = await repository.getNote(id);
    if (!mirrored) {
      throw new Error('This note is not available offline yet.');
    }
    return mirrored;
  }
  return readThroughMirror({
    fetchOnline: () => apiFetch<NoteDetail>(`/api/notes/${encodeURIComponent(id)}`),
    readMirror: async () => {
      const mirrored = await repository.getNote(id);
      if (!mirrored) {
        throw new Error('This note is not available offline yet.');
      }
      return mirrored;
    },
    saveMirror: async (fresh) => {
      await repository.saveNote(fresh);
      await recordMirrorSync(repository);
    },
    preferMirror: isOfflineMirrorSession(),
  });
}

export async function createNoteFolder(input: {
  name: string;
  parentFolderId?: string | null;
  allowAgentRead?: boolean;
  syncToKnowledgeGraph?: boolean | null;
}): Promise<NoteFolder> {
  const storage = getActiveOfflineStorage();
  if (storage) {
    const folder = await createFolderLocally(storage, input);
    triggerLocalMutationSync();
    return folder;
  }
  return apiFetch<NoteFolder>('/api/notes/folders', {
    method: 'POST',
    body: JSON.stringify({
      name: input.name,
      parentFolderId: input.parentFolderId ?? null,
      allowAgentRead: input.allowAgentRead ?? true,
      syncToKnowledgeGraph: input.syncToKnowledgeGraph ?? null,
    }),
  });
}

export async function updateNoteFolder(
  id: string,
  input: {
    name?: string;
    parentFolderId?: string | null;
    moveToRoot?: boolean;
    allowAgentRead?: boolean;
    syncToKnowledgeGraph?: boolean | null;
  },
): Promise<NoteFolder> {
  const storage = getActiveOfflineStorage();
  if (storage) {
    try {
      const folder = await updateFolderLocally(storage, id, input);
      triggerLocalMutationSync();
      return folder;
    } catch (err) {
      if (
        !(err instanceof OfflineMutationMissError) &&
        !(err instanceof OfflineMutationUnsupportedError)
      ) {
        throw err;
      }
    }
  }
  return apiFetch<NoteFolder>(`/api/notes/folders/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify({
      ...input,
      clearSyncToKnowledgeGraph: input.syncToKnowledgeGraph === null,
    }),
  });
}

export async function deleteNoteFolder(id: string): Promise<void> {
  const storage = getActiveOfflineStorage();
  if (storage) {
    try {
      await deleteFolderLocally(storage, id);
      triggerLocalMutationSync();
      return;
    } catch (err) {
      if (
        !(err instanceof OfflineMutationMissError) &&
        !(err instanceof OfflineMutationUnsupportedError)
      ) {
        throw err;
      }
    }
  }
  await apiFetch<void>(`/api/notes/folders/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function createNote(input: {
  title?: string;
  folderId?: string | null;
  universityCourseId?: string | null;
  universityActivityItemId?: string | null;
  learningCurriculumId?: string | null;
  learningTopicId?: string | null;
  content?: string;
  allowAgentRead?: boolean;
  syncToKnowledgeGraph?: boolean | null;
  noteKind?: NoteKind | null;
  readAloudScript?: string | null;
}): Promise<NoteDetail> {
  const storage = getActiveOfflineStorage();
  if (storage && isOfflineEligibleNoteCreate(input)) {
    const created = await createNoteLocally(storage, input);
    triggerLocalMutationSync();
    return created;
  }
  return apiFetch<NoteDetail>('/api/notes', {
    method: 'POST',
    body: JSON.stringify(buildCreateNoteBody(input)),
  });
}

export async function openLinkedNote(
  input:
    | { kind: 'university_item'; universityActivityItemId: string }
    | {
        kind: 'calendar_event';
        calendarEventId: string;
        occurrenceStartAt?: string | null;
      }
    | { kind: 'daily'; dailyDate: string },
): Promise<NoteDetail> {
  return apiFetch<NoteDetail>('/api/notes/linked', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateNote(
  id: string,
  input: {
    title?: string;
    content?: string;
    tags?: string[];
    folderId?: string | null;
    moveToRoot?: boolean;
    allowAgentRead?: boolean;
    expectedVersion?: number;
    syncToKnowledgeGraph?: boolean | null;
    readAloudScript?: string | null;
  },
): Promise<NoteDetail> {
  const storage = getActiveOfflineStorage();
  if (storage && (await canMutateNoteOffline(storage, id))) {
    try {
      const updated = await updateNoteLocally(storage, id, input);
      triggerLocalMutationSync();
      return updated;
    } catch (err) {
      if (
        !(err instanceof OfflineMutationMissError) &&
        !(err instanceof OfflineMutationUnsupportedError)
      ) {
        throw err;
      }
    }
  }
  try {
    return await apiFetch<NoteDetail>(`/api/notes/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({
        ...input,
        clearSyncToKnowledgeGraph: input.syncToKnowledgeGraph === null,
        clearReadAloudScript: input.readAloudScript === null,
      }),
    });
  } catch (err) {
    if (err instanceof ApiError && err.status === 409) {
      const payload = err.body as
        | { error?: string; currentNote?: NoteDetail }
        | undefined;
      if (payload?.currentNote) {
        throw new NoteConflictError(
          payload.error ?? 'Note was modified elsewhere.',
          payload.currentNote,
        );
      }
    }
    throw err;
  }
}

export async function deleteNote(id: string): Promise<void> {
  const storage = getActiveOfflineStorage();
  if (storage && (await canMutateNoteOffline(storage, id))) {
    try {
      await deleteNoteLocally(storage, id);
      triggerLocalMutationSync();
      return;
    } catch (err) {
      if (
        !(err instanceof OfflineMutationMissError) &&
        !(err instanceof OfflineMutationUnsupportedError)
      ) {
        throw err;
      }
    }
  }
  await apiFetch<void>(`/api/notes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

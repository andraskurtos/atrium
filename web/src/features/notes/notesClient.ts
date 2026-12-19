import { ApiError, apiFetch } from '../account/authClient';
import { populateNoteDetails, readThroughMirror } from '../offline/mirrorSync';
import {
  getActiveOfflineRepository,
  isOfflineMirrorSession,
  recordMirrorSync,
} from '../offline/runtime';
import type { OfflineRepository } from '../offline/types';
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

export async function getNotesTree(): Promise<NotesTreeResponse> {
  const repository = getActiveOfflineRepository();
  if (!repository) return apiFetch<NotesTreeResponse>('/api/notes/tree');
  return readThroughMirror({
    fetchOnline: () => apiFetch<NotesTreeResponse>('/api/notes/tree'),
    readMirror: () => repository.getNotesTree(),
    saveMirror: async (fresh) => {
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
  return apiFetch<NoteFolder>(`/api/notes/folders/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify({
      ...input,
      clearSyncToKnowledgeGraph: input.syncToKnowledgeGraph === null,
    }),
  });
}

export async function deleteNoteFolder(id: string): Promise<void> {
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
    folderId?: string | null;
    moveToRoot?: boolean;
    allowAgentRead?: boolean;
    expectedVersion?: number;
    syncToKnowledgeGraph?: boolean | null;
    readAloudScript?: string | null;
  },
): Promise<NoteDetail> {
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
  await apiFetch<void>(`/api/notes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}


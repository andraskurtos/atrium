import type { NoteDetail, NoteFolder, NoteKind } from '../../types/atrium';
import { buildCreateNoteBody } from '../notes/notesPayload.ts';
import {
  parseFrontmatter,
  updateFrontmatterTags,
} from '../notes/frontmatter.ts';
import type { MirroredNote, OfflineStorageAdapter } from './types.ts';
import { createOfflineRepository } from './repository.ts';
import {
  appendOutboxOperation,
  generateClientId,
  readOutboxOperations,
  removeEntityOperations,
} from './outbox.ts';

export class OfflineMutationMissError extends Error {
  constructor(message = 'Item is not mirrored locally yet.') {
    super(message);
    this.name = 'OfflineMutationMissError';
  }
}

export class OfflineMutationUnsupportedError extends Error {
  constructor(message = 'This item is not eligible for offline mutation.') {
    super(message);
    this.name = 'OfflineMutationUnsupportedError';
  }
}

export interface LocalMutationOptions {
  now?: () => string;
  newId?: () => string;
}

function nowIso(options: LocalMutationOptions): string {
  return options.now?.() ?? new Date().toISOString();
}

function newId(options: LocalMutationOptions): string {
  return options.newId?.() ?? generateClientId();
}

export interface LocalCreateNoteInput {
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
}

export interface LocalUpdateNoteInput {
  title?: string;
  content?: string;
  /** Convenience: updates YAML frontmatter tags, folding into the content op. */
  tags?: string[];
  folderId?: string | null;
  moveToRoot?: boolean;
  allowAgentRead?: boolean;
  expectedVersion?: number;
  syncToKnowledgeGraph?: boolean | null;
  readAloudScript?: string | null;
}

export interface LocalCreateFolderInput {
  name: string;
  parentFolderId?: string | null;
  allowAgentRead?: boolean;
  syncToKnowledgeGraph?: boolean | null;
}

export interface LocalUpdateFolderInput {
  name?: string;
  parentFolderId?: string | null;
  moveToRoot?: boolean;
  allowAgentRead?: boolean;
  syncToKnowledgeGraph?: boolean | null;
}

function noteIsOfflineEligible(detail: {
  linkKind?: string | null;
  noteKind?: string | null;
}): boolean {
  const linkKind = detail.linkKind ?? 'general';
  const noteKind = detail.noteKind ?? 'markdown';
  return linkKind === 'general' && noteKind !== 'handwritten';
}

export function isNoteRecordOfflineEligible(record: MirroredNote): boolean {
  return noteIsOfflineEligible(record.summary);
}

export async function getMirroredNoteRecord(
  adapter: OfflineStorageAdapter,
  noteId: string,
): Promise<MirroredNote | null> {
  return adapter.get<MirroredNote>('notes', noteId);
}

export async function canMutateNoteOffline(
  adapter: OfflineStorageAdapter,
  noteId: string,
): Promise<boolean> {
  const record = await getMirroredNoteRecord(adapter, noteId);
  return record ? isNoteRecordOfflineEligible(record) : false;
}

export async function createNoteLocally(
  adapter: OfflineStorageAdapter,
  input: LocalCreateNoteInput,
  options: LocalMutationOptions = {},
): Promise<NoteDetail> {
  const timestamp = nowIso(options);
  const clientId = newId(options);
  const content = input.content ?? '';
  const parsed = parseFrontmatter(content);
  const title =
    input.title?.trim() || parsed.title?.trim() || 'Untitled';
  const allowAgentRead = input.allowAgentRead ?? true;

  const detail: NoteDetail = {
    id: clientId,
    folderId: input.folderId ?? null,
    title,
    content,
    tags: parsed.tags,
    contentHash: '',
    version: 1,
    allowAgentRead,
    effectiveAllowAgentRead: allowAgentRead,
    createdAt: timestamp,
    updatedAt: timestamp,
    linkKind: 'general',
    noteKind: input.noteKind ?? 'markdown',
    syncToKnowledgeGraph: input.syncToKnowledgeGraph ?? null,
    effectiveSyncToKnowledgeGraph: input.syncToKnowledgeGraph ?? false,
    readAloudScript: input.readAloudScript ?? null,
  };

  const payload: Record<string, unknown> = {
    ...buildCreateNoteBody(input),
    id: clientId,
  };
  // Keep the raw requested title fallback semantics on the server while the
  // optimistic copy already shows a deterministic title.
  if (input.title === undefined) {
    payload.title = null;
  }

  const repository = createOfflineRepository(adapter);
  await repository.saveNote(detail);
  await appendOutboxOperation(
    adapter,
    {
      entityType: 'note',
      entityId: clientId,
      kind: 'create',
      payload,
      baseVersion: null,
    },
    options,
  );
  return detail;
}

export async function updateNoteLocally(
  adapter: OfflineStorageAdapter,
  noteId: string,
  input: LocalUpdateNoteInput,
  options: LocalMutationOptions = {},
): Promise<NoteDetail> {
  const record = await getMirroredNoteRecord(adapter, noteId);
  if (!record) {
    throw new OfflineMutationMissError('Note is not mirrored locally yet.');
  }
  if (!isNoteRecordOfflineEligible(record)) {
    throw new OfflineMutationUnsupportedError(
      'Only general markdown notes can be edited offline.',
    );
  }
  const existing =
    record.detail ?? (await createOfflineRepository(adapter).getNote(noteId));
  if (!existing) {
    throw new OfflineMutationMissError('Note is not mirrored locally yet.');
  }

  const payload: Record<string, unknown> = {};
  const next: NoteDetail = { ...existing };

  let nextContent = existing.content;
  if (input.content !== undefined) {
    nextContent = input.content;
  }
  if (input.tags !== undefined) {
    nextContent = updateFrontmatterTags(nextContent, input.tags);
  }
  if (input.content !== undefined || input.tags !== undefined) {
    payload.content = nextContent;
    const parsed = parseFrontmatter(nextContent);
    next.content = nextContent;
    next.tags = parsed.tags;
    if (input.title === undefined && parsed.title?.trim()) {
      next.title = parsed.title.trim();
    }
  }

  if (input.title !== undefined) {
    const trimmed = input.title.trim() || 'Untitled';
    payload.title = trimmed;
    next.title = trimmed;
  }

  if (input.moveToRoot || (input.folderId === null && input.moveToRoot !== false)) {
    payload.moveToRoot = true;
    next.folderId = null;
  } else if (input.folderId !== undefined) {
    payload.folderId = input.folderId;
    next.folderId = input.folderId;
  }

  if (input.allowAgentRead !== undefined) {
    payload.allowAgentRead = input.allowAgentRead;
    next.allowAgentRead = input.allowAgentRead;
    next.effectiveAllowAgentRead = input.allowAgentRead;
  }

  if (input.syncToKnowledgeGraph === null) {
    payload.clearSyncToKnowledgeGraph = true;
    next.syncToKnowledgeGraph = null;
  } else if (input.syncToKnowledgeGraph !== undefined) {
    payload.syncToKnowledgeGraph = input.syncToKnowledgeGraph;
    next.syncToKnowledgeGraph = input.syncToKnowledgeGraph;
  }

  if (input.readAloudScript === null) {
    payload.clearReadAloudScript = true;
    next.readAloudScript = null;
  } else if (input.readAloudScript !== undefined) {
    payload.readAloudScript = input.readAloudScript;
    next.readAloudScript = input.readAloudScript;
  }

  if (Object.keys(payload).length === 0) {
    return existing;
  }

  const timestamp = nowIso(options);
  next.updatedAt = timestamp;

  const repository = createOfflineRepository(adapter);
  await repository.saveNote(next);
  await appendOutboxOperation(
    adapter,
    {
      entityType: 'note',
      entityId: noteId,
      kind: 'update',
      payload,
      baseVersion: existing.version ?? 1,
    },
    options,
  );
  return next;
}

export async function deleteNoteLocally(
  adapter: OfflineStorageAdapter,
  noteId: string,
  options: LocalMutationOptions = {},
): Promise<void> {
  const record = await getMirroredNoteRecord(adapter, noteId);
  if (!record) {
    throw new OfflineMutationMissError('Note is not mirrored locally yet.');
  }
  if (!isNoteRecordOfflineEligible(record)) {
    throw new OfflineMutationUnsupportedError(
      'Only general markdown notes can be deleted offline.',
    );
  }
  const baseVersion = record.detail?.version ?? record.summary.version ?? 1;
  const ops = await readOutboxOperations(adapter);
  const hasPendingCreate = ops.some(
    (op) =>
      op.entityType === 'note' &&
      op.entityId === noteId &&
      op.kind === 'create',
  );

  await adapter.delete('notes', noteId);
  if (hasPendingCreate) {
    await removeEntityOperations(adapter, 'note', noteId);
    return;
  }
  await appendOutboxOperation(
    adapter,
    {
      entityType: 'note',
      entityId: noteId,
      kind: 'delete',
      payload: {},
      baseVersion,
    },
    options,
  );
}

function subtreeFolderIds(folders: NoteFolder[], rootId: string): Set<string> {
  const result = new Set<string>([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const folder of folders) {
      if (
        folder.parentFolderId &&
        result.has(folder.parentFolderId) &&
        !result.has(folder.id)
      ) {
        result.add(folder.id);
        changed = true;
      }
    }
  }
  return result;
}

function computeEffectiveFolderAccess(folders: NoteFolder[]): Map<string, boolean> {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const resolved = new Map<string, boolean>();

  const resolve = (folder: NoteFolder, seen: Set<string>): boolean => {
    const cached = resolved.get(folder.id);
    if (cached !== undefined) return cached;
    if (seen.has(folder.id)) return folder.allowAgentRead;
    seen.add(folder.id);
    const parent = folder.parentFolderId ? byId.get(folder.parentFolderId) : null;
    const parentEffective = parent ? resolve(parent, seen) : true;
    const effective = parentEffective && folder.allowAgentRead;
    resolved.set(folder.id, effective);
    return effective;
  };

  for (const folder of folders) resolve(folder, new Set());
  return resolved;
}

function withFolderEffectiveAccess(
  updated: NoteFolder,
  allFolders: NoteFolder[],
): NoteFolder {
  const effectiveMap = computeEffectiveFolderAccess(allFolders);
  return {
    ...updated,
    effectiveAllowAgentRead:
      effectiveMap.get(updated.id) ?? updated.allowAgentRead,
  };
}

export async function createFolderLocally(
  adapter: OfflineStorageAdapter,
  input: LocalCreateFolderInput,
  options: LocalMutationOptions = {},
): Promise<NoteFolder> {
  const timestamp = nowIso(options);
  const folderId = newId(options);
  const existing = await adapter.getAll<NoteFolder>('noteFolders');
  const trimmedName = input.name.trim();
  if (!trimmedName) {
    throw new Error('Folder name is required.');
  }
  const siblings = existing.filter(
    (folder) => (folder.parentFolderId ?? null) === (input.parentFolderId ?? null),
  );
  const maxSort = siblings.reduce(
    (max, folder) => Math.max(max, folder.sortOrder),
    -1,
  );
  const allowAgentRead = input.allowAgentRead ?? true;
  let folder: NoteFolder = {
    id: folderId,
    parentFolderId: input.parentFolderId ?? null,
    name: trimmedName,
    allowAgentRead,
    effectiveAllowAgentRead: allowAgentRead,
    sortOrder: maxSort + 1,
    createdAt: timestamp,
    updatedAt: timestamp,
    syncToKnowledgeGraph: input.syncToKnowledgeGraph ?? null,
    effectiveSyncToKnowledgeGraph: false,
    version: 1,
  };
  folder = withFolderEffectiveAccess(folder, [...existing, folder]);
  await adapter.put('noteFolders', folder.id, folder);

  const payload: Record<string, unknown> = {
    id: folderId,
    name: trimmedName,
    parentFolderId: input.parentFolderId ?? null,
    allowAgentRead,
    syncToKnowledgeGraph: input.syncToKnowledgeGraph ?? null,
  };
  await appendOutboxOperation(
    adapter,
    {
      entityType: 'noteFolder',
      entityId: folderId,
      kind: 'create',
      payload,
      baseVersion: null,
    },
    options,
  );
  return folder;
}

export async function updateFolderLocally(
  adapter: OfflineStorageAdapter,
  folderId: string,
  input: LocalUpdateFolderInput,
  options: LocalMutationOptions = {},
): Promise<NoteFolder> {
  const allFolders = await adapter.getAll<NoteFolder>('noteFolders');
  const existing = allFolders.find((folder) => folder.id === folderId);
  if (!existing) {
    throw new OfflineMutationMissError('Folder is not mirrored locally yet.');
  }

  const payload: Record<string, unknown> = {};
  let next: NoteFolder = { ...existing };

  if (input.name !== undefined) {
    const trimmed = input.name.trim();
    if (!trimmed) throw new Error('Folder name is required.');
    payload.name = trimmed;
    next.name = trimmed;
  }

  if (input.moveToRoot || (input.parentFolderId === null && input.moveToRoot !== false)) {
    payload.moveToRoot = true;
    next.parentFolderId = null;
  } else if (input.parentFolderId !== undefined) {
    payload.parentFolderId = input.parentFolderId;
    next.parentFolderId = input.parentFolderId;
  }

  if (input.allowAgentRead !== undefined) {
    payload.allowAgentRead = input.allowAgentRead;
    next.allowAgentRead = input.allowAgentRead;
  }

  if (input.syncToKnowledgeGraph === null) {
    payload.clearSyncToKnowledgeGraph = true;
    next.syncToKnowledgeGraph = null;
  } else if (input.syncToKnowledgeGraph !== undefined) {
    payload.syncToKnowledgeGraph = input.syncToKnowledgeGraph;
    next.syncToKnowledgeGraph = input.syncToKnowledgeGraph;
  }

  if (Object.keys(payload).length === 0) {
    return existing;
  }

  next.updatedAt = nowIso(options);
  const replaced = allFolders.map((folder) =>
    folder.id === folderId ? next : folder,
  );
  next = withFolderEffectiveAccess(next, replaced);
  await adapter.put('noteFolders', folderId, next);
  await appendOutboxOperation(
    adapter,
    {
      entityType: 'noteFolder',
      entityId: folderId,
      kind: 'update',
      payload,
      baseVersion: existing.version ?? 1,
    },
    options,
  );
  return next;
}

export async function deleteFolderLocally(
  adapter: OfflineStorageAdapter,
  folderId: string,
  options: LocalMutationOptions = {},
): Promise<void> {
  const allFolders = await adapter.getAll<NoteFolder>('noteFolders');
  const root = allFolders.find((folder) => folder.id === folderId);
  if (!root) {
    throw new OfflineMutationMissError('Folder is not mirrored locally yet.');
  }

  const subtreeIds = subtreeFolderIds(allFolders, folderId);
  const allNotes = await adapter.getAll<MirroredNote>('notes');
  const subtreeNotes = allNotes.filter(
    (record) =>
      record.summary.folderId !== null && subtreeIds.has(record.summary.folderId),
  );

  const ops = await readOutboxOperations(adapter);
  const topFolderHasPendingCreate = ops.some(
    (op) =>
      op.entityType === 'noteFolder' &&
      op.entityId === folderId &&
      op.kind === 'create',
  );

  if (topFolderHasPendingCreate) {
    // A folder that never reached the server can simply drop its queued
    // mutations along with everything that lived inside it.
    for (const id of subtreeIds) {
      await removeEntityOperations(adapter, 'noteFolder', id);
    }
    for (const record of subtreeNotes) {
      await removeEntityOperations(adapter, 'note', record.summary.id);
    }
  }

  await Promise.all([
    ...Array.from(subtreeIds).map((id) => adapter.delete('noteFolders', id)),
    ...subtreeNotes.map((record) => adapter.delete('notes', record.summary.id)),
  ]);

  if (!topFolderHasPendingCreate) {
    await appendOutboxOperation(
      adapter,
      {
        entityType: 'noteFolder',
        entityId: folderId,
        kind: 'delete',
        payload: {},
        baseVersion: root.version ?? 1,
      },
      options,
    );
  }
}

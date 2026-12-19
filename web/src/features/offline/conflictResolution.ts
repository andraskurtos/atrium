import type { CalendarEvent, NoteDetail, NoteFolder } from '../../types/atrium';
import type { MirroredNote, OfflineStorageAdapter } from './types.ts';
import {
  appendOutboxOperation,
  generateClientId,
  removeEntityOperations,
  unparkEntityOperations,
  updateEntityOperations,
  type OfflineEntityType,
  type OutboxOperation,
} from './outbox.ts';
import {
  clearEntityConflict,
  getEntityConflict,
  type OfflineConflictState,
} from './conflicts.ts';
import { createOfflineRepository, eventMirrorKey } from './repository.ts';
import { getOfflineEntityAdapter } from './entityAdapters.ts';

export type ConflictResolutionChoice = 'keep-mine' | 'keep-server' | 'keep-both';

export type ConflictResolutionOutcome =
  | 'kept-mine'
  | 'kept-server'
  | 'kept-both'
  | 'kept-delete';

export const CONFLICTED_COPY_SUFFIX = ' (conflicted copy)';

export class ConflictNotFoundError extends Error {
  constructor(entityType: OfflineEntityType, entityId: string) {
    super(`No unresolved conflict exists for ${entityType}:${entityId}.`);
    this.name = 'ConflictNotFoundError';
  }
}

export class ConflictResolutionUnsupportedError extends Error {
  constructor(entityType: OfflineEntityType, choice: ConflictResolutionChoice) {
    super(`Resolution "${choice}" is not available for ${entityType} conflicts.`);
    this.name = 'ConflictResolutionUnsupportedError';
  }
}

/** Minimal engine seam the resolver needs for status emission and syncing. */
export interface ConflictResolutionEngine {
  clearConflict(
    entityType: OfflineEntityType,
    entityId: string,
    options?: { dropPendingOps?: boolean },
  ): Promise<void>;
  sync?(options?: { force?: boolean }): Promise<unknown>;
}

export interface ConflictResolutionDeps {
  storage: OfflineStorageAdapter;
  engine?: ConflictResolutionEngine | null;
  now?: () => string;
  newId?: () => string;
  /**
   * Preferred follow-up sync trigger (used by the runtime so sync respects
   * online state and status snapshots). Falls back to `engine.sync()`.
   */
  requestSync?: () => Promise<unknown> | void;
}

export interface ConflictResolutionResult {
  entityType: OfflineEntityType;
  entityId: string;
  choice: ConflictResolutionChoice;
  outcome: ConflictResolutionOutcome;
  adoptedServerCopy: boolean;
  conflictedCopyId: string | null;
  serverVersion: number | null;
}

const ENTITY_LABELS: Record<OfflineEntityType, string> = {
  note: 'note',
  noteFolder: 'folder',
  calendar: 'calendar',
  calendarEvent: 'calendar event',
};

export function conflictEntityLabel(entityType: OfflineEntityType): string {
  return ENTITY_LABELS[entityType];
}

/** Delete-vs-edit: either the local mutation was a delete, or the server tombstoned it. */
export function isDeleteVsEditConflict(conflict: OfflineConflictState): boolean {
  return conflict.kind === 'delete' || conflict.serverCopy === null;
}

export function conflictSupportsKeepBoth(conflict: OfflineConflictState): boolean {
  if (isDeleteVsEditConflict(conflict)) return false;
  return (
    (conflict.entityType === 'note' || conflict.entityType === 'calendarEvent') &&
    conflict.serverCopy !== null
  );
}

export function availableConflictChoices(
  conflict: OfflineConflictState,
): ConflictResolutionChoice[] {
  return conflictSupportsKeepBoth(conflict)
    ? ['keep-mine', 'keep-server', 'keep-both']
    : ['keep-mine', 'keep-server'];
}

export function conflictChoiceLabel(
  conflict: OfflineConflictState,
  choice: ConflictResolutionChoice,
): string {
  const entity = conflictEntityLabel(conflict.entityType);
  if (choice === 'keep-mine') {
    if (conflict.kind === 'delete') return 'Keep delete';
    if (conflict.serverCopy === null) return `Keep mine (save copy as new ${entity})`;
    return 'Keep mine';
  }
  if (choice === 'keep-server') {
    if (conflict.serverCopy === null) return `Keep server (delete this ${entity})`;
    return 'Keep server';
  }
  return 'Keep both';
}

export function conflictChoiceDescription(
  conflict: OfflineConflictState,
  choice: ConflictResolutionChoice,
): string {
  const entity = conflictEntityLabel(conflict.entityType);
  if (choice === 'keep-mine') {
    if (conflict.kind === 'delete') {
      return `Delete the ${entity} on the server using its current version.`;
    }
    if (conflict.serverCopy === null) {
      return `The server deleted this ${entity}; save your local copy as a new ${entity} titled "${CONFLICTED_COPY_SUFFIX.trim()}".`;
    }
    return `Overwrite the server copy with your local changes using the server's version.`;
  }
  if (choice === 'keep-server') {
    if (conflict.serverCopy === null) {
      return `Accept the server deletion and discard your local ${entity}.`;
    }
    return `Discard your local changes and adopt the server copy of this ${entity}.`;
  }
  return `Save your local ${entity} as a copy titled "${CONFLICTED_COPY_SUFFIX.trim()}" and adopt the server copy of the original.`;
}

function readServerVersion(serverCopy: unknown): number | null {
  if (!serverCopy || typeof serverCopy !== 'object') return null;
  const version = (serverCopy as { version?: unknown }).version;
  return typeof version === 'number' ? version : null;
}

function applyNoteLocalPayload(
  serverCopy: NoteDetail,
  payload: Record<string, unknown> | null,
): NoteDetail {
  if (!payload) return serverCopy;
  const next: NoteDetail = { ...serverCopy };
  if (typeof payload.title === 'string') next.title = payload.title;
  if (typeof payload.content === 'string') next.content = payload.content;
  if (typeof payload.allowAgentRead === 'boolean') {
    next.allowAgentRead = payload.allowAgentRead;
    next.effectiveAllowAgentRead = payload.allowAgentRead;
  }
  if (payload.moveToRoot === true) {
    next.folderId = null;
  } else if (
    payload.folderId === null ||
    typeof payload.folderId === 'string'
  ) {
    next.folderId = payload.folderId;
  }
  if (payload.clearSyncToKnowledgeGraph === true) {
    next.syncToKnowledgeGraph = null;
  } else if (typeof payload.syncToKnowledgeGraph === 'boolean') {
    next.syncToKnowledgeGraph = payload.syncToKnowledgeGraph;
  }
  if (payload.clearReadAloudScript === true) {
    next.readAloudScript = null;
  } else if (typeof payload.readAloudScript === 'string') {
    next.readAloudScript = payload.readAloudScript;
  }
  return next;
}

function applyEventLocalPayload(
  base: CalendarEvent,
  payload: Record<string, unknown> | null,
): CalendarEvent {
  if (!payload) return base;
  const next: CalendarEvent = { ...base };
  if (typeof payload.title === 'string') next.title = payload.title;
  if (payload.description === null || typeof payload.description === 'string') {
    next.description = payload.description;
  }
  if (payload.location === null || typeof payload.location === 'string') {
    next.location = payload.location;
  }
  if (typeof payload.startAt === 'string') next.startAt = payload.startAt;
  if (typeof payload.endAt === 'string') next.endAt = payload.endAt;
  if (typeof payload.isAllDay === 'boolean') next.isAllDay = payload.isAllDay;
  if (payload.timezone === null || typeof payload.timezone === 'string') {
    next.timezone = payload.timezone;
  }
  if (typeof payload.status === 'string') {
    next.status = payload.status as CalendarEvent['status'];
  }
  if (typeof payload.alert === 'boolean') next.alert = payload.alert;
  if (typeof payload.alertLeadTime === 'number') {
    next.alertLeadTime = payload.alertLeadTime;
  }
  if (typeof payload.calendarId === 'string') {
    next.calendarId = payload.calendarId;
  }
  return next;
}

async function clearConflictAndOps(
  deps: ConflictResolutionDeps,
  entityType: OfflineEntityType,
  entityId: string,
  dropPendingOps: boolean,
): Promise<void> {
  if (deps.engine?.clearConflict) {
    await deps.engine.clearConflict(entityType, entityId, { dropPendingOps });
    return;
  }
  await clearEntityConflict(deps.storage, entityType, entityId);
  if (dropPendingOps) {
    await removeEntityOperations(deps.storage, entityType, entityId);
  } else {
    await unparkEntityOperations(deps.storage, entityType, entityId);
  }
}

async function triggerSync(deps: ConflictResolutionDeps): Promise<void> {
  if (deps.requestSync) {
    await deps.requestSync();
    return;
  }
  if (deps.engine?.sync) {
    await deps.engine.sync();
  }
}

async function updateMirrorVersion(
  storage: OfflineStorageAdapter,
  entityType: OfflineEntityType,
  entityId: string,
  version: number,
): Promise<void> {
  await getOfflineEntityAdapter(entityType).updateMirrorVersion(storage, entityId, version);
}

async function removeMirrorItem(
  storage: OfflineStorageAdapter,
  entityType: OfflineEntityType,
  entityId: string,
): Promise<void> {
  await getOfflineEntityAdapter(entityType).removeMirrorItem(storage, entityId);
}

async function adoptServerCopy(
  storage: OfflineStorageAdapter,
  entityType: OfflineEntityType,
  serverCopy: unknown,
): Promise<void> {
  await getOfflineEntityAdapter(entityType).adoptServerCopy(storage, serverCopy);
}

/**
 * Snapshot of the user's full local view for Keep mine so overwriting the
 * server copy never leaves server-only fields silently merged in.
 */
async function buildFullLocalUpdatePayload(
  storage: OfflineStorageAdapter,
  entityType: OfflineEntityType,
  entityId: string,
): Promise<Record<string, unknown> | null> {
  switch (entityType) {
    case 'note': {
      const record = await storage.get<MirroredNote>('notes', entityId);
      const detail = record?.detail;
      if (!detail) return null;
      const payload: Record<string, unknown> = {
        title: detail.title,
        content: detail.content,
        allowAgentRead: detail.allowAgentRead,
      };
      if (detail.folderId) {
        payload.folderId = detail.folderId;
      } else {
        payload.moveToRoot = true;
      }
      if (detail.syncToKnowledgeGraph === null || detail.syncToKnowledgeGraph === undefined) {
        payload.clearSyncToKnowledgeGraph = true;
      } else {
        payload.syncToKnowledgeGraph = detail.syncToKnowledgeGraph;
      }
      if (detail.readAloudScript) {
        payload.readAloudScript = detail.readAloudScript;
      } else {
        payload.clearReadAloudScript = true;
      }
      return payload;
    }
    case 'noteFolder': {
      const folder = await storage.get<NoteFolder>('noteFolders', entityId);
      if (!folder) return null;
      const payload: Record<string, unknown> = {
        name: folder.name,
        allowAgentRead: folder.allowAgentRead,
      };
      if (folder.parentFolderId) {
        payload.parentFolderId = folder.parentFolderId;
      } else {
        payload.moveToRoot = true;
      }
      if (folder.syncToKnowledgeGraph === null || folder.syncToKnowledgeGraph === undefined) {
        payload.clearSyncToKnowledgeGraph = true;
      } else {
        payload.syncToKnowledgeGraph = folder.syncToKnowledgeGraph;
      }
      return payload;
    }
    case 'calendarEvent': {
      const events = await storage.getAll<CalendarEvent>('calendarEvents');
      const event =
        events.find((candidate) => candidate.id === entityId && !candidate.occurrenceStartAt) ??
        events.find((candidate) => candidate.id === entityId);
      if (!event) return null;
      return {
        calendarId: event.calendarId,
        title: event.title,
        startAt: event.startAt,
        endAt: event.endAt,
        isAllDay: event.isAllDay,
        location: event.location,
        description: event.description,
        timezone: event.timezone,
        status: event.status,
        recurrenceRule: event.recurrenceRule ?? null,
        scope: 'series',
        occurrenceStartAt: null,
        alert: event.alert,
        alertLeadTime: event.alertLeadTime,
      };
    }
    case 'calendar':
      return null;
  }
}

async function createConflictedCopy(
  deps: ConflictResolutionDeps,
  conflict: OfflineConflictState,
  copyId: string,
  suffix: string,
): Promise<void> {
  const { storage } = deps;
  const timestamp = deps.now ? deps.now() : new Date().toISOString();
  switch (conflict.entityType) {
    case 'note': {
      const repository = createOfflineRepository(storage);
      const record = await storage.get<MirroredNote>('notes', conflict.entityId);
      const serverCopy = conflict.serverCopy as NoteDetail | null;
      const base =
        record?.detail ??
        (serverCopy
          ? applyNoteLocalPayload(serverCopy, conflict.localPayload)
          : null);
      if (!base) {
        throw new ConflictResolutionUnsupportedError('note', 'keep-both');
      }
      const copy: NoteDetail = {
        ...base,
        id: copyId,
        title: `${base.title || 'Untitled'}${suffix}`,
        version: 1,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      await repository.saveNote(copy);
      await appendOutboxOperation(storage, {
        entityType: 'note',
        entityId: copyId,
        kind: 'create',
        payload: {
          id: copyId,
          title: copy.title,
          folderId: copy.folderId ?? null,
          universityCourseId: copy.universityCourseId ?? null,
          universityActivityItemId: copy.universityActivityItemId ?? null,
          learningCurriculumId: copy.learningCurriculumId ?? null,
          learningTopicId: copy.learningTopicId ?? null,
          content: copy.content,
          allowAgentRead: copy.allowAgentRead,
          syncToKnowledgeGraph: copy.syncToKnowledgeGraph ?? null,
          noteKind: copy.noteKind ?? 'markdown',
          readAloudScript: copy.readAloudScript ?? null,
        },
        baseVersion: null,
        createdAt: timestamp,
      });
      return;
    }
    case 'noteFolder': {
      const folder = await storage.get<NoteFolder>(
        'noteFolders',
        conflict.entityId,
      );
      const serverFolder = conflict.serverCopy as NoteFolder | null;
      const base = folder ?? serverFolder;
      if (!base) {
        throw new ConflictResolutionUnsupportedError('noteFolder', 'keep-both');
      }
      const copy: NoteFolder = {
        ...base,
        id: copyId,
        name: `${base.name}${suffix}`,
        version: 1,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      await storage.put('noteFolders', copyId, copy);
      await appendOutboxOperation(storage, {
        entityType: 'noteFolder',
        entityId: copyId,
        kind: 'create',
        payload: {
          id: copyId,
          name: copy.name,
          parentFolderId: copy.parentFolderId,
          allowAgentRead: copy.allowAgentRead,
          syncToKnowledgeGraph: copy.syncToKnowledgeGraph ?? null,
        },
        baseVersion: null,
        createdAt: timestamp,
      });
      return;
    }
    case 'calendarEvent': {
      const events = await storage.getAll<CalendarEvent>('calendarEvents');
      const mirrorEvent =
        events.find(
          (event) =>
            event.id === conflict.entityId && !event.occurrenceStartAt,
        ) ?? events.find((event) => event.id === conflict.entityId);
      const serverEvent = conflict.serverCopy as CalendarEvent | null;
      const baseSource = mirrorEvent ?? serverEvent;
      if (!baseSource) {
        throw new ConflictResolutionUnsupportedError(
          'calendarEvent',
          'keep-both',
        );
      }
      const base = applyEventLocalPayload(baseSource, conflict.localPayload);
      const copy: CalendarEvent = {
        ...base,
        id: copyId,
        title: `${base.title || 'Untitled'}${suffix}`,
        version: 1,
        createdAt: timestamp,
        updatedAt: timestamp,
        externalUid: null,
        recurrenceRule: null,
        source: null,
        seriesMasterId: null,
        occurrenceStartAt: null,
        isRecurring: false,
        isRecurrenceException: false,
        hasNote: false,
        artifactCount: 0,
      };
      await storage.put('calendarEvents', eventMirrorKey(copy), copy);
      await appendOutboxOperation(storage, {
        entityType: 'calendarEvent',
        entityId: copyId,
        kind: 'create',
        payload: {
          id: copyId,
          calendarId: copy.calendarId,
          title: copy.title,
          startAt: copy.startAt,
          endAt: copy.endAt,
          isAllDay: copy.isAllDay,
          location: copy.location ?? null,
          description: copy.description ?? null,
          timezone: copy.timezone ?? null,
          status: copy.status ?? null,
          alert: copy.alert ?? false,
          alertLeadTime: copy.alertLeadTime ?? 30,
        },
        baseVersion: null,
        createdAt: timestamp,
      });
      return;
    }
    default:
      throw new ConflictResolutionUnsupportedError(
        conflict.entityType,
        'keep-both',
      );
  }
}

async function rebaseEntityOperations(
  storage: OfflineStorageAdapter,
  entityType: OfflineEntityType,
  entityId: string,
  version: number,
  fullUpdatePayload: Record<string, unknown> | null,
): Promise<void> {
  await updateEntityOperations(
    storage,
    entityType,
    entityId,
    (operation): OutboxOperation => ({
      ...operation,
      baseVersion: version,
      payload:
        operation.kind === 'update' && fullUpdatePayload
          ? fullUpdatePayload
          : operation.payload,
    }),
  );
}

export async function resolveConflict(
  deps: ConflictResolutionDeps,
  entityType: OfflineEntityType,
  entityId: string,
  choice: ConflictResolutionChoice,
): Promise<ConflictResolutionResult> {
  const { storage } = deps;
  const conflict = await getEntityConflict(storage, entityType, entityId);
  if (!conflict) {
    throw new ConflictNotFoundError(entityType, entityId);
  }
  if (!availableConflictChoices(conflict).includes(choice)) {
    throw new ConflictResolutionUnsupportedError(entityType, choice);
  }
  const serverVersion = readServerVersion(conflict.serverCopy);

  if (choice === 'keep-mine') {
    if (conflict.serverCopy !== null) {
      if (serverVersion !== null) {
        const fullUpdatePayload =
          conflict.kind === 'delete'
            ? null
            : await buildFullLocalUpdatePayload(storage, entityType, entityId);
        await rebaseEntityOperations(
          storage,
          entityType,
          entityId,
          serverVersion,
          fullUpdatePayload,
        );
      }
      await clearConflictAndOps(deps, entityType, entityId, false);
      if (conflict.kind === 'delete') {
        await removeMirrorItem(storage, entityType, entityId);
      } else if (serverVersion !== null) {
        await updateMirrorVersion(storage, entityType, entityId, serverVersion);
      }
      await triggerSync(deps);
      return {
        entityType,
        entityId,
        choice,
        outcome: conflict.kind === 'delete' ? 'kept-delete' : 'kept-mine',
        adoptedServerCopy: false,
        conflictedCopyId: null,
        serverVersion,
      };
    }
    // Server tombstone: tombstones are never resurrected in place.
    if (conflict.kind === 'delete') {
      await clearConflictAndOps(deps, entityType, entityId, true);
      await removeMirrorItem(storage, entityType, entityId);
      return {
        entityType,
        entityId,
        choice,
        outcome: 'kept-delete',
        adoptedServerCopy: true,
        conflictedCopyId: null,
        serverVersion: null,
      };
    }
    const copyId = deps.newId ? deps.newId() : generateClientId();
    await createConflictedCopy(deps, conflict, copyId, CONFLICTED_COPY_SUFFIX);
    await clearConflictAndOps(deps, entityType, entityId, true);
    await removeMirrorItem(storage, entityType, entityId);
    await triggerSync(deps);
    return {
      entityType,
      entityId,
      choice,
      outcome: 'kept-mine',
      adoptedServerCopy: false,
      conflictedCopyId: copyId,
      serverVersion: null,
    };
  }

  if (choice === 'keep-server') {
    await clearConflictAndOps(deps, entityType, entityId, true);
    if (conflict.serverCopy === null) {
      await removeMirrorItem(storage, entityType, entityId);
    } else {
      await adoptServerCopy(storage, entityType, conflict.serverCopy);
    }
    return {
      entityType,
      entityId,
      choice,
      outcome: 'kept-server',
      adoptedServerCopy: true,
      conflictedCopyId: null,
      serverVersion,
    };
  }

  // keep-both: duplicate the local content, then adopt the server original.
  const copyId = deps.newId ? deps.newId() : generateClientId();
  await createConflictedCopy(deps, conflict, copyId, CONFLICTED_COPY_SUFFIX);
  await clearConflictAndOps(deps, entityType, entityId, true);
  await adoptServerCopy(storage, entityType, conflict.serverCopy);
  await triggerSync(deps);
  return {
    entityType,
    entityId,
    choice,
    outcome: 'kept-both',
    adoptedServerCopy: true,
    conflictedCopyId: copyId,
    serverVersion,
  };
}

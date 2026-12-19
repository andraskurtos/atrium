import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryStorageFactory } from '../src/features/offline/storage.ts';
import { createOfflineRepository } from '../src/features/offline/repository.ts';
import {
  appendOutboxOperation,
  readOutboxOperations,
} from '../src/features/offline/outbox.ts';
import { getEntityConflict } from '../src/features/offline/conflicts.ts';
import {
  createNoteLocally,
  updateNoteLocally,
  deleteNoteLocally,
  updateFolderLocally,
} from '../src/features/offline/optimisticMutations.ts';
import { createSyncEngine } from '../src/features/offline/syncEngine.ts';
import {
  CONFLICTED_COPY_SUFFIX,
  ConflictNotFoundError,
  ConflictResolutionUnsupportedError,
  availableConflictChoices,
  conflictChoiceLabel,
  isDeleteVsEditConflict,
  resolveConflict,
} from '../src/features/offline/conflictResolution.ts';

const NOW = '2026-02-03T04:05:06.000Z';

const noteFixture = (overrides = {}) => ({
  id: 'note-1',
  folderId: null,
  title: 'Note',
  content: 'Body',
  tags: [],
  contentHash: 'hash',
  version: 1,
  allowAgentRead: true,
  effectiveAllowAgentRead: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  linkKind: 'general',
  noteKind: 'markdown',
  ...overrides,
});

function createTransport(handlers = {}) {
  const pushed = [];
  const pulled = [];
  const transport = {
    pushed,
    pulled,
    async push(operation, expectedVersion) {
      pushed.push({ operation, expectedVersion });
      if (handlers.push) {
        return handlers.push(operation, expectedVersion, pushed.length);
      }
      const nextVersion =
        operation.kind === 'create'
          ? 1
          : (expectedVersion ?? operation.baseVersion ?? 1) + 1;
      return { status: 'ok', version: nextVersion };
    },
    async pull(cursor) {
      pulled.push(cursor);
      if (handlers.pull) return handlers.pull(cursor, pulled.length);
      return { cursor: cursor ?? '', hasMore: false, changes: [] };
    },
  };
  return transport;
}

async function setupNoteUpdateConflict({
  localTitle = 'Local title',
  localContent = 'Local content',
  serverTitle = 'Server title',
  serverContent = 'Server content',
  baseVersion = 3,
  serverVersion = 9,
  serverDeleted = false,
} = {}) {
  const adapter = createInMemoryStorageFactory().open('user-1');
  const repository = createOfflineRepository(adapter);
  await repository.saveNote(
    noteFixture({ id: 'note-1', version: baseVersion, title: 'Original', content: 'Original content' }),
  );
  await updateNoteLocally(
    adapter,
    'note-1',
    { title: localTitle, content: localContent },
    { now: () => NOW },
  );
  const serverCopy = serverDeleted
    ? null
    : noteFixture({
        id: 'note-1',
        version: serverVersion,
        title: serverTitle,
        content: serverContent,
      });
  const transport = createTransport({
    push: async (operation, expectedVersion) => {
      if (operation.kind === 'update' && expectedVersion === baseVersion) {
        return { status: 'conflict', serverCopy };
      }
      if (operation.kind === 'update') {
        return {
          status: 'ok',
          version: expectedVersion + 1,
          entity: noteFixture({
            id: operation.entityId,
            version: expectedVersion + 1,
            title: operation.payload.title ?? localTitle,
            content: operation.payload.content ?? localContent,
          }),
        };
      }
      if (operation.kind === 'delete') {
        return { status: 'ok', deleted: true };
      }
      return { status: 'ok', version: 1 };
    },
  });
  const engine = createSyncEngine({ storage: adapter, transport, now: () => 10_000 });
  await engine.sync();
  assert.ok(await getEntityConflict(adapter, 'note', 'note-1'));
  return { adapter, repository, transport, engine, serverCopy };
}

test('keep-mine overwrites the server copy using its current version and resumes parked ops', async () => {
  const { adapter, repository, transport, engine } = await setupNoteUpdateConflict();

  const result = await resolveConflict(
    { storage: adapter, engine, now: () => NOW },
    'note',
    'note-1',
    'keep-mine',
  );

  assert.equal(result.choice, 'keep-mine');
  assert.equal(result.outcome, 'kept-mine');
  assert.equal(result.adoptedServerCopy, false);
  assert.equal(await getEntityConflict(adapter, 'note', 'note-1'), null);
  assert.equal(transport.pushed.length, 2);
  assert.equal(transport.pushed[1].operation.kind, 'update');
  assert.equal(transport.pushed[1].expectedVersion, 9);
  assert.equal(transport.pushed[1].operation.baseVersion, 9);

  // The parked op was unparked and pushed, so the outbox is now empty.
  assert.deepEqual(await readOutboxOperations(adapter), []);
  const mirrored = await repository.getNote('note-1');
  assert.equal(mirrored.title, 'Local title');
  assert.equal(mirrored.content, 'Local content');
  assert.equal(mirrored.version, 10);
});

test('resolving an unknown conflict throws ConflictNotFoundError', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  await assert.rejects(
    resolveConflict({ storage: adapter }, 'note', 'missing', 'keep-mine'),
    ConflictNotFoundError,
  );
});

async function setupFolderUpdateConflict({
  localName = 'Local folder',
  serverName = 'Server folder',
  baseVersion = 2,
  serverVersion = 5,
} = {}) {
  const adapter = createInMemoryStorageFactory().open('user-1');
  const folderBase = {
    id: 'folder-1',
    parentFolderId: null,
    name: 'Original',
    allowAgentRead: true,
    effectiveAllowAgentRead: true,
    sortOrder: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    syncToKnowledgeGraph: null,
    effectiveSyncToKnowledgeGraph: false,
    version: baseVersion,
  };
  await adapter.put('noteFolders', 'folder-1', folderBase);
  await updateFolderLocally(
    adapter,
    'folder-1',
    { name: localName },
    { now: () => NOW },
  );
  const serverCopy = { ...folderBase, name: serverName, version: serverVersion };
  const transport = createTransport({
    push: async (operation, expectedVersion) => {
      if (operation.entityType === 'noteFolder' && operation.kind === 'update' && expectedVersion === baseVersion) {
        return { status: 'conflict', serverCopy };
      }
      if (operation.entityType === 'noteFolder' && operation.kind === 'update') {
        return {
          status: 'ok',
          version: expectedVersion + 1,
          entity: { ...folderBase, name: operation.payload.name, version: expectedVersion + 1 },
        };
      }
      return { status: 'ok', deleted: true };
    },
  });
  const engine = createSyncEngine({ storage: adapter, transport, now: () => 10_000 });
  await engine.sync();
  assert.ok(await getEntityConflict(adapter, 'noteFolder', 'folder-1'));
  return { adapter, transport, engine, serverCopy };
}

const eventFixture = (overrides = {}) => ({
  id: 'event-1',
  calendarId: 'cal-1',
  calendarName: 'Personal',
  calendarColor: '#8f6',
  title: 'Event',
  description: null,
  location: null,
  startAt: '2026-03-01T09:00:00.000Z',
  endAt: '2026-03-01T10:00:00.000Z',
  isAllDay: false,
  timezone: 'UTC',
  status: 'confirmed',
  externalUid: null,
  recurrenceRule: null,
  source: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  seriesMasterId: null,
  occurrenceStartAt: null,
  isRecurring: false,
  isRecurrenceException: false,
  alert: false,
  alertLeadTime: 30,
  version: 2,
  ...overrides,
});

async function setupEventUpdateConflict({
  localTitle = 'Local event',
  localDescription = 'Local description',
  serverTitle = 'Server event',
  baseVersion = 2,
  serverVersion = 4,
} = {}) {
  const adapter = createInMemoryStorageFactory().open('user-1');
  const localMirror = eventFixture({
    title: localTitle,
    description: localDescription,
    version: baseVersion,
  });
  await adapter.put('calendarEvents', 'event-1', localMirror);
  await appendOutboxOperation(adapter, {
    entityType: 'calendarEvent',
    entityId: 'event-1',
    kind: 'update',
    payload: { title: localTitle, description: localDescription },
    baseVersion,
  });
  const serverCopy = eventFixture({
    title: serverTitle,
    description: 'Server description',
    version: serverVersion,
  });
  const transport = createTransport({
    push: async (operation, expectedVersion) => {
      if (
        operation.entityType === 'calendarEvent' &&
        operation.kind === 'update' &&
        expectedVersion === baseVersion
      ) {
        return { status: 'conflict', serverCopy };
      }
      if (operation.entityType === 'calendarEvent' && operation.kind === 'update') {
        return {
          status: 'ok',
          version: expectedVersion + 1,
          entity: eventFixture({
            title: operation.payload.title,
            description: operation.payload.description,
            version: expectedVersion + 1,
          }),
        };
      }
      return { status: 'ok', version: 1 };
    },
  });
  const engine = createSyncEngine({ storage: adapter, transport, now: () => 10_000 });
  await engine.sync();
  assert.ok(await getEntityConflict(adapter, 'calendarEvent', 'event-1'));
  return { adapter, transport, engine, serverCopy };
}

test('keep-server discards local ops and adopts the server copy', async () => {
  const { adapter, repository, transport } = await setupNoteUpdateConflict();

  const result = await resolveConflict(
    { storage: adapter },
    'note',
    'note-1',
    'keep-server',
  );

  assert.equal(result.outcome, 'kept-server');
  assert.equal(result.adoptedServerCopy, true);
  assert.equal(await getEntityConflict(adapter, 'note', 'note-1'), null);
  assert.deepEqual(await readOutboxOperations(adapter), []);
  // No follow-up push is needed to adopt the server copy.
  assert.equal(transport.pushed.length, 1);
  const mirrored = await repository.getNote('note-1');
  assert.equal(mirrored.title, 'Server title');
  assert.equal(mirrored.content, 'Server content');
  assert.equal(mirrored.version, 9);
});

test('keep-both offline queues a conflicted-copy note create and adopts the server copy for the original', async () => {
  const { adapter, repository, transport } = await setupNoteUpdateConflict({
    localTitle: 'My draft',
    localContent: 'My local body',
  });
  let syncRequests = 0;

  const result = await resolveConflict(
    {
      storage: adapter,
      now: () => NOW,
      newId: () => 'copy-note-id',
      requestSync: () => {
        syncRequests += 1;
      },
    },
    'note',
    'note-1',
    'keep-both',
  );

  assert.equal(result.outcome, 'kept-both');
  assert.equal(result.adoptedServerCopy, true);
  assert.equal(result.conflictedCopyId, 'copy-note-id');
  assert.equal(syncRequests, 1);
  // No online push happened, so the create stays queued in the outbox.
  assert.equal(transport.pushed.length, 1);
  assert.equal(await getEntityConflict(adapter, 'note', 'note-1'), null);

  const original = await repository.getNote('note-1');
  assert.equal(original.title, 'Server title');
  assert.equal(original.version, 9);

  const copy = await repository.getNote('copy-note-id');
  assert.equal(copy.title, `My draft${CONFLICTED_COPY_SUFFIX}`);
  assert.equal(copy.content, 'My local body');
  assert.equal(copy.version, 1);
  assert.equal(copy.createdAt, NOW);
  assert.equal(copy.updatedAt, NOW);

  const ops = await readOutboxOperations(adapter);
  assert.equal(ops.length, 1);
  assert.equal(ops[0].entityType, 'note');
  assert.equal(ops[0].entityId, 'copy-note-id');
  assert.equal(ops[0].kind, 'create');
  assert.equal(ops[0].baseVersion, null);
  assert.equal(ops[0].parked, false);
  assert.equal(ops[0].payload.id, 'copy-note-id');
  assert.equal(ops[0].payload.title, `My draft${CONFLICTED_COPY_SUFFIX}`);
  assert.equal(ops[0].payload.content, 'My local body');
});

test('keep-both online pushes the conflicted-copy create through the sync engine', async () => {
  const { adapter, repository, transport, engine } = await setupNoteUpdateConflict();

  const result = await resolveConflict(
    {
      storage: adapter,
      engine,
      now: () => NOW,
      newId: () => 'copy-note-id',
    },
    'note',
    'note-1',
    'keep-both',
  );

  assert.equal(result.conflictedCopyId, 'copy-note-id');
  const createPush = transport.pushed.find(
    ({ operation }) => operation.kind === 'create',
  );
  assert.ok(createPush);
  assert.equal(createPush.operation.entityId, 'copy-note-id');
  assert.equal(createPush.expectedVersion, null);
  assert.equal(
    createPush.operation.payload.title,
    `Local title${CONFLICTED_COPY_SUFFIX}`,
  );
  assert.deepEqual(await readOutboxOperations(adapter), []);
  assert.equal((await repository.getNote('copy-note-id')).title, `Local title${CONFLICTED_COPY_SUFFIX}`);
  assert.equal((await repository.getNote('note-1')).title, 'Server title');
});

test('local delete vs server edit offers only keep delete / keep server and pushes delete with the server version', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  const repository = createOfflineRepository(adapter);
  await repository.saveNote(noteFixture({ id: 'note-1', version: 3, title: 'Original' }));
  await deleteNoteLocally(adapter, 'note-1', { now: () => NOW });
  const serverCopy = noteFixture({
    id: 'note-1',
    version: 7,
    title: 'Server edited',
    content: 'Server body',
  });
  const transport = createTransport({
    push: async (operation, expectedVersion) => {
      if (operation.kind === 'delete' && expectedVersion === 3) {
        return { status: 'conflict', serverCopy };
      }
      return { status: 'ok', deleted: true };
    },
  });
  const engine = createSyncEngine({ storage: adapter, transport, now: () => 10_000 });
  await engine.sync();
  const conflict = await getEntityConflict(adapter, 'note', 'note-1');
  assert.equal(conflict.kind, 'delete');
  assert.equal(isDeleteVsEditConflict(conflict), true);
  assert.deepEqual(availableConflictChoices(conflict), ['keep-mine', 'keep-server']);
  assert.equal(conflictChoiceLabel(conflict, 'keep-mine'), 'Keep delete');

  await assert.rejects(
    resolveConflict({ storage: adapter }, 'note', 'note-1', 'keep-both'),
    ConflictResolutionUnsupportedError,
  );
  assert.ok(await getEntityConflict(adapter, 'note', 'note-1'));

  const result = await resolveConflict(
    { storage: adapter, engine },
    'note',
    'note-1',
    'keep-mine',
  );
  assert.equal(result.outcome, 'kept-delete');
  assert.equal(await getEntityConflict(adapter, 'note', 'note-1'), null);
  assert.equal(transport.pushed.length, 2);
  assert.equal(transport.pushed[1].operation.kind, 'delete');
  assert.equal(transport.pushed[1].expectedVersion, 7);
  assert.deepEqual(await readOutboxOperations(adapter), []);
  assert.equal(await repository.getNote('note-1'), null);
});

test('local delete vs server edit keep-server restores the server copy and drops the delete op', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  const repository = createOfflineRepository(adapter);
  await repository.saveNote(noteFixture({ id: 'note-1', version: 3, title: 'Original' }));
  await deleteNoteLocally(adapter, 'note-1', { now: () => NOW });
  const serverCopy = noteFixture({
    id: 'note-1',
    version: 7,
    title: 'Server edited',
    content: 'Server body',
  });
  const transport = createTransport({
    push: async () => ({ status: 'conflict', serverCopy }),
  });
  const engine = createSyncEngine({ storage: adapter, transport, now: () => 10_000 });
  await engine.sync();

  const result = await resolveConflict(
    { storage: adapter, engine },
    'note',
    'note-1',
    'keep-server',
  );
  assert.equal(result.outcome, 'kept-server');
  assert.equal(result.adoptedServerCopy, true);
  assert.equal(await getEntityConflict(adapter, 'note', 'note-1'), null);
  assert.deepEqual(await readOutboxOperations(adapter), []);
  assert.equal(transport.pushed.length, 1);
  const restored = await repository.getNote('note-1');
  assert.equal(restored.title, 'Server edited');
  assert.equal(restored.version, 7);
});

test('local edit vs server deletion offers only keep-mine / keep-server; keep-server removes the local item', async () => {
  const { adapter, repository, transport } = await setupNoteUpdateConflict({
    serverDeleted: true,
  });
  const conflict = await getEntityConflict(adapter, 'note', 'note-1');
  assert.equal(isDeleteVsEditConflict(conflict), true);
  assert.deepEqual(availableConflictChoices(conflict), ['keep-mine', 'keep-server']);

  const result = await resolveConflict(
    { storage: adapter },
    'note',
    'note-1',
    'keep-server',
  );
  assert.equal(result.outcome, 'kept-server');
  assert.equal(result.adoptedServerCopy, true);
  assert.equal(await getEntityConflict(adapter, 'note', 'note-1'), null);
  assert.deepEqual(await readOutboxOperations(adapter), []);
  assert.equal(await repository.getNote('note-1'), null);
  assert.equal(transport.pushed.length, 1);
});

test('local edit vs server deletion keep-mine preserves the local copy as a new note', async () => {
  const { adapter, repository, transport } = await setupNoteUpdateConflict({
    serverDeleted: true,
    localTitle: 'Unsaved thought',
    localContent: 'Local body',
  });
  let syncRequests = 0;

  const result = await resolveConflict(
    {
      storage: adapter,
      now: () => NOW,
      newId: () => 'recreated-note-id',
      requestSync: () => {
        syncRequests += 1;
      },
    },
    'note',
    'note-1',
    'keep-mine',
  );

  assert.equal(result.outcome, 'kept-mine');
  assert.equal(result.conflictedCopyId, 'recreated-note-id');
  assert.equal(syncRequests, 1);
  assert.equal(await getEntityConflict(adapter, 'note', 'note-1'), null);
  assert.equal(await repository.getNote('note-1'), null);
  assert.equal(transport.pushed.length, 1);

  const recreated = await repository.getNote('recreated-note-id');
  assert.equal(recreated.title, `Unsaved thought${CONFLICTED_COPY_SUFFIX}`);
  assert.equal(recreated.content, 'Local body');
  assert.equal(recreated.version, 1);

  const ops = await readOutboxOperations(adapter);
  assert.equal(ops.length, 1);
  assert.equal(ops[0].entityType, 'note');
  assert.equal(ops[0].entityId, 'recreated-note-id');
  assert.equal(ops[0].kind, 'create');
  assert.equal(ops[0].payload.id, 'recreated-note-id');
});

test('folder conflicts support keep-mine / keep-server only and resume the parked folder op', async () => {
  const { adapter, transport } = await setupFolderUpdateConflict();
  const conflict = await getEntityConflict(adapter, 'noteFolder', 'folder-1');
  assert.deepEqual(availableConflictChoices(conflict), ['keep-mine', 'keep-server']);
  assert.equal(isDeleteVsEditConflict(conflict), false);
  await assert.rejects(
    resolveConflict({ storage: adapter }, 'noteFolder', 'folder-1', 'keep-both'),
    ConflictResolutionUnsupportedError,
  );

  const result = await resolveConflict(
    { storage: adapter, engine: undefined },
    'noteFolder',
    'folder-1',
    'keep-server',
  );
  assert.equal(result.adoptedServerCopy, true);
  assert.equal((await adapter.get('noteFolders', 'folder-1')).name, 'Server folder');
  assert.equal((await adapter.get('noteFolders', 'folder-1')).version, 5);
  assert.deepEqual(await readOutboxOperations(adapter), []);
  assert.equal(transport.pushed.length, 1);

  // Reset and verify keep-mine rebases and pushes the folder update.
  const second = await setupFolderUpdateConflict();
  const result2 = await resolveConflict(
    { storage: second.adapter, engine: second.engine },
    'noteFolder',
    'folder-1',
    'keep-mine',
  );
  assert.equal(result2.outcome, 'kept-mine');
  assert.equal(second.transport.pushed.length, 2);
  assert.equal(second.transport.pushed[1].expectedVersion, 5);
  assert.equal((await second.adapter.get('noteFolders', 'folder-1')).name, 'Local folder');
  assert.equal((await second.adapter.get('noteFolders', 'folder-1')).version, 6);
});

test('calendar event conflicts offer keep both and duplicate the local event with a new client id', async () => {
  const { adapter, transport } = await setupEventUpdateConflict();
  const conflict = await getEntityConflict(adapter, 'calendarEvent', 'event-1');
  assert.deepEqual(availableConflictChoices(conflict), [
    'keep-mine',
    'keep-server',
    'keep-both',
  ]);
  assert.equal(isDeleteVsEditConflict(conflict), false);

  let syncRequests = 0;
  const result = await resolveConflict(
    {
      storage: adapter,
      now: () => NOW,
      newId: () => 'event-copy-id',
      requestSync: () => {
        syncRequests += 1;
      },
    },
    'calendarEvent',
    'event-1',
    'keep-both',
  );

  assert.equal(result.outcome, 'kept-both');
  assert.equal(result.conflictedCopyId, 'event-copy-id');
  assert.equal(syncRequests, 1);
  assert.equal(transport.pushed.length, 1);
  assert.equal(await getEntityConflict(adapter, 'calendarEvent', 'event-1'), null);

  const events = await adapter.getAll('calendarEvents');
  const original = events.find((event) => event.id === 'event-1');
  const copy = events.find((event) => event.id === 'event-copy-id');
  assert.equal(original.title, 'Server event');
  assert.equal(original.version, 4);
  assert.equal(copy.title, `Local event${CONFLICTED_COPY_SUFFIX}`);
  assert.equal(copy.calendarId, 'cal-1');
  assert.equal(copy.startAt, '2026-03-01T09:00:00.000Z');
  assert.equal(copy.endAt, '2026-03-01T10:00:00.000Z');
  assert.equal(copy.version, 1);
  assert.equal(copy.description, 'Local description');

  const ops = await readOutboxOperations(adapter);
  assert.equal(ops.length, 1);
  assert.equal(ops[0].entityType, 'calendarEvent');
  assert.equal(ops[0].entityId, 'event-copy-id');
  assert.equal(ops[0].kind, 'create');
  assert.equal(ops[0].payload.id, 'event-copy-id');
  assert.equal(ops[0].payload.title, `Local event${CONFLICTED_COPY_SUFFIX}`);
  assert.equal(ops[0].payload.calendarId, 'cal-1');
  assert.equal(ops[0].payload.startAt, '2026-03-01T09:00:00.000Z');
  assert.equal(ops[0].payload.endAt, '2026-03-01T10:00:00.000Z');
});

test('calendar event keep-mine rebases the update to the server version', async () => {
  const { adapter, transport, engine } = await setupEventUpdateConflict();

  const result = await resolveConflict(
    { storage: adapter, engine },
    'calendarEvent',
    'event-1',
    'keep-mine',
  );
  assert.equal(result.outcome, 'kept-mine');
  assert.equal(result.serverVersion, 4);
  assert.equal(transport.pushed.length, 2);
  assert.equal(transport.pushed[1].expectedVersion, 4);
  const payload = transport.pushed[1].operation.payload;
  assert.equal(payload.title, 'Local event');
  assert.equal(payload.description, 'Local description');
  assert.equal(payload.calendarId, 'cal-1');
  assert.equal(payload.startAt, '2026-03-01T09:00:00.000Z');
  assert.equal(payload.endAt, '2026-03-01T10:00:00.000Z');
  assert.equal(payload.isAllDay, false);
  assert.equal(await getEntityConflict(adapter, 'calendarEvent', 'event-1'), null);
});

test('keep-both is rejected for delete-vs-edit note conflicts and delete conflicts for events only offer two choices', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  await adapter.put('calendarEvents', 'event-1', eventFixture({ version: 2 }));
  await appendOutboxOperation(adapter, {
    entityType: 'calendarEvent',
    entityId: 'event-1',
    kind: 'delete',
    payload: {},
    baseVersion: 2,
  });
  const serverCopy = eventFixture({ version: 6, title: 'Server event' });
  const transport = createTransport({
    push: async () => ({ status: 'conflict', serverCopy }),
  });
  const engine = createSyncEngine({ storage: adapter, transport, now: () => 10_000 });
  await engine.sync();
  const conflict = await getEntityConflict(adapter, 'calendarEvent', 'event-1');
  assert.equal(conflict.kind, 'delete');
  assert.equal(isDeleteVsEditConflict(conflict), true);
  assert.deepEqual(availableConflictChoices(conflict), ['keep-mine', 'keep-server']);
  await assert.rejects(
    resolveConflict({ storage: adapter }, 'calendarEvent', 'event-1', 'keep-both'),
    ConflictResolutionUnsupportedError,
  );
});

test('choice labels describe delete-vs-edit and keep-both resolutions', async () => {
  const { adapter } = await setupNoteUpdateConflict();
  const conflict = await getEntityConflict(adapter, 'note', 'note-1');
  assert.equal(conflictChoiceLabel(conflict, 'keep-mine'), 'Keep mine');
  assert.equal(conflictChoiceLabel(conflict, 'keep-server'), 'Keep server');
  assert.equal(conflictChoiceLabel(conflict, 'keep-both'), 'Keep both');
});

test('runtime exposes active conflict lookup and resolution for callers (#125)', async () => {
  const { configureOfflineRuntime, setActiveOfflineUser, getActiveConflict, listActiveConflicts, resolveConflict: resolveActiveConflict } = await import('../src/features/offline/runtime.ts');
  const { setEntityConflict } = await import('../src/features/offline/conflicts.ts');
  const factory = createInMemoryStorageFactory();
  configureOfflineRuntime({ storageFactory: factory, sessionStore: null });
  setActiveOfflineUser('user-1');
  const adapter = factory.open('user-1');
  const serverCopy = noteFixture({ id: 'note-1', version: 5, title: 'Server copy' });
  await setEntityConflict(adapter, {
    entityType: 'note',
    entityId: 'note-1',
    kind: 'update',
    serverCopy,
    operationIdempotencyKey: 'op-1',
    detectedAt: NOW,
    localPayload: { title: 'Local copy' },
    localBaseVersion: 2,
  });

  assert.equal((await listActiveConflicts()).length, 1);
  assert.equal((await getActiveConflict('note', 'note-1')).entityId, 'note-1');
  const result = await resolveActiveConflict('note', 'note-1', 'keep-server');
  assert.equal(result.outcome, 'kept-server');
  assert.equal(await getActiveConflict('note', 'note-1'), null);
  assert.deepEqual(await listActiveConflicts(), []);
  assert.equal((await createOfflineRepository(adapter).getNote('note-1')).title, 'Server copy');
  setActiveOfflineUser(null);
  configureOfflineRuntime({});
});

test('note keep-mine overwrites the server copy with the full local view, not just the changed patch', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  const repository = createOfflineRepository(adapter);
  await repository.saveNote(
    noteFixture({
      id: 'note-1',
      version: 3,
      title: 'Original',
      content: 'Base content',
      allowAgentRead: true,
    }),
  );
  await updateNoteLocally(
    adapter,
    'note-1',
    { title: 'Local title only' },
    { now: () => NOW },
  );
  const serverCopy = noteFixture({
    id: 'note-1',
    version: 9,
    title: 'Server title',
    content: 'Server rewrote content',
    allowAgentRead: false,
  });
  const pushed = [];
  const transport = createTransport({
    push: async (operation, expectedVersion) => {
      pushed.push({ operation, expectedVersion });
      if (operation.kind === 'update' && expectedVersion === 3) {
        return { status: 'conflict', serverCopy };
      }
      if (operation.kind === 'update') {
        return {
          status: 'ok',
          version: expectedVersion + 1,
          entity: noteFixture({
            id: 'note-1',
            version: expectedVersion + 1,
            title: operation.payload.title,
            content: operation.payload.content,
            allowAgentRead: operation.payload.allowAgentRead,
          }),
        };
      }
      return { status: 'ok', version: 1 };
    },
  });
  const engine = createSyncEngine({ storage: adapter, transport, now: () => 10_000 });
  await engine.sync();
  assert.ok(await getEntityConflict(adapter, 'note', 'note-1'));

  const result = await resolveConflict(
    { storage: adapter, engine, now: () => NOW },
    'note',
    'note-1',
    'keep-mine',
  );
  assert.equal(result.outcome, 'kept-mine');
  const finalPush = pushed[pushed.length - 1];
  assert.equal(finalPush.expectedVersion, 9);
  assert.equal(finalPush.operation.payload.title, 'Local title only');
  assert.equal(
    finalPush.operation.payload.content,
    'Base content',
    'local content must overwrite the server-side content change',
  );
  assert.equal(finalPush.operation.payload.allowAgentRead, true);
  const mirrored = await repository.getNote('note-1');
  assert.equal(mirrored.title, 'Local title only');
  assert.equal(mirrored.content, 'Base content');
});

test('folder keep-mine sends the folder full local view', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  const folderBase = {
    id: 'folder-1',
    parentFolderId: null,
    name: 'Original',
    allowAgentRead: true,
    effectiveAllowAgentRead: true,
    sortOrder: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    syncToKnowledgeGraph: null,
    effectiveSyncToKnowledgeGraph: false,
    version: 2,
  };
  await adapter.put('noteFolders', 'folder-1', folderBase);
  await updateFolderLocally(adapter, 'folder-1', { name: 'Local folder' }, { now: () => NOW });
  const serverCopy = {
    ...folderBase,
    name: 'Server folder',
    allowAgentRead: false,
    version: 5,
  };
  const pushed = [];
  const transport = createTransport({
    push: async (operation, expectedVersion) => {
      pushed.push({ operation, expectedVersion });
      if (operation.kind === 'update' && expectedVersion === 2) {
        return { status: 'conflict', serverCopy };
      }
      if (operation.kind === 'update') {
        return {
          status: 'ok',
          version: expectedVersion + 1,
          entity: { ...folderBase, name: operation.payload.name, version: expectedVersion + 1 },
        };
      }
      return { status: 'ok', version: 1 };
    },
  });
  const engine = createSyncEngine({ storage: adapter, transport, now: () => 10_000 });
  await engine.sync();
  const result = await resolveConflict(
    { storage: adapter, engine, now: () => NOW },
    'noteFolder',
    'folder-1',
    'keep-mine',
  );
  assert.equal(result.outcome, 'kept-mine');
  const finalPush = pushed[pushed.length - 1];
  assert.equal(finalPush.expectedVersion, 5);
  assert.equal(finalPush.operation.payload.name, 'Local folder');
  assert.equal(finalPush.operation.payload.allowAgentRead, true);
  assert.equal(finalPush.operation.payload.moveToRoot, true);
  assert.equal(finalPush.operation.payload.clearSyncToKnowledgeGraph, true);
});

test('local event edit vs server deletion keep-mine saves a distinguishable conflicted copy', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  await adapter.put(
    'calendarEvents',
    'event-1',
    eventFixture({ id: 'event-1', title: 'My plan', description: 'Local details', version: 2 }),
  );
  await appendOutboxOperation(adapter, {
    entityType: 'calendarEvent',
    entityId: 'event-1',
    kind: 'update',
    payload: { title: 'My plan', description: 'Local details' },
    baseVersion: 2,
  });
  const transport = createTransport({
    push: async () => ({ status: 'conflict', serverCopy: null }),
  });
  const engine = createSyncEngine({ storage: adapter, transport, now: () => 10_000 });
  await engine.sync();
  const conflict = await getEntityConflict(adapter, 'calendarEvent', 'event-1');
  assert.equal(isDeleteVsEditConflict(conflict), true);
  assert.match(conflictChoiceLabel(conflict, 'keep-mine'), /save copy as new calendar event/);

  let syncRequests = 0;
  const result = await resolveConflict(
    {
      storage: adapter,
      now: () => NOW,
      newId: () => 'event-copy',
      requestSync: () => {
        syncRequests += 1;
      },
    },
    'calendarEvent',
    'event-1',
    'keep-mine',
  );
  assert.equal(result.conflictedCopyId, 'event-copy');
  assert.equal(syncRequests, 1);
  const events = await createOfflineRepository(adapter).listEvents();
  assert.equal(events.some((event) => event.id === 'event-1'), false);
  const copy = events.find((event) => event.id === 'event-copy');
  assert.equal(copy.title, `My plan${CONFLICTED_COPY_SUFFIX}`);
  assert.equal(copy.description, 'Local details');
  const ops = await readOutboxOperations(adapter);
  assert.equal(ops.length, 1);
  assert.equal(ops[0].entityId, 'event-copy');
  assert.equal(ops[0].kind, 'create');
  assert.equal(ops[0].payload.title, `My plan${CONFLICTED_COPY_SUFFIX}`);
});

test('choice labels explain tombstone keep-mine conflicted-copy titles', async () => {
  const { adapter } = await setupNoteUpdateConflict({ serverDeleted: true });
  const conflict = await getEntityConflict(adapter, 'note', 'note-1');
  assert.match(conflictChoiceLabel(conflict, 'keep-mine'), /save copy as new note/);
  const { conflictChoiceDescription } = await import(
    '../src/features/offline/conflictResolution.ts'
  );
  assert.match(
    conflictChoiceDescription(conflict, 'keep-mine'),
    /conflicted copy/,
  );
});

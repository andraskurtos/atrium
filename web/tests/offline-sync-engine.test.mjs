import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryStorageFactory } from '../src/features/offline/storage.ts';
import { createOfflineRepository } from '../src/features/offline/repository.ts';
import { readOutboxOperations } from '../src/features/offline/outbox.ts';
import { getEntityConflict } from '../src/features/offline/conflicts.ts';
import { createNoteLocally, updateNoteLocally, deleteNoteLocally } from '../src/features/offline/optimisticMutations.ts';
import { createSyncEngine } from '../src/features/offline/syncEngine.ts';

const folderFixture = (overrides = {}) => ({
  id: 'folder-1',
  parentFolderId: null,
  name: 'Work',
  allowAgentRead: true,
  effectiveAllowAgentRead: true,
  sortOrder: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  version: 1,
  ...overrides,
});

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

function createClock(initial = 10_000) {
  let current = initial;
  return {
    now: () => current,
    set: (value) => {
      current = value;
    },
    advance: (ms) => {
      current += ms;
    },
  };
}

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

async function seed(adapter, entityType, entity) {
  if (entityType === 'note') {
    await createOfflineRepository(adapter).saveNote(entity);
  } else {
    await adapter.put('noteFolders', entity.id, entity);
  }
}

test('sync pushes outbox ops one at a time in order with client ids and resolved expected versions', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  const clock = createClock();
  const repo = createOfflineRepository(adapter);

  const created = await createNoteLocally(
    adapter,
    { title: 'Draft', content: 'v1' },
    { now: () => '2026-02-01T00:00:00.000Z' },
  );
  await updateNoteLocally(
    adapter,
    created.id,
    { content: 'v2' },
    { now: () => '2026-02-01T00:00:01.000Z' },
  );
  await updateNoteLocally(
    adapter,
    created.id,
    { title: 'Draft final' },
    { now: () => '2026-02-01T00:00:02.000Z' },
  );

  const transport = createTransport({
    push: async (operation, expectedVersion) => {
      const nextVersion = operation.kind === 'create' ? 1 : expectedVersion + 1;
      return {
        status: 'ok',
        version: nextVersion,
        entity: noteFixture({
          id: created.id,
          title: operation.payload.title ?? 'Draft final',
          content: operation.payload.content ?? 'v2',
          version: nextVersion,
        }),
      };
    },
  });
  const engine = createSyncEngine({
    storage: adapter,
    transport,
    now: clock.now,
  });

  const result = await engine.sync();
  assert.equal(result.status, 'synced');
  assert.equal(result.pushed, 3);
  assert.equal(result.pendingCount, 0);
  assert.deepEqual(
    transport.pushed.map(({ operation, expectedVersion }) => [
      operation.kind,
      operation.entityId,
      expectedVersion,
      operation.payload.id ?? null,
    ]),
    [
      ['create', created.id, null, created.id],
      ['update', created.id, 1, null],
      ['update', created.id, 2, null],
    ],
  );
  assert.deepEqual(await readOutboxOperations(adapter), []);
  // With no further queued ops for the entity, the last server response settles the mirror.
  const mirrored = await repo.getNote(created.id);
  assert.equal(mirrored.title, 'Draft final');
  assert.equal(mirrored.version, 3);
});

test('sync pushes delete ops with the expected version', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  await seed(adapter, 'note', noteFixture({ version: 6 }));
  await deleteNoteLocally(adapter, 'note-1', { now: () => '2026-02-01T00:00:00.000Z' });
  const transport = createTransport();
  const engine = createSyncEngine({ storage: adapter, transport });

  const result = await engine.sync();
  assert.equal(result.status, 'synced');
  assert.equal(transport.pushed.length, 1);
  assert.equal(transport.pushed[0].operation.kind, 'delete');
  assert.equal(transport.pushed[0].expectedVersion, 6);
  assert.equal(await createOfflineRepository(adapter).getNote('note-1'), null);
});

test('a 409 parks only that entity, records its conflict copy, and lets other entities keep syncing', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  const clock = createClock();
  await seed(adapter, 'note', noteFixture({ id: 'note-a', version: 2, title: 'A' }));
  await seed(adapter, 'note', noteFixture({ id: 'note-b', version: 1, title: 'B' }));

  await updateNoteLocally(adapter, 'note-a', { title: 'A local 1' });
  await updateNoteLocally(adapter, 'note-a', { title: 'A local 2' });
  await updateNoteLocally(adapter, 'note-b', { title: 'B local' });

  const serverCopyA = noteFixture({ id: 'note-a', version: 9, title: 'A server' });
  const transport = createTransport({
    push: async (operation, expectedVersion) => {
      if (operation.entityId === 'note-a') {
        return { status: 'conflict', serverCopy: serverCopyA };
      }
      return {
        status: 'ok',
        version: expectedVersion + 1,
        entity: noteFixture({ id: 'note-b', version: expectedVersion + 1, title: 'B local' }),
      };
    },
  });
  const engine = createSyncEngine({ storage: adapter, transport, now: clock.now });

  const result = await engine.sync();
  assert.equal(result.status, 'synced');
  assert.equal(result.pushed, 1);
  assert.equal(result.conflictCount, 1);
  assert.equal(result.pendingCount, 2);

  // Only the first note-a op was attempted; both note-a ops are parked, note-b drained.
  assert.deepEqual(
    transport.pushed.map(({ operation }) => `${operation.entityId}:${operation.payload.title}`),
    ['note-a:A local 1', 'note-b:B local'],
  );
  const remaining = await readOutboxOperations(adapter);
  assert.deepEqual(
    remaining.map((op) => [op.entityId, op.payload.title, op.parked]),
    [
      ['note-a', 'A local 1', true],
      ['note-a', 'A local 2', true],
    ],
  );

  const conflict = await getEntityConflict(adapter, 'note', 'note-a');
  assert.equal(conflict.kind, 'update');
  assert.deepEqual(conflict.serverCopy, serverCopyA);
  assert.equal(conflict.localPayload.title, 'A local 2');
  assert.equal(conflict.localBaseVersion, 2);
  assert.deepEqual((await engine.listConflicts()).map((c) => c.entityId), ['note-a']);
  assert.deepEqual(await engine.getConflict('note', 'note-a'), conflict);

  // A later sync skips parked ops but still pushes new work for other entities.
  await updateNoteLocally(adapter, 'note-b', { title: 'B local again' });
  const next = await engine.sync();
  assert.equal(next.status, 'synced');
  assert.equal(transport.pushed.length, 3);
  assert.equal(transport.pushed[2].operation.entityId, 'note-b');
});

test('network failures keep the op, apply backoff on later triggers, and do not duplicate mutations', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  const clock = createClock(1_000);
  await seed(adapter, 'note', noteFixture({ id: 'note-1', version: 2 }));
  await updateNoteLocally(adapter, 'note-1', { title: 'Retry me' });

  let fail = true;
  const transport = createTransport({
    push: async (operation, expectedVersion) => {
      if (fail) throw new TypeError('Failed to fetch');
      return {
        status: 'ok',
        version: expectedVersion + 1,
        entity: noteFixture({ id: 'note-1', version: expectedVersion + 1, title: 'Retry me' }),
      };
    },
  });
  const engine = createSyncEngine({
    storage: adapter,
    transport,
    now: clock.now,
    backoffBaseMs: 1_000,
    backoffMaxMs: 8_000,
  });

  const first = await engine.sync();
  assert.equal(first.status, 'retry');
  assert.equal(first.pushed, 0);
  assert.equal(first.pendingCount, 1);
  assert.equal(first.nextRetryAt, 2_000);
  assert.equal(transport.pushed.length, 1);
  assert.equal((await readOutboxOperations(adapter)).length, 1);

  // Triggering before the backoff deadline skips transport calls entirely.
  clock.set(1_500);
  const second = await engine.sync();
  assert.equal(second.status, 'backed-off');
  assert.equal(second.nextRetryAt, 2_000);
  assert.equal(transport.pushed.length, 1);

  // At the deadline the same op retries once and succeeds.
  clock.set(2_000);
  fail = false;
  const third = await engine.sync();
  assert.equal(third.status, 'synced');
  assert.equal(third.pushed, 1);
  assert.equal(transport.pushed.length, 2);
  assert.deepEqual(await readOutboxOperations(adapter), []);
  const status = await engine.getStatus();
  assert.equal(status.consecutiveFailures, 0);
  assert.equal(status.nextRetryAt, null);
  assert.equal(status.pendingCount, 0);
  assert.equal(status.lastSyncedAt, '1970-01-01T00:00:02.000Z');
});

test('backoff grows exponentially up to its cap and resets after success', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  const clock = createClock(0);
  await seed(adapter, 'note', noteFixture({ id: 'note-1', version: 2 }));
  await updateNoteLocally(adapter, 'note-1', { title: 'Back off' });
  const transport = createTransport({
    push: async () => {
      throw new Error('offline');
    },
  });
  const engine = createSyncEngine({
    storage: adapter,
    transport,
    now: clock.now,
    backoffBaseMs: 1_000,
    backoffMaxMs: 3_000,
  });

  assert.equal((await engine.sync()).nextRetryAt, 1_000);
  clock.set(1_000);
  assert.equal((await engine.sync()).nextRetryAt, 3_000);
  clock.set(3_000);
  // Delay is capped at backoffMaxMs (3000), so the next deadline is 6000.
  assert.equal((await engine.sync()).nextRetryAt, 6_000);
  // Manual/forced sync can run before the deadline.
  const forced = await engine.sync({ force: true });
  assert.equal(forced.status, 'retry');
  assert.equal(transport.pushed.length, 4);
});

test('pull applies upserts and tombstones across pages and advances the cursor on success', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  const repository = createOfflineRepository(adapter);
  await seed(adapter, 'note', noteFixture({ id: 'note-tombstone', version: 1 }));
  await seed(adapter, 'noteFolder', folderFixture({ id: 'folder-tombstone', version: 1 }));
  await repository.saveCalendars([
    { id: 'cal-1', name: 'Personal', description: '', color: '#000', timezone: 'UTC', isDefault: true, isVisible: true, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' },
  ]);
  await repository.saveEvents([
    { id: 'event-tombstone', calendarId: 'cal-1', calendarName: 'Personal', calendarColor: '#000', title: 'Old', description: null, location: null, startAt: '2026-01-02T09:00:00.000Z', endAt: '2026-01-02T10:00:00.000Z', isAllDay: false, timezone: 'UTC', status: 'confirmed', externalUid: null, recurrenceRule: null, source: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', seriesMasterId: null, occurrenceStartAt: null, isRecurring: false, isRecurrenceException: false, alert: false, alertLeadTime: 30 },
  ]);

  const clock = createClock(5_000);
  const notePayload = noteFixture({ id: 'note-new', version: 2, title: 'From server', content: 'server body' });
  const folderPayload = folderFixture({ id: 'folder-new', name: 'From server', version: 3 });
  const calendarPayload = { id: 'cal-1', name: 'Personal renamed', description: '', color: '#000', timezone: 'UTC', isDefault: true, isVisible: true, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-02-01T00:00:00.000Z' };
  const eventPayload = { id: 'event-new', calendarId: 'cal-1', calendarName: 'Personal', calendarColor: '#000', title: 'Server event', description: null, location: null, startAt: '2026-02-02T09:00:00.000Z', endAt: '2026-02-02T10:00:00.000Z', isAllDay: false, timezone: 'UTC', status: 'confirmed', externalUid: null, recurrenceRule: null, source: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-02-01T00:00:00.000Z', seriesMasterId: null, occurrenceStartAt: null, isRecurring: false, isRecurrenceException: false, alert: false, alertLeadTime: 30 };

  const transport = createTransport({
    pull: async (cursor) => {
      if (!cursor) {
        return {
          cursor: 'cursor-1',
          hasMore: true,
          changes: [
            { entityType: 'note', id: 'note-new', deleted: false, updatedAt: '2026-02-01T00:00:00.000Z', version: 2, payload: notePayload },
            { entityType: 'noteFolder', id: 'folder-new', deleted: false, updatedAt: '2026-02-01T00:00:01.000Z', version: 3, payload: folderPayload },
            { entityType: 'calendar', id: 'cal-1', deleted: false, updatedAt: '2026-02-01T00:00:02.000Z', version: 0, payload: calendarPayload },
            { entityType: 'calendarEvent', id: 'event-new', deleted: false, updatedAt: '2026-02-01T00:00:03.000Z', version: 1, payload: eventPayload },
          ],
        };
      }
      assert.equal(cursor, 'cursor-1');
      return {
        cursor: 'cursor-2',
        hasMore: false,
        changes: [
          { entityType: 'note', id: 'note-tombstone', deleted: true, updatedAt: '2026-02-01T00:00:04.000Z', version: 2, payload: null },
          { entityType: 'noteFolder', id: 'folder-tombstone', deleted: true, updatedAt: '2026-02-01T00:00:05.000Z', version: 2, payload: null },
          { entityType: 'calendarEvent', id: 'event-tombstone', deleted: true, updatedAt: '2026-02-01T00:00:06.000Z', version: 2, payload: null },
        ],
      };
    },
  });
  const engine = createSyncEngine({ storage: adapter, transport, now: clock.now });

  const result = await engine.sync();
  assert.equal(result.status, 'synced');
  assert.equal(result.applied, 7);
  assert.equal(result.cursor, 'cursor-2');
  assert.deepEqual(transport.pulled, [null, 'cursor-1']);

  const metadata = await repository.getMetadata();
  assert.equal(metadata.syncCursor, 'cursor-2');
  assert.equal(metadata.lastSyncedAt, '1970-01-01T00:00:05.000Z');

  assert.equal(await repository.getNote('note-tombstone'), null);
  assert.equal((await repository.getNotesTree()).folders.some((f) => f.id === 'folder-tombstone'), false);
  const note = await repository.getNote('note-new');
  assert.equal(note.title, 'From server');
  assert.equal(note.content, 'server body');
  const tree = await repository.getNotesTree();
  assert.equal(tree.notes.some((n) => n.id === 'note-new'), true);
  assert.equal(tree.folders.some((f) => f.id === 'folder-new' && f.name === 'From server'), true);
  assert.equal((await repository.listCalendars())[0].name, 'Personal renamed');
  const events = await repository.listEvents();
  assert.deepEqual(events.map((e) => e.id), ['event-new']);
});

test('a failed pull leaves the stored cursor untouched and retries later', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  const repository = createOfflineRepository(adapter);
  await repository.updateMetadata({ syncCursor: 'cursor-prev' });
  const clock = createClock(1_000);
  let fail = true;
  const transport = createTransport({
    pull: async (cursor) => {
      if (fail) throw new TypeError('network down');
      assert.equal(cursor, 'cursor-prev');
      return {
        cursor: 'cursor-next',
        hasMore: false,
        changes: [
          { entityType: 'note', id: 'note-1', deleted: true, updatedAt: '2026-02-01T00:00:00.000Z', version: 2, payload: null },
        ],
      };
    },
  });
  const engine = createSyncEngine({
    storage: adapter,
    transport,
    now: clock.now,
    backoffBaseMs: 500,
  });

  const first = await engine.sync();
  assert.equal(first.status, 'retry');
  assert.equal((await repository.getMetadata()).syncCursor, 'cursor-prev');

  clock.set(1_500);
  fail = false;
  const second = await engine.sync();
  assert.equal(second.status, 'synced');
  assert.equal((await repository.getMetadata()).syncCursor, 'cursor-next');
  assert.equal(second.applied, 1);
});

test('conflict state can be cleared by dropping or unparking the entity ops for #124', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  await seed(adapter, 'note', noteFixture({ id: 'note-1', version: 1 }));
  await updateNoteLocally(adapter, 'note-1', { title: 'Mine 1' });
  await updateNoteLocally(adapter, 'note-1', { title: 'Mine 2' });
  const transport = createTransport({
    push: async () => ({ status: 'conflict', serverCopy: noteFixture({ id: 'note-1', version: 4, title: 'Theirs' }) }),
  });
  const engine = createSyncEngine({ storage: adapter, transport });
  await engine.sync();
  assert.equal((await readOutboxOperations(adapter)).every((op) => op.parked), true);

  // Drop-pending path discards local ops (Keep server building block).
  await engine.clearConflict('note', 'note-1', { dropPendingOps: true });
  assert.equal(await engine.getConflict('note', 'note-1'), null);
  assert.deepEqual(await readOutboxOperations(adapter), []);

  // Unpark path keeps queued ops ready to resubmit with a new base version.
  await updateNoteLocally(adapter, 'note-1', { title: 'Mine 3' });
  await engine.sync();
  await engine.clearConflict('note', 'note-1');
  assert.equal(await engine.getConflict('note', 'note-1'), null);
  const ops = await readOutboxOperations(adapter);
  assert.equal(ops.length, 1);
  assert.equal(ops[0].parked, false);
});

test('partial multi-edit sync rebases remaining queued ops onto the new server version', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  await seed(adapter, 'note', noteFixture({ id: 'note-1', version: 1, title: 'Original', content: 'Base' }));
  await updateNoteLocally(adapter, 'note-1', { title: 'First edit' });
  await updateNoteLocally(adapter, 'note-1', { content: 'Second edit' });

  let pushCount = 0;
  const partialTransport = createTransport({
    push: async (operation, expectedVersion) => {
      pushCount += 1;
      if (pushCount === 1) {
        return { status: 'ok', version: (expectedVersion ?? 1) + 1 };
      }
      throw new Error('network down mid-sync');
    },
  });
  const firstEngine = createSyncEngine({ storage: adapter, transport: partialTransport });
  const firstRun = await firstEngine.sync();
  assert.equal(firstRun.status, 'retry');

  const remaining = await readOutboxOperations(adapter);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].baseVersion, 2);

  const retryTransport = createTransport({
    push: async (operation, expectedVersion) => ({
      status: 'ok',
      version: (expectedVersion ?? 1) + 1,
    }),
  });
  const secondEngine = createSyncEngine({ storage: adapter, transport: retryTransport });
  const secondRun = await secondEngine.sync();
  assert.equal(secondRun.status, 'synced');
  assert.equal(retryTransport.pushed.length, 1);
  assert.equal(retryTransport.pushed[0].expectedVersion, 2);
  assert.equal(await getEntityConflict(adapter, 'note', 'note-1'), null);
});

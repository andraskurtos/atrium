import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createInMemoryStorageFactory } from '../src/features/offline/storage.ts';
import {
  createOfflineRepository,
  eventMirrorKey,
} from '../src/features/offline/repository.ts';
import {
  appendOutboxOperation,
  readOutboxOperations,
} from '../src/features/offline/outbox.ts';
import { getEntityConflict } from '../src/features/offline/conflicts.ts';
import {
  OfflineMutationUnsupportedError,
  createEventLocally,
  deleteEventLocally,
  updateEventLocally,
} from '../src/features/offline/optimisticMutations.ts';
import { createSyncEngine } from '../src/features/offline/syncEngine.ts';
import { createHttpSyncTransport } from '../src/features/offline/syncTransport.ts';
import {
  CONFLICTED_COPY_SUFFIX,
  availableConflictChoices,
  conflictChoiceLabel,
  isDeleteVsEditConflict,
  resolveConflict,
} from '../src/features/offline/conflictResolution.ts';
import { createEvent, deleteEvent, listEvents, updateEvent } from '../src/features/calendar/calendarClient.ts';
import {
  configureOfflineRuntime,
  getActiveOfflineStorage,
  setActiveOfflineUser,
  setOfflineMirrorSession,
} from '../src/features/offline/runtime.ts';
import {
  ApiError,
  resetAuthStrategy,
  setAuthStrategy,
} from '../src/features/account/authClient.ts';

const NOW = '2026-02-03T04:05:06.000Z';
const options = { now: () => NOW };

const calendar = (overrides = {}) => ({
  id: 'cal-1',
  name: 'Personal',
  description: '',
  color: '#2d5a43',
  timezone: 'UTC',
  isDefault: true,
  isVisible: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const eventFixture = (overrides = {}) => ({
  id: 'event-1',
  calendarId: 'cal-1',
  calendarName: 'Personal',
  calendarColor: '#2d5a43',
  title: 'Standup',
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

async function seedCalendar(adapter, cal = calendar()) {
  await createOfflineRepository(adapter).saveCalendars([cal]);
}

async function seedEvent(adapter, event) {
  await adapter.put('calendarEvents', eventMirrorKey(event), event);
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
      if (operation.kind === 'delete') {
        return { status: 'ok', deleted: true };
      }
      const nextVersion =
        operation.kind === 'create' ? 1 : (expectedVersion ?? operation.baseVersion ?? 1) + 1;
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

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  resetAuthStrategy();
  configureOfflineRuntime({});
  setActiveOfflineUser(null);
});

test('offline calendar event create writes an optimistic mirror event with the client GUID and a create outbox op', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  await seedCalendar(adapter);

  const created = await createEventLocally(
    adapter,
    {
      calendarId: 'cal-1',
      title: 'Dentist',
      startAt: '2026-03-02T08:00:00.000Z',
      endAt: '2026-03-02T08:45:00.000Z',
      location: 'Clinic',
      description: 'Checkup',
      alert: true,
      alertLeadTime: 45,
    },
    options,
  );

  assert.match(
    created.id,
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  );
  assert.equal(created.calendarId, 'cal-1');
  assert.equal(created.calendarName, 'Personal');
  assert.equal(created.calendarColor, '#2d5a43');
  assert.equal(created.title, 'Dentist');
  assert.equal(created.location, 'Clinic');
  assert.equal(created.description, 'Checkup');
  assert.equal(created.timezone, 'UTC');
  assert.equal(created.status, 'confirmed');
  assert.equal(created.alert, true);
  assert.equal(created.alertLeadTime, 45);
  assert.equal(created.isRecurring, false);
  assert.equal(created.occurrenceStartAt, null);
  assert.equal(created.version, 1);
  assert.equal(created.createdAt, NOW);
  assert.equal(created.updatedAt, NOW);

  const repository = createOfflineRepository(adapter);
  const events = await repository.listEvents();
  assert.equal(events.length, 1);
  assert.deepEqual(events[0], created);

  const ops = await readOutboxOperations(adapter);
  assert.equal(ops.length, 1);
  assert.equal(ops[0].entityType, 'calendarEvent');
  assert.equal(ops[0].entityId, created.id);
  assert.equal(ops[0].kind, 'create');
  assert.equal(ops[0].baseVersion, null);
  assert.equal(ops[0].payload.id, created.id);
  assert.equal(ops[0].payload.calendarId, 'cal-1');
  assert.equal(ops[0].payload.title, 'Dentist');
  assert.equal(ops[0].payload.startAt, '2026-03-02T08:00:00.000Z');
  assert.equal(ops[0].payload.endAt, '2026-03-02T08:45:00.000Z');
  assert.equal(ops[0].payload.recurrenceRule, null);
});

test('offline calendar event update and delete optimistically mutate the mirror and queue the base version', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  await seedCalendar(adapter);
  await seedEvent(adapter, eventFixture({ version: 3 }));
  const repository = createOfflineRepository(adapter);

  const updated = await updateEventLocally(
    adapter,
    'event-1',
    {
      calendarId: 'cal-1',
      title: 'Renamed offline',
      startAt: '2026-03-01T11:00:00.000Z',
      endAt: '2026-03-01T12:00:00.000Z',
      isAllDay: false,
      location: 'Room 2',
      description: 'Moved',
      alert: true,
      alertLeadTime: 15,
    },
    options,
  );

  assert.equal(updated.id, 'event-1');
  assert.equal(updated.title, 'Renamed offline');
  assert.equal(updated.startAt, '2026-03-01T11:00:00.000Z');
  assert.equal(updated.endAt, '2026-03-01T12:00:00.000Z');
  assert.equal(updated.location, 'Room 2');
  assert.equal(updated.description, 'Moved');
  assert.equal(updated.alert, true);
  assert.equal(updated.alertLeadTime, 15);
  // The optimistic mirror keeps the last known server version as the base.
  assert.equal(updated.version, 3);
  assert.equal(updated.updatedAt, NOW);

  assert.deepEqual((await repository.listEvents()).map((event) => event.title), ['Renamed offline']);

  const afterUpdate = await readOutboxOperations(adapter);
  assert.equal(afterUpdate.length, 1);
  assert.equal(afterUpdate[0].entityType, 'calendarEvent');
  assert.equal(afterUpdate[0].entityId, 'event-1');
  assert.equal(afterUpdate[0].kind, 'update');
  assert.equal(afterUpdate[0].baseVersion, 3);
  assert.equal(afterUpdate[0].payload.calendarId, 'cal-1');
  assert.equal(afterUpdate[0].payload.title, 'Renamed offline');
  assert.equal(afterUpdate[0].payload.startAt, '2026-03-01T11:00:00.000Z');
  assert.equal(afterUpdate[0].payload.endAt, '2026-03-01T12:00:00.000Z');
  assert.equal(afterUpdate[0].payload.recurrenceRule, null);
  assert.equal(afterUpdate[0].payload.scope, 'series');

  await deleteEventLocally(adapter, 'event-1', options);
  assert.deepEqual(await repository.listEvents(), []);

  const ops = await readOutboxOperations(adapter);
  assert.deepEqual(
    ops.map((op) => [op.entityType, op.entityId, op.kind, op.baseVersion]),
    [
      ['calendarEvent', 'event-1', 'update', 3],
      ['calendarEvent', 'event-1', 'delete', 3],
    ],
  );
});

test('deleting an offline-created calendar event cancels its queued create without a delete op', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  await seedCalendar(adapter);
  const created = await createEventLocally(
    adapter,
    {
      calendarId: 'cal-1',
      title: 'Temporary',
      startAt: '2026-03-03T09:00:00.000Z',
      endAt: '2026-03-03T09:30:00.000Z',
    },
    options,
  );

  await deleteEventLocally(adapter, created.id, options);

  assert.deepEqual(await createOfflineRepository(adapter).listEvents(), []);
  assert.deepEqual(await readOutboxOperations(adapter), []);
});

test('offline calendar event writes survive reopening the same per-user partition', async () => {
  const factory = createInMemoryStorageFactory();
  const adapter = factory.open('user-1');
  await seedCalendar(adapter);
  await seedEvent(adapter, eventFixture({ id: 'event-edit', title: 'Before', version: 4 }));
  await seedEvent(adapter, eventFixture({ id: 'event-delete', title: 'Delete me', version: 2 }));

  const created = await createEventLocally(
    adapter,
    {
      calendarId: 'cal-1',
      title: 'Born offline',
      startAt: '2026-03-04T09:00:00.000Z',
      endAt: '2026-03-04T10:00:00.000Z',
    },
    { now: () => NOW, newId: () => '11111111-1111-4111-8111-111111111111' },
  );
  await updateEventLocally(
    adapter,
    'event-edit',
    {
      calendarId: 'cal-1',
      title: 'Edited offline',
      startAt: '2026-03-05T09:00:00.000Z',
      endAt: '2026-03-05T10:00:00.000Z',
    },
    options,
  );
  await deleteEventLocally(adapter, 'event-delete', options);

  // Simulate an app restart by opening a fresh adapter handle for the partition.
  const restarted = factory.open('user-1');
  const repository = createOfflineRepository(restarted);
  const events = await repository.listEvents();
  assert.deepEqual(
    events.map((event) => event.id).sort(),
    [created.id, 'event-edit'],
  );
  assert.equal(events.find((event) => event.id === created.id).title, 'Born offline');
  assert.equal(events.find((event) => event.id === 'event-edit').title, 'Edited offline');
  assert.deepEqual(
    (await readOutboxOperations(restarted)).map((op) => [op.entityId, op.kind, op.baseVersion]),
    [
      [created.id, 'create', null],
      ['event-edit', 'update', 4],
      ['event-delete', 'delete', 2],
    ],
  );
});

test('recurring calendar events cannot be created, edited, or deleted offline and never enqueue outbox ops', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  await seedCalendar(adapter);
  const recurringMaster = eventFixture({
    id: 'master-1',
    title: 'Weekly standup',
    recurrenceRule: 'FREQ=WEEKLY',
    isRecurring: true,
    version: 2,
  });
  const occurrence = eventFixture({
    id: 'master-1',
    title: 'Weekly standup',
    recurrenceRule: 'FREQ=WEEKLY',
    isRecurring: true,
    seriesMasterId: 'master-1',
    occurrenceStartAt: '2026-03-08T09:00:00.000Z',
    version: 2,
  });
  await seedEvent(adapter, recurringMaster);
  await seedEvent(adapter, occurrence);

  await assert.rejects(
    () =>
      createEventLocally(
        adapter,
        {
          calendarId: 'cal-1',
          title: 'Weekly plan',
          startAt: '2026-03-08T09:00:00.000Z',
          endAt: '2026-03-08T10:00:00.000Z',
          recurrenceRule: 'FREQ=WEEKLY',
        },
        options,
      ),
    OfflineMutationUnsupportedError,
  );
  await assert.rejects(
    () =>
      updateEventLocally(
        adapter,
        'master-1',
        {
          calendarId: 'cal-1',
          title: 'Changed',
          startAt: '2026-03-08T09:00:00.000Z',
          endAt: '2026-03-08T10:00:00.000Z',
        },
        options,
      ),
    OfflineMutationUnsupportedError,
  );
  await assert.rejects(
    () => deleteEventLocally(adapter, 'master-1', options),
    OfflineMutationUnsupportedError,
  );
  assert.deepEqual(await readOutboxOperations(adapter), []);
  const stored = await createOfflineRepository(adapter).listEvents();
  assert.equal(stored.length, 2);
  assert.equal(stored.every((event) => event.isRecurring), true);
});

test('offline calendar client creates, edits, and deletes standalone events in the mirror while offline', async () => {
  const factory = createInMemoryStorageFactory();
  const adapter = factory.open('user-1');
  await seedCalendar(adapter);
  await seedEvent(adapter, eventFixture({ id: 'event-existing', version: 5 }));
  await seedEvent(adapter, eventFixture({ id: 'event-remove', title: 'Remove offline', version: 2 }));
  await seedEvent(
    adapter,
    eventFixture({
      id: 'master-1',
      recurrenceRule: 'FREQ=WEEKLY',
      isRecurring: true,
      version: 2,
    }),
  );

  configureOfflineRuntime({
    storageFactory: factory,
    sessionStore: null,
    isOnline: () => false,
  });
  setActiveOfflineUser('user-1');
  setOfflineMirrorSession(true);

  const created = await createEvent({
    calendarId: 'cal-1',
    title: 'Offline plan',
    startAt: '2026-03-10T09:00:00.000Z',
    endAt: '2026-03-10T10:00:00.000Z',
  });
  assert.match(created.id, /^[0-9a-f-]{36}$/i);

  const updated = await updateEvent('event-existing', {
    calendarId: 'cal-1',
    title: 'Offline edit',
    startAt: '2026-03-11T09:00:00.000Z',
    endAt: '2026-03-11T10:00:00.000Z',
  });
  assert.equal(updated.title, 'Offline edit');

  await deleteEvent('event-remove');

  const events = await listEvents();
  assert.deepEqual(
    events.map((event) => event.id).sort(),
    [created.id, 'event-existing', 'master-1'].sort(),
  );
  assert.equal(events.find((event) => event.id === 'event-existing').title, 'Offline edit');
  const ops = await readOutboxOperations(getActiveOfflineStorage());
  assert.deepEqual(
    ops.map((op) => [op.entityId, op.kind, op.baseVersion]),
    [
      [created.id, 'create', null],
      ['event-existing', 'update', 5],
      ['event-remove', 'delete', 2],
    ],
  );

  // Recurring writes stay online-only and never enqueue outbox mutations.
  await assert.rejects(() =>
    updateEvent('master-1', {
      calendarId: 'cal-1',
      title: 'Should stay online',
      startAt: '2026-03-12T09:00:00.000Z',
      endAt: '2026-03-12T10:00:00.000Z',
    }),
  );
  await assert.rejects(() =>
    createEvent({
      calendarId: 'cal-1',
      title: 'Recurring offline',
      startAt: '2026-03-12T09:00:00.000Z',
      endAt: '2026-03-12T10:00:00.000Z',
      recurrenceRule: 'FREQ=WEEKLY',
    }),
  );
  assert.equal((await readOutboxOperations(getActiveOfflineStorage())).length, ops.length);
});

test('sync engine pushes calendar create/update/delete ops with client ids and expected versions', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  await seedCalendar(adapter);
  const created = await createEventLocally(
    adapter,
    {
      calendarId: 'cal-1',
      title: 'Draft event',
      startAt: '2026-03-01T09:00:00.000Z',
      endAt: '2026-03-01T10:00:00.000Z',
    },
    { now: () => '2026-02-01T00:00:00.000Z', newId: () => '22222222-2222-4222-8222-222222222222' },
  );
  await updateEventLocally(
    adapter,
    created.id,
    {
      calendarId: 'cal-1',
      title: 'Draft event final',
      startAt: '2026-03-01T09:00:00.000Z',
      endAt: '2026-03-01T10:00:00.000Z',
    },
    { now: () => '2026-02-01T00:00:01.000Z' },
  );
  await seedEvent(adapter, eventFixture({ id: 'event-delete', version: 7 }));
  await deleteEventLocally(adapter, 'event-delete', { now: () => '2026-02-01T00:00:02.000Z' });

  const transport = createTransport({
    push: async (operation, expectedVersion) => {
      if (operation.kind === 'delete') return { status: 'ok', deleted: true };
      const version = operation.kind === 'create' ? 1 : expectedVersion + 1;
      return {
        status: 'ok',
        version,
        entity: eventFixture({
          id: operation.entityId,
          title: operation.payload.title ?? 'Draft event final',
          version,
        }),
      };
    },
  });
  const engine = createSyncEngine({ storage: adapter, transport, now: () => 10_000 });

  const result = await engine.sync();
  assert.equal(result.status, 'synced');
  assert.equal(result.pushed, 3);
  assert.deepEqual(
    transport.pushed.map(({ operation, expectedVersion }) => [
      operation.entityType,
      operation.kind,
      operation.entityId,
      expectedVersion,
      operation.payload.id ?? null,
    ]),
    [
      ['calendarEvent', 'create', created.id, null, created.id],
      ['calendarEvent', 'update', created.id, 1, null],
      ['calendarEvent', 'delete', 'event-delete', 7, null],
    ],
  );
  assert.deepEqual(await readOutboxOperations(adapter), []);
  const mirrored = (await createOfflineRepository(adapter).listEvents()).find(
    (event) => event.id === created.id,
  );
  assert.equal(mirrored.title, 'Draft event final');
  assert.equal(mirrored.version, 2);
});

test('sync pull applies calendar event upserts and tombstones to the calendarEvents mirror', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  const repository = createOfflineRepository(adapter);
  await seedEvent(adapter, eventFixture({ id: 'event-deleted-remote', version: 1 }));
  await seedEvent(adapter, eventFixture({ id: 'event-updated-remote', title: 'Old', version: 2 }));

  const remoteUpdate = eventFixture({
    id: 'event-updated-remote',
    title: 'Updated on another device',
    version: 3,
    updatedAt: '2026-02-10T00:00:00.000Z',
  });
  const remoteNew = eventFixture({
    id: 'event-new-remote',
    title: 'Born on another device',
    version: 1,
  });
  const transport = createTransport({
    pull: async () => ({
      cursor: 'cursor-events',
      hasMore: false,
      changes: [
        {
          entityType: 'calendarEvent',
          id: remoteUpdate.id,
          deleted: false,
          updatedAt: remoteUpdate.updatedAt,
          version: remoteUpdate.version,
          payload: remoteUpdate,
        },
        {
          entityType: 'calendarEvent',
          id: remoteNew.id,
          deleted: false,
          updatedAt: remoteNew.updatedAt,
          version: remoteNew.version,
          payload: remoteNew,
        },
        {
          entityType: 'calendarEvent',
          id: 'event-deleted-remote',
          deleted: true,
          updatedAt: '2026-02-10T00:00:01.000Z',
          version: 2,
          payload: null,
        },
      ],
    }),
  });
  const engine = createSyncEngine({ storage: adapter, transport, now: () => 10_000 });

  const result = await engine.sync();
  assert.equal(result.status, 'synced');
  assert.equal(result.applied, 3);
  const events = await repository.listEvents();
  assert.deepEqual(
    events.map((event) => event.id).sort(),
    ['event-new-remote', 'event-updated-remote'],
  );
  assert.equal(
    events.find((event) => event.id === 'event-updated-remote').title,
    'Updated on another device',
  );
  assert.equal((await repository.getMetadata()).syncCursor, 'cursor-events');
});

test('a 409 on a calendar event update parks the entity and resolves with keep-mine / keep-server / keep-both', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  await seedCalendar(adapter);
  await seedEvent(adapter, eventFixture({ id: 'event-1', title: 'Original', version: 2 }));
  await updateEventLocally(
    adapter,
    'event-1',
    {
      calendarId: 'cal-1',
      title: 'Local event',
      description: 'Local description',
      startAt: '2026-03-01T09:00:00.000Z',
      endAt: '2026-03-01T10:00:00.000Z',
    },
    options,
  );
  const serverCopy = eventFixture({
    id: 'event-1',
    title: 'Server event',
    description: 'Server description',
    version: 4,
  });
  const transport = createTransport({
    push: async (operation, expectedVersion) => {
      if (operation.kind === 'update' && expectedVersion === 2) {
        return { status: 'conflict', serverCopy };
      }
      if (operation.kind === 'update') {
        return {
          status: 'ok',
          version: expectedVersion + 1,
          entity: { ...serverCopy, ...operation.payload, version: expectedVersion + 1 },
        };
      }
      return { status: 'ok', deleted: true };
    },
  });
  const engine = createSyncEngine({ storage: adapter, transport, now: () => 10_000 });
  await engine.sync();

  const conflict = await getEntityConflict(adapter, 'calendarEvent', 'event-1');
  assert.equal(conflict.kind, 'update');
  assert.deepEqual(availableConflictChoices(conflict), ['keep-mine', 'keep-server', 'keep-both']);
  assert.equal((await readOutboxOperations(adapter)).every((op) => op.parked), true);

  let syncRequests = 0;
  const result = await resolveConflict(
    {
      storage: adapter,
      now: () => NOW,
      newId: () => '33333333-3333-4333-8333-333333333333',
      requestSync: () => {
        syncRequests += 1;
      },
    },
    'calendarEvent',
    'event-1',
    'keep-both',
  );
  assert.equal(result.outcome, 'kept-both');
  assert.equal(result.conflictedCopyId, '33333333-3333-4333-8333-333333333333');
  assert.equal(syncRequests, 1);
  assert.equal(await getEntityConflict(adapter, 'calendarEvent', 'event-1'), null);

  const events = await adapter.getAll('calendarEvents');
  assert.equal(events.find((event) => event.id === 'event-1').title, 'Server event');
  assert.equal(events.find((event) => event.id === 'event-1').version, 4);
  const copy = events.find((event) => event.id === '33333333-3333-4333-8333-333333333333');
  assert.equal(copy.title, `Local event${CONFLICTED_COPY_SUFFIX}`);
  assert.equal(copy.description, 'Local description');
  assert.equal(copy.version, 1);

  const ops = await readOutboxOperations(adapter);
  assert.equal(ops.length, 1);
  assert.equal(ops[0].entityType, 'calendarEvent');
  assert.equal(ops[0].entityId, copy.id);
  assert.equal(ops[0].kind, 'create');
  assert.equal(ops[0].payload.id, copy.id);

  const keptMineAdapter = createInMemoryStorageFactory().open('user-2');
  await seedCalendar(keptMineAdapter);
  await seedEvent(keptMineAdapter, eventFixture({ id: 'event-2', title: 'Original', version: 2 }));
  await updateEventLocally(
    keptMineAdapter,
    'event-2',
    {
      calendarId: 'cal-1',
      title: 'Local event',
      startAt: '2026-03-01T09:00:00.000Z',
      endAt: '2026-03-01T10:00:00.000Z',
    },
    options,
  );
  const transport2 = createTransport({
    push: async (operation, expectedVersion) => {
      if (operation.kind === 'update' && expectedVersion === 2) {
        return { status: 'conflict', serverCopy: { ...serverCopy, id: 'event-2' } };
      }
      return {
        status: 'ok',
        version: expectedVersion + 1,
        entity: eventFixture({ id: 'event-2', title: 'Local event', version: expectedVersion + 1 }),
      };
    },
  });
  const engine2 = createSyncEngine({ storage: keptMineAdapter, transport: transport2, now: () => 10_000 });
  await engine2.sync();
  const keepMine = await resolveConflict(
    { storage: keptMineAdapter, engine: engine2 },
    'calendarEvent',
    'event-2',
    'keep-mine',
  );
  assert.equal(keepMine.outcome, 'kept-mine');
  assert.equal(transport2.pushed[1].expectedVersion, 4);
  assert.equal((await getEntityConflict(keptMineAdapter, 'calendarEvent', 'event-2')), null);

  const keepServerAdapter = createInMemoryStorageFactory().open('user-3');
  await seedCalendar(keepServerAdapter);
  await seedEvent(keepServerAdapter, eventFixture({ id: 'event-3', title: 'Original', version: 2 }));
  await updateEventLocally(
    keepServerAdapter,
    'event-3',
    {
      calendarId: 'cal-1',
      title: 'Local event',
      startAt: '2026-03-01T09:00:00.000Z',
      endAt: '2026-03-01T10:00:00.000Z',
    },
    options,
  );
  const transport3 = createTransport({
    push: async () => ({ status: 'conflict', serverCopy: { ...serverCopy, id: 'event-3' } }),
  });
  const engine3 = createSyncEngine({ storage: keepServerAdapter, transport: transport3, now: () => 10_000 });
  await engine3.sync();
  const keepServer = await resolveConflict(
    { storage: keepServerAdapter, engine: engine3 },
    'calendarEvent',
    'event-3',
    'keep-server',
  );
  assert.equal(keepServer.outcome, 'kept-server');
  const adopted = (await keepServerAdapter.getAll('calendarEvents')).find((event) => event.id === 'event-3');
  assert.equal(adopted.title, 'Server event');
  assert.equal(adopted.version, 4);
  assert.deepEqual(await readOutboxOperations(keepServerAdapter), []);
});

test('calendar event delete-vs-edit conflicts only offer keep delete / keep server and stay deleted', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  await seedCalendar(adapter);
  await seedEvent(adapter, eventFixture({ id: 'event-1', title: 'Original', version: 2 }));
  await deleteEventLocally(adapter, 'event-1', options);
  const serverCopy = eventFixture({ id: 'event-1', title: 'Server edited', version: 6 });
  const transport = createTransport({
    push: async (operation, expectedVersion) => {
      if (operation.kind === 'delete' && expectedVersion === 2) {
        return { status: 'conflict', serverCopy };
      }
      return { status: 'ok', deleted: true };
    },
  });
  const engine = createSyncEngine({ storage: adapter, transport, now: () => 10_000 });
  await engine.sync();

  const conflict = await getEntityConflict(adapter, 'calendarEvent', 'event-1');
  assert.equal(conflict.kind, 'delete');
  assert.equal(isDeleteVsEditConflict(conflict), true);
  assert.deepEqual(availableConflictChoices(conflict), ['keep-mine', 'keep-server']);
  assert.equal(conflictChoiceLabel(conflict, 'keep-mine'), 'Keep delete');

  const result = await resolveConflict(
    { storage: adapter, engine },
    'calendarEvent',
    'event-1',
    'keep-mine',
  );
  assert.equal(result.outcome, 'kept-delete');
  assert.equal(transport.pushed[1].operation.kind, 'delete');
  assert.equal(transport.pushed[1].expectedVersion, 6);
  assert.equal(await getEntityConflict(adapter, 'calendarEvent', 'event-1'), null);
  assert.deepEqual(await createOfflineRepository(adapter).listEvents(), []);
});

test('sync transport maps calendar event create/update/delete requests and conflicts to the server contract', async () => {
  const requests = [];
  const tokenStrategy = {
    getAccessToken: () => 'test-token',
    setAccessToken: () => {},
    async refresh() {
      return false;
    },
    async logout() {},
  };
  setAuthStrategy(tokenStrategy);

  const eventId = '44444444-4444-4444-8444-444444444444';
  const serverEvent = eventFixture({ id: eventId, title: 'Server copy', version: 9 });
  let nextResponse = null;
  globalThis.fetch = async (input, init = {}) => {
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    requests.push({ url: String(input), method: init.method ?? 'GET', body });
    if (nextResponse) {
      const response = nextResponse;
      nextResponse = null;
      return response;
    }
    if ((init.method ?? 'GET') === 'DELETE') {
      return new Response(null, { status: 204 });
    }
    return new Response(
      JSON.stringify(
        eventFixture({
          id: eventId,
          title: body?.title ?? 'Server copy',
          version: (body?.expectedVersion ?? 0) + 1,
        }),
      ),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const transport = createHttpSyncTransport();
  const baseOperation = {
    seq: 1,
    idempotencyKey: 'op-1',
    entityType: 'calendarEvent',
    entityId: eventId,
    kind: 'create',
    payload: {
      id: eventId,
      calendarId: 'cal-1',
      title: 'New event',
      startAt: '2026-03-01T09:00:00.000Z',
      endAt: '2026-03-01T10:00:00.000Z',
      isAllDay: false,
      location: null,
      description: null,
      timezone: 'UTC',
      status: 'confirmed',
      recurrenceRule: null,
      alert: false,
      alertLeadTime: 30,
    },
    baseVersion: null,
    createdAt: NOW,
    parked: false,
  };

  const created = await transport.push(baseOperation, null);
  assert.equal(created.status, 'ok');
  assert.equal(requests[0].url, '/api/events');
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].body.id, eventId);
  assert.equal(requests[0].body.title, 'New event');

  const updated = await transport.push(
    { ...baseOperation, kind: 'update', baseVersion: 3, payload: { ...baseOperation.payload, title: 'Edited' } },
    3,
  );
  assert.equal(updated.status, 'ok');
  assert.equal(updated.version, 4);
  assert.equal(requests[1].url, `/api/events/${eventId}`);
  assert.equal(requests[1].method, 'PUT');
  assert.equal(requests[1].body.expectedVersion, 3);

  const deleted = await transport.push(
    { ...baseOperation, kind: 'delete', baseVersion: 4, payload: {} },
    4,
  );
  assert.deepEqual(deleted, { status: 'ok', deleted: true });
  assert.equal(requests[2].url, `/api/events/${eventId}?expectedVersion=4`);
  assert.equal(requests[2].method, 'DELETE');

  nextResponse = new Response(
    JSON.stringify({ error: 'Event was modified by another session.', currentEvent: serverEvent }),
    { status: 409, headers: { 'Content-Type': 'application/json' } },
  );
  const conflict = await transport.push(
    { ...baseOperation, kind: 'update', baseVersion: 3, payload: { ...baseOperation.payload, title: 'Edited' } },
    3,
  );
  assert.deepEqual(conflict, { status: 'conflict', serverCopy: serverEvent });

  nextResponse = new Response(JSON.stringify({ error: 'Not found' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json' },
  });
  const tombstoned = await transport.push(
    { ...baseOperation, kind: 'update', baseVersion: 5, payload: { ...baseOperation.payload, title: 'Edited' } },
    5,
  );
  assert.deepEqual(tombstoned, { status: 'conflict', serverCopy: null });
});

test('calendar UI wires offline mutations, pending/conflict badges, and the shared conflict dialog', () => {
  const webRoot = path.resolve(import.meta.dirname, '..');
  const read = (rel) => fs.readFileSync(path.join(webRoot, rel), 'utf8');
  const calendarClient = read('src/features/calendar/calendarClient.ts');
  const calendarCard = read('src/features/calendar/CalendarCard.tsx');
  const app = read('src/App.tsx');
  const offlineCss = read('src/styles/offline.css');

  assert.match(calendarClient, /createEventLocally/);
  assert.match(calendarClient, /updateEventLocally/);
  assert.match(calendarClient, /deleteEventLocally/);
  assert.match(calendarClient, /triggerLocalMutationSync/);
  assert.match(calendarClient, /readOutboxOperations/);

  const syncBadge = read('src/features/offline/SyncStatusBadge.tsx');
  assert.match(calendarCard, /pendingEventIds/);
  assert.match(calendarCard, /conflictedEventIds/);
  assert.match(calendarCard, /onResolveConflict/);
  assert.match(calendarCard, /<SyncStatusBadge/);
  assert.match(syncBadge, /offline-sync-badge is-conflict/);
  assert.match(syncBadge, /Sync conflict — click to resolve/);
  assert.match(syncBadge, /offline-sync-badge is-pending/);
  assert.match(calendarCard, /NeedsConnectionNotice feature="recurringEventEdit"/);
  assert.match(calendarCard, /recurringEventCreate/);
  assert.match(calendarCard, /canEditCalendarEvent\(evt, isOffline\)/);
  assert.match(calendarCard, /canCreateCalendarEvent\(/);

  const conflictHook = read('src/features/offline/useConflictResolutionDialog.ts');
  assert.match(app, /import \{ ConflictResolutionDialog \}/);
  assert.match(app, /useConflictResolutionDialog/);
  assert.match(conflictHook, /getActiveConflict\(entityType, entityId\)/);
  assert.match(app, /entityIdsFromKeys\(offlineSyncStatus\.pendingEntityKeys, 'calendarEvent'\)/);
  assert.match(app, /entityIdsFromKeys\(offlineSyncStatus\.conflictedEntityKeys, 'calendarEvent'\)/);
  assert.match(app, /pendingEventIds=\{pendingEventIds\}/);
  assert.match(app, /conflictedEventIds=\{conflictedEventIds\}/);
  assert.match(app, /<ConflictResolutionDialog/);
  assert.match(app, /openConflictDialog\('calendarEvent'/);

  assert.doesNotMatch(offlineCss, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(offlineCss, /rgba?\(/);
  assert.doesNotMatch(offlineCss, /hsla?\(/);
});

// Keep the ApiError import meaningful for type-aware linting of this suite.
void ApiError;

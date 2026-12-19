import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryStorageFactory } from '../src/features/offline/storage.ts';
import {
  appendOutboxOperation,
  countPendingOperations,
  entityOperationKey,
  parkEntityOperations,
  readOutboxOperations,
  removeEntityOperations,
  removeOutboxOperation,
  replaceOutboxOperation,
  unparkEntityOperations,
} from '../src/features/offline/outbox.ts';
import {
  clearEntityConflict,
  getEntityConflict,
  readEntityConflicts,
  setEntityConflict,
} from '../src/features/offline/conflicts.ts';

function createAdapter() {
  return createInMemoryStorageFactory().open('user-1');
}

const fixedOptions = (prefix = 'op') => {
  let counter = 0;
  return {
    now: () => '2026-01-02T03:04:05.000Z',
    newId: () => `${prefix}-${++counter}`,
  };
};

test('outbox operations persist in order with entity, kind, payload, base version, and idempotency key', async () => {
  const adapter = createAdapter();
  const options = fixedOptions();

  const first = await appendOutboxOperation(
    adapter,
    {
      entityType: 'note',
      entityId: 'note-1',
      kind: 'create',
      payload: { title: 'Offline note', content: 'hello' },
      baseVersion: null,
    },
    options,
  );
  const second = await appendOutboxOperation(
    adapter,
    {
      entityType: 'note',
      entityId: 'note-1',
      kind: 'update',
      payload: { content: 'hello again' },
      baseVersion: 1,
    },
    options,
  );
  const third = await appendOutboxOperation(
    adapter,
    {
      entityType: 'noteFolder',
      entityId: 'folder-1',
      kind: 'create',
      payload: { name: 'Offline folder' },
      baseVersion: null,
    },
    options,
  );

  assert.equal(first.seq, 1);
  assert.equal(second.seq, 2);
  assert.equal(third.seq, 3);
  assert.equal(first.idempotencyKey, 'op-1');
  assert.equal(first.createdAt, '2026-01-02T03:04:05.000Z');
  assert.equal(first.parked, false);
  assert.deepEqual(first.payload, { title: 'Offline note', content: 'hello' });

  const ops = await readOutboxOperations(adapter);
  assert.deepEqual(
    ops.map((op) => [op.seq, op.entityType, op.entityId, op.kind, op.baseVersion]),
    [
      [1, 'note', 'note-1', 'create', null],
      [2, 'note', 'note-1', 'update', 1],
      [3, 'noteFolder', 'folder-1', 'create', null],
    ],
  );
  assert.equal(await countPendingOperations(adapter), 3);
  // Raw persisted entries live in the dedicated outbox object store.
  assert.equal((await adapter.getAll('outbox')).length, 3);
});

test('outbox queue survives reopening a fresh adapter for the same user partition', async () => {
  const factory = createInMemoryStorageFactory();
  const writer = factory.open('user-1');
  await appendOutboxOperation(
    writer,
    {
      entityType: 'note',
      entityId: 'note-1',
      kind: 'update',
      payload: { title: 'Persisted' },
      baseVersion: 4,
    },
    fixedOptions(),
  );

  const reader = factory.open('user-1');
  const ops = await readOutboxOperations(reader);
  assert.equal(ops.length, 1);
  assert.equal(ops[0].entityId, 'note-1');
  assert.equal(ops[0].payload.title, 'Persisted');
  assert.equal(ops[0].baseVersion, 4);

  // Other user partitions stay isolated.
  const otherUser = factory.open('user-2');
  assert.deepEqual(await readOutboxOperations(otherUser), []);
});

test('outbox supports removal, replacement, parking, and unparking per entity', async () => {
  const adapter = createAdapter();
  const options = fixedOptions();
  const op1 = await appendOutboxOperation(
    adapter,
    { entityType: 'note', entityId: 'note-1', kind: 'update', payload: { title: 'A' }, baseVersion: 1 },
    options,
  );
  const op2 = await appendOutboxOperation(
    adapter,
    { entityType: 'note', entityId: 'note-2', kind: 'update', payload: { title: 'B' }, baseVersion: 1 },
    options,
  );
  const op3 = await appendOutboxOperation(
    adapter,
    { entityType: 'note', entityId: 'note-1', kind: 'update', payload: { title: 'C' }, baseVersion: 1 },
    options,
  );

  assert.equal(entityOperationKey('note', 'note-1'), 'note:note-1');

  await replaceOutboxOperation(adapter, { ...op1, parked: true });
  assert.deepEqual(
    (await readOutboxOperations(adapter)).map((op) => [op.seq, op.parked]),
    [
      [1, true],
      [2, false],
      [3, false],
    ],
  );

  await parkEntityOperations(adapter, 'note', 'note-1');
  assert.deepEqual(
    (await readOutboxOperations(adapter)).map((op) => [op.seq, op.parked]),
    [
      [1, true],
      [2, false],
      [3, true],
    ],
  );

  await unparkEntityOperations(adapter, 'note', 'note-1');
  assert.deepEqual(
    (await readOutboxOperations(adapter)).map((op) => [op.seq, op.parked]),
    [
      [1, false],
      [2, false],
      [3, false],
    ],
  );

  await removeOutboxOperation(adapter, op2.seq);
  assert.deepEqual(
    (await readOutboxOperations(adapter)).map((op) => op.seq),
    [1, 3],
  );

  await removeEntityOperations(adapter, 'note', 'note-1');
  assert.deepEqual(await readOutboxOperations(adapter), []);
});

test('conflict state records the server copy per entity and can be listed and cleared', async () => {
  const adapter = createAdapter();
  assert.deepEqual(await readEntityConflicts(adapter), []);

  const conflict = {
    entityType: 'note',
    entityId: 'note-1',
    kind: 'update',
    serverCopy: { id: 'note-1', title: 'Server title', version: 5 },
    operationIdempotencyKey: 'op-1',
    detectedAt: '2026-01-02T03:04:05.000Z',
    localPayload: { content: 'Mine' },
    localBaseVersion: 4,
  };
  await setEntityConflict(adapter, conflict);
  await setEntityConflict(adapter, {
    ...conflict,
    entityType: 'noteFolder',
    entityId: 'folder-1',
    serverCopy: { id: 'folder-1', name: 'Server folder', version: 2 },
  });

  assert.deepEqual(await getEntityConflict(adapter, 'note', 'note-1'), conflict);
  assert.equal(await getEntityConflict(adapter, 'note', 'missing'), null);
  assert.deepEqual(
    (await readEntityConflicts(adapter)).map((c) => `${c.entityType}:${c.entityId}`),
    ['note:note-1', 'noteFolder:folder-1'],
  );

  await clearEntityConflict(adapter, 'note', 'note-1');
  assert.equal(await getEntityConflict(adapter, 'note', 'note-1'), null);
  assert.deepEqual(
    (await readEntityConflicts(adapter)).map((c) => `${c.entityType}:${c.entityId}`),
    ['noteFolder:folder-1'],
  );
});

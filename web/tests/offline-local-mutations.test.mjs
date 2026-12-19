import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryStorageFactory } from '../src/features/offline/storage.ts';
import { createOfflineRepository } from '../src/features/offline/repository.ts';
import { readOutboxOperations } from '../src/features/offline/outbox.ts';
import {
  createFolderLocally,
  createNoteLocally,
  deleteFolderLocally,
  deleteNoteLocally,
  updateFolderLocally,
  updateNoteLocally,
} from '../src/features/offline/optimisticMutations.ts';

const NOW = '2026-02-03T04:05:06.000Z';
const options = { now: () => NOW };

const folder = (overrides = {}) => ({
  id: 'folder-1',
  parentFolderId: null,
  name: 'Work',
  allowAgentRead: true,
  effectiveAllowAgentRead: true,
  sortOrder: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  syncToKnowledgeGraph: null,
  effectiveSyncToKnowledgeGraph: false,
  version: 2,
  ...overrides,
});

const noteDetail = (overrides = {}) => ({
  id: 'note-1',
  folderId: 'folder-1',
  title: 'Existing',
  content: 'Existing content',
  tags: [],
  contentHash: 'hash-1',
  version: 3,
  allowAgentRead: true,
  effectiveAllowAgentRead: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
  linkKind: 'general',
  noteKind: 'markdown',
  ...overrides,
});

async function seedNote(adapter, detail) {
  await createOfflineRepository(adapter).saveNote(detail);
}

async function seedFolder(adapter, f) {
  await adapter.put('noteFolders', f.id, f);
}

test('offline note create writes an optimistic mirror note with the same client GUID as the outbox op', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  const created = await createNoteLocally(
    adapter,
    {
      title: 'Offline thought',
      content: '---\ntags:\n  - offline\n---\nCapture this on a plane',
      folderId: 'folder-1',
    },
    options,
  );

  assert.match(
    created.id,
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  );
  assert.equal(created.title, 'Offline thought');
  assert.deepEqual(created.tags, ['offline']);
  assert.equal(created.folderId, 'folder-1');
  assert.equal(created.version, 1);
  assert.equal(created.createdAt, NOW);
  assert.equal(created.updatedAt, NOW);

  const repository = createOfflineRepository(adapter);
  const tree = await repository.getNotesTree();
  assert.equal(tree.notes.length, 1);
  assert.equal(tree.notes[0].id, created.id);
  assert.equal(tree.notes[0].title, 'Offline thought');
  assert.deepEqual(await repository.getNote(created.id), created);

  const ops = await readOutboxOperations(adapter);
  assert.equal(ops.length, 1);
  assert.equal(ops[0].entityType, 'note');
  assert.equal(ops[0].entityId, created.id);
  assert.equal(ops[0].kind, 'create');
  assert.equal(ops[0].baseVersion, null);
  assert.equal(ops[0].payload.id, created.id);
  assert.equal(ops[0].payload.title, 'Offline thought');
});

test('offline note update and delete optimistically mutate the mirror and queue base versions', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  await seedNote(adapter, noteDetail());
  const repository = createOfflineRepository(adapter);

  const updated = await updateNoteLocally(
    adapter,
    'note-1',
    {
      title: 'Renamed offline',
      tags: ['alpha', 'beta'],
      moveToRoot: true,
    },
    options,
  );

  assert.equal(updated.title, 'Renamed offline');
  assert.equal(updated.folderId, null);
  assert.deepEqual(updated.tags, ['alpha', 'beta']);
  assert.match(updated.content, /tags:/);
  // The optimistic mirror keeps the last known server version as the base.
  assert.equal(updated.version, 3);
  assert.equal(updated.updatedAt, NOW);

  const mirrored = await repository.getNote('note-1');
  assert.deepEqual(mirrored, updated);
  const tree = await repository.getNotesTree();
  assert.equal(tree.notes[0].title, 'Renamed offline');
  assert.deepEqual(tree.notes[0].tags, ['alpha', 'beta']);

  await deleteNoteLocally(adapter, 'note-1', options);
  assert.equal(await repository.getNote('note-1'), null);
  assert.equal((await repository.getNotesTree()).notes.length, 0);

  const ops = await readOutboxOperations(adapter);
  assert.deepEqual(
    ops.map((op) => [op.entityType, op.entityId, op.kind, op.baseVersion]),
    [
      ['note', 'note-1', 'update', 3],
      ['note', 'note-1', 'delete', 3],
    ],
  );
  assert.equal(ops[0].payload.title, 'Renamed offline');
  assert.equal(ops[0].payload.moveToRoot, true);
  assert.equal(typeof ops[0].payload.content, 'string');
});

test('offline folder create, rename, move, and delete update the mirror and outbox in order', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  await seedFolder(adapter, folder({ id: 'folder-root', name: 'Root', version: 4 }));
  const repository = createOfflineRepository(adapter);

  const renamedRoot = await updateFolderLocally(
    adapter,
    'folder-root',
    { name: 'Renamed root' },
    options,
  );
  assert.equal(renamedRoot.name, 'Renamed root');
  assert.equal(renamedRoot.version, 4);

  const created = await createFolderLocally(
    adapter,
    { name: 'Offline subfolder', parentFolderId: 'folder-root' },
    options,
  );
  assert.equal(created.name, 'Offline subfolder');
  assert.equal(created.parentFolderId, 'folder-root');
  assert.equal(created.version, 1);

  const moved = await updateFolderLocally(
    adapter,
    created.id,
    { parentFolderId: null, moveToRoot: true },
    options,
  );
  assert.equal(moved.parentFolderId, null);

  let tree = await repository.getNotesTree();
  assert.deepEqual(
    tree.folders.map((f) => [f.id, f.name, f.parentFolderId]).sort(),
    [
      [created.id, 'Offline subfolder', null],
      ['folder-root', 'Renamed root', null],
    ].sort(),
  );

  await deleteFolderLocally(adapter, 'folder-root', options);
  tree = await repository.getNotesTree();
  assert.deepEqual(
    tree.folders.map((f) => f.id),
    [created.id],
  );

  const ops = await readOutboxOperations(adapter);
  assert.deepEqual(
    ops.map((op) => [op.entityType, op.entityId, op.kind, op.baseVersion]),
    [
      ['noteFolder', 'folder-root', 'update', 4],
      ['noteFolder', created.id, 'create', null],
      ['noteFolder', created.id, 'update', 1],
      ['noteFolder', 'folder-root', 'delete', 4],
    ],
  );
  assert.equal(ops[1].payload.id, created.id);
  assert.equal(ops[1].payload.name, 'Offline subfolder');
});

test('deleting a folder optimistically removes its subtree folders and notes', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  await seedFolder(adapter, folder({ id: 'folder-root', version: 5 }));
  await seedFolder(
    adapter,
    folder({ id: 'folder-child', parentFolderId: 'folder-root', name: 'Child' }),
  );
  await seedNote(adapter, noteDetail({ id: 'note-in-child', folderId: 'folder-child' }));
  await seedNote(adapter, noteDetail({ id: 'note-elsewhere', folderId: null }));

  await deleteFolderLocally(adapter, 'folder-root', options);

  const repository = createOfflineRepository(adapter);
  const tree = await repository.getNotesTree();
  assert.equal(tree.folders.length, 0);
  assert.deepEqual(
    tree.notes.map((n) => n.id),
    ['note-elsewhere'],
  );
  const ops = await readOutboxOperations(adapter);
  assert.equal(ops.length, 1);
  assert.equal(ops[0].entityType, 'noteFolder');
  assert.equal(ops[0].entityId, 'folder-root');
  assert.equal(ops[0].kind, 'delete');
  assert.equal(ops[0].baseVersion, 5);
});

test('deleting a folder created offline cancels its queued create instead of sending a delete', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  const created = await createFolderLocally(adapter, { name: 'Temp' }, options);
  await createNoteLocally(
    adapter,
    { title: 'Temp note', folderId: created.id },
    options,
  );
  assert.equal((await readOutboxOperations(adapter)).length, 2);

  await deleteFolderLocally(adapter, created.id, options);
  assert.deepEqual(await readOutboxOperations(adapter), []);
  const repository = createOfflineRepository(adapter);
  const tree = await repository.getNotesTree();
  assert.equal(tree.folders.length, 0);
  assert.equal(tree.notes.length, 0);
});

test('optimistic mutations and queued ops survive reopening the user partition', async () => {
  const factory = createInMemoryStorageFactory();
  const writer = factory.open('user-1');
  const created = await createNoteLocally(
    writer,
    { title: 'Survives restart', content: 'body' },
    options,
  );

  const reader = factory.open('user-1');
  const repository = createOfflineRepository(reader);
  const tree = await repository.getNotesTree();
  assert.equal(tree.notes.length, 1);
  assert.equal(tree.notes[0].id, created.id);
  assert.equal(tree.notes[0].title, 'Survives restart');
  const note = await repository.getNote(created.id);
  assert.equal(note.content, 'body');
  const ops = await readOutboxOperations(reader);
  assert.equal(ops.length, 1);
  assert.equal(ops[0].entityId, created.id);
});

test('deleting a pending-create folder keeps pre-existing moved notes and cancels local children', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  await seedNote(
    adapter,
    noteDetail({ id: 'server-note', folderId: null, title: 'Server note', content: 'Kept body', version: 2 }),
  );

  const pendingFolder = await createFolderLocally(adapter, { name: 'Temp bucket' }, options);
  await updateNoteLocally(
    adapter,
    'server-note',
    { folderId: pendingFolder.id },
    options,
  );
  const localChild = await createNoteLocally(
    adapter,
    { title: 'Local child', content: 'Offline only', folderId: pendingFolder.id },
    options,
  );

  const beforeOps = await readOutboxOperations(adapter);
  assert.deepEqual(
    beforeOps.map((op) => [op.entityType, op.entityId, op.kind]),
    [
      ['noteFolder', pendingFolder.id, 'create'],
      ['note', 'server-note', 'update'],
      ['note', localChild.id, 'create'],
    ],
  );

  await deleteFolderLocally(adapter, pendingFolder.id, options);

  const repository = createOfflineRepository(adapter);
  const tree = await repository.getNotesTree();
  assert.deepEqual(tree.folders, []);
  assert.deepEqual(tree.notes.map((note) => note.id), ['server-note']);
  const preserved = await repository.getNote('server-note');
  assert.equal(preserved.folderId, null);
  assert.equal(preserved.content, 'Kept body');
  assert.equal(await repository.getNote(localChild.id), null);

  const ops = await readOutboxOperations(adapter);
  assert.equal(ops.length, 1);
  assert.equal(ops[0].entityType, 'note');
  assert.equal(ops[0].entityId, 'server-note');
  assert.equal(ops[0].kind, 'update');
  assert.equal(ops[0].baseVersion, 2);
  assert.equal(ops[0].payload.moveToRoot, true);
  assert.equal(ops[0].payload.folderId, undefined);
});

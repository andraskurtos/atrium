import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryStorageFactory } from '../src/features/offline/storage.ts';
import {
  OFFLINE_SESSION_STORAGE_KEY,
  clearSessionMarker,
  createSessionMarker,
  decideOfflineBoot,
  offlineProfileFromMarker,
  readSessionMarker,
  writeSessionMarker,
} from '../src/features/offline/sessionMarker.ts';
import {
  clearOfflineUserData,
  configureOfflineRuntime,
  getOfflineRepository,
  readStoredSessionMarker,
  rememberOfflineSession,
  setActiveOfflineUser,
  getActiveOfflineRepository,
} from '../src/features/offline/runtime.ts';

const marker = { userId: 'user-1', email: 'ada@example.com', displayName: 'Ada' };

function createMemoryKeyValueStore() {
  const values = new Map();
  return {
    values,
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
    removeItem(key) {
      values.delete(key);
    },
  };
}

const treeFor = (noteId) => ({
  folders: [],
  notes: [
    {
      id: noteId,
      folderId: null,
      title: `Note ${noteId}`,
      tags: [],
      excerpt: '',
      allowAgentRead: true,
      effectiveAllowAgentRead: true,
      version: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ],
  tags: [],
  university: [],
  events: [],
  daily: [],
});

beforeEach(() => {
  configureOfflineRuntime({
    storageFactory: createInMemoryStorageFactory(),
    sessionStore: createMemoryKeyValueStore(),
  });
});

test('session marker writes, parses, ignores corrupt payloads, and clears', () => {
  const store = createMemoryKeyValueStore();
  assert.equal(readSessionMarker(store), null);
  assert.deepEqual(createSessionMarker({ id: 'user-1', email: 'ada@example.com', displayName: 'Ada' }), marker);

  writeSessionMarker(store, marker);
  assert.equal(store.values.has(OFFLINE_SESSION_STORAGE_KEY), true);
  assert.deepEqual(readSessionMarker(store), marker);

  store.setItem(OFFLINE_SESSION_STORAGE_KEY, '{not json');
  assert.equal(readSessionMarker(store), null);
  store.setItem(OFFLINE_SESSION_STORAGE_KEY, JSON.stringify({ userId: '', email: 'x' }));
  assert.equal(readSessionMarker(store), null);

  writeSessionMarker(store, marker);
  clearSessionMarker(store);
  assert.equal(readSessionMarker(store), null);
});

test('offline profile is built from the session marker', () => {
  const profile = offlineProfileFromMarker(marker);
  assert.equal(profile.id, 'user-1');
  assert.equal(profile.email, 'ada@example.com');
  assert.equal(profile.displayName, 'Ada');
  assert.equal(profile.username, 'ada');
  assert.equal(profile.role, 'Member');
});

test('boot decision chooses online, offline mirror, or signed-out', () => {
  assert.equal(
    decideOfflineBoot({ sessionValid: true, serverReachable: true, marker, mirrorHasData: true }),
    'online',
  );
  assert.equal(
    decideOfflineBoot({ sessionValid: true, serverReachable: false, marker: null, mirrorHasData: false }),
    'online',
  );
  assert.equal(
    decideOfflineBoot({ sessionValid: false, serverReachable: false, marker, mirrorHasData: true }),
    'offline-mirror',
  );
  assert.equal(
    decideOfflineBoot({ sessionValid: false, serverReachable: true, marker, mirrorHasData: true }),
    'signed-out',
  );
  assert.equal(
    decideOfflineBoot({ sessionValid: false, serverReachable: true, marker, mirrorHasData: false }),
    'signed-out',
  );
  assert.equal(
    decideOfflineBoot({ sessionValid: false, serverReachable: false, marker: null, mirrorHasData: true }),
    'signed-out',
  );
  assert.equal(
    decideOfflineBoot({ sessionValid: false, serverReachable: false, marker, mirrorHasData: false }),
    'signed-out',
  );
});

test('users have isolated partitions and only see their own mirror data', async () => {
  const repoA = getOfflineRepository('user-a');
  const repoB = getOfflineRepository('user-b');
  await repoA.saveNotesTree(treeFor('note-a'));
  await repoA.updateMetadata({ syncCursor: 'cursor-a', lastSyncedAt: '2026-01-01T00:00:00.000Z' });

  assert.deepEqual((await repoB.getNotesTree()).notes, []);
  assert.equal((await repoB.getMetadata()).syncCursor, null);
  assert.equal(await repoB.hasMirrorData(), false);

  await repoB.saveNotesTree(treeFor('note-b'));
  assert.deepEqual(
    (await repoA.getNotesTree()).notes.map((note) => note.id),
    ['note-a'],
  );
  assert.deepEqual(
    (await repoB.getNotesTree()).notes.map((note) => note.id),
    ['note-b'],
  );
});

test('remembering a session stores marker globally and in the user partition', async () => {
  await rememberOfflineSession({ id: 'user-1', email: 'ada@example.com', displayName: 'Ada' });
  assert.deepEqual(readStoredSessionMarker(), marker);
  const repo = getOfflineRepository('user-1');
  assert.deepEqual((await repo.getMetadata()).sessionMarker, marker);
  assert.equal((await getOfflineRepository('user-2').getMetadata()).sessionMarker, null);
});

test('signing out clears that user partition, metadata, and session marker only', async () => {
  const repoA = getOfflineRepository('user-a');
  const repoB = getOfflineRepository('user-b');
  await repoA.saveNotesTree(treeFor('note-a'));
  await repoA.saveNote({
    ...treeFor('note-a').notes[0],
    content: 'content a',
    tags: [],
    contentHash: 'h',
  });
  await repoA.saveCalendars([
    {
      id: 'cal-a',
      name: 'A',
      description: '',
      color: '#000',
      timezone: 'UTC',
      isDefault: true,
      isVisible: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ]);
  await repoA.updateMetadata({ syncCursor: 'cursor-a', lastSyncedAt: '2026-01-01T00:00:00.000Z' });
  await repoB.saveNotesTree(treeFor('note-b'));
  await repoB.updateMetadata({ syncCursor: 'cursor-b', lastSyncedAt: '2026-01-02T00:00:00.000Z' });

  await rememberOfflineSession({ id: 'user-a', email: 'a@example.com', displayName: 'A' });
  setActiveOfflineUser('user-a');
  await clearOfflineUserData('user-a');

  assert.equal(await repoA.hasMirrorData(), false);
  assert.equal((await repoA.getMetadata()).sessionMarker, null);
  assert.equal((await repoA.getMetadata()).syncCursor, null);
  assert.equal(readStoredSessionMarker(), null);
  assert.equal(getActiveOfflineRepository(), null);

  assert.equal(await repoB.hasMirrorData(), true);
  assert.deepEqual(
    (await repoB.getNotesTree()).notes.map((note) => note.id),
    ['note-b'],
  );
  assert.equal((await repoB.getMetadata()).syncCursor, 'cursor-b');

  await rememberOfflineSession({ id: 'user-b', email: 'b@example.com', displayName: 'B' });
  await clearOfflineUserData('user-a');
  assert.equal(readStoredSessionMarker()?.userId, 'user-b');
  assert.equal(await repoB.hasMirrorData(), true);
});

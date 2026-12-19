import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryStorageFactory } from '../src/features/offline/storage.ts';
import { createOfflineRepository } from '../src/features/offline/repository.ts';
import {
  appendOutboxOperation,
  readOutboxOperations,
} from '../src/features/offline/outbox.ts';
import {
  clearOfflineUserData,
  completeOfflineSignIn,
  configureOfflineRuntime,
  getActiveOfflineRepository,
  handleOfflineSessionExpiry,
  isOfflineAuthExpired,
  loadOfflineMirrorSession,
  readStoredSessionMarker,
  rememberOfflineSession,
  setActiveOfflineUser,
} from '../src/features/offline/runtime.ts';
import {
  decideAccountTransition,
  decideRefreshFailureRecovery,
  sessionRecoveryNotice,
} from '../src/features/offline/sessionRecovery.ts';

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

function noteDetail(overrides = {}) {
  return {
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
  };
}

async function seedPendingNoteUpdate(adapter, noteId, { baseVersion = 1 } = {}) {
  return appendOutboxOperation(adapter, {
    entityType: 'note',
    entityId: noteId,
    kind: 'update',
    payload: {
      title: 'Edited offline',
      content: 'Edited offline body',
    },
    baseVersion,
  });
}

function createFakeTransport() {
  const pushed = [];
  const pulled = [];
  const state = { failPush: false };
  return {
    pushed,
    pulled,
    state,
    async push(operation, expectedVersion) {
      pushed.push({ operation, expectedVersion });
      if (state.failPush) throw new Error('network down');
      return {
        status: 'ok',
        version: expectedVersion === null ? 1 : expectedVersion + 1,
      };
    },
    async pull(cursor) {
      pulled.push(cursor);
      return { cursor: 'cursor-synced', hasMore: false, changes: [] };
    },
  };
}

function setupRuntime({ transport = createFakeTransport() } = {}) {
  const storageFactory = createInMemoryStorageFactory();
  const sessionStore = createMemoryKeyValueStore();
  configureOfflineRuntime({
    storageFactory,
    sessionStore,
    isOnline: () => true,
    transportFactory: () => transport,
  });
  return { storageFactory, sessionStore, transport };
}

test('recovery decision preserves local data and only prompts re-login when there is work to keep', () => {
  const marker = { userId: 'user-a', email: 'a@example.com', displayName: 'A' };
  const preservation = {
    preserveOutbox: true,
    preserveMirror: true,
    preserveMarker: true,
  };

  assert.deepEqual(
    decideRefreshFailureRecovery({
      outcome: 'rejected',
      marker,
      mirrorHasData: true,
      pendingOperationCount: 2,
    }),
    {
      action: 'prompt-relogin',
      authExpired: true,
      preservation,
      pendingOperationCount: 2,
    },
  );
  assert.equal(
    decideRefreshFailureRecovery({
      outcome: 'rejected',
      marker,
      mirrorHasData: false,
      pendingOperationCount: 1,
    }).action,
    'prompt-relogin',
  );
  assert.equal(
    decideRefreshFailureRecovery({
      outcome: 'rejected',
      marker: null,
      mirrorHasData: false,
      pendingOperationCount: 0,
    }).action,
    'signed-out',
  );
  const unreachable = decideRefreshFailureRecovery({
    outcome: 'unreachable',
    marker,
    mirrorHasData: true,
    pendingOperationCount: 1,
  });
  assert.equal(unreachable.action, 'stay-offline');
  assert.equal(unreachable.authExpired, false);
  assert.deepEqual(unreachable.preservation, preservation);
});

test('account transitions mark switches without planning any previous-user wipe', () => {
  assert.deepEqual(
    decideAccountTransition({
      previousUserId: 'user-a',
      nextUserId: 'user-b',
      nextUserPendingCount: 2,
    }),
    {
      sameUser: false,
      accountSwitched: true,
      activateUserId: 'user-b',
      previousUserPartitionUntouched: true,
      replayPending: true,
      pendingOperationCount: 2,
    },
  );
  const same = decideAccountTransition({
    previousUserId: 'user-a',
    nextUserId: 'user-a',
    nextUserPendingCount: 0,
  });
  assert.equal(same.sameUser, true);
  assert.equal(same.accountSwitched, false);
  assert.equal(same.replayPending, false);
});

test('a rejected refresh with pending work preserves mirror, outbox, cursor, and session marker', async () => {
  const { storageFactory, transport } = setupRuntime();
  const adapterA = storageFactory.open('user-a');
  const repoA = createOfflineRepository(adapterA);
  await repoA.saveNote(noteDetail({ id: 'note-a' }));
  await repoA.updateMetadata({
    syncCursor: 'cursor-a',
    lastSyncedAt: '2026-01-01T00:00:00.000Z',
  });
  await seedPendingNoteUpdate(adapterA, 'note-a');
  await rememberOfflineSession({
    id: 'user-a',
    email: 'ada@example.com',
    displayName: 'Ada',
  });
  setActiveOfflineUser('user-a');

  const decision = await handleOfflineSessionExpiry('rejected');

  assert.equal(decision.action, 'prompt-relogin');
  assert.equal(decision.authExpired, true);
  assert.equal(decision.pendingOperationCount, 1);
  assert.deepEqual(decision.preservation, {
    preserveOutbox: true,
    preserveMirror: true,
    preserveMarker: true,
  });
  assert.equal(isOfflineAuthExpired(), true);
  assert.deepEqual(readStoredSessionMarker(), {
    userId: 'user-a',
    email: 'ada@example.com',
    displayName: 'Ada',
  });
  assert.equal((await readOutboxOperations(adapterA)).length, 1);
  assert.equal((await repoA.getNote('note-a'))?.content, 'Body');
  assert.equal((await repoA.getMetadata()).syncCursor, 'cursor-a');
  assert.match(sessionRecoveryNotice(decision), /1 unsaved change/);
  assert.equal(transport.pushed.length, 0);
});

test('an unreachable server keeps the offline mirror session without marking the session expired', async () => {
  const { storageFactory } = setupRuntime();
  const adapterA = storageFactory.open('user-a');
  const repoA = createOfflineRepository(adapterA);
  await repoA.saveNote(noteDetail({ id: 'note-a' }));
  await seedPendingNoteUpdate(adapterA, 'note-a');
  await rememberOfflineSession({
    id: 'user-a',
    email: 'ada@example.com',
    displayName: 'Ada',
  });
  setActiveOfflineUser('user-a');

  const decision = await handleOfflineSessionExpiry('unreachable');

  assert.equal(decision.action, 'stay-offline');
  assert.equal(decision.authExpired, false);
  assert.equal(isOfflineAuthExpired(), false);
  assert.equal((await readOutboxOperations(adapterA)).length, 1);
  assert.equal((await repoA.getNote('note-a'))?.content, 'Body');
  assert.equal(readStoredSessionMarker()?.userId, 'user-a');
});

test('offline mirror boot preserves a partition with pending outbox work even without mirrored rows', async () => {
  const { storageFactory } = setupRuntime();
  const adapterA = storageFactory.open('user-a');
  await seedPendingNoteUpdate(adapterA, 'note-a');
  await rememberOfflineSession({
    id: 'user-a',
    email: 'ada@example.com',
    displayName: 'Ada',
  });

  const session = await loadOfflineMirrorSession();

  assert.equal(session?.marker.userId, 'user-a');
  assert.equal((await readOutboxOperations(adapterA)).length, 1);
  const active = getActiveOfflineRepository();
  assert.ok(active);
  assert.equal((await active.getMetadata()).sessionMarker?.userId, 'user-a');
});

test('re-login as the same user replays pending outbox operations once without loss or duplication', async () => {
  const transport = createFakeTransport();
  const { storageFactory } = setupRuntime({ transport });
  const adapterA = storageFactory.open('user-a');
  const repoA = createOfflineRepository(adapterA);
  await repoA.saveNote(noteDetail({ id: 'note-a', version: 1 }));
  await seedPendingNoteUpdate(adapterA, 'note-a', { baseVersion: 1 });
  await rememberOfflineSession({
    id: 'user-a',
    email: 'ada@example.com',
    displayName: 'Ada',
  });
  setActiveOfflineUser('user-a');

  await handleOfflineSessionExpiry('rejected');
  setActiveOfflineUser(null);

  const first = await completeOfflineSignIn({
    id: 'user-a',
    email: 'ada@example.com',
    displayName: 'Ada',
  });

  assert.equal(first.sameUser, true);
  assert.equal(first.accountSwitched, false);
  assert.equal(first.pendingOperationCount, 1);
  assert.equal(first.replayed, true);
  assert.equal(first.syncStatus, 'synced');
  assert.equal(isOfflineAuthExpired(), false);
  assert.equal(transport.pushed.length, 1);
  assert.equal(transport.pushed[0].operation.entityId, 'note-a');
  assert.equal(transport.pushed[0].expectedVersion, 1);
  assert.equal((await readOutboxOperations(adapterA)).length, 0);
  assert.ok(await repoA.getNote('note-a'));
  assert.equal(readStoredSessionMarker()?.userId, 'user-a');

  const second = await completeOfflineSignIn({
    id: 'user-a',
    email: 'ada@example.com',
    displayName: 'Ada',
  });
  assert.equal(second.pendingOperationCount, 0);
  assert.equal(second.replayed, false);
  assert.equal(transport.pushed.length, 1);
});

test('a failed replay during re-login keeps pending operations for a later sync', async () => {
  const transport = createFakeTransport();
  transport.state.failPush = true;
  const { storageFactory } = setupRuntime({ transport });
  const adapterA = storageFactory.open('user-a');
  const repoA = createOfflineRepository(adapterA);
  await repoA.saveNote(noteDetail({ id: 'note-a' }));
  await seedPendingNoteUpdate(adapterA, 'note-a');
  await rememberOfflineSession({
    id: 'user-a',
    email: 'ada@example.com',
    displayName: 'Ada',
  });
  setActiveOfflineUser('user-a');

  const result = await completeOfflineSignIn({
    id: 'user-a',
    email: 'ada@example.com',
    displayName: 'Ada',
  });

  assert.equal(result.replayed, false);
  assert.equal(result.syncStatus, 'retry');
  assert.equal((await readOutboxOperations(adapterA)).length, 1);
  assert.equal((await repoA.getNote('note-a'))?.content, 'Body');
});

test("a different user signing in leaves the first user's pending work isolated and resumes it only on return", async () => {
  const transport = createFakeTransport();
  const { storageFactory } = setupRuntime({ transport });
  const adapterA = storageFactory.open('user-a');
  const repoA = createOfflineRepository(adapterA);
  await repoA.saveNote(noteDetail({ id: 'note-a', content: 'A body' }));
  await seedPendingNoteUpdate(adapterA, 'note-a');
  await rememberOfflineSession({
    id: 'user-a',
    email: 'ada@example.com',
    displayName: 'Ada',
  });
  setActiveOfflineUser('user-a');

  const adapterB = storageFactory.open('user-b');
  const repoB = createOfflineRepository(adapterB);
  await repoB.saveNote(noteDetail({ id: 'note-b', content: 'B body' }));
  await seedPendingNoteUpdate(adapterB, 'note-b');

  const signInB = await completeOfflineSignIn({
    id: 'user-b',
    email: 'bob@example.com',
    displayName: 'Bob',
  });

  assert.equal(signInB.sameUser, false);
  assert.equal(signInB.accountSwitched, true);
  assert.equal(signInB.pendingOperationCount, 1);
  assert.equal(signInB.replayed, true);
  assert.equal(transport.pushed.length, 1);
  assert.equal(transport.pushed[0].operation.entityId, 'note-b');
  assert.equal((await readOutboxOperations(adapterB)).length, 0);
  assert.equal((await readOutboxOperations(adapterA)).length, 1);
  assert.equal((await repoA.getNote('note-a'))?.content, 'A body');
  assert.equal(await repoB.getNote('note-a'), null);
  const activeB = getActiveOfflineRepository();
  assert.ok(activeB);
  assert.equal(await activeB.getNote('note-a'), null);
  assert.equal((await activeB.getNote('note-b'))?.content, 'B body');
  assert.equal(readStoredSessionMarker()?.userId, 'user-b');
  assert.equal((await repoA.getMetadata()).sessionMarker?.userId, 'user-a');

  const signInA = await completeOfflineSignIn({
    id: 'user-a',
    email: 'ada@example.com',
    displayName: 'Ada',
  });

  assert.equal(signInA.sameUser, false);
  assert.equal(signInA.accountSwitched, true);
  assert.equal(signInA.pendingOperationCount, 1);
  assert.equal(signInA.replayed, true);
  assert.equal(transport.pushed.length, 2);
  assert.equal(transport.pushed[1].operation.entityId, 'note-a');
  assert.equal((await readOutboxOperations(adapterA)).length, 0);
  const activeA = getActiveOfflineRepository();
  assert.ok(activeA);
  assert.equal((await activeA.getNote('note-a'))?.content, 'A body');
  assert.equal(await activeA.getNote('note-b'), null);
  assert.equal(readStoredSessionMarker()?.userId, 'user-a');
});

test("sign-out wipes the signed-out user's mirror, outbox, cursor, and session marker only", async () => {
  const { storageFactory } = setupRuntime();
  const adapterA = storageFactory.open('user-a');
  const repoA = createOfflineRepository(adapterA);
  await repoA.saveNote(noteDetail({ id: 'note-a' }));
  await seedPendingNoteUpdate(adapterA, 'note-a');
  await repoA.updateMetadata({
    syncCursor: 'cursor-a',
    lastSyncedAt: '2026-01-01T00:00:00.000Z',
  });
  await rememberOfflineSession({
    id: 'user-a',
    email: 'ada@example.com',
    displayName: 'Ada',
  });
  setActiveOfflineUser('user-a');

  const adapterB = storageFactory.open('user-b');
  const repoB = createOfflineRepository(adapterB);
  await repoB.saveNote(noteDetail({ id: 'note-b' }));
  await seedPendingNoteUpdate(adapterB, 'note-b');
  await repoB.updateMetadata({ syncCursor: 'cursor-b' });
  await repoB.setSessionMarker({
    userId: 'user-b',
    email: 'bob@example.com',
    displayName: 'Bob',
  });

  await handleOfflineSessionExpiry('rejected');
  await clearOfflineUserData('user-a');

  assert.equal(await repoA.hasMirrorData(), false);
  assert.equal((await readOutboxOperations(adapterA)).length, 0);
  const metaA = await repoA.getMetadata();
  assert.equal(metaA.syncCursor, null);
  assert.equal(metaA.lastSyncedAt, null);
  assert.equal(metaA.sessionMarker, null);
  assert.equal(readStoredSessionMarker(), null);
  assert.equal(getActiveOfflineRepository(), null);
  assert.equal(isOfflineAuthExpired(), false);

  assert.equal(await repoB.hasMirrorData(), true);
  assert.equal((await readOutboxOperations(adapterB)).length, 1);
  assert.equal((await repoB.getMetadata()).syncCursor, 'cursor-b');
  assert.equal((await repoB.getMetadata()).sessionMarker?.userId, 'user-b');
});

test('exiting offline mirror mode clears the mirror read bias and replays pending work', async () => {
  const transport = createFakeTransport();
  const { storageFactory } = setupRuntime({ transport });
  const adapterA = storageFactory.open('user-a');
  const repoA = createOfflineRepository(adapterA);
  await repoA.saveNote(noteDetail({ id: 'note-a', version: 1 }));
  await seedPendingNoteUpdate(adapterA, 'note-a', { baseVersion: 1 });
  await rememberOfflineSession({
    id: 'user-a',
    email: 'ada@example.com',
    displayName: 'Ada',
  });

  const booted = await loadOfflineMirrorSession();
  assert.ok(booted);
  const runtime = await import('../src/features/offline/runtime.ts');
  assert.equal(runtime.isOfflineMirrorSession(), true);

  const exited = await runtime.exitOfflineMirrorSession();
  assert.equal(exited, true);
  assert.equal(runtime.isOfflineMirrorSession(), false);
  assert.equal(transport.pushed.length, 1);
  assert.equal(transport.pushed[0].operation.entityId, 'note-a');
  assert.equal((await readOutboxOperations(adapterA)).length, 0);

  assert.equal(await runtime.exitOfflineMirrorSession(), false);
});

test('app boot and reconnect wiring use the shared boot/exit transition rules', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const appSource = fs.readFileSync(
    path.resolve(import.meta.dirname, '..', 'src', 'App.tsx'),
    'utf8',
  );
  assert.match(appSource, /decideOfflineBoot\(/);
  assert.match(appSource, /inspectOfflineMirrorAvailability\(/);
  assert.match(appSource, /shouldExitOfflineMirror\(/);
  assert.match(appSource, /exitOfflineMirrorSession\(/);
  assert.match(appSource, /refreshAccessTokenWithOutcome\(\)/);
});

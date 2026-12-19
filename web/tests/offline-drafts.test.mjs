import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryStorageFactory } from '../src/features/offline/storage.ts';
import { createOfflineRepository } from '../src/features/offline/repository.ts';
import { readOutboxOperations } from '../src/features/offline/outbox.ts';
import { reconcileLegacyNotesDraft } from '../src/features/offline/draftReconciliation.ts';
import {
  DEFAULT_SAMPLE_NOTE,
  NOTES_DRAFT_STORAGE_KEY,
  getNotesDraftStorageKey,
  planLegacyDraftAdoption,
  saveNotesDraft,
} from '../src/features/notes/markdownUtils.ts';

test('planLegacyDraftAdoption ignores blank/sample drafts and already-mirrored content', () => {
  assert.equal(planLegacyDraftAdoption(null, []), null);
  assert.equal(planLegacyDraftAdoption('   ', []), null);
  assert.equal(planLegacyDraftAdoption(DEFAULT_SAMPLE_NOTE, []), null);
  assert.deepEqual(planLegacyDraftAdoption('Hello draft', []), {
    title: 'Imported Draft',
    content: 'Hello draft',
  });
  assert.equal(
    planLegacyDraftAdoption('Hello draft', ['Something else', 'Hello draft']),
    null,
  );
  assert.equal(
    planLegacyDraftAdoption('Hello draft\n', ['Hello draft']),
    null,
  );
});

test('reconcileLegacyNotesDraft adopts a legacy draft once into the mirror and clears localStorage', async () => {
  const store = new Map();
  const prevWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
  };

  try {
    const adapter = createInMemoryStorageFactory().open('user-1');
    const repository = createOfflineRepository(adapter);
    saveNotesDraft('Legacy draft content', 'user-1');

    const first = await reconcileLegacyNotesDraft(adapter, 'user-1', {
      now: () => '2026-02-02T00:00:00.000Z',
    });
    assert.equal(first.adopted, true);
    assert.equal(first.cleared, true);
    assert.equal(store.has(getNotesDraftStorageKey('user-1')), false);

    const tree = await repository.getNotesTree();
    assert.equal(tree.notes.length, 1);
    assert.equal(tree.notes[0].title, 'Imported Draft');
    assert.equal(tree.notes[0].id, first.noteId);
    const detail = await repository.getNote(first.noteId);
    assert.equal(detail.content, 'Legacy draft content');

    const ops = await readOutboxOperations(adapter);
    assert.equal(ops.length, 1);
    assert.equal(ops[0].kind, 'create');
    assert.equal(ops[0].entityId, first.noteId);

    // Second call does not create a duplicate (draft key already cleared).
    const second = await reconcileLegacyNotesDraft(adapter, 'user-1');
    assert.equal(second.adopted, false);
    assert.equal((await repository.getNotesTree()).notes.length, 1);
    assert.equal((await readOutboxOperations(adapter)).length, 1);
  } finally {
    globalThis.window = prevWindow;
  }
});

test('reconcileLegacyNotesDraft does not duplicate content already present in the mirror and clears the stale draft', async () => {
  const store = new Map();
  const prevWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
  };

  try {
    const adapter = createInMemoryStorageFactory().open('user-1');
    const repository = createOfflineRepository(adapter);
    store.set(NOTES_DRAFT_STORAGE_KEY, 'Already mirrored draft');
    store.set(getNotesDraftStorageKey('user-2'), 'Other user draft');

    await createDraftNote(repository, 'Already mirrored draft');

    const result = await reconcileLegacyNotesDraft(adapter, 'user-1');
    assert.equal(result.adopted, false);
    assert.equal(result.cleared, true);
    assert.equal(store.has(NOTES_DRAFT_STORAGE_KEY), false);
    // Other user's scoped draft is untouched.
    assert.equal(store.has(getNotesDraftStorageKey('user-2')), true);
    assert.equal((await repository.getNotesTree()).notes.length, 1);
    assert.equal((await readOutboxOperations(adapter)).length, 0);
  } finally {
    globalThis.window = prevWindow;
  }
});

async function createDraftNote(repository, content) {
  await repository.saveNote({
    id: 'existing-note',
    folderId: null,
    title: 'Existing',
    content,
    tags: [],
    contentHash: 'hash',
    version: 1,
    allowAgentRead: true,
    effectiveAllowAgentRead: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    linkKind: 'general',
    noteKind: 'markdown',
  });
}

test('pending draft restore is mirror-aware and disappears after reconciliation', async () => {
  const { getPendingLegacyNotesDraft } = await import(
    '../src/features/offline/draftReconciliation.ts'
  );
  const { configureOfflineRuntime, getPendingRestorableNotesDraft } = await import(
    '../src/features/offline/runtime.ts'
  );
  const store = new Map();
  const prevWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
  };

  try {
    const storageFactory = createInMemoryStorageFactory();
    configureOfflineRuntime({ storageFactory, sessionStore: null });
    const adapter = storageFactory.open('user-1');
    const repository = createOfflineRepository(adapter);
    saveNotesDraft('Unsynced thoughts', 'user-1');

    assert.equal(
      await getPendingLegacyNotesDraft(adapter, 'user-1'),
      'Unsynced thoughts',
    );
    assert.equal(await getPendingRestorableNotesDraft('user-1'), 'Unsynced thoughts');

    await createDraftNote(repository, 'Unsynced thoughts');
    assert.equal(
      await getPendingLegacyNotesDraft(adapter, 'user-1'),
      null,
      'draft already present in the mirror must not offer a competing restore',
    );

    // Fresh draft is adopted by reconciliation and the restore banner clears.
    saveNotesDraft('Brand new draft', 'user-1');
    const adopted = await reconcileLegacyNotesDraft(adapter, 'user-1');
    assert.equal(adopted.adopted, true);
    assert.equal(await getPendingLegacyNotesDraft(adapter, 'user-1'), null);
  } finally {
    globalThis.window = prevWindow;
  }
});

test('boot awaits draft reconciliation before mounting notes and notes page uses mirror-aware restore', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const webRoot = path.resolve(import.meta.dirname, '..');
  const appSource = fs.readFileSync(path.join(webRoot, 'src', 'App.tsx'), 'utf8');
  const notesPageSource = fs.readFileSync(
    path.join(webRoot, 'src', 'features', 'notes', 'NotesPage.tsx'),
    'utf8',
  );

  assert.doesNotMatch(appSource, /void reconcileLegacyNotesDraftForActiveUser/);
  assert.match(
    appSource,
    /await reconcileLegacyNotesDraftForActiveUser\(me\.user\.id\);\s*\n\s*if \(!active\) return;\s*\n\s*setProfile\(me\.user\)/,
  );
  assert.match(
    appSource,
    /await reconcileLegacyNotesDraftForActiveUser\(session\.user\.id\)[\s\S]{0,160}setProfile\(session\.user\)/,
  );
  assert.doesNotMatch(notesPageSource, /\bloadNotesDraft\(/);
  assert.match(notesPageSource, /getPendingRestorableNotesDraft\(userId\)/);
  assert.match(
    notesPageSource,
    /import[\s\S]*getPendingRestorableNotesDraft[\s\S]*from '\.\.\/offline\/runtime'/,
  );
});

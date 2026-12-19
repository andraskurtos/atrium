import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isOfflineFallbackError,
  populateNoteDetails,
  readThroughMirror,
} from '../src/features/offline/mirrorSync.ts';

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('readThroughMirror returns fresh online data and saves it to the mirror', async () => {
  const saved = [];
  const result = await readThroughMirror({
    fetchOnline: async () => ({ items: ['fresh'] }),
    saveMirror: async (value) => {
      saved.push(value);
    },
    readMirror: async () => ({ items: ['stale'] }),
  });
  assert.deepEqual(result, { items: ['fresh'] });
  assert.deepEqual(saved, [{ items: ['fresh'] }]);
});

test('readThroughMirror still returns fresh data when mirror persistence fails', async () => {
  const result = await readThroughMirror({
    fetchOnline: async () => ['fresh'],
    saveMirror: async () => {
      throw new Error('quota exceeded');
    },
    readMirror: async () => ['stale'],
  });
  assert.deepEqual(result, ['fresh']);
});

test('readThroughMirror falls back to the mirror on network and auth failures', async () => {
  for (const failure of [new TypeError('Failed to fetch'), Object.assign(new Error('expired'), { status: 401 })]) {
    const result = await readThroughMirror({
      fetchOnline: async () => {
        throw failure;
      },
      saveMirror: async () => {},
      readMirror: async () => ['mirrored'],
    });
    assert.deepEqual(result, ['mirrored']);
  }
});

test('readThroughMirror rethrows online domain errors and honours preferMirror', async () => {
  await assert.rejects(
    () =>
      readThroughMirror({
        fetchOnline: async () => {
          throw Object.assign(new Error('not found'), { status: 404 });
        },
        saveMirror: async () => {},
        readMirror: async () => ['mirrored'],
      }),
    /not found/,
  );

  let fetched = 0;
  const result = await readThroughMirror({
    fetchOnline: async () => {
      fetched += 1;
      return ['fresh'];
    },
    saveMirror: async () => {},
    readMirror: async () => ['mirrored'],
    preferMirror: true,
  });
  assert.deepEqual(result, ['mirrored']);
  assert.equal(fetched, 0);
});

test('isOfflineFallbackError classifies connectivity and auth errors only', () => {
  assert.equal(isOfflineFallbackError(new TypeError('Failed to fetch')), true);
  assert.equal(isOfflineFallbackError(new Error('offline')), true);
  assert.equal(isOfflineFallbackError(Object.assign(new Error('expired'), { status: 401 })), true);
  assert.equal(isOfflineFallbackError(Object.assign(new Error('unavailable'), { status: 503 })), true);
  assert.equal(isOfflineFallbackError(Object.assign(new Error('bad request'), { status: 400 })), false);
  assert.equal(isOfflineFallbackError(Object.assign(new Error('conflict'), { status: 409 })), false);
  assert.equal(isOfflineFallbackError(Object.assign(new Error('server error'), { status: 500 })), false);
});

test('populateNoteDetails fetches with bounded concurrency and tolerates per-note failures', async () => {
  const summaries = [1, 2, 3, 4, 5].map((n) => ({ id: `note-${n}` }));
  const saved = [];
  let active = 0;
  let maxActive = 0;
  const result = await populateNoteDetails({
    summaries,
    concurrency: 2,
    fetchNote: async (id) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await flush();
      active -= 1;
      if (id === 'note-3') throw new Error('boom');
      return { id, content: `body ${id}` };
    },
    saveNote: async (detail) => {
      await flush();
      saved.push(detail);
    },
  });

  assert.equal(maxActive, 2);
  assert.deepEqual(
    saved.map((detail) => detail.id).sort(),
    ['note-1', 'note-2', 'note-4', 'note-5'],
  );
  assert.deepEqual(result, { saved: 4, failed: 1 });
});

test('populateNoteDetails ignores empty summary lists', async () => {
  let calls = 0;
  const result = await populateNoteDetails({
    summaries: [],
    fetchNote: async () => {
      calls += 1;
      return {};
    },
    saveNote: async () => {},
  });
  assert.equal(calls, 0);
  assert.deepEqual(result, { saved: 0, failed: 0 });
});

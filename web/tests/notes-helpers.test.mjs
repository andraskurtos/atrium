import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createKeyedTaskQueue } from '../src/features/notes/keyedTaskQueue.ts';
import { normalizeSketchPayload } from '../src/features/notes/sketchClient.ts';
import { resolveAttachmentOwnerForNote } from '../src/features/notes/attachmentsClient.ts';

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('createKeyedTaskQueue runs tasks for the same key in order', async () => {
  const queue = createKeyedTaskQueue();
  const events = [];
  let releaseFirst;
  const first = queue.enqueue('note-1', async () => {
    events.push('first-start');
    await new Promise((resolve) => {
      releaseFirst = resolve;
    });
    events.push('first-end');
  });
  const second = queue.enqueue('note-1', async () => {
    events.push('second');
  });

  await flush();
  assert.deepEqual(events, ['first-start']);
  assert.equal(queue.hasPending('note-1'), true);

  releaseFirst();
  await Promise.all([first, second]);
  assert.deepEqual(events, ['first-start', 'first-end', 'second']);
});

test('createKeyedTaskQueue isolates keys so different keys run independently', async () => {
  const queue = createKeyedTaskQueue();
  const events = [];
  let releaseKeyA;
  const keyA = queue.enqueue('a', async () => {
    events.push('a-start');
    await new Promise((resolve) => {
      releaseKeyA = resolve;
    });
    events.push('a-end');
  });
  const keyB = queue.enqueue('b', async () => {
    events.push('b');
  });

  await flush();
  await keyB;
  assert.deepEqual(events, ['a-start', 'b']);
  assert.equal(queue.hasPending('a'), true);
  assert.equal(queue.hasPending('b'), false);

  releaseKeyA();
  await keyA;
  assert.deepEqual(events, ['a-start', 'b', 'a-end']);
});

test('createKeyedTaskQueue isolates failures and continues queued tasks', async () => {
  const queue = createKeyedTaskQueue();
  const events = [];
  const failing = queue.enqueue('note-1', async () => {
    throw new Error('save failed');
  });
  const afterFailure = queue.enqueue('note-1', async () => {
    events.push('after-failure');
  });
  const otherKey = queue.enqueue('note-2', async () => {
    events.push('other-key');
  });

  await assert.rejects(failing, /save failed/);
  await Promise.all([afterFailure, otherKey]);
  assert.ok(events.includes('after-failure'));
  assert.ok(events.includes('other-key'));
  assert.equal(queue.hasPending('note-1'), false);
  assert.equal(queue.pendingCount(), 0);
});

test('createKeyedTaskQueue cleans up entries after settling and keeps newer tasks tracked', async () => {
  const queue = createKeyedTaskQueue();
  assert.equal(queue.hasPending('note-1'), false);
  await queue.waitFor('note-1');

  let releaseFirst;
  let releaseSecond;
  const first = queue.enqueue('note-1', () =>
    new Promise((resolve) => {
      releaseFirst = resolve;
    }),
  );
  const second = queue.enqueue('note-1', () =>
    new Promise((resolve) => {
      releaseSecond = resolve;
    }),
  );

  await flush();
  releaseFirst();
  await first;
  assert.equal(queue.hasPending('note-1'), true);
  assert.equal(queue.pendingCount(), 1);

  await flush();

  releaseSecond();
  await second;
  assert.equal(queue.hasPending('note-1'), false);
  assert.equal(queue.pendingCount(), 0);
});

test('createKeyedTaskQueue waitFor awaits the current task and swallows its failure', async () => {
  const queue = createKeyedTaskQueue();
  let rejectTask;
  const failing = queue.enqueue('note-1', () =>
    new Promise((_, reject) => {
      rejectTask = reject;
    }),
  );
  await flush();
  const waiter = queue.waitFor('note-1');
  rejectTask(new Error('boom'));

  await waiter;
  await assert.rejects(failing, /boom/);
  assert.equal(queue.hasPending('note-1'), false);
});

test('normalizeSketchPayload applies defaults shared by create, update and scratchpad saves', () => {
  assert.deepEqual(normalizeSketchPayload({ strokeJson: '{}' }), {
    title: null,
    strokeJson: '{}',
    previewPngBase64: null,
    pageCount: 1,
  });
});

test('normalizeSketchPayload preserves explicit values', () => {
  assert.deepEqual(
    normalizeSketchPayload({
      title: 'Draft sketch',
      strokeJson: '{"pages":[1]}',
      previewPngBase64: 'cG5n',
      pageCount: 3,
    }),
    {
      title: 'Draft sketch',
      strokeJson: '{"pages":[1]}',
      previewPngBase64: 'cG5n',
      pageCount: 3,
    },
  );
  assert.deepEqual(
    normalizeSketchPayload({
      title: '',
      strokeJson: '{}',
      previewPngBase64: '',
      pageCount: 0,
    }),
    {
      title: '',
      strokeJson: '{}',
      previewPngBase64: '',
      pageCount: 0,
    },
  );
});

test('resolveAttachmentOwnerForNote maps university activity notes to their item', () => {
  assert.deepEqual(
    resolveAttachmentOwnerForNote({
      id: 'note-1',
      universityActivityItemId: 'item-1',
      calendarEventId: 'event-1',
      calendarOccurrenceStartAt: '2026-01-02T09:00:00Z',
    }),
    {
      filter: { universityActivityItemId: 'item-1' },
      upload: { universityActivityItemId: 'item-1' },
    },
  );
});

test('resolveAttachmentOwnerForNote maps calendar event notes with occurrence start', () => {
  assert.deepEqual(
    resolveAttachmentOwnerForNote({
      id: 'note-1',
      calendarEventId: 'event-1',
      calendarOccurrenceStartAt: '2026-01-02T09:00:00Z',
    }),
    {
      filter: {
        calendarEventId: 'event-1',
        occurrenceStartAt: '2026-01-02T09:00:00Z',
      },
      upload: {
        calendarEventId: 'event-1',
        calendarOccurrenceStartAt: '2026-01-02T09:00:00Z',
      },
    },
  );
  assert.deepEqual(
    resolveAttachmentOwnerForNote({ id: 'note-1', calendarEventId: 'event-1' }),
    {
      filter: {
        calendarEventId: 'event-1',
        occurrenceStartAt: null,
      },
      upload: {
        calendarEventId: 'event-1',
        calendarOccurrenceStartAt: null,
      },
    },
  );
});

test('resolveAttachmentOwnerForNote falls back to the note itself', () => {
  assert.deepEqual(resolveAttachmentOwnerForNote({ id: 'note-9' }), {
    filter: { noteId: 'note-9' },
    upload: { noteId: 'note-9' },
  });
});

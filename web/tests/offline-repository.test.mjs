import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryStorageFactory } from '../src/features/offline/storage.ts';
import { createOfflineRepository } from '../src/features/offline/repository.ts';

const folder = (overrides = {}) => ({
  id: 'folder-1',
  parentFolderId: null,
  name: 'Work',
  allowAgentRead: true,
  effectiveAllowAgentRead: true,
  sortOrder: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const summary = (overrides = {}) => ({
  id: 'note-1',
  folderId: 'folder-1',
  title: 'First note',
  tags: ['alpha'],
  excerpt: 'Hello world',
  allowAgentRead: true,
  effectiveAllowAgentRead: true,
  version: 2,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
  ...overrides,
});

const detail = (overrides = {}) => ({
  id: 'note-1',
  folderId: 'folder-1',
  title: 'First note',
  content: 'Hello world from the body of the note.',
  tags: ['alpha', 'beta'],
  contentHash: 'hash-1',
  version: 3,
  allowAgentRead: true,
  effectiveAllowAgentRead: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-03T00:00:00.000Z',
  ...overrides,
});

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

const event = (overrides = {}) => ({
  id: 'event-1',
  calendarId: 'cal-1',
  calendarName: 'Personal',
  calendarColor: '#2d5a43',
  title: 'Standup',
  description: null,
  location: null,
  startAt: '2026-01-10T09:00:00.000Z',
  endAt: '2026-01-10T09:30:00.000Z',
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
  ...overrides,
});

function createRepository() {
  const factory = createInMemoryStorageFactory();
  return createOfflineRepository(factory.open('user-1'));
}

test('repository round-trips notes tree, folders, tags, extras, and metadata defaults', async () => {
  const repository = createRepository();
  assert.deepEqual(await repository.getMetadata(), {
    syncCursor: null,
    lastSyncedAt: null,
    sessionMarker: null,
  });
  assert.equal(await repository.hasMirrorData(), false);

  const tree = {
    folders: [folder()],
    notes: [
      summary(),
      summary({ id: 'note-2', title: 'Second', tags: ['beta'], excerpt: 'Other' }),
    ],
    tags: [
      { tag: 'alpha', count: 1 },
      { tag: 'beta', count: 1 },
    ],
    university: [{ semester: '2026', courses: [] }],
    events: [{ calendarEventId: 'event-1', title: 'Standup', startAt: '2026-01-10T09:00:00.000Z', isRecurring: false, sharedNote: null, sharedArtifacts: [], occurrences: [] }],
    daily: [summary({ id: 'daily-1', title: 'Daily', dailyDate: '2026-01-10' })],
    recipes: [],
    learningCurriculums: [],
  };
  await repository.saveNotesTree(tree);

  const restored = await repository.getNotesTree();
  assert.deepEqual(restored.folders, [folder()]);
  assert.deepEqual(
    restored.notes.map((note) => note.id),
    ['note-1', 'note-2'],
  );
  assert.deepEqual(restored.tags, tree.tags);
  assert.deepEqual(restored.university, tree.university);
  assert.deepEqual(restored.events, tree.events);
  assert.deepEqual(restored.daily, tree.daily);
  assert.deepEqual(restored.learningCurriculums, []);
  assert.equal(await repository.hasMirrorData(), true);
});

test('saveNote stores detail, derives summary updates, and tree refresh retains cached detail', async () => {
  const repository = createRepository();
  await repository.saveNotesTree({
    folders: [folder()],
    notes: [summary(), summary({ id: 'note-2', title: 'Second' })],
    tags: [],
    university: [],
    events: [],
    daily: [],
  });

  await repository.saveNote(detail());
  assert.deepEqual(await repository.getNote('note-1'), detail());
  const tree = await repository.getNotesTree();
  const updated = tree.notes.find((note) => note.id === 'note-1');
  assert.equal(updated.version, 3);
  assert.deepEqual(updated.tags, ['alpha', 'beta']);
  assert.match(updated.excerpt, /Hello world from the body/);

  await repository.saveNote(detail({ id: 'note-3', folderId: null, title: 'Fresh offline note' }));
  const withNew = await repository.getNotesTree();
  assert.deepEqual(
    withNew.notes.map((note) => note.id),
    ['note-1', 'note-2', 'note-3'],
  );

  await repository.saveNotesTree({
    folders: [],
    notes: [summary()],
    tags: [],
    university: [],
    events: [],
    daily: [],
  });
  assert.deepEqual((await repository.getNotesTree()).folders, []);
  assert.equal(await repository.getNote('note-2'), null);
  assert.equal(await repository.getNote('note-3'), null);
  assert.deepEqual(await repository.getNote('note-1'), detail());
});

test('metadata persists sync cursor, last-synced timestamp, and session marker', async () => {
  const factory = createInMemoryStorageFactory();
  const repository = createOfflineRepository(factory.open('user-1'));
  const marker = { userId: 'user-1', email: 'ada@example.com', displayName: 'Ada' };

  const updated = await repository.updateMetadata({
    syncCursor: 'cursor-42',
    lastSyncedAt: '2026-01-10T12:00:00.000Z',
  });
  assert.deepEqual(updated, {
    syncCursor: 'cursor-42',
    lastSyncedAt: '2026-01-10T12:00:00.000Z',
    sessionMarker: null,
  });
  await repository.setSessionMarker(marker);

  const reopened = createOfflineRepository(factory.open('user-1'));
  assert.deepEqual(await reopened.getMetadata(), {
    syncCursor: 'cursor-42',
    lastSyncedAt: '2026-01-10T12:00:00.000Z',
    sessionMarker: marker,
  });
  await reopened.updateMetadata({ syncCursor: null });
  assert.equal((await reopened.getMetadata()).syncCursor, null);
  assert.equal((await reopened.getMetadata()).lastSyncedAt, '2026-01-10T12:00:00.000Z');
});

test('calendars replace cleanly and events filter by range, calendar, and visibility', async () => {
  const repository = createRepository();
  const personal = calendar();
  const hidden = calendar({ id: 'cal-2', name: 'Hidden', isVisible: false });
  await repository.saveCalendars([personal, hidden]);
  assert.deepEqual(await repository.listCalendars(), [personal, hidden]);
  await repository.saveCalendars([personal]);
  assert.deepEqual(await repository.listCalendars(), [personal]);
  await repository.saveCalendars([personal, hidden]);

  const first = event();
  const second = event({
    id: 'event-2',
    calendarId: 'cal-2',
    calendarName: 'Hidden',
    title: 'Later',
    startAt: '2026-02-01T09:00:00.000Z',
    endAt: '2026-02-01T10:00:00.000Z',
  });
  const masterOccurrence1 = event({
    id: 'master-1',
    title: 'Weekly',
    recurrenceRule: 'FREQ=WEEKLY',
    isRecurring: true,
    seriesMasterId: 'master-1',
    occurrenceStartAt: '2026-01-15T09:00:00.000Z',
    startAt: '2026-01-15T09:00:00.000Z',
    endAt: '2026-01-15T09:30:00.000Z',
  });
  const masterOccurrence2 = event({
    ...masterOccurrence1,
    occurrenceStartAt: '2026-01-22T09:00:00.000Z',
    startAt: '2026-01-22T09:00:00.000Z',
    endAt: '2026-01-22T09:30:00.000Z',
  });
  await repository.saveEvents([first, second, masterOccurrence1, masterOccurrence2]);

  const all = await repository.listEvents();
  assert.equal(all.length, 4);

  const january = await repository.listEvents({
    from: '2026-01-01T00:00:00.000Z',
    to: '2026-02-01T00:00:00.000Z',
  });
  assert.deepEqual(
    january.map((item) => `${item.id}:${item.occurrenceStartAt ?? ''}`).sort(),
    [
      'event-1:',
      'master-1:2026-01-15T09:00:00.000Z',
      'master-1:2026-01-22T09:00:00.000Z',
      'master-1:2026-01-29T09:00:00.000Z',
    ],
  );

  const onlyCalendar = await repository.listEvents({ calendarIds: ['cal-2'] });
  assert.deepEqual(
    onlyCalendar.map((item) => item.id),
    ['event-2'],
  );

  const visibleOnly = await repository.listEvents({ visibleOnly: true });
  assert.equal(visibleOnly.some((item) => item.id === 'event-2'), false);
  assert.equal(visibleOnly.length, 3);
});

test('searchNotes filters mirrored summaries and details', async () => {
  const repository = createRepository();
  await repository.saveNotesTree({
    folders: [folder(), folder({ id: 'folder-2', parentFolderId: 'folder-1', name: 'Sub' })],
    notes: [
      summary(),
      summary({ id: 'note-2', folderId: 'folder-2', title: 'Garden plan', tags: ['beta'] }),
    ],
    tags: [],
    university: [],
    events: [],
    daily: [],
  });
  await repository.saveNote(detail());
  await repository.saveNote(
    detail({
      id: 'note-2',
      folderId: 'folder-2',
      title: 'Garden plan',
      content: 'Plant tomatoes in spring.',
      tags: ['beta'],
    }),
  );

  assert.deepEqual(
    (await repository.searchNotes({ q: 'tomatoes', searchIn: 'content' })).map((note) => note.id),
    ['note-2'],
  );
  assert.deepEqual(
    (await repository.searchNotes({ q: 'first', searchIn: 'titles' })).map((note) => note.id),
    ['note-1'],
  );
  assert.deepEqual(
    (await repository.searchNotes({ tag: 'beta' })).map((note) => note.id).sort(),
    ['note-1', 'note-2'],
  );
  assert.deepEqual(
    (await repository.searchNotes({ folderId: 'folder-1' })).map((note) => note.id).sort(),
    ['note-1', 'note-2'],
  );
  assert.deepEqual(
    (await repository.searchNotes({ folderId: 'folder-1', includeSubfolders: false })).map(
      (note) => note.id,
    ),
    ['note-1'],
  );
});

test('clear wipes the whole partition', async () => {
  const repository = createRepository();
  await repository.saveNotesTree({
    folders: [folder()],
    notes: [summary()],
    tags: [],
    university: [],
    events: [],
    daily: [],
  });
  await repository.saveNote(detail());
  await repository.saveCalendars([calendar()]);
  await repository.saveEvents([event()]);
  await repository.updateMetadata({ syncCursor: 'cursor-1', lastSyncedAt: '2026-01-01T00:00:00.000Z' });
  await repository.setSessionMarker({ userId: 'user-1', email: 'a@b.c', displayName: 'A' });

  await repository.clear();

  assert.equal(await repository.hasMirrorData(), false);
  assert.deepEqual(await repository.getNotesTree(), {
    folders: [],
    notes: [],
    tags: [],
    university: [],
    events: [],
    daily: [],
    recipes: [],
    learningCurriculums: [],
  });
  assert.equal(await repository.getNote('note-1'), null);
  assert.deepEqual(await repository.listCalendars(), []);
  assert.deepEqual(await repository.listEvents(), []);
  assert.deepEqual(await repository.getMetadata(), {
    syncCursor: null,
    lastSyncedAt: null,
    sessionMarker: null,
  });
});

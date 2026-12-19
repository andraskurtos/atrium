import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryStorageFactory } from '../src/features/offline/storage.ts';
import { createOfflineRepository, eventMirrorKey } from '../src/features/offline/repository.ts';
import {
  expandRecurrenceOccurrences,
  parseRecurrenceRule,
} from '../src/features/offline/recurrence.ts';

const master = (overrides = {}) => ({
  startAt: '2026-01-01T09:00:00.000Z',
  endAt: '2026-01-01T10:00:00.000Z',
  isAllDay: false,
  timezone: 'UTC',
  recurrenceRule: 'FREQ=DAILY',
  ...overrides,
});

const event = (overrides = {}) => ({
  id: 'master-1',
  calendarId: 'cal-1',
  calendarName: 'Personal',
  calendarColor: '#2d5a43',
  title: 'Weekly',
  description: null,
  location: null,
  startAt: '2026-01-01T09:00:00.000Z',
  endAt: '2026-01-01T10:00:00.000Z',
  isAllDay: false,
  timezone: 'UTC',
  status: 'confirmed',
  externalUid: null,
  recurrenceRule: 'FREQ=WEEKLY;COUNT=3',
  source: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  seriesMasterId: 'master-1',
  occurrenceStartAt: '2026-01-01T09:00:00.000Z',
  isRecurring: true,
  isRecurrenceException: false,
  alert: false,
  alertLeadTime: 30,
  version: 2,
  ...overrides,
});

test('recurrence parser accepts the supported RRULE subset and rejects unsupported clauses', () => {
  assert.deepEqual(parseRecurrenceRule('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;WKST=SU'), {
    frequency: 'WEEKLY',
    interval: 2,
    count: null,
    untilMs: null,
    byDays: [1, 3],
    byMonthDay: null,
  });
  assert.equal(parseRecurrenceRule('FREQ=WEEKLY;BYDAY=2TU'), null);
  assert.equal(parseRecurrenceRule('FREQ=HOURLY'), null);
  assert.equal(parseRecurrenceRule('FREQ=DAILY;BYDAY=MO'), null);
  assert.equal(parseRecurrenceRule('FREQ=DAILY;NOPE=1'), null);
  assert.equal(parseRecurrenceRule(''), null);
});

test('daily expansion respects INTERVAL, COUNT, UNTIL, and preserves duration', () => {
  const daily = expandRecurrenceOccurrences(
    master({ recurrenceRule: 'FREQ=DAILY;INTERVAL=2;COUNT=3' }),
    { from: '2026-01-01T00:00:00.000Z', to: '2026-02-01T00:00:00.000Z' },
  );
  assert.deepEqual(
    daily.map((o) => [o.startAt, o.endAt]),
    [
      ['2026-01-01T09:00:00.000Z', '2026-01-01T10:00:00.000Z'],
      ['2026-01-03T09:00:00.000Z', '2026-01-03T10:00:00.000Z'],
      ['2026-01-05T09:00:00.000Z', '2026-01-05T10:00:00.000Z'],
    ],
  );

  const until = expandRecurrenceOccurrences(
    master({ recurrenceRule: 'FREQ=DAILY;UNTIL=20260103T235959Z' }),
    { from: '2026-01-01T00:00:00.000Z', to: '2026-02-01T00:00:00.000Z' },
  );
  assert.deepEqual(
    until.map((o) => o.startAt.slice(0, 10)),
    ['2026-01-01', '2026-01-02', '2026-01-03'],
  );
});

test('weekly BYDAY, monthly BYMONTHDAY, and yearly expansions mirror server semantics', () => {
  const weekly = expandRecurrenceOccurrences(
    master({
      startAt: '2026-11-02T09:00:00.000Z',
      endAt: '2026-11-02T09:45:00.000Z',
      recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR;COUNT=6;WKST=SU',
    }),
    { from: '2026-11-01T00:00:00.000Z', to: '2026-11-30T00:00:00.000Z' },
  );
  assert.deepEqual(
    weekly.map((o) => o.startAt.slice(0, 10)),
    ['2026-11-02', '2026-11-04', '2026-11-06', '2026-11-09', '2026-11-11', '2026-11-13'],
  );
  assert.equal(weekly[0].endAt, '2026-11-02T09:45:00.000Z');

  const monthly = expandRecurrenceOccurrences(
    master({
      startAt: '2026-01-31T09:00:00.000Z',
      endAt: '2026-01-31T10:00:00.000Z',
      recurrenceRule: 'FREQ=MONTHLY;BYMONTHDAY=31;COUNT=3',
    }),
    { from: '2026-01-01T00:00:00.000Z', to: '2026-12-31T00:00:00.000Z' },
  );
  assert.deepEqual(
    monthly.map((o) => o.startAt.slice(0, 10)),
    ['2026-01-31', '2026-03-31', '2026-05-31'],
  );

  const yearly = expandRecurrenceOccurrences(
    master({
      startAt: '2024-02-29T09:00:00.000Z',
      endAt: '2024-02-29T10:00:00.000Z',
      recurrenceRule: 'FREQ=YEARLY;COUNT=2',
    }),
    { from: '2024-01-01T00:00:00.000Z', to: '2030-01-01T00:00:00.000Z' },
  );
  assert.deepEqual(
    yearly.map((o) => o.startAt.slice(0, 10)),
    ['2024-02-29', '2028-02-29'],
  );
});

test('timezone expansion keeps local wall time across DST shifts', () => {
  const occurrences = expandRecurrenceOccurrences(
    master({
      startAt: '2026-02-28T14:00:00.000Z', // 09:00 EST
      endAt: '2026-02-28T15:00:00.000Z',
      timezone: 'America/New_York',
      recurrenceRule: 'FREQ=WEEKLY;COUNT=3',
    }),
    { from: '2026-02-20T00:00:00.000Z', to: '2026-05-01T00:00:00.000Z' },
  );
  assert.deepEqual(
    occurrences.map((o) => o.startAt),
    [
      '2026-02-28T14:00:00.000Z', // 09:00 EST
      '2026-03-07T14:00:00.000Z', // 09:00 EST
      '2026-03-14T13:00:00.000Z', // 09:00 EDT after DST
    ],
  );
});

test('offline repository expands recurring masters, dedupes cached occurrences, and honours exceptions', async () => {
  const adapter = createInMemoryStorageFactory().open('user-1');
  const repository = createOfflineRepository(adapter);
  const masterRow = event();
  const cachedOccurrence2 = event({
    occurrenceStartAt: '2026-01-08T09:00:00.000Z',
    startAt: '2026-01-08T09:00:00.000Z',
    endAt: '2026-01-08T10:00:00.000Z',
  });
  await adapter.put('calendarEvents', eventMirrorKey(masterRow), masterRow);
  await adapter.put('calendarEvents', eventMirrorKey(cachedOccurrence2), cachedOccurrence2);

  const expanded = await repository.listEvents({
    from: '2026-01-01T00:00:00.000Z',
    to: '2026-02-01T00:00:00.000Z',
  });
  assert.deepEqual(
    expanded.map((item) => item.occurrenceStartAt),
    [
      '2026-01-01T09:00:00.000Z',
      '2026-01-08T09:00:00.000Z',
      '2026-01-15T09:00:00.000Z',
    ],
    'cached occurrence rows must not reset COUNT or duplicate expansions',
  );

  // Move the second occurrence via an exception row and tombstone the third.
  const movedException = event({
    id: 'exc-1',
    title: 'Weekly (moved)',
    seriesMasterId: 'master-1',
    occurrenceStartAt: '2026-01-08T09:00:00.000Z',
    startAt: '2026-01-09T11:00:00.000Z',
    endAt: '2026-01-09T12:00:00.000Z',
    isRecurrenceException: true,
  });
  const deletedException = event({
    id: 'exc-2',
    seriesMasterId: 'master-1',
    occurrenceStartAt: '2026-01-15T09:00:00.000Z',
    isRecurrenceException: true,
    isRecurrenceExceptionDeleted: true,
  });
  await adapter.put('calendarEvents', eventMirrorKey(movedException), movedException);
  await adapter.put('calendarEvents', eventMirrorKey(deletedException), deletedException);
  // Remove the stale cached row so expansion is driven by the master + exceptions.
  await adapter.delete('calendarEvents', eventMirrorKey(cachedOccurrence2));

  const withExceptions = await repository.listEvents({
    from: '2026-01-01T00:00:00.000Z',
    to: '2026-02-01T00:00:00.000Z',
  });
  assert.deepEqual(
    withExceptions.map((item) => [item.id, item.startAt, item.title]),
    [
      ['master-1', '2026-01-01T09:00:00.000Z', 'Weekly'],
      ['exc-1', '2026-01-09T11:00:00.000Z', 'Weekly (moved)'],
    ],
  );
});

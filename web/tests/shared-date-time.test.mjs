import test from 'node:test';
import assert from 'node:assert/strict';

const {
  utcDateToKey,
  eventOccursOnDateKey,
  formatClockTime,
  formatDateTime,
  formatRelativeTime,
} = await import('../src/shared/lib/dateTime.ts');

test('utcDateToKey formats the UTC calendar date with zero padding', () => {
  assert.equal(utcDateToKey(new Date('2026-03-01T00:30:00Z')), '2026-03-01');
  assert.equal(utcDateToKey(new Date('2026-12-31T23:30:00Z')), '2026-12-31');
  assert.equal(utcDateToKey(new Date('2027-01-01T00:00:00Z')), '2027-01-01');
  // A local-timezone date near midnight still keys off the UTC date.
  assert.equal(utcDateToKey(new Date(Date.UTC(2026, 0, 9, 0, 5, 0))), '2026-01-09');
});

test('eventOccursOnDateKey handles timed events across a month boundary', () => {
  const evt = {
    startAt: '2026-01-31T23:00:00',
    endAt: '2026-02-01T01:00:00',
    isAllDay: false,
  };

  assert.equal(eventOccursOnDateKey(evt, '2026-01-31'), true);
  assert.equal(eventOccursOnDateKey(evt, '2026-02-01'), true);
  assert.equal(eventOccursOnDateKey(evt, '2026-01-30'), false);
  assert.equal(eventOccursOnDateKey(evt, '2026-02-02'), false);
});

test('eventOccursOnDateKey handles timed events across a DST boundary', () => {
  // EU DST starts 2026-03-29; a local event that spans the transition morning.
  const evt = {
    startAt: '2026-03-29T00:30:00',
    endAt: '2026-03-29T03:30:00',
    isAllDay: false,
  };

  assert.equal(eventOccursOnDateKey(evt, '2026-03-29'), true);
  assert.equal(eventOccursOnDateKey(evt, '2026-03-28'), false);
  assert.equal(eventOccursOnDateKey(evt, '2026-03-30'), false);

  // EU DST ends 2026-10-25; the following day still matches cleanly.
  const fallEvt = {
    startAt: '2026-10-25T01:00:00',
    endAt: '2026-10-25T02:30:00',
    isAllDay: false,
  };
  assert.equal(eventOccursOnDateKey(fallEvt, '2026-10-25'), true);
  assert.equal(eventOccursOnDateKey(fallEvt, '2026-10-26'), false);
});

test('eventOccursOnDateKey matches zero-duration timed events on their day only', () => {
  const evt = {
    startAt: '2026-05-15T12:00:00',
    endAt: '2026-05-15T12:00:00',
    isAllDay: false,
  };

  assert.equal(eventOccursOnDateKey(evt, '2026-05-15'), true);
  assert.equal(eventOccursOnDateKey(evt, '2026-05-14'), false);
  assert.equal(eventOccursOnDateKey(evt, '2026-05-16'), false);
});

test('eventOccursOnDateKey expands inclusive all-day ranges across a month boundary', () => {
  const evt = {
    startAt: '2026-01-31T00:00:00Z',
    endAt: '2026-02-02T00:00:00Z',
    isAllDay: true,
  };

  assert.equal(eventOccursOnDateKey(evt, '2026-01-31'), true);
  assert.equal(eventOccursOnDateKey(evt, '2026-02-01'), true);
  assert.equal(eventOccursOnDateKey(evt, '2026-02-02'), false);
  assert.equal(eventOccursOnDateKey(evt, '2026-01-30'), false);
});

test('eventOccursOnDateKey handles single-day all-day events', () => {
  const evt = {
    startAt: '2026-03-29T00:00:00Z',
    endAt: '2026-03-30T00:00:00Z',
    isAllDay: true,
  };

  assert.equal(eventOccursOnDateKey(evt, '2026-03-29'), true);
  assert.equal(eventOccursOnDateKey(evt, '2026-03-28'), false);
  assert.equal(eventOccursOnDateKey(evt, '2026-03-30'), false);
});

test('formatClockTime renders 24h and 12h labels', () => {
  assert.equal(formatClockTime('2026-12-17T09:05:00', '24h'), '09:05');
  assert.equal(formatClockTime('2026-12-17T09:05:00', '12h'), '09:05 AM');
  assert.equal(formatClockTime('2026-12-17T13:45:00', '12h'), '01:45 PM');
  assert.equal(formatClockTime('2026-12-17T13:45:00'), '13:45');
});

test('formatDateTime formats valid ISO input and passes invalid input through', () => {
  assert.equal(formatDateTime('not-a-date'), 'not-a-date');
  assert.equal(
    formatDateTime('2026-12-18T10:00:00Z', 'en-US'),
    new Date('2026-12-18T10:00:00Z').toLocaleString('en-US'),
  );
});

test('formatRelativeTime handles missing, invalid and elapsed timestamps', (t) => {
  assert.equal(formatRelativeTime(null), 'Never');
  assert.equal(formatRelativeTime(undefined), 'Never');
  assert.equal(formatRelativeTime('not-a-date'), 'not-a-date');

  const fixedNow = Date.parse('2026-12-17T12:00:00Z');
  t.mock.method(Date, 'now', () => fixedNow);

  assert.equal(formatRelativeTime('2026-12-17T11:59:30Z'), 'Just now');
  assert.equal(formatRelativeTime('2026-12-17T11:45:00Z'), '15m ago');
  assert.equal(formatRelativeTime('2026-12-17T09:00:00Z'), '3h ago');
  assert.equal(formatRelativeTime('2026-12-14T12:00:00Z'), '3d ago');
  assert.match(formatRelativeTime('2026-10-01T12:00:00Z'), /^Oct|^1|2026/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCombinedStyles } from './helpers/readStyles.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_DIR = resolve(__dirname, '..');

const {
  filterSelectedDayTimelineEvents,
  computeChecklistProgress,
  isTimelineEventLive,
} = await import('../src/features/dashboard/bentoDashboardHelpers.ts');

function makeEvent(overrides) {
  return {
    id: 'evt-1',
    calendarId: 'cal-1',
    title: 'Sample Event',
    description: null,
    location: null,
    startAt: '2026-12-17T09:00:00',
    endAt: '2026-12-17T10:00:00',
    isAllDay: false,
    rrule: null,
    exdates: [],
    status: 'confirmed',
    source: 'local',
    isRecurring: false,
    seriesMasterId: null,
    occurrenceStartAt: null,
    universityActivityItemId: null,
    ...overrides,
  };
}

test('filterSelectedDayTimelineEvents keeps only non-cancelled visible events on selectedDateKey in chronological order', () => {
  const visible = new Set(['cal-1', 'cal-2']);
  const events = [
    makeEvent({
      id: 'late',
      title: 'Evening Seminar',
      startAt: '2026-12-17T16:30:00',
      endAt: '2026-12-17T18:00:00',
    }),
    makeEvent({
      id: 'cancelled',
      title: 'Cancelled Sync',
      status: 'cancelled',
      startAt: '2026-12-17T10:00:00',
      endAt: '2026-12-17T11:00:00',
    }),
    makeEvent({
      id: 'other-day',
      title: 'Tomorrow Lecture',
      startAt: '2026-12-18T09:00:00',
      endAt: '2026-12-18T10:00:00',
    }),
    makeEvent({
      id: 'hidden-cal',
      calendarId: 'cal-hidden',
      title: 'Hidden Calendar Event',
      startAt: '2026-12-17T11:00:00',
      endAt: '2026-12-17T12:00:00',
    }),
    makeEvent({
      id: 'all-day',
      title: 'Project Deadline',
      isAllDay: true,
      startAt: '2026-12-17T00:00:00Z',
      endAt: '2026-12-18T00:00:00Z',
    }),
    makeEvent({
      id: 'morning',
      calendarId: 'cal-2',
      title: 'Morning Standup',
      startAt: '2026-12-17T08:30:00',
      endAt: '2026-12-17T09:00:00',
    }),
  ];

  const result = filterSelectedDayTimelineEvents(events, visible, '2026-12-17');
  assert.deepEqual(
    result.map((e) => e.id),
    ['all-day', 'morning', 'late'],
  );
});

test('computeChecklistProgress computes ring geometry and clamps edge cases', () => {
  const empty = computeChecklistProgress(0, 0, 16);
  assert.equal(empty.percent, 0);
  assert.equal(empty.label, '0/0');
  assert.equal(empty.dashOffset, empty.circumference);

  const half = computeChecklistProgress(2, 4, 16);
  assert.equal(half.percent, 50);
  assert.equal(half.label, '2/4');
  assert.ok(Math.abs(half.dashOffset - half.circumference / 2) < 0.01);

  const clamped = computeChecklistProgress(7, 5, 16);
  assert.equal(clamped.percent, 100);
  assert.equal(clamped.label, '5/5');
  assert.equal(clamped.dashOffset, 0);
});

test('isTimelineEventLive detects active timed events and excludes all-day or cancelled events', () => {
  const now = Date.parse('2026-12-17T09:30:00');
  assert.equal(isTimelineEventLive(makeEvent({}), now), true);
  assert.equal(isTimelineEventLive(makeEvent({ status: 'cancelled' }), now), false);
  assert.equal(isTimelineEventLive(makeEvent({ isAllDay: true }), now), false);
  assert.equal(
    isTimelineEventLive(
      makeEvent({ startAt: '2026-12-17T10:00:00', endAt: '2026-12-17T11:00:00' }),
      now,
    ),
    false,
  );
});

test('Botanical Paper Bento Split CSS defines 320px sticky rail, 960px collapse, and reduced-motion progress ring', () => {
  const css = readCombinedStyles(resolve(WEB_DIR, 'src/styles.css'));
  assert.match(css, /grid-template-columns:\s*320px\s+minmax\(0,\s*1fr\)/);
  assert.match(css, /@media\s*\(max-width:\s*960px\)/);
  assert.match(css, /\.bento-left-rail\s*\{[\s\S]*?background-color:\s*var\(--surface-rail\)/);
  assert.match(css, /\.today-progress-ring-fill\s*\{[\s\S]*?stroke-dashoffset/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.today-progress-ring-fill/);

  const appTsx = readFileSync(resolve(WEB_DIR, 'src/App.tsx'), 'utf8');
  assert.match(appTsx, /TodayTimelineCard/);
  assert.match(appTsx, /TodayProgressRing/);
});

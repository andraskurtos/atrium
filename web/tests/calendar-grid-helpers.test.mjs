import test from 'node:test';
import assert from 'node:assert/strict';

const {
  buildMonthGrid,
  shiftMonth,
  weekdaysFor,
  WEEKDAYS_MON,
  WEEKDAYS_SUN,
} = await import('../src/features/calendar/calendarGridHelpers.ts');

test('week start boundary: Monday vs Sunday grids start on the correct weekday', () => {
  // 2026-02-01 is a Sunday.
  const sundayStart = buildMonthGrid(2026, 1, 'sunday');
  assert.equal(sundayStart[0].dateKey, '2026-02-01');
  assert.equal(sundayStart[0].dayNumber, 1);
  assert.equal(sundayStart[0].inCurrentMonth, true);

  const mondayStart = buildMonthGrid(2026, 1, 'monday');
  // Monday week starts on 2026-01-26 (previous month fill), 6 days before Sunday.
  assert.equal(mondayStart[0].dateKey, '2026-01-26');
  assert.equal(mondayStart[0].dayNumber, 26);
  assert.equal(mondayStart[0].inCurrentMonth, false);
  assert.equal(mondayStart[6].dateKey, '2026-02-01');
  assert.equal(mondayStart[6].inCurrentMonth, true);
});

test('buildMonthGrid always returns a 42-cell six-week grid', () => {
  for (const [year, month] of [
    [2026, 0],
    [2026, 1],
    [2026, 4],
    [2024, 1],
    [2026, 11],
  ]) {
    for (const weekStartsOn of ['monday', 'sunday']) {
      const cells = buildMonthGrid(year, month, weekStartsOn);
      assert.equal(cells.length, 42, `${year}-${month} ${weekStartsOn}`);
    }
  }

  // 2026-08 starts Saturday and has 31 days: 6 previous fill + 31 + 5 next fill = 42.
  const aug = buildMonthGrid(2026, 7, 'sunday');
  assert.equal(aug[0].dateKey, '2026-07-26');
  assert.equal(aug[aug.length - 1].dateKey, '2026-09-05');
});

test('buildMonthGrid fills previous and next month days without gaps', () => {
  // 2026-03: March 1 is Sunday; Monday start fills Feb 23-28.
  const cells = buildMonthGrid(2026, 2, 'monday');
  const keys = cells.map((c) => c.dateKey);
  assert.equal(keys[0], '2026-02-23');
  assert.equal(keys[6], '2026-03-01');
  assert.equal(keys[6 + 30], '2026-03-31');
  assert.equal(keys[37], '2026-04-01');
  assert.equal(keys[41], '2026-04-05');
  assert.equal(cells.filter((c) => c.inCurrentMonth).length, 31);

  for (let i = 1; i < cells.length; i += 1) {
    const prev = new Date(`${keys[i - 1]}T00:00:00`);
    const curr = new Date(`${keys[i]}T00:00:00`);
    assert.equal(Math.round((curr - prev) / 86400000), 1);
  }
});

test('buildMonthGrid crosses year boundaries', () => {
  const dec = buildMonthGrid(2026, 11, 'monday');
  assert.equal(dec[dec.length - 1].dateKey.startsWith('2027-01-'), true);

  const jan = buildMonthGrid(2026, 0, 'monday');
  assert.equal(jan[0].dateKey, '2025-12-29');
});

test('shiftMonth moves across month and year boundaries without mutation', () => {
  const start = { year: 2026, month: 11 };
  assert.deepEqual(shiftMonth(start, 1), { year: 2027, month: 0 });
  assert.deepEqual(start, { year: 2026, month: 11 });
  assert.deepEqual(shiftMonth({ year: 2026, month: 0 }, -1), { year: 2025, month: 11 });
  assert.deepEqual(shiftMonth({ year: 2026, month: 2 }, 12), { year: 2027, month: 2 });
  assert.deepEqual(shiftMonth({ year: 2026, month: 2 }, -14), { year: 2025, month: 0 });
  assert.deepEqual(shiftMonth({ year: 2026, month: 1 }, -14), { year: 2024, month: 11 });
  assert.deepEqual(shiftMonth({ year: 2026, month: 5 }, 0), { year: 2026, month: 5 });
});

test('weekdaysFor selects Monday/Sunday ordering', () => {
  assert.deepEqual(weekdaysFor('monday'), WEEKDAYS_MON);
  assert.deepEqual(weekdaysFor('sunday'), WEEKDAYS_SUN);
  assert.deepEqual(WEEKDAYS_MON, ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']);
  assert.deepEqual(WEEKDAYS_SUN, ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']);
});

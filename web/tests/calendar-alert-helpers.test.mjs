import test from 'node:test';
import assert from 'node:assert/strict';

const {
  DEFAULT_ALERT_LEAD_TIME_MINUTES,
  MIN_ALERT_LEAD_TIME_MINUTES,
  MAX_ALERT_LEAD_TIME_MINUTES,
  CALENDAR_ALERT_LEAD_TIME_OPTIONS,
  normalizeAlertLeadTime,
  alertLeadTimeOptionsFor,
} = await import('../src/features/calendar/calendarAlertHelpers.ts');

test('alert lead-time defaults and bounds match the server contract', () => {
  assert.equal(DEFAULT_ALERT_LEAD_TIME_MINUTES, 30);
  assert.equal(MIN_ALERT_LEAD_TIME_MINUTES, 1);
  assert.equal(MAX_ALERT_LEAD_TIME_MINUTES, 10080);
  assert.equal(normalizeAlertLeadTime(undefined), 30);
  assert.equal(normalizeAlertLeadTime(null), 30);
  assert.equal(normalizeAlertLeadTime(Number.NaN), 30);
  assert.equal(normalizeAlertLeadTime(-10), 30);
  assert.equal(normalizeAlertLeadTime(15), 15);
  assert.equal(normalizeAlertLeadTime(1), 1);
  assert.equal(normalizeAlertLeadTime(20000), 10080);
  assert.equal(normalizeAlertLeadTime(12.6), 13);
});

test('zero and sub-minute alert lead times are normalized away so no unfireable state is stored', () => {
  assert.equal(normalizeAlertLeadTime(0), 30);
  assert.equal(normalizeAlertLeadTime(0.4), 30);
  const options = alertLeadTimeOptionsFor(0);
  assert.ok(options.every((option) => option.minutes >= MIN_ALERT_LEAD_TIME_MINUTES));
});

test('lead-time options include presets and any custom event value sorted by minutes', () => {
  const presets = alertLeadTimeOptionsFor(30);
  assert.deepEqual(presets, [...CALENDAR_ALERT_LEAD_TIME_OPTIONS]);
  assert.ok(presets.some((option) => option.minutes === 30));

  const custom = alertLeadTimeOptionsFor(45);
  assert.ok(custom.some((option) => option.minutes === 45 && option.label === '45 minutes before'));
  const minutes = custom.map((option) => option.minutes);
  assert.deepEqual(minutes, [...minutes].sort((a, b) => a - b));
});

import test from 'node:test';
import assert from 'node:assert/strict';

const {
  NOTIFY_INTERVAL_HOURS,
  NOTIFY_HORIZON_DAYS,
  DEFAULT_NOTIFICATION_PREFERENCES,
  clampNotifyInt,
} = await import('../src/features/account/notificationPreferences.ts');

test('notification ranges match server validation bounds', () => {
  assert.deepEqual(NOTIFY_INTERVAL_HOURS, { min: 1, max: 168 });
  assert.deepEqual(NOTIFY_HORIZON_DAYS, { min: 1, max: 365 });
});

test('default notification preferences match the server defaults', () => {
  assert.deepEqual(DEFAULT_NOTIFICATION_PREFERENCES, {
    enablePushNotifications: false,
    notifyExamRisk: false,
    notifyStudyNext: false,
    notifyEmailDigest: false,
    notifyProposals: false,
    notifyEvents: false,
    notifyDeadlines: false,
    notifyIntervalHours: 24,
    notifyWindowStart: '08:00',
    notifyWindowEnd: '22:00',
    notifyExamHorizonDays: 14,
    notifyDeadlineHorizonDays: 7,
  });
});

test('clampNotifyInt parses integers and clamps them into range', () => {
  assert.equal(clampNotifyInt('6', NOTIFY_INTERVAL_HOURS, 24), 6);
  assert.equal(clampNotifyInt('0', NOTIFY_INTERVAL_HOURS, 24), 1);
  assert.equal(clampNotifyInt('-3', NOTIFY_INTERVAL_HOURS, 24), 1);
  assert.equal(clampNotifyInt('500', NOTIFY_INTERVAL_HOURS, 24), 168);
  assert.equal(clampNotifyInt(' 30 ', NOTIFY_HORIZON_DAYS, 14), 30);
  assert.equal(clampNotifyInt('999', NOTIFY_HORIZON_DAYS, 14), 365);
});

test('clampNotifyInt falls back on empty or malformed input', () => {
  assert.equal(clampNotifyInt('', NOTIFY_INTERVAL_HOURS, 24), 24);
  assert.equal(clampNotifyInt('   ', NOTIFY_INTERVAL_HOURS, 24), 24);
  assert.equal(clampNotifyInt('abc', NOTIFY_INTERVAL_HOURS, 24), 24);
  assert.equal(clampNotifyInt('6.5', NOTIFY_INTERVAL_HOURS, 24), 24);
});

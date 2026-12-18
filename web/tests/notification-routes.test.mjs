import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NOTIFICATION_TRIGGER_ROUTES,
  NOTIFICATION_TRIGGER_TYPES,
  resolveNotificationRoute,
} from '../src/features/notifications/notificationRoutes.ts';
import { resolveNotificationClickUrl } from '../src/features/notifications/pushHelpers.ts';

test('every trigger type maps to its canonical hash route', () => {
  assert.deepEqual([...NOTIFICATION_TRIGGER_TYPES].sort(), [
    'calendar_event',
    'deadline',
    'email_digest',
    'exam_risk',
    'proposal',
    'study_next',
  ]);
  assert.deepEqual(NOTIFICATION_TRIGGER_ROUTES, {
    study_next: '/',
    deadline: '/',
    exam_risk: '/#university',
    calendar_event: '/',
    email_digest: '/#email',
    proposal: '/',
  });
  for (const triggerType of NOTIFICATION_TRIGGER_TYPES) {
    const route = resolveNotificationRoute(triggerType);
    assert.equal(route, NOTIFICATION_TRIGGER_ROUTES[triggerType]);
    assert.ok(route === '/' || route.startsWith('/#'), `${triggerType} must resolve same-origin`);
  }
});

test('resolveNotificationRoute maps each trigger to its page', () => {
  assert.equal(resolveNotificationRoute('exam_risk'), '/#university');
  assert.equal(resolveNotificationRoute('study_next'), '/');
  assert.equal(resolveNotificationRoute('deadline'), '/');
  assert.equal(resolveNotificationRoute('proposal'), '/');
  assert.equal(resolveNotificationRoute('calendar_event'), '/');
  assert.equal(resolveNotificationRoute('email_digest'), '/#email');
});

test('resolveNotificationRoute falls back to the Today dashboard for unknown triggers', () => {
  assert.equal(resolveNotificationRoute(null), '/');
  assert.equal(resolveNotificationRoute(undefined), '/');
  assert.equal(resolveNotificationRoute(''), '/');
  assert.equal(resolveNotificationRoute('mystery_trigger'), '/');
  assert.equal(resolveNotificationRoute('toString'), '/');
});

test('notification click URLs fall back to the trigger route when the payload url is missing', () => {
  const origin = 'https://atrium.test';
  assert.equal(
    resolveNotificationClickUrl({ triggerType: 'exam_risk' }, origin),
    'https://atrium.test/#university',
  );
  assert.equal(
    resolveNotificationClickUrl({ triggerType: 'email_digest' }, origin),
    'https://atrium.test/#email',
  );
  assert.equal(
    resolveNotificationClickUrl({ triggerType: 'study_next' }, origin),
    'https://atrium.test/',
  );
  // An explicit URL from the backend still wins at runtime.
  assert.equal(
    resolveNotificationClickUrl({ url: '/#university', triggerType: 'email_digest' }, origin),
    'https://atrium.test/#university',
  );
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  DEFAULT_DEVICE_LABEL,
  PUSH_SUBSCRIPTION_STORAGE_KEY,
  buildPushSubscriptionPayload,
  decodeVapidPublicKey,
  describePushSupport,
  isIosStandaloneRequired,
  listPushDeviceRows,
  nextPermissionStep,
  resolveNotificationClickUrl,
} from '../src/features/notifications/pushHelpers.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, '..');

test('decodeVapidPublicKey decodes base64url without padding into bytes', () => {
  const decoded = decodeVapidPublicKey('AQID_w');
  assert.deepEqual(Array.from(decoded), Array.from(Buffer.from('AQID_w', 'base64url')));
  assert.deepEqual(Array.from(decoded), [1, 2, 3, 255]);
  assert.throws(() => decodeVapidPublicKey(''));
});

test('buildPushSubscriptionPayload validates keys and normalizes the device label', () => {
  const payload = buildPushSubscriptionPayload(
    {
      endpoint: 'https://push.example.test/send/abc',
      keys: { p256dh: 'p256dh-key', auth: 'auth-secret' },
    },
    '  Pixel 8  ',
  );
  assert.deepEqual(payload, {
    endpoint: 'https://push.example.test/send/abc',
    p256dh: 'p256dh-key',
    auth: 'auth-secret',
    deviceLabel: 'Pixel 8',
  });

  const defaulted = buildPushSubscriptionPayload(
    {
      endpoint: 'https://push.example.test/send/abc',
      keys: { p256dh: 'p256dh-key', auth: 'auth-secret' },
    },
    '   ',
  );
  assert.equal(defaulted.deviceLabel, DEFAULT_DEVICE_LABEL);

  assert.throws(() =>
    buildPushSubscriptionPayload({ endpoint: '', keys: { p256dh: 'a', auth: 'b' } }, 'Phone'),
  );
  assert.throws(() =>
    buildPushSubscriptionPayload(
      { endpoint: 'https://push.example.test/send/abc', keys: { p256dh: '', auth: 'b' } },
      'Phone',
    ),
  );
  assert.throws(() =>
    buildPushSubscriptionPayload(
      { endpoint: 'https://push.example.test/send/abc', keys: { p256dh: 'a' } },
      'Phone',
    ),
  );
});

test('resolveNotificationClickUrl maps hash routes to the app origin and blocks foreign URLs', () => {
  const origin = 'https://atrium.test';
  assert.equal(resolveNotificationClickUrl({ url: '#university' }, origin), 'https://atrium.test/#university');
  assert.equal(resolveNotificationClickUrl({ url: '/#email' }, origin), 'https://atrium.test/#email');
  assert.equal(resolveNotificationClickUrl({ url: '#learning/review' }, origin), 'https://atrium.test/#learning/review');
  assert.equal(resolveNotificationClickUrl({ url: 'https://atrium.test/#notes' }, origin), 'https://atrium.test/#notes');
  assert.equal(resolveNotificationClickUrl({ url: 'https://evil.example/phish' }, origin), 'https://atrium.test/');
  assert.equal(resolveNotificationClickUrl({ url: 'javascript:alert(1)' }, origin), 'https://atrium.test/');
  assert.equal(resolveNotificationClickUrl({ url: '//evil.example/x' }, origin), 'https://atrium.test/');
  assert.equal(resolveNotificationClickUrl(undefined, origin), 'https://atrium.test/');
  assert.equal(resolveNotificationClickUrl({ url: 42 }, origin), 'https://atrium.test/');
});

test('isIosStandaloneRequired flags iOS browsers that are not installed to the Home Screen', () => {
  const iphoneUa =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
  const desktopUa =
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

  assert.equal(isIosStandaloneRequired(iphoneUa, false), true);
  assert.equal(isIosStandaloneRequired(iphoneUa, true), false);
  assert.equal(isIosStandaloneRequired(desktopUa, false), false);
});

test('describePushSupport and nextPermissionStep model the explicit permission flow', () => {
  assert.deepEqual(
    describePushSupport({ hasNotification: true, hasServiceWorker: true, hasPushManager: true }),
    { supported: true, reason: null },
  );
  const unsupported = describePushSupport({ hasNotification: false, hasServiceWorker: true, hasPushManager: true });
  assert.equal(unsupported.supported, false);
  assert.ok(unsupported.reason);

  const missingPushManager = describePushSupport({ hasNotification: true, hasServiceWorker: true, hasPushManager: false });
  assert.equal(missingPushManager.supported, false);
  assert.ok(missingPushManager.reason);

  assert.equal(nextPermissionStep('default'), 'request');
  assert.equal(nextPermissionStep('granted'), 'subscribe');
  assert.equal(nextPermissionStep('denied'), 'blocked');
});

test('listPushDeviceRows marks the current device and lets other devices be removed', () => {
  const rows = listPushDeviceRows(
    [
      { id: 'sub-laptop', deviceLabel: 'Laptop' },
      { id: 'sub-phone', deviceLabel: 'Phone' },
      { id: 'sub-tablet', deviceLabel: '' },
    ],
    'sub-laptop',
  );

  assert.deepEqual(rows, [
    { id: 'sub-laptop', deviceLabel: 'Laptop', isCurrent: true, canRemove: false },
    { id: 'sub-phone', deviceLabel: 'Phone', isCurrent: false, canRemove: true },
    { id: 'sub-tablet', deviceLabel: DEFAULT_DEVICE_LABEL, isCurrent: false, canRemove: true },
  ]);

  // With no local subscription id, no row is claimed as current and all are removable.
  const unassociated = listPushDeviceRows([{ id: 'sub-phone', deviceLabel: 'Phone' }], null);
  assert.deepEqual(unassociated, [
    { id: 'sub-phone', deviceLabel: 'Phone', isCurrent: false, canRemove: true },
  ]);
});

test('push cards have distinct titles and the master switch uses the explicit enable flow', () => {
  const deviceCard = readFileSync(
    path.join(webRoot, 'src/features/notifications/PushNotificationsCard.tsx'),
    'utf8',
  );
  const prefsCard = readFileSync(
    path.join(webRoot, 'src/features/account/NotificationPreferencesCard.tsx'),
    'utf8',
  );
  const deviceTitle = deviceCard.match(/<h2[^>]*>\s*([^<]+?)\s*<\/h2>/)?.[1] ?? '';
  const prefsTitle = prefsCard.match(/<h2[^>]*>\s*([^<]+?)\s*<\/h2>/)?.[1] ?? '';
  assert.ok(deviceTitle.length > 0 && prefsTitle.length > 0);
  assert.notEqual(deviceTitle, prefsTitle, 'the two notification cards must not share a title');
  assert.ok(
    prefsCard.includes("from '../notifications/pushClient'") && prefsCard.includes('enablePush()'),
    'turning on the master switch must run the gesture-gated enablePush flow',
  );
  assert.ok(
    deviceCard.includes('deletePushSubscription'),
    'device card must allow removing registered devices',
  );
});

test('permission is only requested from the explicit enablePush flow', () => {
  const cardSource = readFileSync(
    path.join(webRoot, 'src/features/notifications/PushNotificationsCard.tsx'),
    'utf8',
  );
  const clientSource = readFileSync(
    path.join(webRoot, 'src/features/notifications/pushClient.ts'),
    'utf8',
  );
  assert.ok(PUSH_SUBSCRIPTION_STORAGE_KEY.length > 0);
  assert.ok(!cardSource.includes('requestPermission'), 'UI must delegate permission requests to enablePush');
  const enableIndex = clientSource.indexOf('export async function enablePush');
  assert.ok(enableIndex >= 0, 'enablePush must be exported');
  const requestIndex = clientSource.indexOf('requestPermission');
  assert.ok(requestIndex > enableIndex, 'requestPermission must live inside enablePush, not module scope');
});

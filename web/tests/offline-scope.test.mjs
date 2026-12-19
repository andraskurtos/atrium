import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  OFFLINE_FEATURE_LABELS,
  canCreateCalendarEvent,
  canEditCalendarEvent,
  canImportIcs,
  canUseOnlineFeature,
  featureAvailability,
  getOfflineNotePlaceholders,
  isOfflineForScope,
  isRecurringCalendarEvent,
  needsConnectionMessage,
  replaceOfflineMediaWithPlaceholders,
} from '../src/features/offline/offlineScope.ts';

test('offline scope treats explicit offline and degraded API states as disconnected', () => {
  assert.equal(isOfflineForScope('offline', false), true);
  assert.equal(isOfflineForScope('degraded', false), true);
  assert.equal(isOfflineForScope('ok', false), false);
});

test('a restored connection clears the offline gate even while a mirror session is marked', () => {
  assert.equal(isOfflineForScope('ok', true), false);
  assert.equal(isOfflineForScope('checking', true), true);
  assert.equal(isOfflineForScope('checking', false, false), true);
  assert.equal(isOfflineForScope('checking', false, true), false);
});

test('online-only features report a needs-connection availability when offline', () => {
  const features = [
    'aiChat',
    'learn',
    'quizzes',
    'fsrs',
    'university',
    'email',
    'knowledgeGraph',
    'recipes',
    'attachmentUpload',
    'attachmentEdit',
    'inkSketch',
    'recurringEventEdit',
    'recurringEventCreate',
    'icsImport',
    'linkedNoteCreate',
  ];
  for (const feature of features) {
    assert.equal(canUseOnlineFeature(feature, true), false);
    assert.equal(canUseOnlineFeature(feature, false), true);
    const offlineState = featureAvailability(feature, true);
    assert.equal(offlineState.available, false);
    assert.equal(offlineState.needsConnection, true);
    assert.equal(offlineState.label, OFFLINE_FEATURE_LABELS[feature]);
    assert.equal(offlineState.message, needsConnectionMessage(feature));
    assert.match(offlineState.message, /connection/i);
    assert.deepEqual(featureAvailability(feature, false), {
      feature,
      available: true,
      needsConnection: false,
      label: OFFLINE_FEATURE_LABELS[feature],
      message: '',
    });
  }
});

test('recurring calendar events stay readable but editing and creating require a connection', () => {
  assert.equal(isRecurringCalendarEvent({ recurrenceRule: 'FREQ=WEEKLY' }), true);
  assert.equal(isRecurringCalendarEvent({ recurrenceMasterId: 'master-1' }), true);
  assert.equal(isRecurringCalendarEvent({ isRecurring: true }), true);
  assert.equal(isRecurringCalendarEvent({ recurrenceRule: null, isRecurring: false }), false);

  assert.equal(canEditCalendarEvent({ recurrenceRule: 'FREQ=DAILY' }, true), false);
  assert.equal(canEditCalendarEvent({ recurrenceRule: 'FREQ=DAILY' }, false), true);
  assert.equal(canEditCalendarEvent({ recurrenceRule: null }, true), true);

  assert.equal(canCreateCalendarEvent({ recurrenceRule: 'FREQ=WEEKLY' }, true), false);
  assert.equal(canCreateCalendarEvent({ recurrenceRule: '' }, true), true);
  assert.equal(canCreateCalendarEvent({ recurrenceRule: null }, true), true);
  assert.equal(canCreateCalendarEvent({ recurrenceRule: 'FREQ=DAILY' }, false), true);

  assert.equal(canImportIcs(true), false);
  assert.equal(canImportIcs(false), true);
});

test('offline note placeholders summarize sketches and attachments without dropping text', () => {
  const sketchId = '11111111-1111-4111-8111-111111111111';
  const attachmentId = '22222222-2222-4222-8222-222222222222';
  const note = {
    noteKind: 'markdown',
    primarySketchId: sketchId,
    content: [
      '# Plan',
      '',
      'Readable paragraph stays intact.',
      `![Floor plan](/api/notes/sketches/${sketchId}/preview?v=2)`,
      `![Budget sheet](/api/attachments/${attachmentId})`,
    ].join('\n'),
  };

  const placeholders = getOfflineNotePlaceholders(note, [
    { id: attachmentId, fileName: 'budget.pdf' },
    { id: '33333333-3333-4333-8333-333333333333', fileName: 'notes.txt' },
  ]);

  assert.deepEqual(
    placeholders.map((p) => ({ kind: p.kind, id: p.id, label: p.label })),
    [
      { kind: 'sketch', id: sketchId, label: 'Floor plan' },
      { kind: 'attachment', id: attachmentId, label: 'Budget sheet' },
      { kind: 'attachment', id: '33333333-3333-4333-8333-333333333333', label: 'notes.txt' },
    ],
  );
  for (const placeholder of placeholders) {
    assert.match(placeholder.message, /needs a connection/i);
  }
});

test('offline read replacement swaps internal media markdown for placeholders and keeps prose', () => {
  const sketchId = '11111111-1111-4111-8111-111111111111';
  const attachmentId = '22222222-2222-4222-8222-222222222222';
  const content = [
    'Before text.',
    `![Floor plan](/api/notes/sketches/${sketchId}/preview?v=2)`,
    `![Budget sheet](/api/attachments/${attachmentId})`,
    `[Open report](/api/attachments/${attachmentId})`,
    '![External](https://example.com/photo.png)',
    'After text.',
  ].join('\n');

  const result = replaceOfflineMediaWithPlaceholders(content);
  assert.match(result, /^Before text\./);
  assert.match(result, /After text\.$/);
  assert.match(result, /\*Sketch \(Floor plan\) unavailable offline — needs a connection\*/);
  assert.match(result, /\*Attachment \(Budget sheet\) unavailable offline — needs a connection\*/);
  assert.match(result, /\*Attachment \(Open report\) unavailable offline — needs a connection\*/);
  assert.doesNotMatch(result, /\/api\/notes\/sketches\//);
  assert.doesNotMatch(result, /\/api\/attachments\//);
  assert.match(result, /!\[External\]\(https:\/\/example\.com\/photo\.png\)/);
});

test('offline mirror session exits once API health recovers', async () => {
  const { shouldExitOfflineMirror } = await import('../src/features/offline/offlineScope.ts');
  assert.equal(shouldExitOfflineMirror('ok', true), true);
  assert.equal(shouldExitOfflineMirror('ok', false), false);
  assert.equal(shouldExitOfflineMirror('offline', true), false);
  assert.equal(shouldExitOfflineMirror('degraded', true), false);
  assert.equal(shouldExitOfflineMirror('checking', true), false);
});

test('connectivity is derived once in OfflineStatusProvider and health polling stops when healthy', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const webRoot = path.resolve(import.meta.dirname, '..');
  const read = (rel) => fs.readFileSync(path.join(webRoot, rel), 'utf8');
  const app = read('src/App.tsx');
  const banner = read('src/features/offline/OfflineBanner.tsx');
  const status = read('src/features/offline/OfflineStatus.tsx');
  const health = read('src/shared/hooks/useApiHealth.ts');

  assert.doesNotMatch(app, /navigator\.onLine/);
  assert.match(banner, /useOfflineStatus\(\)/);
  assert.doesNotMatch(banner, /navigator\.onLine/);
  assert.match(status, /navigator\.onLine/);
  assert.match(app, /useOfflineStatus\(\)/);
  assert.match(
    health,
    /apiState !== 'offline' && apiState !== 'degraded'/,
    'health retry interval must only poll while offline or degraded',
  );
  assert.match(health, /clearInterval/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DIGEST_CATEGORIES,
  DIGEST_CATEGORY_LABELS,
  buildUpdateEmailSettingsPayload,
  emptyDigestMessage,
  formatDigestRelativeDay,
  groupDigestsByDay,
  scheduleDraftFromSettings,
  sortDigestItems,
  urgencyLabel,
  urgencyTone,
  validateDigestScheduleDraft,
  visibleDigestItems,
} from '../src/features/email/digestHelpers.ts';

function digest(dateKey, overallSummary = 'summary') {
  return {
    id: `id-${dateKey}`,
    dateKey,
    overallSummary,
    items: [],
    generatedAt: '2026-12-18T12:00:00Z',
    trigger: 'manual',
    itemCount: 0,
  };
}

function item(subject, urgency, receivedAt = '2026-12-18T10:00:00Z') {
  return {
    senderName: 'Sender',
    senderAddress: 'sender@example.edu',
    subject,
    category: 'personal',
    urgency,
    summary: 'One line.',
    receivedAt,
    mailboxLabel: 'Uni',
  };
}

const baseSettings = {
  digest: { enabled: true, frequency: 'daily', intervalHours: 6, time: '07:00' },
  extraction: { enabled: false, frequency: 'daily', intervalHours: 12, time: '21:00' },
  importance: { windowDays: 2, excludedCategories: ['newsletter', 'social'] },
};

const draft = {
  enabled: true,
  frequency: 'every_n_hours',
  intervalHours: '4',
  time: '08:30',
  windowDays: '3',
  excludedCategories: ['social', 'ad'],
};

test('groupDigestsByDay groups by dateKey and sorts days descending', () => {
  const groups = groupDigestsByDay([
    digest('2026-12-16'),
    digest('2026-12-18'),
    digest('2026-12-17'),
  ]);
  assert.deepEqual(
    groups.map((g) => g.dateKey),
    ['2026-12-18', '2026-12-17', '2026-12-16'],
  );
  assert.equal(groups[0].digests.length, 1);
});

test('sortDigestItems sorts urgency desc with receivedAt tiebreak and does not mutate input', () => {
  const items = [
    item('low', 20, '2026-12-18T12:00:00Z'),
    item('high-old', 80, '2026-12-18T08:00:00Z'),
    item('high-new', 80, '2026-12-18T11:00:00Z'),
  ];
  const sorted = sortDigestItems(items);
  assert.deepEqual(
    sorted.map((i) => i.subject),
    ['high-new', 'high-old', 'low'],
  );
  assert.equal(items[0].subject, 'low');
});

test('visibleDigestItems returns preview when collapsed and full sorted list when expanded', () => {
  const items = [item('a', 10), item('b', 90), item('c', 50), item('d', 70)];
  const preview = visibleDigestItems(items, false, 2);
  assert.deepEqual(
    preview.map((i) => i.subject),
    ['b', 'd'],
  );
  const expanded = visibleDigestItems(items, true, 2);
  assert.equal(expanded.length, 4);
  assert.deepEqual(
    expanded.map((i) => i.subject),
    ['b', 'd', 'c', 'a'],
  );
});

test('digest categories include security, notifications, university and work with labels', () => {
  for (const category of ['personal', 'university', 'work', 'security', 'notification']) {
    assert.ok(DIGEST_CATEGORIES.includes(category), `missing category ${category}`);
    assert.equal(typeof DIGEST_CATEGORY_LABELS[category], 'string');
  }
  assert.equal(DIGEST_CATEGORY_LABELS.security, 'Security alerts');
  assert.equal(DIGEST_CATEGORY_LABELS.notification, 'Updates & notifications');
  assert.equal(DIGEST_CATEGORY_LABELS.university, 'University');
  assert.equal(DIGEST_CATEGORY_LABELS.work, 'Work');

  const withNewCategories = {
    ...draft,
    excludedCategories: ['security', 'notification'],
  };
  assert.equal(validateDigestScheduleDraft(withNewCategories), null);

  const payload = buildUpdateEmailSettingsPayload(baseSettings, withNewCategories);
  assert.deepEqual(payload.importance.excludedCategories, ['security', 'notification']);
});

test('urgencyTone and urgencyLabel map thresholds', () => {
  assert.equal(urgencyTone(90), 'high');
  assert.equal(urgencyTone(70), 'high');
  assert.equal(urgencyTone(69), 'medium');
  assert.equal(urgencyTone(40), 'medium');
  assert.equal(urgencyTone(39), 'low');
  assert.equal(urgencyLabel(75), 'High');
  assert.equal(urgencyLabel(50), 'Medium');
  assert.equal(urgencyLabel(10), 'Low');
});

test('formatDigestRelativeDay labels today, yesterday, tomorrow and past/future', () => {
  assert.equal(formatDigestRelativeDay('2026-12-18', '2026-12-18'), 'Today');
  assert.equal(formatDigestRelativeDay('2026-12-17', '2026-12-18'), 'Yesterday');
  assert.equal(formatDigestRelativeDay('2026-12-19', '2026-12-18'), 'Tomorrow');
  assert.equal(formatDigestRelativeDay('2026-12-10', '2026-12-18'), 'Past day');
  assert.equal(formatDigestRelativeDay('2026-12-25', '2026-12-18'), 'Upcoming');
});

test('scheduleDraftFromSettings maps digest schedule and importance config', () => {
  assert.deepEqual(scheduleDraftFromSettings(baseSettings), {
    enabled: true,
    frequency: 'daily',
    intervalHours: '6',
    time: '07:00',
    windowDays: '2',
    excludedCategories: ['newsletter', 'social'],
  });
});

test('validateDigestScheduleDraft accepts valid drafts and rejects invalid values', () => {
  assert.equal(validateDigestScheduleDraft(draft), null);
  assert.equal(
    validateDigestScheduleDraft({ ...draft, frequency: 'weekly' }),
    'Frequency must be daily or every N hours.',
  );
  assert.match(
    validateDigestScheduleDraft({ ...draft, intervalHours: '0' }),
    /between 1 and 24/,
  );
  assert.match(
    validateDigestScheduleDraft({ ...draft, intervalHours: '25' }),
    /between 1 and 24/,
  );
  assert.match(
    validateDigestScheduleDraft({ ...draft, intervalHours: '2.5' }),
    /whole number/,
  );
  assert.equal(
    validateDigestScheduleDraft({ ...draft, time: '8:30' }),
    'Time must be formatted as HH:mm.',
  );
  assert.equal(
    validateDigestScheduleDraft({ ...draft, time: '24:00' }),
    'Time must be formatted as HH:mm.',
  );
  assert.match(
    validateDigestScheduleDraft({ ...draft, windowDays: '8' }),
    /between 1 and 7 days/,
  );
  assert.match(
    validateDigestScheduleDraft({ ...draft, excludedCategories: ['spam'] }),
    /Unknown email category/,
  );
});

test('buildUpdateEmailSettingsPayload preserves extraction schedule and canonicalizes categories', () => {
  const payload = buildUpdateEmailSettingsPayload(baseSettings, draft);
  assert.deepEqual(payload, {
    digest: { enabled: true, frequency: 'every_n_hours', intervalHours: 4, time: '08:30' },
    extraction: { enabled: false, frequency: 'daily', intervalHours: 12, time: '21:00' },
    importance: { windowDays: 3, excludedCategories: ['social', 'ad'] },
  });
});

test('buildUpdateEmailSettingsPayload merges over the latest settings so the other card is not reverted', () => {
  const latest = {
    digest: { enabled: true, frequency: 'daily', intervalHours: 6, time: '07:00' },
    extraction: { enabled: true, frequency: 'every_n_hours', intervalHours: 3, time: '22:00' },
    importance: { windowDays: 5, excludedCategories: ['personal'] },
  };
  const payload = buildUpdateEmailSettingsPayload(latest, draft);
  assert.deepEqual(payload.extraction, latest.extraction);
  assert.deepEqual(payload.digest, {
    enabled: true,
    frequency: 'every_n_hours',
    intervalHours: 4,
    time: '08:30',
  });
  assert.deepEqual(payload.importance, {
    windowDays: 3,
    excludedCategories: ['social', 'ad'],
  });
});

test('emptyDigestMessage distinguishes today from past dates', () => {
  assert.equal(emptyDigestMessage('2026-12-18', '2026-12-18', true), 'No digest for today yet.');
  assert.equal(
    emptyDigestMessage('2026-12-17', '2026-12-18', false),
    'No digest for yesterday (2026-12-17).',
  );
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUpdateExtractionSettingsPayload,
  extractionScheduleDraftFromSettings,
  formatExtractionRunSummary,
  validateExtractionScheduleDraft,
} from '../src/features/email/extractionHelpers.ts';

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
};

test('extractionScheduleDraftFromSettings maps extraction schedule', () => {
  assert.deepEqual(extractionScheduleDraftFromSettings(baseSettings), {
    enabled: false,
    frequency: 'daily',
    intervalHours: '12',
    time: '21:00',
  });
});

test('validateExtractionScheduleDraft accepts valid drafts and rejects invalid values', () => {
  assert.equal(validateExtractionScheduleDraft(draft), null);
  assert.equal(
    validateExtractionScheduleDraft({ ...draft, frequency: 'weekly' }),
    'Frequency must be daily or every N hours.',
  );
  assert.match(validateExtractionScheduleDraft({ ...draft, intervalHours: '0' }), /between 1 and 24/);
  assert.match(validateExtractionScheduleDraft({ ...draft, intervalHours: '25' }), /between 1 and 24/);
  assert.match(validateExtractionScheduleDraft({ ...draft, intervalHours: '2.5' }), /whole number/);
  assert.equal(
    validateExtractionScheduleDraft({ ...draft, time: '8:30' }),
    'Time must be formatted as HH:mm.',
  );
  assert.equal(
    validateExtractionScheduleDraft({ ...draft, time: '24:00' }),
    'Time must be formatted as HH:mm.',
  );
});

test('buildUpdateExtractionSettingsPayload preserves digest and importance while updating extraction', () => {
  const payload = buildUpdateExtractionSettingsPayload(baseSettings, draft);
  assert.deepEqual(payload, {
    digest: { enabled: true, frequency: 'daily', intervalHours: 6, time: '07:00' },
    extraction: { enabled: true, frequency: 'every_n_hours', intervalHours: 4, time: '08:30' },
    importance: { windowDays: 2, excludedCategories: ['newsletter', 'social'] },
  });
});

test('buildUpdateExtractionSettingsPayload preserves latest digest and importance sections', () => {
  const latest = {
    digest: { enabled: true, frequency: 'every_n_hours', intervalHours: 3, time: '22:00' },
    extraction: { enabled: false, frequency: 'daily', intervalHours: 12, time: '21:00' },
    importance: { windowDays: 5, excludedCategories: ['personal'] },
  };
  const payload = buildUpdateExtractionSettingsPayload(latest, draft);
  assert.deepEqual(payload.digest, latest.digest);
  assert.deepEqual(payload.importance, latest.importance);
  assert.deepEqual(payload.extraction, {
    enabled: true,
    frequency: 'every_n_hours',
    intervalHours: 4,
    time: '08:30',
  });
});

test('formatExtractionRunSummary counts mailboxes, emails, and proposals with singular/plural labels', () => {
  assert.equal(
    formatExtractionRunSummary({
      mailboxesScanned: 1,
      emailsScanned: 1,
      proposalsCreated: 1,
      proposalIds: ['p-1'],
      errors: [],
    }),
    'Scanned 1 email in 1 mailbox; created 1 proposal.',
  );
  assert.equal(
    formatExtractionRunSummary({
      mailboxesScanned: 2,
      emailsScanned: 3,
      proposalsCreated: 0,
      proposalIds: [],
      errors: [],
    }),
    'Scanned 3 emails in 2 mailboxes; created 0 proposals.',
  );
});

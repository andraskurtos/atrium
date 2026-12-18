import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeEmailSettingsPayload,
  scheduleFromDraft,
  validateScheduleDraft,
} from '../src/features/email/scheduleHelpers.ts';

const latest = {
  digest: { enabled: true, frequency: 'every_n_hours', intervalHours: 3, time: '22:00' },
  extraction: { enabled: true, frequency: 'daily', intervalHours: 12, time: '06:15' },
  importance: { windowDays: 5, excludedCategories: ['personal', 'other'] },
};

test('validateScheduleDraft validates shared schedule fields', () => {
  assert.equal(
    validateScheduleDraft({
      enabled: true,
      frequency: 'daily',
      intervalHours: '6',
      time: '08:30',
    }),
    null,
  );
  assert.equal(
    validateScheduleDraft({
      enabled: true,
      frequency: 'weekly',
      intervalHours: '6',
      time: '08:30',
    }),
    'Frequency must be daily or every N hours.',
  );
  assert.match(
    validateScheduleDraft({
      enabled: true,
      frequency: 'every_n_hours',
      intervalHours: '25',
      time: '08:30',
    }),
    /between 1 and 24/,
  );
  assert.equal(
    validateScheduleDraft({
      enabled: true,
      frequency: 'daily',
      intervalHours: '6',
      time: '8:30',
    }),
    'Time must be formatted as HH:mm.',
  );
});

test('scheduleFromDraft parses interval hours and trims time', () => {
  assert.deepEqual(
    scheduleFromDraft({
      enabled: true,
      frequency: 'every_n_hours',
      intervalHours: ' 4 ',
      time: ' 08:30 ',
    }),
    { enabled: true, frequency: 'every_n_hours', intervalHours: 4, time: '08:30' },
  );
});

test('mergeEmailSettingsPayload overrides only the provided section and keeps latest others', () => {
  const payload = mergeEmailSettingsPayload(latest, {
    extraction: { enabled: false, frequency: 'daily', intervalHours: 6, time: '07:00' },
  });
  assert.deepEqual(payload.digest, latest.digest);
  assert.deepEqual(payload.importance, latest.importance);
  assert.deepEqual(payload.extraction, {
    enabled: false,
    frequency: 'daily',
    intervalHours: 6,
    time: '07:00',
  });
});

test('mergeEmailSettingsPayload overrides digest and importance while keeping latest extraction', () => {
  const payload = mergeEmailSettingsPayload(latest, {
    digest: { enabled: false, frequency: 'daily', intervalHours: 24, time: '23:00' },
    importance: { windowDays: 2, excludedCategories: ['newsletter'] },
  });
  assert.deepEqual(payload.extraction, latest.extraction);
  assert.deepEqual(payload.digest, {
    enabled: false,
    frequency: 'daily',
    intervalHours: 24,
    time: '23:00',
  });
  assert.deepEqual(payload.importance, {
    windowDays: 2,
    excludedCategories: ['newsletter'],
  });
});

test('mergeEmailSettingsPayload returns cloned sections that do not alias latest', () => {
  const payload = mergeEmailSettingsPayload(latest, {});
  assert.notEqual(payload.importance.excludedCategories, latest.importance.excludedCategories);
  assert.notEqual(payload.digest, latest.digest);
  payload.importance.excludedCategories.push('ad');
  assert.deepEqual(latest.importance.excludedCategories, ['personal', 'other']);
});

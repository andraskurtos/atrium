import type {
  EmailSchedule,
  EmailScheduleFrequency,
  EmailSettings,
  UpdateEmailSettingsPayload,
} from '../../types/email';

export const SCHEDULE_FREQUENCIES: EmailScheduleFrequency[] = ['daily', 'every_n_hours'];
export const MIN_SCHEDULE_INTERVAL_HOURS = 1;
export const MAX_SCHEDULE_INTERVAL_HOURS = 24;

export interface ScheduleDraft {
  enabled: boolean;
  frequency: EmailScheduleFrequency;
  intervalHours: string;
  time: string;
}

export function validateScheduleDraft(draft: ScheduleDraft): string | null {
  if (!SCHEDULE_FREQUENCIES.includes(draft.frequency)) {
    return 'Frequency must be daily or every N hours.';
  }

  const intervalRaw = draft.intervalHours.trim();
  if (!/^\d+$/.test(intervalRaw)) {
    return 'Interval hours must be a whole number between 1 and 24.';
  }
  const interval = Number.parseInt(intervalRaw, 10);
  if (interval < MIN_SCHEDULE_INTERVAL_HOURS || interval > MAX_SCHEDULE_INTERVAL_HOURS) {
    return 'Interval hours must be between 1 and 24.';
  }

  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.time.trim())) {
    return 'Time must be formatted as HH:mm.';
  }

  return null;
}

export function scheduleFromDraft(draft: ScheduleDraft): EmailSchedule {
  return {
    enabled: draft.enabled,
    frequency: draft.frequency,
    intervalHours: Number.parseInt(draft.intervalHours.trim(), 10),
    time: draft.time.trim(),
  };
}

export interface EmailSettingsUpdateOverrides {
  digest?: EmailSchedule;
  extraction?: EmailSchedule;
  importance?: UpdateEmailSettingsPayload['importance'];
}

/**
 * Merges a card's own settings section over the freshly fetched latest
 * settings so saving one card never clobbers another section.
 */
export function mergeEmailSettingsPayload(
  latest: EmailSettings,
  overrides: EmailSettingsUpdateOverrides,
): UpdateEmailSettingsPayload {
  return {
    digest: overrides.digest ? { ...overrides.digest } : { ...latest.digest },
    extraction: overrides.extraction ? { ...overrides.extraction } : { ...latest.extraction },
    importance: overrides.importance
      ? {
          windowDays: overrides.importance.windowDays,
          excludedCategories: [...overrides.importance.excludedCategories],
        }
      : {
          windowDays: latest.importance.windowDays,
          excludedCategories: [...latest.importance.excludedCategories],
        },
  };
}

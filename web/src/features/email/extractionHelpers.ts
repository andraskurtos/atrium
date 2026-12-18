import type {
  EmailExtractionRunResponse,
  EmailScheduleFrequency,
  EmailSettings,
  UpdateEmailSettingsPayload,
} from '../../types/email';

export const EXTRACTION_SCHEDULE_FREQUENCIES: EmailScheduleFrequency[] = ['daily', 'every_n_hours'];

export const MIN_EXTRACTION_INTERVAL_HOURS = 1;
export const MAX_EXTRACTION_INTERVAL_HOURS = 24;

export interface ExtractionScheduleDraft {
  enabled: boolean;
  frequency: EmailScheduleFrequency;
  intervalHours: string;
  time: string;
}

export function extractionScheduleDraftFromSettings(settings: EmailSettings): ExtractionScheduleDraft {
  return {
    enabled: settings.extraction.enabled,
    frequency: settings.extraction.frequency,
    intervalHours: String(settings.extraction.intervalHours),
    time: settings.extraction.time,
  };
}

export function validateExtractionScheduleDraft(draft: ExtractionScheduleDraft): string | null {
  if (!EXTRACTION_SCHEDULE_FREQUENCIES.includes(draft.frequency)) {
    return 'Frequency must be daily or every N hours.';
  }

  const intervalRaw = draft.intervalHours.trim();
  if (!/^\d+$/.test(intervalRaw)) {
    return 'Interval hours must be a whole number between 1 and 24.';
  }
  const interval = Number.parseInt(intervalRaw, 10);
  if (interval < MIN_EXTRACTION_INTERVAL_HOURS || interval > MAX_EXTRACTION_INTERVAL_HOURS) {
    return 'Interval hours must be between 1 and 24.';
  }

  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.time.trim())) {
    return 'Time must be formatted as HH:mm.';
  }

  return null;
}

export function buildUpdateExtractionSettingsPayload(
  settings: EmailSettings,
  draft: ExtractionScheduleDraft,
): UpdateEmailSettingsPayload {
  return {
    digest: { ...settings.digest },
    extraction: {
      enabled: draft.enabled,
      frequency: draft.frequency,
      intervalHours: Number.parseInt(draft.intervalHours.trim(), 10),
      time: draft.time.trim(),
    },
    importance: {
      windowDays: settings.importance.windowDays,
      excludedCategories: [...settings.importance.excludedCategories],
    },
  };
}

export function formatExtractionRunSummary(result: EmailExtractionRunResponse): string {
  const mailboxLabel = result.mailboxesScanned === 1 ? 'mailbox' : 'mailboxes';
  const emailLabel = result.emailsScanned === 1 ? 'email' : 'emails';
  const proposalLabel = result.proposalsCreated === 1 ? 'proposal' : 'proposals';
  return `Scanned ${result.emailsScanned} ${emailLabel} in ${result.mailboxesScanned} ${mailboxLabel}; created ${result.proposalsCreated} ${proposalLabel}.`;
}

import type {
  EmailExtractionRunResponse,
  EmailScheduleFrequency,
  EmailSettings,
  UpdateEmailSettingsPayload,
} from '../../types/email';
import {
  MAX_SCHEDULE_INTERVAL_HOURS,
  MIN_SCHEDULE_INTERVAL_HOURS,
  SCHEDULE_FREQUENCIES,
  mergeEmailSettingsPayload,
  scheduleFromDraft,
  validateScheduleDraft,
} from './scheduleHelpers.ts';

export const EXTRACTION_SCHEDULE_FREQUENCIES = SCHEDULE_FREQUENCIES;
export const MIN_EXTRACTION_INTERVAL_HOURS = MIN_SCHEDULE_INTERVAL_HOURS;
export const MAX_EXTRACTION_INTERVAL_HOURS = MAX_SCHEDULE_INTERVAL_HOURS;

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
  return validateScheduleDraft(draft);
}

export function buildUpdateExtractionSettingsPayload(
  settings: EmailSettings,
  draft: ExtractionScheduleDraft,
): UpdateEmailSettingsPayload {
  return mergeEmailSettingsPayload(settings, {
    extraction: scheduleFromDraft(draft),
  });
}

export function formatExtractionRunSummary(result: EmailExtractionRunResponse): string {
  const mailboxLabel = result.mailboxesScanned === 1 ? 'mailbox' : 'mailboxes';
  const emailLabel = result.emailsScanned === 1 ? 'email' : 'emails';
  const proposalLabel = result.proposalsCreated === 1 ? 'proposal' : 'proposals';
  return `Scanned ${result.emailsScanned} ${emailLabel} in ${result.mailboxesScanned} ${mailboxLabel}; created ${result.proposalsCreated} ${proposalLabel}.`;
}

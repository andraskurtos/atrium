export const DEFAULT_ALERT_LEAD_TIME_MINUTES = 30;
export const MIN_ALERT_LEAD_TIME_MINUTES = 1;
export const MAX_ALERT_LEAD_TIME_MINUTES = 10080;

export interface AlertLeadTimeOption {
  minutes: number;
  label: string;
}

export const CALENDAR_ALERT_LEAD_TIME_OPTIONS: readonly AlertLeadTimeOption[] = [
  { minutes: 5, label: '5 minutes before' },
  { minutes: 10, label: '10 minutes before' },
  { minutes: 15, label: '15 minutes before' },
  { minutes: 30, label: '30 minutes before' },
  { minutes: 60, label: '1 hour before' },
  { minutes: 120, label: '2 hours before' },
  { minutes: 1440, label: '1 day before' },
];

/**
 * Coerces a lead-time value into valid whole minutes (server bounds 1..10080,
 * default 30). Zero or negative lead times are unfireable and fall back to the default.
 */
export function normalizeAlertLeadTime(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_ALERT_LEAD_TIME_MINUTES;
  }
  const rounded = Math.round(value);
  if (rounded < MIN_ALERT_LEAD_TIME_MINUTES) {
    return DEFAULT_ALERT_LEAD_TIME_MINUTES;
  }
  if (rounded > MAX_ALERT_LEAD_TIME_MINUTES) {
    return MAX_ALERT_LEAD_TIME_MINUTES;
  }
  return rounded;
}

/** Preset options, plus a sorted custom entry when an event carries a non-preset lead time. */
export function alertLeadTimeOptionsFor(currentMinutes: number | null | undefined): AlertLeadTimeOption[] {
  const normalized = normalizeAlertLeadTime(currentMinutes);
  if (CALENDAR_ALERT_LEAD_TIME_OPTIONS.some((option) => option.minutes === normalized)) {
    return [...CALENDAR_ALERT_LEAD_TIME_OPTIONS];
  }
  return [...CALENDAR_ALERT_LEAD_TIME_OPTIONS, { minutes: normalized, label: `${normalized} minutes before` }]
    .sort((a, b) => a.minutes - b.minutes);
}

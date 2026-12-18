export interface NotifyIntRange {
  min: number;
  max: number;
}

export const NOTIFY_INTERVAL_HOURS: NotifyIntRange = { min: 1, max: 168 };
export const NOTIFY_HORIZON_DAYS: NotifyIntRange = { min: 1, max: 365 };

/**
 * Notification-related defaults spread into the app's initial preferences state so
 * App.tsx does not own the notify defaults block.
 */
export const DEFAULT_NOTIFICATION_PREFERENCES = {
  enablePushNotifications: false,
  notifyExamRisk: false,
  notifyStudyNext: false,
  notifyEmailDigest: false,
  notifyProposals: false,
  notifyEvents: false,
  notifyDeadlines: false,
  notifyIntervalHours: 24,
  notifyWindowStart: '08:00',
  notifyWindowEnd: '22:00',
  notifyExamHorizonDays: 14,
  notifyDeadlineHorizonDays: 7,
} as const;

/**
 * Parses a numeric settings input and clamps it into `range`.
 * Empty or non-integer input falls back to the last persisted value.
 */
export function clampNotifyInt(
  raw: string,
  range: NotifyIntRange,
  fallback: number,
): number {
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) return fallback;
  const parsed = Number.parseInt(trimmed, 10);
  if (parsed < range.min) return range.min;
  if (parsed > range.max) return range.max;
  return parsed;
}

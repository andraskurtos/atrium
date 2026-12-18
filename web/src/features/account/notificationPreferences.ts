export interface NotifyIntRange {
  min: number;
  max: number;
}

export const NOTIFY_INTERVAL_HOURS: NotifyIntRange = { min: 1, max: 168 };
export const NOTIFY_HORIZON_DAYS: NotifyIntRange = { min: 1, max: 365 };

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

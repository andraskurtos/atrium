export type TimeFormat = '24h' | '12h';

export interface DateKeyEvent {
  startAt: string;
  endAt: string;
  isAllDay: boolean;
}

/** Format a UTC Date into YYYY-MM-DD */
export function utcDateToKey(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Check if an event occurs on the given local YYYY-MM-DD date key */
export function eventOccursOnDateKey(evt: DateKeyEvent, dateKey: string): boolean {
  if (evt.isAllDay) {
    const startKey = evt.startAt.slice(0, 10);
    const endDate = new Date(evt.endAt);
    const inclusiveEndDate = new Date(
      Math.max(new Date(evt.startAt).getTime(), endDate.getTime() - 86_400_000),
    );
    const endKey = utcDateToKey(inclusiveEndDate);
    return dateKey >= startKey && dateKey <= endKey;
  }

  const [year, month, day] = dateKey.split('-').map(Number);
  const dayStartMs = new Date(year, month - 1, day, 0, 0, 0, 0).getTime();
  const dayEndMs = new Date(year, month - 1, day + 1, 0, 0, 0, 0).getTime();
  const evtStartMs = new Date(evt.startAt).getTime();
  const evtEndMs = new Date(evt.endAt).getTime();

  if (evtStartMs === evtEndMs) {
    return evtStartMs >= dayStartMs && evtStartMs < dayEndMs;
  }
  return evtStartMs < dayEndMs && evtEndMs > dayStartMs;
}

export interface ClockTimeOptions {
  hour?: '2-digit' | 'numeric';
  locale?: string | string[];
}

/** Format an ISO timestamp as a clock label respecting the 12h/24h preference */
export function formatClockTime(
  iso: string,
  timeFormat: TimeFormat = '24h',
  options: ClockTimeOptions = {},
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const formatter = new Intl.DateTimeFormat(options.locale ?? 'en-US', {
    hour: options.hour ?? '2-digit',
    minute: '2-digit',
    hour12: timeFormat === '12h',
  });
  return formatter.format(date);
}

/** Format an ISO timestamp using the browser locale, passing invalid input through */
export function formatDateTime(iso: string, locales?: string | string[]): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(locales);
}

/** Format an ISO timestamp relative to now (e.g. "Just now", "3h ago", or a short date) */
export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const diffSec = Math.round((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)}d ago`;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

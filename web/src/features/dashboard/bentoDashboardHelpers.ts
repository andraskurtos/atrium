import type { CalendarEvent } from '../../types/calendar';

function utcDateToKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function defaultEventOccursOnDateKey(evt: CalendarEvent, dateKey: string): boolean {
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

/**
 * Filter calendar events to only visible, non-cancelled events occurring on
 * `selectedDateKey`, sorted chronologically (all-day first, then by start time).
 */
export function filterSelectedDayTimelineEvents(
  events: CalendarEvent[],
  visibleCalendarIds: ReadonlySet<string>,
  selectedDateKey: string,
  occursOnDateKey: (evt: CalendarEvent, dateKey: string) => boolean = defaultEventOccursOnDateKey,
): CalendarEvent[] {
  return events
    .filter(
      (evt) =>
        evt.status !== 'cancelled' &&
        visibleCalendarIds.has(evt.calendarId) &&
        occursOnDateKey(evt, selectedDateKey),
    )
    .sort((a, b) => {
      if (a.isAllDay !== b.isAllDay) return a.isAllDay ? -1 : 1;
      if (a.isAllDay && b.isAllDay) return a.title.localeCompare(b.title);
      const startDiff = Date.parse(a.startAt) - Date.parse(b.startAt);
      if (startDiff !== 0) return startDiff;
      const endDiff = Date.parse(a.endAt) - Date.parse(b.endAt);
      if (endDiff !== 0) return endDiff;
      return a.title.localeCompare(b.title);
    });
}

export interface ChecklistProgressRingMetrics {
  completed: number;
  total: number;
  percent: number;
  circumference: number;
  dashOffset: number;
  label: string;
}

/**
 * Compute SVG progress ring geometry for Today's checklist completion.
 */
export function computeChecklistProgress(
  completed: number,
  total: number,
  radius = 16,
): ChecklistProgressRingMetrics {
  const safeTotal = Math.max(0, Math.floor(total));
  const safeCompleted = Math.max(0, Math.min(safeTotal, Math.floor(completed)));
  const circumference = 2 * Math.PI * radius;
  const ratio = safeTotal === 0 ? 0 : safeCompleted / safeTotal;
  const percent = Math.round(ratio * 100);
  const dashOffset = safeTotal === 0 ? circumference : circumference * (1 - ratio);

  return {
    completed: safeCompleted,
    total: safeTotal,
    percent,
    circumference,
    dashOffset,
    label: `${safeCompleted}/${safeTotal}`,
  };
}

/**
 * Returns true if a non-cancelled timed event is currently in progress at `nowMs`.
 */
export function isTimelineEventLive(evt: CalendarEvent, nowMs: number): boolean {
  if (evt.isAllDay || evt.status === 'cancelled') return false;
  const startMs = Date.parse(evt.startAt);
  const endMs = Date.parse(evt.endAt);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return false;
  return startMs <= nowMs && nowMs < endMs;
}

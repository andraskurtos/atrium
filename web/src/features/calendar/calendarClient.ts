import type {
  CalendarEvent,
  CalendarEventStatus,
  IcsImportSummary,
  RecurrenceScope,
  UserCalendar,
} from '../../types/atrium';
import { apiFetch, authenticatedRawFetch } from '../account/authClient.ts';
import { readThroughMirror } from '../offline/mirrorSync.ts';
import {
  canMutateEventOffline,
  createEventLocally,
  deleteEventLocally,
  OfflineMutationMissError,
  OfflineMutationUnsupportedError,
  updateEventLocally,
} from '../offline/optimisticMutations.ts';
import { readOutboxOperations } from '../offline/outbox.ts';
import {
  getActiveOfflineRepository,
  getActiveOfflineStorage,
  isOfflineMirrorSession,
  notifyOfflineLocalMutation,
  recordMirrorSync,
} from '../offline/runtime.ts';
import { formatClockTime, utcDateToKey } from '../../shared/lib/dateTime.ts';
import type { OfflineStorageAdapter } from '../offline/types.ts';

export const CALENDAR_COLOR_PALETTE = [
  '#c25438', // Terracotta
  '#2f6f55', // Pine
  '#3b6ea5', // Slate Blue
  '#b4691e', // Ochre
  '#7c4d9c', // Plum
  '#2d7d7d', // Teal
  '#a63f5b', // Berry
  '#5c6670', // Graphite
] as const;

export const WEEKDAY_CODES = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;
export type WeekdayCode = (typeof WEEKDAY_CODES)[number];

export type RecurrenceFrequency = 'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export type RecurrenceEndMode = 'NEVER' | 'UNTIL' | 'COUNT';

export interface RecurrenceFormState {
  freq: RecurrenceFrequency;
  interval: number;
  byDays: WeekdayCode[];
  endMode: RecurrenceEndMode;
  untilDate: string;
  count: number;
}

export interface CreateCalendarInput {
  name: string;
  description?: string;
  color?: string;
  timezone?: string;
  isDefault?: boolean;
  isVisible?: boolean;
}

export interface UpdateCalendarInput {
  name: string;
  description?: string;
  color?: string;
  timezone?: string;
  isDefault?: boolean;
  isVisible?: boolean;
}

export interface CreateEventInput {
  calendarId?: string;
  title: string;
  startAt: string;
  endAt: string;
  isAllDay?: boolean;
  location?: string | null;
  description?: string | null;
  timezone?: string | null;
  status?: CalendarEventStatus;
  recurrenceRule?: string | null;
  source?: string | null;
  alert?: boolean;
  alertLeadTime?: number;
}

export interface UpdateEventInput {
  calendarId: string;
  title: string;
  startAt: string;
  endAt: string;
  isAllDay?: boolean;
  location?: string | null;
  description?: string | null;
  timezone?: string | null;
  status?: CalendarEventStatus;
  recurrenceRule?: string | null;
  scope?: RecurrenceScope;
  occurrenceStartAt?: string | null;
  alert?: boolean;
  alertLeadTime?: number;
}

export async function listCalendars(): Promise<UserCalendar[]> {
  const repository = getActiveOfflineRepository();
  if (!repository) {
    return apiFetch<UserCalendar[]>('/api/calendars', { method: 'GET' });
  }
  return readThroughMirror({
    fetchOnline: () => apiFetch<UserCalendar[]>('/api/calendars', { method: 'GET' }),
    readMirror: () => repository.listCalendars(),
    saveMirror: async (fresh) => {
      await repository.saveCalendars(fresh);
      await recordMirrorSync(repository);
    },
    preferMirror: isOfflineMirrorSession(),
  });
}

export async function createCalendar(input: CreateCalendarInput): Promise<UserCalendar> {
  return apiFetch<UserCalendar>('/api/calendars', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateCalendar(
  id: string,
  input: UpdateCalendarInput,
): Promise<UserCalendar> {
  return apiFetch<UserCalendar>(`/api/calendars/${id}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function deleteCalendar(id: string): Promise<void> {
  return apiFetch<void>(`/api/calendars/${id}`, { method: 'DELETE' });
}

async function hasQueuedCalendarWork(
  storage: OfflineStorageAdapter,
): Promise<boolean> {
  const operations = await readOutboxOperations(storage);
  return operations.some((op) => op.entityType === 'calendarEvent');
}

function triggerLocalMutationSync(): void {
  void notifyOfflineLocalMutation().catch(() => undefined);
}

function hasRecurrenceRule(rule: string | null | undefined): boolean {
  return typeof rule === 'string' && rule.trim().length > 0;
}

export async function listEvents(params?: {
  from?: string;
  to?: string;
  calendarIds?: string[];
  visibleOnly?: boolean;
}): Promise<CalendarEvent[]> {
  const search = new URLSearchParams();
  if (params?.from) search.set('from', params.from);
  if (params?.to) search.set('to', params.to);
  if (params?.visibleOnly) search.set('visibleOnly', 'true');
  if (params?.calendarIds) {
    for (const id of params.calendarIds) {
      search.append('calendarId', id);
    }
  }
  const query = search.toString();
  const path = `/api/events${query ? `?${query}` : ''}`;
  const repository = getActiveOfflineRepository();
  if (!repository) {
    return apiFetch<CalendarEvent[]>(path, {
      method: 'GET',
    });
  }
  const storage = getActiveOfflineStorage();
  if (
    storage &&
    (isOfflineMirrorSession() || (await hasQueuedCalendarWork(storage)))
  ) {
    return repository.listEvents(params);
  }
  return readThroughMirror({
    fetchOnline: () =>
      apiFetch<CalendarEvent[]>(path, {
        method: 'GET',
      }),
    readMirror: () => repository.listEvents(params),
    saveMirror: async (fresh) => {
      await repository.saveEvents(fresh);
      await recordMirrorSync(repository);
    },
    preferMirror: isOfflineMirrorSession(),
  });
}

export async function createEvent(input: CreateEventInput): Promise<CalendarEvent> {
  const storage = getActiveOfflineStorage();
  if (storage && !hasRecurrenceRule(input.recurrenceRule)) {
    const created = await createEventLocally(storage, input);
    triggerLocalMutationSync();
    return created;
  }
  return apiFetch<CalendarEvent>('/api/events', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateEvent(
  id: string,
  input: UpdateEventInput,
): Promise<CalendarEvent> {
  const storage = getActiveOfflineStorage();
  if (storage && (await canMutateEventOffline(storage, id))) {
    try {
      const updated = await updateEventLocally(storage, id, input);
      triggerLocalMutationSync();
      return updated;
    } catch (err) {
      if (
        !(err instanceof OfflineMutationMissError) &&
        !(err instanceof OfflineMutationUnsupportedError)
      ) {
        throw err;
      }
    }
  }
  return apiFetch<CalendarEvent>(`/api/events/${id}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function deleteEvent(
  id: string,
  options?: { scope?: RecurrenceScope; occurrenceStartAt?: string | null },
): Promise<void> {
  const storage = getActiveOfflineStorage();
  const canDeleteOffline =
    (!options?.scope || options.scope === 'series') &&
    !options?.occurrenceStartAt;
  if (
    storage &&
    canDeleteOffline &&
    (await canMutateEventOffline(storage, id))
  ) {
    try {
      await deleteEventLocally(storage, id);
      triggerLocalMutationSync();
      return;
    } catch (err) {
      if (
        !(err instanceof OfflineMutationMissError) &&
        !(err instanceof OfflineMutationUnsupportedError)
      ) {
        throw err;
      }
    }
  }
  const search = new URLSearchParams();
  if (options?.scope) search.set('scope', options.scope);
  if (options?.occurrenceStartAt) {
    search.set('occurrenceStartAt', options.occurrenceStartAt);
  }
  const query = search.toString();
  return apiFetch<void>(`/api/events/${id}${query ? `?${query}` : ''}`, {
    method: 'DELETE',
  });
}

export async function importIcsToCalendar(
  calendarId: string,
  file: File,
): Promise<IcsImportSummary> {
  const form = new FormData();
  form.append('file', file);
  return apiFetch<IcsImportSummary>(`/api/calendars/${calendarId}/import/ics`, {
    method: 'POST',
    body: form,
  });
}

export async function importIcsAsNewCalendar(
  file: File,
  options?: { name?: string; color?: string },
): Promise<IcsImportSummary> {
  const form = new FormData();
  form.append('file', file);
  if (options?.name?.trim()) form.append('name', options.name.trim());
  if (options?.color?.trim()) form.append('color', options.color.trim());
  return apiFetch<IcsImportSummary>('/api/calendars/import/ics', {
    method: 'POST',
    body: form,
  });
}

export async function downloadCalendarIcs(
  calendarId: string,
  calendarName: string,
): Promise<void> {
  const response = await authenticatedRawFetch(`/api/calendars/${calendarId}/export/ics`, {
    method: 'GET',
  });
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeName =
    calendarName
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'calendar';
  link.href = url;
  link.download = `${safeName}.ics`;
  link.click();
  URL.revokeObjectURL(url);
}

/** Format a local Date into YYYY-MM-DD */
export function dateToKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Convert local YYYY-MM-DD + HH:MM into UTC ISO-8601 string */
export function localDateTimeToIso(dateKey: string, timeHHMM: string): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const [hour, minute] = (timeHHMM || '09:00').split(':').map(Number);
  return new Date(year, month - 1, day, hour || 0, minute || 0, 0, 0).toISOString();
}

/** Convert inclusive all-day start/end YYYY-MM-DD keys to exclusive UTC midnight ISO range */
export function allDayDatesToIsoRange(
  startDateKey: string,
  endDateKeyInclusive: string,
): { startAt: string; endAt: string } {
  const [sy, sm, sd] = startDateKey.split('-').map(Number);
  const [ey, em, ed] = (endDateKeyInclusive || startDateKey).split('-').map(Number);
  const startUtc = new Date(Date.UTC(sy, sm - 1, sd, 0, 0, 0));
  const endInclusiveUtc = new Date(Date.UTC(ey, em - 1, ed, 0, 0, 0));
  const endExclusiveUtc = new Date(
    Math.max(startUtc.getTime(), endInclusiveUtc.getTime()) + 86_400_000,
  );
  return {
    startAt: startUtc.toISOString(),
    endAt: endExclusiveUtc.toISOString(),
  };
}

/** Extract local YYYY-MM-DD and HH:MM from an event for form editing */
export function eventToFormFields(evt: CalendarEvent): {
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
} {
  const start = new Date(evt.startAt);
  const end = new Date(evt.endAt);
  if (evt.isAllDay) {
    const startDate = utcDateToKey(start);
    const inclusiveEnd = new Date(Math.max(start.getTime(), end.getTime() - 86_400_000));
    return {
      startDate,
      startTime: '09:00',
      endDate: utcDateToKey(inclusiveEnd),
      endTime: '10:00',
    };
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    startDate: dateToKey(start),
    startTime: `${pad(start.getHours())}:${pad(start.getMinutes())}`,
    endDate: dateToKey(end),
    endTime: `${pad(end.getHours())}:${pad(end.getMinutes())}`,
  };
}

/** Stable unique key for an event or expanded recurring occurrence */
export function eventInstanceKey(evt: CalendarEvent): string {
  return `${evt.id}:${evt.occurrenceStartAt ?? evt.startAt}`;
}

/** True if two timed events have overlapping time intervals */
export function eventsOverlap(a: CalendarEvent, b: CalendarEvent): boolean {
  if (eventInstanceKey(a) === eventInstanceKey(b) || a.isAllDay || b.isAllDay) return false;
  const aStart = new Date(a.startAt).getTime();
  const aEnd = new Date(a.endAt).getTime();
  const bStart = new Date(b.startAt).getTime();
  const bEnd = new Date(b.endAt).getTime();
  if (aStart === aEnd || bStart === bEnd) return aStart === bStart;
  return aStart < bEnd && bStart < aEnd;
}

/** Format event start time and end/duration labels respecting 12h/24h preference */
export function formatEventTimeLabels(
  evt: CalendarEvent,
  timeFormat: '24h' | '12h' = '24h',
): { primary: string; secondary: string } {
  if (evt.isAllDay) {
    return { primary: 'All day', secondary: '' };
  }

  const start = new Date(evt.startAt);
  const end = new Date(evt.endAt);
  const primary = formatClockTime(evt.startAt, timeFormat);
  const diffMinutes = Math.max(0, Math.round((end.getTime() - start.getTime()) / 60_000));
  if (diffMinutes === 0) {
    return { primary, secondary: '0m' };
  }
  if (diffMinutes < 60) {
    return { primary, secondary: `${diffMinutes}m` };
  }
  const hours = Math.floor(diffMinutes / 60);
  const rem = diffMinutes % 60;
  return {
    primary,
    secondary: rem > 0 ? `${hours}h ${rem}m` : `${hours}h`,
  };
}

/** Parse a duration string like "30m", "45m", "90m" into minutes */
export function parseDurationMinutes(duration: string): number {
  const match = duration.trim().match(/^(\d+)\s*m$/i);
  if (match) return Number(match[1]);
  const hrMatch = duration.trim().match(/^(\d+)\s*h$/i);
  if (hrMatch) return Number(hrMatch[1]) * 60;
  return 30;
}

const JS_DAY_TO_CODE: readonly WeekdayCode[] = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

const WEEKDAY_LABELS: Record<WeekdayCode, string> = {
  MO: 'Mo',
  TU: 'Tu',
  WE: 'We',
  TH: 'Th',
  FR: 'Fr',
  SA: 'Sa',
  SU: 'Su',
};

export function dateKeyToWeekdayCode(dateKey: string): WeekdayCode {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return JS_DAY_TO_CODE[dt.getDay()] ?? 'MO';
}

export function createDefaultRecurrenceState(startDateKey: string): RecurrenceFormState {
  return {
    freq: 'NONE',
    interval: 1,
    byDays: [dateKeyToWeekdayCode(startDateKey)],
    endMode: 'NEVER',
    untilDate: '',
    count: 10,
  };
}

export function parseRRuleString(
  rrule: string | null | undefined,
  fallbackDateKey: string,
): RecurrenceFormState {
  const base = createDefaultRecurrenceState(fallbackDateKey);
  if (!rrule || !rrule.trim()) return base;

  const cleaned = rrule.trim().replace(/^RRULE:/i, '');
  let freq: RecurrenceFrequency = 'NONE';
  let interval = 1;
  const byDays: WeekdayCode[] = [];
  let endMode: RecurrenceEndMode = 'NEVER';
  let untilDate = '';
  let count = 10;

  for (const part of cleaned.split(';')) {
    const [rawKey, rawVal] = part.split('=');
    if (!rawKey || !rawVal) continue;
    const key = rawKey.trim().toUpperCase();
    const val = rawVal.trim().toUpperCase();
    if (key === 'FREQ' && (val === 'DAILY' || val === 'WEEKLY' || val === 'MONTHLY' || val === 'YEARLY')) {
      freq = val;
    } else if (key === 'INTERVAL') {
      const parsed = Number.parseInt(val, 10);
      if (Number.isFinite(parsed) && parsed >= 1) interval = parsed;
    } else if (key === 'COUNT') {
      const parsed = Number.parseInt(val, 10);
      if (Number.isFinite(parsed) && parsed >= 1) {
        count = parsed;
        endMode = 'COUNT';
      }
    } else if (key === 'UNTIL') {
      const m = val.match(/^(\d{4})(\d{2})(\d{2})/);
      if (m) {
        untilDate = `${m[1]}-${m[2]}-${m[3]}`;
        endMode = 'UNTIL';
      }
    } else if (key === 'BYDAY') {
      for (const token of val.split(',')) {
        const code = token.trim().slice(-2) as WeekdayCode;
        if (WEEKDAY_CODES.includes(code) && !byDays.includes(code)) {
          byDays.push(code);
        }
      }
    }
  }

  return {
    freq,
    interval,
    byDays: byDays.length > 0 ? byDays : [dateKeyToWeekdayCode(fallbackDateKey)],
    endMode,
    untilDate,
    count,
  };
}

export function buildRRuleString(state: RecurrenceFormState): string | null {
  if (state.freq === 'NONE') return null;

  const parts: string[] = [`FREQ=${state.freq}`];
  const interval = Math.max(1, Math.min(1000, Math.floor(state.interval || 1)));
  if (interval > 1) {
    parts.push(`INTERVAL=${interval}`);
  }
  if (state.freq === 'WEEKLY' && state.byDays.length > 0) {
    const ordered = WEEKDAY_CODES.filter((d) => state.byDays.includes(d));
    if (ordered.length > 0) {
      parts.push(`BYDAY=${ordered.join(',')}`);
    }
  }
  if (state.endMode === 'COUNT') {
    const count = Math.max(1, Math.min(5000, Math.floor(state.count || 1)));
    parts.push(`COUNT=${count}`);
  } else if (state.endMode === 'UNTIL' && /^\d{4}-\d{2}-\d{2}$/.test(state.untilDate)) {
    const compact = state.untilDate.replaceAll('-', '');
    parts.push(`UNTIL=${compact}T235959Z`);
  }

  return parts.join(';');
}

export function formatRecurrenceSummary(rrule: string | null | undefined): string {
  if (!rrule) return 'Repeating series';
  const parsed = parseRRuleString(rrule, '2026-01-01');
  if (parsed.freq === 'NONE') return 'Repeating series';

  const unitMap: Record<Exclude<RecurrenceFrequency, 'NONE'>, [string, string]> = {
    DAILY: ['Daily', 'days'],
    WEEKLY: ['Weekly', 'weeks'],
    MONTHLY: ['Monthly', 'months'],
    YEARLY: ['Yearly', 'years'],
  };
  const [singular, plural] = unitMap[parsed.freq];
  const base = parsed.interval === 1 ? singular : `Every ${parsed.interval} ${plural}`;
  const extras: string[] = [];

  if (parsed.freq === 'WEEKLY' && rrule.toUpperCase().includes('BYDAY=')) {
    extras.push(parsed.byDays.map((d) => WEEKDAY_LABELS[d]).join(', '));
  }
  if (parsed.endMode === 'COUNT') {
    extras.push(`${parsed.count} times`);
  } else if (parsed.endMode === 'UNTIL' && parsed.untilDate) {
    extras.push(`until ${parsed.untilDate}`);
  }

  return extras.length > 0 ? `${base} · ${extras.join(' · ')}` : base;
}


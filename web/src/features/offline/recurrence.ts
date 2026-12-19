/**
 * Pure client-side recurrence expansion mirroring the server RRuleExpander
 * subset (FREQ DAILY/WEEKLY/MONTHLY/YEARLY, INTERVAL, COUNT, UNTIL, BYDAY,
 * BYMONTHDAY, WKST accepted/ignored). Used by the offline mirror so recurring
 * calendar events stay readable without a connection.
 */

export interface ParsedRecurrenceRule {
  frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  interval: number;
  count: number | null;
  untilMs: number | null;
  byDays: number[];
  byMonthDay: number | null;
}

export interface RecurrenceMasterLike {
  startAt: string;
  endAt: string;
  isAllDay?: boolean | null;
  timezone?: string | null;
  recurrenceRule: string | null | undefined;
}

export interface RecurrenceRange {
  from?: string | null;
  to?: string | null;
}

export interface ExpandedOccurrence {
  startAt: string;
  endAt: string;
  occurrenceStartAt: string;
}

const MAX_CANDIDATE_ITERATIONS = 50_000;
const DEFAULT_MAX_OCCURRENCES = 500;
const DAY_MS = 86_400_000;

const SUPPORTED_FREQUENCIES = new Set(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']);

const WEEKDAY_CODES: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

function parseUntilMs(raw: string): number | null {
  const value = raw.trim().toUpperCase();
  let match = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  if (match) {
    const [, y, m, d] = match;
    return Date.UTC(Number(y), Number(m) - 1, Number(d), 23, 59, 59);
  }
  match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?Z$/.exec(value);
  if (match) {
    const [, y, m, d, hh, mm, ss] = match;
    return Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss ?? '0'));
  }
  return null;
}

export function parseRecurrenceRule(rrule: string | null | undefined): ParsedRecurrenceRule | null {
  if (!rrule || !rrule.trim()) return null;
  let trimmed = rrule.trim();
  if (/^RRULE:/i.test(trimmed)) {
    trimmed = trimmed.slice(6).trim();
  }

  let frequency: ParsedRecurrenceRule['frequency'] | null = null;
  let interval = 1;
  let count: number | null = null;
  let untilMs: number | null = null;
  const byDays: number[] = [];
  let byMonthDay: number | null = null;

  for (const rawPart of trimmed.split(';')) {
    const part = rawPart.trim();
    if (!part) continue;
    const eq = part.indexOf('=');
    if (eq <= 0 || eq === part.length - 1) return null;
    const key = part.slice(0, eq).trim().toUpperCase();
    const value = part.slice(eq + 1).trim();
    switch (key) {
      case 'FREQ': {
        const upper = value.toUpperCase();
        if (!SUPPORTED_FREQUENCIES.has(upper)) return null;
        frequency = upper as ParsedRecurrenceRule['frequency'];
        break;
      }
      case 'INTERVAL': {
        if (!/^\d+$/.test(value)) return null;
        const parsed = Number.parseInt(value, 10);
        if (parsed < 1 || parsed > 1000) return null;
        interval = parsed;
        break;
      }
      case 'COUNT': {
        if (!/^\d+$/.test(value)) return null;
        const parsed = Number.parseInt(value, 10);
        if (parsed < 1 || parsed > 5000) return null;
        count = parsed;
        break;
      }
      case 'UNTIL': {
        const parsed = parseUntilMs(value);
        if (parsed === null) return null;
        untilMs = parsed;
        break;
      }
      case 'BYDAY': {
        for (const rawToken of value.split(',')) {
          const token = rawToken.trim().toUpperCase();
          if (!token) continue;
          if (token.length !== 2) return null; // positional BYDAY unsupported
          const code = token.slice(-2);
          const day = WEEKDAY_CODES[code];
          if (day === undefined) return null;
          if (!byDays.includes(day)) byDays.push(day);
        }
        break;
      }
      case 'BYMONTHDAY': {
        if (!/^\d+$/.test(value)) return null;
        const parsed = Number.parseInt(value, 10);
        if (parsed < 1 || parsed > 31) return null;
        byMonthDay = parsed;
        break;
      }
      case 'WKST':
        // Accepted standard RFC 5545 parameter; server ignores it as well.
        break;
      default:
        return null;
    }
  }

  if (!frequency) return null;
  if (byDays.length > 0 && frequency !== 'WEEKLY') return null;
  if (byMonthDay !== null && frequency !== 'MONTHLY') return null;

  return { frequency, interval, count, untilMs, byDays, byMonthDay };
}

interface WallClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
}

function utcParts(ms: number): WallClock {
  const date = new Date(ms);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
    second: date.getUTCSeconds(),
    millisecond: date.getUTCMilliseconds(),
  };
}

function resolveTimeZone(timezone: string | null | undefined): string | null {
  if (!timezone || !timezone.trim() || timezone.trim().toUpperCase() === 'UTC') {
    return null;
  }
  const candidate = timezone.trim();
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(0);
    return candidate;
  } catch {
    return null;
  }
}

function timeZoneParts(ms: number, timeZone: string): WallClock {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = formatter.formatToParts(new Date(ms));
  const read = (type: string): number => {
    const found = parts.find((part) => part.type === type)?.value;
    return found ? Number.parseInt(found, 10) : 0;
  };
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour'),
    minute: read('minute'),
    second: read('second'),
    millisecond: ((ms % 1000) + 1000) % 1000,
  };
}

function timeZoneOffsetMs(ms: number, timeZone: string): number {
  const parts = timeZoneParts(ms, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - Math.floor(ms / 1000) * 1000;
}

function wallToUtcMs(wall: WallClock, timeZone: string | null): number {
  const naive = Date.UTC(
    wall.year,
    wall.month - 1,
    wall.day,
    wall.hour,
    wall.minute,
    wall.second,
    wall.millisecond,
  );
  if (!timeZone) return naive;
  let offset = timeZoneOffsetMs(naive, timeZone);
  let candidate = naive - offset;
  const secondOffset = timeZoneOffsetMs(candidate, timeZone);
  if (secondOffset !== offset) {
    offset = secondOffset;
    candidate = naive - offset;
  }
  return candidate;
}

interface DateOnlyParts {
  year: number;
  month: number;
  day: number;
}

function dateFromUtcMs(ms: number): DateOnlyParts {
  const parts = utcParts(ms);
  return { year: parts.year, month: parts.month, day: parts.day };
}

function dateOrdinal(parts: DateOnlyParts): number {
  return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / DAY_MS);
}

function dateFromOrdinal(ordinal: number): DateOnlyParts {
  const ms = ordinal * DAY_MS;
  return dateFromUtcMs(ms);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function dayOfWeek(parts: DateOnlyParts): number {
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
}

function* generateDailyDates(start: DateOnlyParts, interval: number): Generator<DateOnlyParts> {
  let ordinal = dateOrdinal(start);
  while (true) {
    const date = dateFromOrdinal(ordinal);
    if (date.year > 9998) return;
    yield date;
    ordinal += interval;
  }
}

function* generateWeeklyDates(
  start: DateOnlyParts,
  interval: number,
  byDays: number[],
): Generator<DateOnlyParts> {
  const targetDays = byDays.length > 0 ? byDays : [dayOfWeek(start)];
  const mondayOffset = (dayOfWeek(start) + 6) % 7;
  const startOrdinal = dateOrdinal(start);
  let weekMonday = startOrdinal - mondayOffset;
  const offsets = Array.from(new Set(targetDays.map((day) => (day + 6) % 7))).sort(
    (a, b) => a - b,
  );

  while (true) {
    const mondayDate = dateFromOrdinal(weekMonday);
    if (mondayDate.year > 9998) return;
    for (const offset of offsets) {
      const candidate = dateFromOrdinal(weekMonday + offset);
      if (candidate.year > 9998) return;
      if (dateOrdinal(candidate) >= startOrdinal) {
        yield candidate;
      }
    }
    weekMonday += interval * 7;
  }
}

function* generateMonthlyDates(
  start: DateOnlyParts,
  interval: number,
  byMonthDay: number | null,
): Generator<DateOnlyParts> {
  const targetDay = byMonthDay ?? start.day;
  let year = start.year;
  let month = start.month;
  const startOrdinal = dateOrdinal(start);

  while (year <= 9998) {
    if (targetDay <= daysInMonth(year, month)) {
      const candidate = { year, month, day: targetDay };
      if (dateOrdinal(candidate) >= startOrdinal) {
        yield candidate;
      }
    }
    const totalMonths = year * 12 + (month - 1) + interval;
    const nextYear = Math.floor(totalMonths / 12);
    const nextMonth = (totalMonths % 12) + 1;
    if (nextYear > 9998) return;
    year = nextYear;
    month = nextMonth;
  }
}

function* generateYearlyDates(
  start: DateOnlyParts,
  interval: number,
): Generator<DateOnlyParts> {
  let year = start.year;
  while (year <= 9998) {
    if (start.day <= daysInMonth(year, start.month)) {
      yield { year, month: start.month, day: start.day };
    }
    year += interval;
  }
}

export function expandRecurrenceOccurrences(
  master: RecurrenceMasterLike,
  range: RecurrenceRange,
  maxOccurrences = DEFAULT_MAX_OCCURRENCES,
): ExpandedOccurrence[] {
  const rule = parseRecurrenceRule(master.recurrenceRule);
  if (!rule) return [];
  const masterStartMs = Date.parse(master.startAt);
  const masterEndMs = Date.parse(master.endAt);
  if (Number.isNaN(masterStartMs) || Number.isNaN(masterEndMs)) return [];
  const fromMs = range.from ? Date.parse(range.from) : null;
  const toMs = range.to ? Date.parse(range.to) : null;
  if ((fromMs !== null && Number.isNaN(fromMs)) || (toMs !== null && Number.isNaN(toMs))) {
    return [];
  }
  const durationMs = masterEndMs >= masterStartMs ? masterEndMs - masterStartMs : 0;
  const isAllDay = Boolean(master.isAllDay);
  const timeZone = isAllDay ? null : resolveTimeZone(master.timezone);

  const localStart = isAllDay || !timeZone
    ? utcParts(masterStartMs)
    : timeZoneParts(masterStartMs, timeZone);
  const startDate: DateOnlyParts = {
    year: localStart.year,
    month: localStart.month,
    day: localStart.day,
  };
  const wallTime = {
    hour: localStart.hour,
    minute: localStart.minute,
    second: localStart.second,
    millisecond: localStart.millisecond,
  };

  let candidates: Generator<DateOnlyParts>;
  switch (rule.frequency) {
    case 'DAILY':
      candidates = generateDailyDates(startDate, rule.interval);
      break;
    case 'WEEKLY':
      candidates = generateWeeklyDates(startDate, rule.interval, rule.byDays);
      break;
    case 'MONTHLY':
      candidates = generateMonthlyDates(startDate, rule.interval, rule.byMonthDay);
      break;
    case 'YEARLY':
      candidates = generateYearlyDates(startDate, rule.interval);
      break;
  }

  const results: ExpandedOccurrence[] = [];
  let totalGenerated = 0;
  let iterations = 0;
  for (const date of candidates) {
    iterations += 1;
    if (iterations > MAX_CANDIDATE_ITERATIONS) break;

    const occStartMs = isAllDay
      ? Date.UTC(date.year, date.month - 1, date.day)
      : wallToUtcMs({ ...date, ...wallTime }, timeZone);
    if (occStartMs < masterStartMs) continue;
    if (rule.untilMs !== null && occStartMs > rule.untilMs) break;

    totalGenerated += 1;
    if (rule.count !== null && totalGenerated > rule.count) break;

    if (toMs !== null && occStartMs >= toMs) break;

    const occEndMs = occStartMs + durationMs;
    const overlapsWindow =
      fromMs === null ||
      occEndMs > fromMs ||
      (occStartMs === occEndMs && occStartMs >= fromMs);
    if (overlapsWindow) {
      const startIso = new Date(occStartMs).toISOString();
      results.push({
        startAt: startIso,
        endAt: new Date(occEndMs).toISOString(),
        occurrenceStartAt: startIso,
      });
      if (results.length >= maxOccurrences) break;
    }
  }

  return results;
}

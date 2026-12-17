import { dateToKey } from '../calendar/calendarClient';
import type {
  UniversityActivityItem,
  UniversityAttendanceStatus,
} from '../../types/atrium';

export const ATTENDANCE_STATUSES: readonly UniversityAttendanceStatus[] = [
  'pending',
  'attended',
  'missed',
  'excused',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function addMinutesToTime(timeHHMM: string, minutesToAdd: number): string {
  const [h, m] = timeHHMM.split(':').map(Number);
  const total = ((h || 0) * 60 + (m || 0) + minutesToAdd) % (24 * 60);
  const nextH = Math.floor(total / 60);
  const nextM = total % 60;
  return `${pad2(nextH)}:${pad2(nextM)}`;
}

export function itemScheduleToForm(
  item: UniversityActivityItem,
  fallbackDateKey: string,
): {
  hasSchedule: boolean;
  isAllDay: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  location: string;
} {
  if (!item.startAt) {
    return {
      hasSchedule: false,
      isAllDay: false,
      startDate: fallbackDateKey,
      startTime: '10:00',
      endDate: fallbackDateKey,
      endTime: '11:30',
      location: item.location ?? '',
    };
  }
  const start = new Date(item.startAt);
  const end = new Date(item.endAt ?? item.startAt);
  if (item.isAllDay) {
    const startDate = item.startAt.slice(0, 10);
    const incEnd = new Date(
      Math.max(start.getTime(), end.getTime() - 86_400_000),
    );
    const endDate = `${incEnd.getUTCFullYear()}-${pad2(incEnd.getUTCMonth() + 1)}-${pad2(incEnd.getUTCDate())}`;
    return {
      hasSchedule: true,
      isAllDay: true,
      startDate,
      startTime: '10:00',
      endDate,
      endTime: '11:30',
      location: item.location ?? '',
    };
  }
  return {
    hasSchedule: true,
    isAllDay: false,
    startDate: dateToKey(start),
    startTime: `${pad2(start.getHours())}:${pad2(start.getMinutes())}`,
    endDate: dateToKey(end),
    endTime: `${pad2(end.getHours())}:${pad2(end.getMinutes())}`,
    location: item.location ?? '',
  };
}

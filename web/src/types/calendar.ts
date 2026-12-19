export type CalendarEventStatus = 'confirmed' | 'tentative' | 'cancelled';

export type RecurrenceScope = 'single' | 'series';

export interface UserCalendar {
  id: string;
  name: string;
  description: string;
  color: string;
  timezone: string;
  isDefault: boolean;
  isVisible: boolean;
  module?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CalendarEvent {
  id: string;
  calendarId: string;
  calendarName: string;
  calendarColor: string;
  title: string;
  description: string | null;
  location: string | null;
  /** UTC ISO-8601 timestamp */
  startAt: string;
  /** UTC ISO-8601 timestamp */
  endAt: string;
  isAllDay: boolean;
  timezone: string | null;
  status: CalendarEventStatus;
  externalUid: string | null;
  recurrenceRule: string | null;
  source: string | null;
  createdAt: string;
  updatedAt: string;
  seriesMasterId: string | null;
  occurrenceStartAt: string | null;
  isRecurring: boolean;
  isRecurrenceException: boolean;
  isRecurrenceExceptionDeleted?: boolean;
  alert: boolean;
  /** Minutes before start; defaults to 30. */
  alertLeadTime: number;
  version?: number;
  universityActivityItemId?: string | null;
  hasNote?: boolean;
  artifactCount?: number;
}

export interface IcsImportSummary {
  calendar: UserCalendar;
  importedCount: number;
  updatedCount: number;
  skippedCount: number;
  warnings: string[];
  events: CalendarEvent[];
}

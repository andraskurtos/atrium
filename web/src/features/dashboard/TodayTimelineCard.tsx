import { useMemo } from 'react';
import type { CalendarEvent, PendingNoteTarget, UserCalendar } from '../../types/atrium';
import { eventInstanceKey, eventOccursOnDateKey } from '../calendar/calendarClient';
import {
  filterSelectedDayTimelineEvents,
  isTimelineEventLive,
} from './bentoDashboardHelpers';

interface TodayTimelineCardProps {
  selectedDateKey: string;
  selectedDateLabel: string;
  isToday: boolean;
  nowMs: number;
  calendars: UserCalendar[];
  events: CalendarEvent[];
  timeFormat?: '24h' | '12h';
  onOpenCalendarExpanded: () => void;
  onOpenLinkedNote: (target: PendingNoteTarget) => void;
}

function formatEventTime(iso: string, timeFormat: '24h' | '12h'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], {
    hour: timeFormat === '12h' ? 'numeric' : '2-digit',
    minute: '2-digit',
    hour12: timeFormat === '12h',
  });
}

export function TodayTimelineCard({
  selectedDateKey,
  selectedDateLabel,
  isToday,
  nowMs,
  calendars,
  events,
  timeFormat = '24h',
  onOpenCalendarExpanded,
  onOpenLinkedNote,
}: TodayTimelineCardProps) {
  const calendarById = useMemo(
    () => new Map(calendars.map((c) => [c.id, c])),
    [calendars],
  );

  const visibleCalendarIds = useMemo(
    () => new Set(calendars.filter((c) => c.isVisible).map((c) => c.id)),
    [calendars],
  );

  const dayEvents = useMemo(
    () =>
      filterSelectedDayTimelineEvents(
        events,
        visibleCalendarIds,
        selectedDateKey,
        eventOccursOnDateKey,
      ),
    [events, visibleCalendarIds, selectedDateKey],
  );

  return (
    <section className="today-timeline-section" aria-labelledby="today-timeline-heading">
      <div className="today-timeline-header">
        <h2 id="today-timeline-heading" className="kicker">
          {isToday ? "Today's Timeline" : `${selectedDateLabel} Timeline`}
        </h2>
        <button
          type="button"
          className="btn btn-ghost btn-xs"
          onClick={onOpenCalendarExpanded}
        >
          Schedule
        </button>
      </div>

      {dayEvents.length === 0 ? (
        <p className="meta-text today-timeline-empty">
          No events scheduled for {isToday ? 'today' : selectedDateLabel}.
        </p>
      ) : (
        <ol className="today-timeline-list">
          {dayEvents.map((evt) => {
            const cal = calendarById.get(evt.calendarId);
            const isLive = isToday && isTimelineEventLive(evt, nowMs);
            const timeLabel = evt.isAllDay
              ? 'All day'
              : formatEventTime(evt.startAt, timeFormat);
            const masterId = evt.seriesMasterId ?? evt.id;
            const occStart = evt.isRecurring
              ? evt.occurrenceStartAt ?? evt.startAt
              : null;

            return (
              <li
                key={eventInstanceKey(evt)}
                className={`today-timeline-item ${isLive ? 'is-live' : ''}`}
              >
                <button
                  type="button"
                  className="today-timeline-row-btn"
                  onClick={() => {
                    if (evt.universityActivityItemId) {
                      onOpenLinkedNote({
                        kind: 'university_item',
                        universityActivityItemId: evt.universityActivityItemId,
                      });
                    } else {
                      onOpenLinkedNote({
                        kind: 'calendar_event',
                        calendarEventId: masterId,
                        occurrenceStartAt: occStart,
                      });
                    }
                  }}
                  title={`Open notes for ${evt.title}`}
                >
                  <span className="today-timeline-time mono-num">{timeLabel}</span>
                  <span
                    className={`today-timeline-dot ${isLive ? 'is-live' : ''}`}
                    style={
                      !isLive && cal?.color
                        ? { backgroundColor: cal.color }
                        : undefined
                    }
                    aria-hidden="true"
                  />
                  <span className="today-timeline-content">
                    <span className="today-timeline-title">{evt.title}</span>
                    {evt.location && (
                      <span className="today-timeline-meta meta-text">
                        {evt.location}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

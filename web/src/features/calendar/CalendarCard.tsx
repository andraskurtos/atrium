import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  formatMonthYear,
  formatShortDate,
  parseDateKey,
} from '../../data/mockData';
import {
  allDayDatesToIsoRange,
  buildRRuleString,
  CALENDAR_COLOR_PALETTE,
  createDefaultRecurrenceState,
  dateKeyToWeekdayCode,
  eventInstanceKey,
  eventsOverlap,
  eventToFormFields,
  formatEventTimeLabels,
  formatRecurrenceSummary,
  localDateTimeToIso,
  parseRRuleString,
  WEEKDAY_CODES,
  type CreateCalendarInput,
  type CreateEventInput,
  type RecurrenceEndMode,
  type RecurrenceFormState,
  type RecurrenceFrequency,
  type UpdateEventInput,
  type WeekdayCode,
} from './calendarClient';
import {
  DEFAULT_ALERT_LEAD_TIME_MINUTES,
  normalizeAlertLeadTime,
} from './calendarAlertHelpers';
import { EventAlertField } from './EventAlertField';
import {
  deleteAttachment,
  downloadAttachment,
  formatFileSize,
  listAttachments,
  uploadAttachment,
} from '../notes/attachmentsClient';
import { useNativeDialog } from '../../shared/hooks/useNativeDialog';
import { useConfirmTarget } from '../../shared/hooks/useConfirmTarget';
import { InlineConfirm } from '../../shared/components/InlineConfirm';
import { eventOccursOnDateKey } from '../../shared/lib/dateTime';
import type {
  AttachmentSummary,
  CalendarEvent,
  PendingNoteTarget,
  RecurrenceScope,
  UserCalendar,
} from '../../types/atrium';
import {
  CalendarIcon,
  CloseIcon,
  DownloadIcon,
  ExpandIcon,
  PlusIcon,
  UploadIcon,
} from '../../shared/components/Icons';
import { TimeInput } from '../../shared/components/TimeInput';
import { SegmentedToggle } from '../../shared/components/SegmentedToggle';
import { buildMonthGrid, shiftMonth } from './calendarGridHelpers';
import { CalendarMonthGrid } from './CalendarMonthGrid';
import {
  CalendarExpandedHeader,
  CalendarMonthNav,
} from './CalendarExpandedShell';
import { errorMessage } from '../../shared/lib/errorMessage';
import { ProposalBadge } from '../email/ProposalBadge';
import {
  buildPendingProposalIndex,
  pendingProposalsFor,
} from '../email/proposalHelpers';
import type { ProposalRecord } from '../../types/email';
import { useOfflineStatus } from '../offline/OfflineStatus';
import { NeedsConnectionNotice } from '../offline/OfflineFeatureGate';
import {
  canCreateCalendarEvent,
  canEditCalendarEvent,
  canImportIcs,
  needsConnectionMessage,
} from '../offline/offlineScope';
import { SyncStatusBadge } from '../offline/SyncStatusBadge';
interface CalendarCardProps {
  todayKey: string;
  selectedDateKey: string;
  calendars: UserCalendar[];
  events: CalendarEvent[];
  loading: boolean;
  isExpandedOpen: boolean;
  weekStartsOn?: 'monday' | 'sunday';
  timeFormat?: '24h' | '12h';
  onSelectDate: (dateKey: string) => void;
  onViewYearChange?: (year: number) => void;
  onCreateCalendar: (input: CreateCalendarInput) => Promise<void>;
  onToggleCalendarVisibility: (calendar: UserCalendar) => Promise<void>;
  onDeleteCalendar: (id: string) => Promise<void>;
  onCreateEvent: (input: CreateEventInput) => Promise<void>;
  onUpdateEvent: (id: string, input: UpdateEventInput) => Promise<void>;
  onDeleteEvent: (
    evt: CalendarEvent,
    scope: RecurrenceScope,
  ) => Promise<void>;
  onImportIcs: (file: File, targetCalendarId: string) => Promise<void>;
  onExportIcs: (calendar: UserCalendar) => Promise<void>;
  onToggleExpanded: (open: boolean) => void;
  onOpenLinkedNote?: (target: PendingNoteTarget) => void;
  pendingProposals: ProposalRecord[];
  onApproveProposal: (id: string) => Promise<void>;
  onRejectProposal: (id: string) => Promise<void>;
  pendingEventIds?: ReadonlySet<string>;
  conflictedEventIds?: ReadonlySet<string>;
  onResolveConflict?: (eventId: string) => void;
}

export function CalendarCard({
  todayKey,
  selectedDateKey,
  calendars,
  events,
  loading,
  isExpandedOpen,
  weekStartsOn = 'monday',
  timeFormat = '24h',
  onSelectDate,
  onViewYearChange,
  onCreateCalendar,
  onToggleCalendarVisibility,
  onDeleteCalendar,
  onCreateEvent,
  onUpdateEvent,
  onDeleteEvent,
  onImportIcs,
  onExportIcs,
  onToggleExpanded,
  onOpenLinkedNote,
  pendingProposals,
  onApproveProposal,
  onRejectProposal,
  pendingEventIds,
  conflictedEventIds,
  onResolveConflict,
}: CalendarCardProps) {
  const { isOffline } = useOfflineStatus();
  const selectedDate = parseDateKey(selectedDateKey);
  const [viewYear, setViewYear] = useState(selectedDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(selectedDate.getMonth());
  const [editingEventRefObj, setEditingEventRefObj] =
    useState<CalendarEvent | null>(null);
  const [editingEventArtifacts, setEditingEventArtifacts] = useState<
    AttachmentSummary[]
  >([]);
  const [uploadingEventArtifact, setUploadingEventArtifact] = useState(false);
  const eventArtifactInputRef = useRef<HTMLInputElement | null>(null);

  // Event form state (shared between create and edit)
  const [showEventForm, setShowEventForm] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [editingIsRecurring, setEditingIsRecurring] = useState(false);
  const [editingOccurrenceStartAt, setEditingOccurrenceStartAt] = useState<string | null>(null);
  const [editScope, setEditScope] = useState<RecurrenceScope>('single');
  const eventDeleteConfirm = useConfirmTarget<string>();
  const [eventTitle, setEventTitle] = useState('');
  const [eventCalendarId, setEventCalendarId] = useState('');
  const [eventIsAllDay, setEventIsAllDay] = useState(false);
  const [eventAlert, setEventAlert] = useState(false);
  const [eventAlertLeadTime, setEventAlertLeadTime] = useState(
    DEFAULT_ALERT_LEAD_TIME_MINUTES,
  );
  const [eventStartDate, setEventStartDate] = useState(selectedDateKey);
  const [eventStartTime, setEventStartTime] = useState('09:30');
  const [eventEndDate, setEventEndDate] = useState(selectedDateKey);
  const [eventEndTime, setEventEndTime] = useState('10:15');
  const [eventLocation, setEventLocation] = useState('');
  const [eventDescription, setEventDescription] = useState('');
  const [recurrence, setRecurrence] = useState<RecurrenceFormState>(() =>
    createDefaultRecurrenceState(selectedDateKey),
  );
  const [eventError, setEventError] = useState<string | null>(null);
  const [eventSaving, setEventSaving] = useState(false);

  // Calendar creation form state
  const [showNewCalendarForm, setShowNewCalendarForm] = useState(false);
  const [mobileChipsOpen, setMobileChipsOpen] = useState(false);
  const [mobileManagerOpen, setMobileManagerOpen] = useState(false);
  const calendarDeleteConfirm = useConfirmTarget<string>();
  const [calName, setCalName] = useState('');
  const [calDescription, setCalDescription] = useState('');
  const [calColor, setCalColor] = useState<string>(CALENDAR_COLOR_PALETTE[1]);
  const [calError, setCalError] = useState<string | null>(null);
  const [calSaving, setCalSaving] = useState(false);

  // ICS import state
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [importTarget, setImportTarget] = useState<string>('new');
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const icsInputRef = useRef<HTMLInputElement | null>(null);

  const { dialogRef, dialogProps } = useNativeDialog({
    isOpen: isExpandedOpen,
    onClose: () => onToggleExpanded(false),
  });

  const defaultCalendarId = useMemo(
    () => calendars.find((c) => c.isDefault)?.id ?? calendars[0]?.id ?? '',
    [calendars],
  );

  useEffect(() => {
    if (!eventCalendarId && defaultCalendarId) {
      setEventCalendarId(defaultCalendarId);
    }
  }, [defaultCalendarId, eventCalendarId]);

  useEffect(() => {
    onViewYearChange?.(viewYear);
  }, [onViewYearChange, viewYear]);

  useEffect(() => {
    const parsed = parseDateKey(selectedDateKey);
    setViewYear(parsed.getFullYear());
    setViewMonth(parsed.getMonth());
    if (!editingEventId) {
      setEventStartDate(selectedDateKey);
      setEventEndDate(selectedDateKey);
      setRecurrence((prev) =>
        prev.freq === 'NONE'
          ? createDefaultRecurrenceState(selectedDateKey)
          : prev,
      );
    }
  }, [selectedDateKey, editingEventId]);

  const visibleCalendarIds = useMemo(
    () => new Set(calendars.filter((c) => c.isVisible).map((c) => c.id)),
    [calendars],
  );

  const visibleEvents = useMemo(
    () =>
      events
        .filter((evt) => visibleCalendarIds.has(evt.calendarId))
        .sort((a, b) => {
          if (a.isAllDay !== b.isAllDay) return a.isAllDay ? -1 : 1;
          return a.startAt.localeCompare(b.startAt) || a.title.localeCompare(b.title);
        }),
    [events, visibleCalendarIds],
  );

  const monthCells = useMemo(
    () => buildMonthGrid(viewYear, viewMonth, weekStartsOn),
    [viewYear, viewMonth, weekStartsOn],
  );

  const eventsByCellKey = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const cell of monthCells) {
      const matching = visibleEvents.filter((evt) =>
        eventOccursOnDateKey(evt, cell.dateKey),
      );
      if (matching.length > 0) {
        map.set(cell.dateKey, matching);
      }
    }
    return map;
  }, [monthCells, visibleEvents]);

  const selectedDayEvents = useMemo(
    () => visibleEvents.filter((evt) => eventOccursOnDateKey(evt, selectedDateKey)),
    [visibleEvents, selectedDateKey],
  );

  const pendingProposalIndex = useMemo(
    () => buildPendingProposalIndex(pendingProposals),
    [pendingProposals],
  );

  const overlappingEventKeys = useMemo(() => {
    const keys = new Set<string>();
    for (let i = 0; i < selectedDayEvents.length; i += 1) {
      for (let j = i + 1; j < selectedDayEvents.length; j += 1) {
        if (eventsOverlap(selectedDayEvents[i], selectedDayEvents[j])) {
          keys.add(eventInstanceKey(selectedDayEvents[i]));
          keys.add(eventInstanceKey(selectedDayEvents[j]));
        }
      }
    }
    return keys;
  }, [selectedDayEvents]);

  const viewMonthDate = new Date(viewYear, viewMonth, 1);
  const todayDate = parseDateKey(todayKey);
  const isViewingTodayMonth =
    viewYear === todayDate.getFullYear() && viewMonth === todayDate.getMonth();

  const handleShiftMonth = (delta: number) => {
    const next = shiftMonth({ year: viewYear, month: viewMonth }, delta);
    setViewYear(next.year);
    setViewMonth(next.month);
  };

  const handleJumpToday = () => {
    setViewYear(todayDate.getFullYear());
    setViewMonth(todayDate.getMonth());
    onSelectDate(todayKey);
  };

  const openNewEventForm = () => {
    setEditingEventId(null);
    setEditingIsRecurring(false);
    setEditingOccurrenceStartAt(null);
    setEditScope('series');
    eventDeleteConfirm.cancel();
    setEventTitle('');
    setEventCalendarId(defaultCalendarId);
    setEventIsAllDay(false);
    setEventAlert(false);
    setEventAlertLeadTime(DEFAULT_ALERT_LEAD_TIME_MINUTES);
    setEventStartDate(selectedDateKey);
    setEventStartTime('09:30');
    setEventEndDate(selectedDateKey);
    setEventEndTime('10:15');
    setEventLocation('');
    setEventDescription('');
    setRecurrence(createDefaultRecurrenceState(selectedDateKey));
    setEventError(null);
    setShowEventForm(true);
  };

  const openEditEventForm = (evt: CalendarEvent) => {
    if (!canEditCalendarEvent(evt, isOffline)) return;
    const fields = eventToFormFields(evt);
    setEditingEventRefObj(evt);
    setEditingEventId(evt.id);
    setEditingIsRecurring(evt.isRecurring);
    setEditingOccurrenceStartAt(evt.occurrenceStartAt ?? evt.startAt);
    setEditScope(evt.isRecurring ? 'single' : 'series');
    eventDeleteConfirm.cancel();
    setEventTitle(evt.title);
    setEventCalendarId(evt.calendarId);
    setEventIsAllDay(evt.isAllDay);
    setEventAlert(Boolean(evt.alert));
    setEventAlertLeadTime(normalizeAlertLeadTime(evt.alertLeadTime));
    setEventStartDate(fields.startDate);
    setEventStartTime(fields.startTime);
    setEventEndDate(fields.endDate);
    setEventEndTime(fields.endTime);
    setEventLocation(evt.location ?? '');
    setEventDescription(evt.description ?? '');
    setRecurrence(parseRRuleString(evt.recurrenceRule, fields.startDate));
    setEventError(null);
    setShowEventForm(true);

    const cal = calendars.find((c) => c.id === evt.calendarId);
    const isUni = cal?.module === 'university' || Boolean(evt.universityActivityItemId);
    if (!isUni) {
      const targetEventId = evt.seriesMasterId ?? evt.id;
      const targetOcc = evt.isRecurring ? (evt.occurrenceStartAt ?? evt.startAt) : null;
      void listAttachments({
        calendarEventId: targetEventId,
        occurrenceStartAt: targetOcc,
      })
        .then(setEditingEventArtifacts)
        .catch(() => setEditingEventArtifacts([]));
    } else {
      setEditingEventArtifacts([]);
    }
  };

  const closeEventForm = () => {
    setShowEventForm(false);
    setEditingEventRefObj(null);
    setEditingEventArtifacts([]);
    setEditingEventId(null);
    setEditingIsRecurring(false);
    setEditingOccurrenceStartAt(null);
    setEventError(null);
  };

  const handleUploadEventArtifact = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const evt = editingEventRefObj;
    if (!file || !evt) return;
    if (isOffline) {
      setEventError(needsConnectionMessage('attachmentUpload'));
      return;
    }
    setUploadingEventArtifact(true);
    try {
      const targetEventId = evt.seriesMasterId ?? evt.id;
      const targetOcc = evt.isRecurring ? (evt.occurrenceStartAt ?? evt.startAt) : null;
      const created = await uploadAttachment(file, {
        kind: 'artifact',
        calendarEventId: targetEventId,
        calendarOccurrenceStartAt: targetOcc,
      });
      setEditingEventArtifacts((prev) => [...prev, created]);
    } catch (err) {
      setEventError(
        errorMessage(err, 'Could not upload artifact.'),
      );
    } finally {
      setUploadingEventArtifact(false);
    }
  };

  const handleDeleteEventArtifact = async (art: AttachmentSummary) => {
    if (isOffline) {
      setEventError(needsConnectionMessage('attachmentEdit'));
      return;
    }
    try {
      await deleteAttachment(art.id);
      setEditingEventArtifacts((prev) => prev.filter((a) => a.id !== art.id));
    } catch (err) {
      setEventError(
        errorMessage(err, 'Could not delete artifact.'),
      );
    }
  };

  const toggleWeekday = (code: WeekdayCode) => {
    setRecurrence((prev) => {
      const exists = prev.byDays.includes(code);
      if (exists && prev.byDays.length === 1) {
        return prev; // Keep at least one weekday selected
      }
      return {
        ...prev,
        byDays: exists
          ? prev.byDays.filter((d) => d !== code)
          : [...prev.byDays, code],
      };
    });
  };

  const handleEventSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedTitle = eventTitle.trim();
    if (!trimmedTitle) {
      setEventError('Please enter an event title.');
      return;
    }

    let startAt: string;
    let endAt: string;
    if (eventIsAllDay) {
      const range = allDayDatesToIsoRange(eventStartDate, eventEndDate);
      startAt = range.startAt;
      endAt = range.endAt;
    } else {
      startAt = localDateTimeToIso(eventStartDate, eventStartTime);
      endAt = localDateTimeToIso(eventEndDate || eventStartDate, eventEndTime);
      if (new Date(endAt).getTime() < new Date(startAt).getTime()) {
        setEventError('End date/time must be on or after start date/time.');
        return;
      }
    }

    const chosenCalId = eventCalendarId || defaultCalendarId;
    if (!chosenCalId) {
      setEventError('Create or select a calendar first.');
      return;
    }

    const showRepeatRule = !editingIsRecurring || editScope === 'series';
    if (showRepeatRule && recurrence.freq !== 'NONE' && recurrence.endMode === 'UNTIL' && !recurrence.untilDate) {
      setEventError('Choose an end date for the repeating series.');
      return;
    }

    const rrule = showRepeatRule ? buildRRuleString(recurrence) : null;

    const recurrenceAllowed = editingEventId
      ? canEditCalendarEvent(
          { isRecurring: editingIsRecurring, recurrenceRule: rrule },
          isOffline,
        )
      : canCreateCalendarEvent({ recurrenceRule: rrule }, isOffline);
    if (!recurrenceAllowed) {
      setEventError(
        needsConnectionMessage(
          editingEventId ? 'recurringEventEdit' : 'recurringEventCreate',
        ),
      );
      return;
    }

    setEventSaving(true);
    setEventError(null);
    try {
      if (editingEventId) {
        await onUpdateEvent(editingEventId, {
          calendarId: chosenCalId,
          title: trimmedTitle,
          startAt,
          endAt,
          isAllDay: eventIsAllDay,
          alert: eventAlert,
          alertLeadTime: eventAlertLeadTime,
          location: eventLocation.trim() || null,
          description: eventDescription.trim() || null,
          recurrenceRule: rrule,
          scope: editingIsRecurring ? editScope : 'series',
          occurrenceStartAt: editingIsRecurring ? editingOccurrenceStartAt : null,
        });
      } else {
        await onCreateEvent({
          calendarId: chosenCalId,
          title: trimmedTitle,
          startAt,
          endAt,
          isAllDay: eventIsAllDay,
          alert: eventAlert,
          alertLeadTime: eventAlertLeadTime,
          location: eventLocation.trim() || null,
          description: eventDescription.trim() || null,
          recurrenceRule: rrule,
        });
      }
      closeEventForm();
    } catch (err) {
      setEventError(errorMessage(err, 'Could not save event.'));
    } finally {
      setEventSaving(false);
    }
  };

  const handleCreateCalendarSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = calName.trim();
    if (!trimmed) {
      setCalError('Enter a calendar name.');
      return;
    }
    setCalSaving(true);
    setCalError(null);
    try {
      await onCreateCalendar({
        name: trimmed,
        description: calDescription.trim() || undefined,
        color: calColor,
      });
      setCalName('');
      setCalDescription('');
      setShowNewCalendarForm(false);
    } catch (err) {
      setCalError(errorMessage(err, 'Could not create calendar.'));
    } finally {
      setCalSaving(false);
    }
  };

  const handleIcsFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!canImportIcs(isOffline)) {
      setImportError(needsConnectionMessage('icsImport'));
      if (icsInputRef.current) {
        icsInputRef.current.value = '';
      }
      return;
    }
    setImportBusy(true);
    setImportError(null);
    try {
      await onImportIcs(file, importTarget === 'new' ? 'new' : importTarget);
      setShowImportPanel(false);
    } catch (err) {
      setImportError(errorMessage(err, 'Could not import .ics file.'));
    } finally {
      setImportBusy(false);
      if (icsInputRef.current) {
        icsInputRef.current.value = '';
      }
    }
  };

  const selectedHeaderLabel =
    selectedDateKey === todayKey
      ? 'Up Next · Today'
      : `Schedule · ${formatShortDate(selectedDate)}`;

  const renderEventForm = (prefix: string) => {
    const showRepeatControls = !editingIsRecurring || editScope === 'series';
    const alertInheritedOnly = editingIsRecurring && editScope === 'single';
    const intervalUnit =
      recurrence.freq === 'DAILY'
        ? recurrence.interval === 1 ? 'day' : 'days'
        : recurrence.freq === 'WEEKLY'
          ? recurrence.interval === 1 ? 'week' : 'weeks'
          : recurrence.freq === 'MONTHLY'
            ? recurrence.interval === 1 ? 'month' : 'months'
            : recurrence.interval === 1 ? 'year' : 'years';

    return (
      <form className="inline-event-form card-soft" onSubmit={(e) => void handleEventSubmit(e)}>
        <div className="calendar-form-heading">
          <span className="meta-text">
            {editingEventId ? 'Edit event' : 'New event'}
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={closeEventForm}
          >
            Cancel
          </button>
        </div>

        {editingEventId && editingIsRecurring && (
          <SegmentedToggle
            value={editScope}
            onChange={setEditScope}
            ariaLabel="Edit scope"
            columns={2}
            groupRole="radiogroup"
            optionRole="radio"
            options={[
              { id: 'single', label: 'This event only' },
              { id: 'series', label: 'All events in series' },
            ]}
          />
        )}

        <input
          id={`${prefix}-event-title`}
          type="text"
          className="input"
          placeholder="Event title"
          value={eventTitle}
          onChange={(e) => setEventTitle(e.target.value)}
          required
        />

        <div className="inline-event-meta-row">
          <select
            id={`${prefix}-event-calendar`}
            className="input"
            value={eventCalendarId || defaultCalendarId}
            onChange={(e) => setEventCalendarId(e.target.value)}
            aria-label="Calendar"
          >
            {calendars.map((cal) => (
              <option key={cal.id} value={cal.id}>
                {cal.name}
              </option>
            ))}
          </select>
          <label className="calendar-allday-toggle">
            <input
              id={`${prefix}-event-allday`}
              type="checkbox"
              checked={eventIsAllDay}
              onChange={(e) => setEventIsAllDay(e.target.checked)}
            />
            <span>All day</span>
          </label>
        </div>

        <EventAlertField
          idPrefix={prefix}
          alert={eventAlert}
          onAlertChange={setEventAlert}
          leadTime={eventAlertLeadTime}
          onLeadTimeChange={setEventAlertLeadTime}
          isAllDay={eventIsAllDay}
          inheritedOnly={alertInheritedOnly}
        />

        <div className="inline-event-datetime-grid">
          <label className="calendar-field-label">
            <span className="meta-text">Start</span>
            <div className="inline-event-dt-pair">
              <input
                id={`${prefix}-event-start-date`}
                type="date"
                className="input mono-num"
                value={eventStartDate}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setEventStartDate(nextDate);
                  if (nextDate > eventEndDate) {
                    setEventEndDate(nextDate);
                  }
                  if (recurrence.freq === 'NONE' && nextDate) {
                    setRecurrence((prev) => ({
                      ...prev,
                      byDays: [dateKeyToWeekdayCode(nextDate)],
                    }));
                  }
                }}
                required
              />
              {!eventIsAllDay && (
                <TimeInput
                  id={`${prefix}-event-start-time`}
                  className="input mono-num"
                  timeFormat={timeFormat}
                  value={eventStartTime}
                  onChange={setEventStartTime}
                  required
                  ariaLabel="Event start time"
                />
              )}
            </div>
          </label>

          <label className="calendar-field-label">
            <span className="meta-text">End</span>
            <div className="inline-event-dt-pair">
              <input
                id={`${prefix}-event-end-date`}
                type="date"
                className="input mono-num"
                value={eventEndDate}
                min={eventStartDate}
                onChange={(e) => setEventEndDate(e.target.value)}
                required
              />
              {!eventIsAllDay && (
                <TimeInput
                  id={`${prefix}-event-end-time`}
                  className="input mono-num"
                  timeFormat={timeFormat}
                  value={eventEndTime}
                  onChange={setEventEndTime}
                  required
                  ariaLabel="Event end time"
                />
              )}
            </div>
          </label>
        </div>

        {showRepeatControls && (
          <div className="recurrence-controls">
            {isOffline && (
              <NeedsConnectionNotice
                feature={editingEventId && editingIsRecurring ? 'recurringEventEdit' : 'recurringEventCreate'}
                compact
              />
            )}
            <label className="calendar-field-label">
              <span className="meta-text">Repeat</span>
              <select
                id={`${prefix}-event-repeat-freq`}
                className="input"
                value={recurrence.freq}
                disabled={isOffline}
                onChange={(e) => {
                  const nextFreq = e.target.value as RecurrenceFrequency;
                  setRecurrence((prev) => ({
                    ...prev,
                    freq: nextFreq,
                    byDays:
                      nextFreq === 'WEEKLY' && prev.byDays.length === 0
                        ? [dateKeyToWeekdayCode(eventStartDate)]
                        : prev.byDays,
                  }));
                }}
              >
                <option value="NONE">Does not repeat</option>
                <option value="DAILY">Daily</option>
                <option value="WEEKLY">Weekly</option>
                <option value="MONTHLY">Monthly</option>
                <option value="YEARLY">Yearly</option>
              </select>
            </label>

            {recurrence.freq !== 'NONE' && (
              <>
                <div className="recurrence-interval-row">
                  <span className="meta-text">Every</span>
                  <input
                    id={`${prefix}-event-repeat-interval`}
                    type="number"
                    min={1}
                    max={999}
                    className="input mono-num recurrence-num-input"
                    value={recurrence.interval}
                    onChange={(e) =>
                      setRecurrence((prev) => ({
                        ...prev,
                        interval: Math.max(1, Number.parseInt(e.target.value, 10) || 1),
                      }))
                    }
                    aria-label="Repeat interval"
                  />
                  <span className="meta-text">{intervalUnit}</span>
                </div>

                {recurrence.freq === 'WEEKLY' && (
                  <div className="recurrence-weekdays" role="group" aria-label="Repeat on weekdays">
                    {WEEKDAY_CODES.map((code) => {
                      const active = recurrence.byDays.includes(code);
                      return (
                        <button
                          key={code}
                          type="button"
                          className={`recurrence-day-btn ${active ? 'is-active' : ''}`}
                          aria-pressed={active}
                          onClick={() => toggleWeekday(code)}
                        >
                          {code[0] + code[1].toLowerCase()}
                        </button>
                      );
                    })}
                  </div>
                )}

                <label className="calendar-field-label">
                  <span className="meta-text">Ends</span>
                  <select
                    id={`${prefix}-event-repeat-end-mode`}
                    className="input"
                    value={recurrence.endMode}
                    onChange={(e) =>
                      setRecurrence((prev) => ({
                        ...prev,
                        endMode: e.target.value as RecurrenceEndMode,
                      }))
                    }
                  >
                    <option value="NEVER">Never</option>
                    <option value="UNTIL">On date</option>
                    <option value="COUNT">After occurrences</option>
                  </select>
                </label>

                {recurrence.endMode === 'UNTIL' && (
                  <input
                    id={`${prefix}-event-repeat-until`}
                    type="date"
                    className="input mono-num"
                    min={eventStartDate}
                    value={recurrence.untilDate}
                    onChange={(e) =>
                      setRecurrence((prev) => ({
                        ...prev,
                        untilDate: e.target.value,
                      }))
                    }
                    aria-label="Repeat until date"
                    required
                  />
                )}

                {recurrence.endMode === 'COUNT' && (
                  <div className="recurrence-interval-row">
                    <span className="meta-text">After</span>
                    <input
                      id={`${prefix}-event-repeat-count`}
                      type="number"
                      min={1}
                      max={5000}
                      className="input mono-num recurrence-num-input"
                      value={recurrence.count}
                      onChange={(e) =>
                        setRecurrence((prev) => ({
                          ...prev,
                          count: Math.max(1, Number.parseInt(e.target.value, 10) || 1),
                        }))
                      }
                      aria-label="Number of occurrences"
                    />
                    <span className="meta-text">occurrences</span>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        <input
          id={`${prefix}-event-location`}
          type="text"
          className="input"
          placeholder="Location (room, address, or link)"
          value={eventLocation}
          onChange={(e) => setEventLocation(e.target.value)}
        />

        <textarea
          id={`${prefix}-event-description`}
          className="input calendar-textarea"
          placeholder="Notes / description (optional)"
          rows={2}
          value={eventDescription}
          onChange={(e) => setEventDescription(e.target.value)}
        />

        {editingEventRefObj && onOpenLinkedNote && (() => {
          const cal = calendars.find((c) => c.id === editingEventRefObj.calendarId);
          const isUni =
            cal?.module === 'university' ||
            Boolean(editingEventRefObj.universityActivityItemId);

          if (isUni) {
            return editingEventRefObj.universityActivityItemId ? (
              <div className="cal-event-notes-section">
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => {
                    closeEventForm();
                    onOpenLinkedNote({
                      kind: 'university_item',
                      universityActivityItemId:
                        editingEventRefObj.universityActivityItemId!,
                    });
                  }}
                >
                  Open University Item Note
                </button>
              </div>
            ) : null;
          }

          const masterId =
            editingEventRefObj.seriesMasterId ?? editingEventRefObj.id;
          const occStart =
            editingEventRefObj.occurrenceStartAt ?? editingEventRefObj.startAt;

          return (
            <div className="cal-event-notes-section">
              <div className="cal-event-notes-actions">
                {editingEventRefObj.isRecurring ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-secondary btn-xs"
                      disabled={isOffline}
                      title={isOffline ? needsConnectionMessage('linkedNoteCreate') : undefined}
                      onClick={() => {
                        closeEventForm();
                        onOpenLinkedNote({
                          kind: 'calendar_event',
                          calendarEventId: masterId,
                          occurrenceStartAt: occStart,
                        });
                      }}
                    >
                      Open Note for this Date
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      disabled={isOffline}
                      title={isOffline ? needsConnectionMessage('linkedNoteCreate') : undefined}
                      onClick={() => {
                        closeEventForm();
                        onOpenLinkedNote({
                          kind: 'calendar_event',
                          calendarEventId: masterId,
                          occurrenceStartAt: null,
                        });
                      }}
                    >
                      Open Shared Series Note
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    disabled={isOffline && !editingEventRefObj.hasNote}
                    title={
                      isOffline && !editingEventRefObj.hasNote
                        ? needsConnectionMessage('linkedNoteCreate')
                        : undefined
                    }
                    onClick={() => {
                      closeEventForm();
                      onOpenLinkedNote({
                        kind: 'calendar_event',
                        calendarEventId: masterId,
                        occurrenceStartAt: null,
                      });
                    }}
                  >
                    {editingEventRefObj.hasNote ? 'Open Note' : 'Create Note'}
                  </button>
                )}

                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  disabled={uploadingEventArtifact || isOffline}
                  title={isOffline ? needsConnectionMessage('attachmentUpload') : undefined}
                  onClick={() => eventArtifactInputRef.current?.click()}
                >
                  {uploadingEventArtifact ? 'Uploading…' : '+ Attach file'}
                </button>
                <input
                  ref={eventArtifactInputRef}
                  type="file"
                  hidden
                  onChange={(e) => void handleUploadEventArtifact(e)}
                />
              </div>

              {editingEventArtifacts.length > 0 && (
                <div className="uni-course-notes-list">
                  {editingEventArtifacts.map((art) => (
                    <span key={art.id} className="notes-artifact-chip">
                      <button
                        type="button"
                        className="notes-artifact-download"
                        onClick={() =>
                          void downloadAttachment(art.id, art.fileName)
                        }
                        title={`Download ${art.fileName} (${formatFileSize(art.sizeBytes)})`}
                      >
                        <span>📎</span>
                        <span className="notes-artifact-name">{art.fileName}</span>
                      </button>
                      <button
                        type="button"
                        className="notes-artifact-remove"
                        aria-label={`Delete ${art.fileName}`}
                        disabled={isOffline}
                        title={isOffline ? needsConnectionMessage('attachmentEdit') : undefined}
                        onClick={() => void handleDeleteEventArtifact(art)}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })()}

        {eventError && <p className="calendar-inline-error">{eventError}</p>}

        <button
          id={`${prefix}-event-submit`}
          type="submit"
          className="btn btn-primary btn-compact"
          disabled={
            eventSaving ||
            (editingEventId
              ? !canEditCalendarEvent(
                  {
                    isRecurring: editingIsRecurring,
                    recurrenceRule: recurrence.freq !== 'NONE' ? recurrence.freq : null,
                  },
                  isOffline,
                )
              : !canCreateCalendarEvent(
                  {
                    recurrenceRule: recurrence.freq !== 'NONE' ? recurrence.freq : null,
                  },
                  isOffline,
                ))
          }
          title={
            editingEventId
              ? !canEditCalendarEvent(
                  {
                    isRecurring: editingIsRecurring,
                    recurrenceRule: recurrence.freq !== 'NONE' ? recurrence.freq : null,
                  },
                  isOffline,
                )
                ? needsConnectionMessage('recurringEventEdit')
                : undefined
              : !canCreateCalendarEvent(
                  {
                    recurrenceRule: recurrence.freq !== 'NONE' ? recurrence.freq : null,
                  },
                  isOffline,
                )
                ? needsConnectionMessage('recurringEventCreate')
                : undefined
          }
        >
          {eventSaving
            ? 'Saving…'
            : editingEventId
              ? editingIsRecurring
                ? editScope === 'single'
                  ? 'Save this event'
                  : 'Save entire series'
                : 'Save changes'
              : `Add to ${formatShortDate(parseDateKey(eventStartDate || selectedDateKey))}`}
        </button>
      </form>
    );
  };

  const renderEventRow = (evt: CalendarEvent, headingLevel: 'h3' | 'h4') => {
    const instanceKey = eventInstanceKey(evt);
    const timeLabels = formatEventTimeLabels(evt, timeFormat);
    const hasOverlap = overlappingEventKeys.has(instanceKey);
    const isConfirmingDelete = eventDeleteConfirm.isConfirming(instanceKey);
    const eventProposals = pendingProposalsFor(
      pendingProposalIndex,
      'calendar_event',
      evt.id,
    );
    const Heading = headingLevel;

    return (
      <article
        key={instanceKey}
        className="card-soft event-row-card"
        style={{ borderLeft: `3px solid ${evt.calendarColor}` }}
      >
        <div className="event-row">
          <div className="event-time-col">
            <span className="mono-num event-start">{timeLabels.primary}</span>
            {timeLabels.secondary && (
              <span className="mono-num event-duration">{timeLabels.secondary}</span>
            )}
          </div>
          <div className="event-body">
            <Heading className="row-title">{evt.title}</Heading>
            <div className="event-meta">
              <SyncStatusBadge
                conflicted={conflictedEventIds?.has(evt.id) ?? false}
                pending={pendingEventIds?.has(evt.id) ?? false}
                onResolve={() => onResolveConflict?.(evt.id)}
              />
              <span className="calendar-name-tag">
                <span
                  className="calendar-swatch-dot"
                  style={{ backgroundColor: evt.calendarColor }}
                  aria-hidden="true"
                />
                {evt.calendarName}
              </span>
              {evt.isRecurring && (
                <span
                  className="pill-muted"
                  title={formatRecurrenceSummary(evt.recurrenceRule)}
                >
                  {evt.isRecurrenceException ? 'Series · Edited' : 'Repeats'}
                </span>
              )}
              {evt.location && <span className="meta-text">{evt.location}</span>}
              {hasOverlap && (
                <span className="pill-overlap" title="Overlaps another scheduled event">
                  Overlap
                </span>
              )}
              {evt.source && evt.source !== 'Manual' && (
                <span className="pill-accent">{evt.source}</span>
              )}
              <ProposalBadge
                proposals={eventProposals}
                onApprove={onApproveProposal}
                onReject={onRejectProposal}
                targetTitle={evt.title}
                headingLevel={headingLevel}
              />
            </div>
            {evt.description && (
              <p className="meta-text event-description">{evt.description}</p>
            )}
            {isOffline && evt.isRecurring && (
              <NeedsConnectionNotice feature="recurringEventEdit" compact />
            )}
          </div>
          <div className="event-row-actions">
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              disabled={!canEditCalendarEvent(evt, isOffline)}
              title={
                !canEditCalendarEvent(evt, isOffline)
                  ? needsConnectionMessage('recurringEventEdit')
                  : undefined
              }
              onClick={() => openEditEventForm(evt)}
              aria-label={`Edit event: ${evt.title}`}
            >
              Edit
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon-sm row-remove-btn"
              disabled={!canEditCalendarEvent(evt, isOffline)}
              title={
                !canEditCalendarEvent(evt, isOffline)
                  ? needsConnectionMessage('recurringEventEdit')
                  : 'Remove event'
              }
              onClick={() => {
                if (evt.isRecurring) {
                  if (!canEditCalendarEvent(evt, isOffline)) return;
                  eventDeleteConfirm.toggle(instanceKey);
                } else {
                  void onDeleteEvent(evt, 'series');
                }
              }}
              aria-label={`Remove event: ${evt.title}`}
            >
              <CloseIcon />
            </button>
          </div>
        </div>

        {isConfirmingDelete && evt.isRecurring && (
          <InlineConfirm
            className="recurrence-delete-bar"
            role="group"
            ariaLabel="Delete recurring event options"
            confirmLabel="Entire series"
            onCancel={eventDeleteConfirm.cancel}
            onConfirm={() => {
              eventDeleteConfirm.cancel();
              void onDeleteEvent(evt, 'series');
            }}
          >
            <span className="meta-text">Delete:</span>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => {
                eventDeleteConfirm.cancel();
                void onDeleteEvent(evt, 'single');
              }}
            >
              This event
            </button>
          </InlineConfirm>
        )}
      </article>
    );
  };

  return (
    <>
      <section className="card calendar-card" aria-labelledby="calendar-heading">
        <div className="calendar-header">
          <h2 id="calendar-heading" className="card-title">
            {formatMonthYear(viewMonthDate)}
          </h2>
          <div className="calendar-nav">
            <CalendarMonthNav
              onPrevMonth={() => handleShiftMonth(-1)}
              onNextMonth={() => handleShiftMonth(1)}
              iconButtonClassName="btn btn-ghost btn-icon-sm"
              prevButtonId="calendar-prev-month"
              nextButtonId="calendar-next-month"
              leading={
                (!isViewingTodayMonth || selectedDateKey !== todayKey) ? (
                  <button
                    id="calendar-today-btn"
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={handleJumpToday}
                  >
                    Today
                  </button>
                ) : undefined
              }
              trailing={
                <button
                  id="calendar-expand-btn"
                  type="button"
                  className="btn btn-ghost btn-icon-sm"
                  onClick={() => onToggleExpanded(true)}
                  aria-label="Open expanded calendar manager"
                  title="Expand calendar & manage calendars"
                >
                  <ExpandIcon />
                </button>
              }
            />
          </div>
        </div>

        {/* Multi-calendar visibility chips (collapsible on mobile) */}
        <button
          type="button"
          className="btn btn-ghost btn-xs cal-mobile-toggle"
          aria-expanded={mobileChipsOpen}
          onClick={() => setMobileChipsOpen((prev) => !prev)}
        >
          <span>
            Calendars ({calendars.filter((c) => c.isVisible).length}/{calendars.length})
          </span>
          <span aria-hidden="true">{mobileChipsOpen ? '▴' : '▾'}</span>
        </button>

        <div
          className={`calendar-chip-bar ${mobileChipsOpen ? 'is-mobile-open' : ''}`}
          aria-label="Calendars"
        >
          {calendars.map((cal) => (
            <button
              key={cal.id}
              type="button"
              className={`calendar-filter-chip ${cal.isVisible ? 'is-visible' : 'is-hidden'}`}
              aria-pressed={cal.isVisible}
              onClick={() => void onToggleCalendarVisibility(cal)}
              title={
                cal.isVisible
                  ? `Hide "${cal.name}" calendar`
                  : `Show "${cal.name}" calendar`
              }
            >
              <span
                className="calendar-swatch-dot"
                style={{
                  backgroundColor: cal.isVisible ? cal.color : 'transparent',
                  borderColor: cal.color,
                }}
                aria-hidden="true"
              />
              <span>{cal.name}</span>
            </button>
          ))}
          <button
            id="calendar-manage-open-btn"
            type="button"
            className="calendar-filter-chip calendar-filter-action"
            onClick={() => {
              onToggleExpanded(true);
              setShowImportPanel(false);
              setShowNewCalendarForm(true);
            }}
            title="Create or import calendars"
          >
            <PlusIcon />
            <span>Calendar</span>
          </button>
        </div>

        <CalendarMonthGrid
          variant="compact"
          viewYear={viewYear}
          viewMonth={viewMonth}
          weekStartsOn={weekStartsOn}
          todayKey={todayKey}
          selectedDateKey={selectedDateKey}
          entriesByDateKey={eventsByCellKey}
          onSelectDate={onSelectDate}
          gridAriaLabel={formatMonthYear(viewMonthDate)}
          getCellAriaLabel={(cell, dayEvents) =>
            `${formatShortDate(parseDateKey(cell.dateKey))}${
              dayEvents.length > 0 ? `, ${dayEvents.length} events` : ''
            }`
          }
          renderCellContent={(cell, dayEvents, { isToday }) => {
            const dotColors = Array.from(
              new Set(dayEvents.map((e) => e.calendarColor)),
            ).slice(0, 3);

            return (
              <>
                <span>{cell.dayNumber}</span>
                {dotColors.length > 0 && (
                  <span className="calendar-day-dots" aria-hidden="true">
                    {dotColors.map((color) => (
                      <span
                        key={color}
                        className="calendar-day-dot-colored"
                        style={{
                          backgroundColor: isToday
                            ? 'var(--accent-fg)'
                            : color,
                        }}
                      />
                    ))}
                  </span>
                )}
              </>
            );
          }}
        />
      </section>

      <section className="card" aria-labelledby="schedule-heading">
        <div className="card-header">
          <h2 id="schedule-heading" className="card-title">
            {selectedHeaderLabel}
          </h2>
          <div className="calendar-header-buttons">
            <button
              id="schedule-import-trigger"
              type="button"
              className="btn btn-ghost btn-xs"
              disabled={isOffline}
              title={isOffline ? needsConnectionMessage('icsImport') : 'Import standard .ics calendar file'}
              onClick={() => {
                if (isOffline) return;
                onToggleExpanded(true);
                setShowNewCalendarForm(false);
                setShowImportPanel(true);
              }}
            >
              <UploadIcon />
              <span>.ics</span>
            </button>
            <button
              id="schedule-add-toggle"
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() =>
                showEventForm ? closeEventForm() : openNewEventForm()
              }
              aria-expanded={showEventForm}
            >
              <PlusIcon />
              <span>{showEventForm ? 'Close' : 'Add'}</span>
            </button>
          </div>
        </div>

        {showEventForm && !isExpandedOpen && renderEventForm('inline')}

        {loading ? (
          <p className="empty-state meta-text">Loading calendar…</p>
        ) : selectedDayEvents.length === 0 ? (
          <p className="empty-state meta-text">
            Open schedule for {formatShortDate(selectedDate)}.
          </p>
        ) : (
          <div className="stack-sm">
            {selectedDayEvents.map((evt) => renderEventRow(evt, 'h3'))}
          </div>
        )}
      </section>

      <dialog
        ref={dialogRef}
        className="atrium-dialog calendar-dialog"
        aria-labelledby="calendar-modal-title"
        {...dialogProps}
      >
        <CalendarExpandedHeader
          headerClassName="dialog-header calendar-dialog-header"
          titleGroupClassName="calendar-dialog-title"
          actionsClassName="dialog-header-actions calendar-dialog-actions"
          titleId="calendar-modal-title"
          kicker="CALENDARS & SCHEDULE"
          title={formatMonthYear(viewMonthDate)}
          mark={
            <span className="calendar-dialog-mark" aria-hidden="true">
              <CalendarIcon width={18} height={18} />
            </span>
          }
          closeLabel="Close calendar dialog"
          closeButtonId="calendar-modal-close"
          iconButtonClassName="btn btn-ghost btn-icon-sm"
          todayButtonClassName="btn btn-secondary btn-compact"
          todayPlacement="start"
          onClose={() => onToggleExpanded(false)}
          onPrevMonth={() => handleShiftMonth(-1)}
          onNextMonth={() => handleShiftMonth(1)}
          onToday={handleJumpToday}
          leadingActions={
            <button
              id="calendar-modal-import-btn"
              type="button"
              className="btn btn-secondary btn-compact"
              disabled={isOffline}
              title={isOffline ? needsConnectionMessage('icsImport') : undefined}
              onClick={() => {
                if (isOffline) return;
                setShowImportPanel((prev) => {
                  const next = !prev;
                  if (next) setShowNewCalendarForm(false);
                  return next;
                });
              }}
            >
              <UploadIcon />
              <span>Import .ics</span>
            </button>
          }
        />

        {/* Multi-calendar manager & ICS import toolbar (collapsible on mobile) */}
        <button
          type="button"
          className="btn btn-secondary btn-xs cal-mobile-toggle cal-mobile-manager-toggle"
          aria-expanded={mobileManagerOpen || showNewCalendarForm || showImportPanel}
          onClick={() => setMobileManagerOpen((prev) => !prev)}
        >
          <span>Manage calendars ({calendars.length})</span>
          <span aria-hidden="true">
            {mobileManagerOpen || showNewCalendarForm || showImportPanel ? '▴' : '▾'}
          </span>
        </button>

        <div
          className={`calendar-manager-strip card-soft ${
            mobileManagerOpen || showNewCalendarForm || showImportPanel
              ? 'is-mobile-open'
              : ''
          }`}
        >
          <div className="calendar-manager-header">
            <span className="kicker">YOUR CALENDARS ({calendars.length})</span>
            <button
              id="calendar-new-toggle"
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => {
                setShowNewCalendarForm((prev) => {
                  const next = !prev;
                  if (next) setShowImportPanel(false);
                  return next;
                });
              }}
            >
              <PlusIcon />
              <span>{showNewCalendarForm ? 'Close' : 'New calendar'}</span>
            </button>
          </div>

          <div className="calendar-manager-list">
            {calendars.map((cal) => {
              const isConfirmingCalDelete = calendarDeleteConfirm.isConfirming(cal.id);
              return (
                <div key={cal.id}>
                  <div className="calendar-manager-item">
                    <label className="calendar-manager-toggle">
                      <input
                        type="checkbox"
                        checked={cal.isVisible}
                        onChange={() => void onToggleCalendarVisibility(cal)}
                      />
                      <span
                        className="calendar-swatch-dot"
                        style={{ backgroundColor: cal.color }}
                        aria-hidden="true"
                      />
                      <span className="calendar-manager-name">{cal.name}</span>
                      {cal.isDefault && <span className="pill-muted">Default</span>}
                      {cal.module && <span className="pill-muted">Module</span>}
                    </label>
                    <div className="calendar-manager-item-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon-sm"
                        onClick={() => void onExportIcs(cal)}
                        title={`Export "${cal.name}" as .ics`}
                        aria-label={`Export ${cal.name} as .ics`}
                      >
                        <DownloadIcon />
                      </button>
                      {calendars.length > 1 && !cal.module && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon-sm"
                          onClick={() =>
                            calendarDeleteConfirm.toggle(cal.id)
                          }
                          title={`Delete "${cal.name}" calendar`}
                          aria-label={`Delete ${cal.name} calendar`}
                          aria-expanded={isConfirmingCalDelete}
                        >
                          <CloseIcon />
                        </button>
                      )}
                    </div>
                  </div>
                  {isConfirmingCalDelete && (
                    <InlineConfirm
                      className="recurrence-delete-bar"
                      role="group"
                      ariaLabel={`Confirm delete ${cal.name}`}
                      confirmLabel="Delete"
                      onCancel={calendarDeleteConfirm.cancel}
                      onConfirm={() => {
                        calendarDeleteConfirm.cancel();
                        void onDeleteCalendar(cal.id);
                      }}
                    >
                      <span className="meta-text">Delete calendar &amp; its events?</span>
                    </InlineConfirm>
                  )}
                </div>
              );
            })}
          </div>

          {showNewCalendarForm && (
            <form
              className="calendar-create-form"
              onSubmit={(e) => void handleCreateCalendarSubmit(e)}
            >
              <div className="calendar-create-inputs">
                <input
                  id="new-calendar-name"
                  type="text"
                  className="input"
                  placeholder="Calendar name (e.g. Work, Family, Holidays)"
                  value={calName}
                  onChange={(e) => setCalName(e.target.value)}
                  required
                />
                <input
                  id="new-calendar-desc"
                  type="text"
                  className="input"
                  placeholder="Description (optional)"
                  value={calDescription}
                  onChange={(e) => setCalDescription(e.target.value)}
                />
              </div>
              <div className="calendar-create-footer">
                <div className="calendar-color-swatches" role="radiogroup" aria-label="Calendar color">
                  {CALENDAR_COLOR_PALETTE.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      role="radio"
                      className={`calendar-color-swatch ${calColor === hex ? 'is-selected' : ''}`}
                      style={{ backgroundColor: hex }}
                      aria-label={`Color ${hex}`}
                      aria-checked={calColor === hex}
                      onClick={() => setCalColor(hex)}
                    />
                  ))}
                </div>
                <button
                  id="new-calendar-submit"
                  type="submit"
                  className="btn btn-primary btn-compact"
                  disabled={calSaving}
                >
                  {calSaving ? 'Creating…' : 'Create calendar'}
                </button>
              </div>
              {calError && <p className="calendar-inline-error">{calError}</p>}
            </form>
          )}

          {showImportPanel && (
            <div className="calendar-import-panel">
              {isOffline && (
                <NeedsConnectionNotice feature="icsImport" compact />
              )}
              <div className="calendar-import-row">
                <label className="calendar-field-label">
                  <span className="meta-text">Import target</span>
                  <select
                    id="ics-import-target"
                    className="input"
                    value={importTarget}
                    onChange={(e) => setImportTarget(e.target.value)}
                  >
                    <option value="new">Create new calendar from .ics file</option>
                    {calendars.map((cal) => (
                      <option key={cal.id} value={cal.id}>
                        Into existing: {cal.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="btn btn-primary btn-compact calendar-file-btn">
                  <UploadIcon />
                  <span>{importBusy ? 'Importing…' : 'Choose .ics file'}</span>
                  <input
                    ref={icsInputRef}
                    id="ics-file-input"
                    type="file"
                    accept=".ics,.ical,.ifb,.icalendar,text/calendar"
                    onChange={(e) => void handleIcsFileChange(e)}
                    disabled={importBusy || isOffline}
                    hidden
                  />
                </label>
              </div>
              <p className="meta-text">
                Supports standard RFC 5545 iCalendar files exported from Google Calendar, Apple Calendar, Outlook, or Fastmail. Re-importing updates matching UIDs without duplicates.
              </p>
              {importError && <p className="calendar-inline-error">{importError}</p>}
            </div>
          )}
        </div>

        <div className="calendar-modal-layout">
          <div className="calendar-modal-month">
            <CalendarMonthGrid
              variant="expanded"
              viewYear={viewYear}
              viewMonth={viewMonth}
              weekStartsOn={weekStartsOn}
              todayKey={todayKey}
              selectedDateKey={selectedDateKey}
              entriesByDateKey={eventsByCellKey}
              onSelectDate={onSelectDate}
              renderCellContent={(cell, dayEvents) => (
                <>
                  <div className="calendar-modal-cell-head">
                    <span className="calendar-modal-day-num mono-num">
                      {cell.dayNumber}
                    </span>
                    {dayEvents.length > 2 && (
                      <span
                        className="meta-text mono-num calendar-cell-more"
                        title={`${dayEvents.length} events on this day`}
                      >
                        +{dayEvents.length - 2}
                      </span>
                    )}
                  </div>
                  <div className="calendar-modal-cell-events">
                    {dayEvents.slice(0, 2).map((evt) => {
                      const labels = formatEventTimeLabels(evt, timeFormat);
                      return (
                        <span
                          key={eventInstanceKey(evt)}
                          className="calendar-cell-chip"
                          style={{ borderLeft: `3px solid ${evt.calendarColor}` }}
                          title={`${labels.primary} · ${evt.title} (${evt.calendarName})`}
                        >
                          {evt.title}
                        </span>
                      );
                    })}
                  </div>
                </>
              )}
            />
          </div>

          <aside className="calendar-modal-detail">
            <div className="calendar-modal-detail-head">
              <div>
                <h3 className="card-title">{formatShortDate(selectedDate)}</h3>
                <p className="meta-text">
                  {selectedDayEvents.length === 0
                    ? 'No scheduled events'
                    : `${selectedDayEvents.length} ${
                        selectedDayEvents.length === 1 ? 'event' : 'events'
                      }${
                        overlappingEventKeys.size > 0
                          ? ` · ${overlappingEventKeys.size} overlapping`
                          : ''
                      }`}
                </p>
              </div>
              <button
                id="modal-add-event-btn"
                type="button"
                className="btn btn-primary btn-xs"
                onClick={() =>
                  showEventForm ? closeEventForm() : openNewEventForm()
                }
              >
                <PlusIcon />
                <span>{showEventForm ? 'Close' : 'Add'}</span>
              </button>
            </div>

            <div className="calendar-modal-detail-body">
              {showEventForm && isExpandedOpen && renderEventForm('modal')}

              <div className="stack-sm">
                {selectedDayEvents.length === 0 ? (
                  <p className="empty-state meta-text">
                    No visible events scheduled for this day. Add an event or import an .ics file.
                  </p>
                ) : (
                  selectedDayEvents.map((evt) => renderEventRow(evt, 'h4'))
                )}
              </div>
            </div>
          </aside>
        </div>
      </dialog>
    </>
  );
}

import { useState, type FormEvent } from 'react';
import {
  allDayDatesToIsoRange,
  localDateTimeToIso,
} from '../calendar/calendarClient';
import { useNativeDialog } from '../../shared/hooks/useNativeDialog';
import { useSubmitAction } from '../../shared/hooks/useSubmitAction';
import { DialogHeader } from '../../shared/components/DialogHeader';
import { FormField } from '../../shared/components/FormField';
import { FormFooter } from '../../shared/components/FormFooter';
import { FormGrid } from '../../shared/components/FormGrid';
import { TimeInput } from '../../shared/components/TimeInput';
import type { UniversityCourseActivity } from '../../types/atrium';
import {
  getActivityDescriptor,
  getActivityDisplayTitle,
  type GenerateSeriesInput,
} from './universityClient';
import { addMinutesToTime } from './universityFormHelpers';

interface GenerateSeriesModalProps {
  activity: UniversityCourseActivity;
  selectedDateKey: string;
  timeFormat?: '24h' | '12h';
  onGenerateSeries: (
    activityId: string,
    input: GenerateSeriesInput,
  ) => Promise<void>;
  onClose: () => void;
  onSaved: () => void;
}

export function GenerateSeriesModal({
  activity,
  selectedDateKey,
  timeFormat = '24h',
  onGenerateSeries,
  onClose,
  onSaved,
}: GenerateSeriesModalProps) {
  const { dialogRef, dialogProps } = useNativeDialog({
    isOpen: true,
    onClose,
  });

  const descriptor = getActivityDescriptor(activity.activityType);
  const nextSeq =
    activity.items.reduce(
      (max, item) => Math.max(max, item.sequenceNumber ?? 0),
      activity.items.length,
    ) + 1;

  const [seriesPrefix, setSeriesPrefix] = useState(
    getActivityDisplayTitle(activity),
  );
  const [seriesStartNum, setSeriesStartNum] = useState(String(nextSeq));
  const [seriesCount, setSeriesCount] = useState(
    activity.plannedTotalCount
      ? String(Math.max(1, activity.plannedTotalCount - activity.items.length))
      : '12',
  );
  const [seriesIntervalWeeks, setSeriesIntervalWeeks] = useState('1');
  const [seriesIsAllDay, setSeriesIsAllDay] = useState(false);
  const [seriesStartDate, setSeriesStartDate] = useState(selectedDateKey);
  const [seriesStartTime, setSeriesStartTime] = useState('10:00');
  const [seriesEndTime, setSeriesEndTime] = useState(
    addMinutesToTime('10:00', descriptor.defaultDurationMinutes),
  );
  const [seriesLocation, setSeriesLocation] = useState(
    activity.defaultLocation ?? '',
  );
  const [seriesDefaultTheme, setSeriesDefaultTheme] = useState('');
  const { saving, error, setError, clearError, run } = useSubmitAction();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    clearError();

    const count = Number.parseInt(seriesCount, 10);
    const intervalWeeks = Number.parseInt(seriesIntervalWeeks, 10);
    const startNumber = Number.parseInt(seriesStartNum, 10);
    if (!Number.isFinite(count) || count < 1 || count > 52) {
      setError('Session count must be between 1 and 52.');
      return;
    }
    if (!Number.isFinite(intervalWeeks) || intervalWeeks < 1 || intervalWeeks > 8) {
      setError('Repeat interval must be between 1 and 8 weeks.');
      return;
    }

    let startAt: string;
    let endAt: string;
    if (seriesIsAllDay) {
      const range = allDayDatesToIsoRange(seriesStartDate, seriesStartDate);
      startAt = range.startAt;
      endAt = range.endAt;
    } else {
      startAt = localDateTimeToIso(seriesStartDate, seriesStartTime);
      endAt = localDateTimeToIso(seriesStartDate, seriesEndTime);
      if (new Date(endAt).getTime() < new Date(startAt).getTime()) {
        setError('End time must be on or after start time.');
        return;
      }
    }

    await run(async () => {
      await onGenerateSeries(activity.id, {
        startAt,
        endAt,
        count,
        intervalWeeks,
        titlePrefix: seriesPrefix.trim() || null,
        startNumber: Number.isFinite(startNumber) ? startNumber : 1,
        isAllDay: seriesIsAllDay,
        location: seriesLocation.trim() || null,
        defaultTheme: seriesDefaultTheme.trim() || null,
      });
      onSaved();
    }, 'Could not generate series.');
  };

  return (
    <dialog
      ref={dialogRef}
      className="atrium-dialog"
      aria-labelledby="uni-series-dialog-title"
      {...dialogProps}
    >
      <DialogHeader
        titleId="uni-series-dialog-title"
        kicker="Bulk Schedule Generator"
        title="Generate weekly series"
        onClose={onClose}
        closeLabel="Close dialog"
        closeButtonClassName="btn btn-ghost btn-icon"
      />

      <form className="uni-form" onSubmit={handleSubmit}>
        <p className="meta-text">
          Creates individual linked sessions in the University calendar so
          each week can have its own topic/theme and attendance status.
        </p>

        <div className="uni-form-grid-title-seq">
          <FormField
            htmlFor="uni-series-prefix"
            label="Title prefix"
            labelAs="span"
            className="field-group"
          >
            <input
              id="uni-series-prefix"
              type="text"
              className="input-control"
              value={seriesPrefix}
              onChange={(e) => setSeriesPrefix(e.target.value)}
              placeholder="Lecture"
              maxLength={140}
            />
          </FormField>

          <FormField
            htmlFor="uni-series-start-num"
            label="Start #"
            labelAs="span"
            className="field-group"
          >
            <input
              id="uni-series-start-num"
              type="number"
              min="0"
              max="10000"
              className="input-control mono-num"
              value={seriesStartNum}
              onChange={(e) => setSeriesStartNum(e.target.value)}
            />
          </FormField>
        </div>

        <FormGrid className="uni-form-grid-2">
          <FormField
            htmlFor="uni-series-count"
            label="Number of sessions (1–52)"
            labelAs="span"
            className="field-group"
          >
            <input
              id="uni-series-count"
              type="number"
              min="1"
              max="52"
              className="input-control mono-num"
              value={seriesCount}
              onChange={(e) => setSeriesCount(e.target.value)}
              required
            />
          </FormField>

          <FormField
            htmlFor="uni-series-interval"
            label="Every N weeks"
            labelAs="span"
            className="field-group"
          >
            <input
              id="uni-series-interval"
              type="number"
              min="1"
              max="8"
              className="input-control mono-num"
              value={seriesIntervalWeeks}
              onChange={(e) => setSeriesIntervalWeeks(e.target.value)}
              required
            />
          </FormField>
        </FormGrid>

        <label className="uni-checkbox-label">
          <input
            type="checkbox"
            checked={seriesIsAllDay}
            onChange={(e) => setSeriesIsAllDay(e.target.checked)}
          />
          <span>All-day deadlines</span>
        </label>

        <FormGrid columns={3} className="uni-form-grid-3">
          <FormField
            htmlFor="uni-series-start-date"
            label="First date"
            labelAs="span"
            className="field-group"
          >
            <input
              id="uni-series-start-date"
              type="date"
              className="input-control mono-num"
              value={seriesStartDate}
              onChange={(e) => setSeriesStartDate(e.target.value)}
              required
            />
          </FormField>

          {!seriesIsAllDay && (
            <>
              <FormField
                htmlFor="uni-series-start-time"
                label="Start time"
                labelAs="span"
                className="field-group"
              >
                <TimeInput
                  id="uni-series-start-time"
                  className="input-control mono-num"
                  timeFormat={timeFormat}
                  value={seriesStartTime}
                  onChange={setSeriesStartTime}
                  required
                />
              </FormField>

              <FormField
                htmlFor="uni-series-end-time"
                label="End time"
                labelAs="span"
                className="field-group"
              >
                <TimeInput
                  id="uni-series-end-time"
                  className="input-control mono-num"
                  timeFormat={timeFormat}
                  value={seriesEndTime}
                  onChange={setSeriesEndTime}
                  required
                />
              </FormField>
            </>
          )}
        </FormGrid>

        <FormField
          htmlFor="uni-series-location"
          label="Location (optional)"
          labelAs="span"
          className="field-group"
        >
          <input
            id="uni-series-location"
            type="text"
            className="input-control"
            value={seriesLocation}
            onChange={(e) => setSeriesLocation(e.target.value)}
            placeholder="Room / building"
            maxLength={280}
          />
        </FormField>

        <FormField
          htmlFor="uni-series-default-theme"
          label="Default theme (optional)"
          labelAs="span"
          className="field-group"
        >
          <input
            id="uni-series-default-theme"
            type="text"
            className="input-control"
            value={seriesDefaultTheme}
            onChange={(e) => setSeriesDefaultTheme(e.target.value)}
            placeholder="You can customize each week's theme individually afterward"
          />
        </FormField>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <FormFooter
          className="uni-dialog-footer"
          submitLabel="Generate sessions"
          savingLabel="Generating…"
          saving={saving}
        >
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
          >
            Cancel
          </button>
        </FormFooter>
      </form>
    </dialog>
  );
}

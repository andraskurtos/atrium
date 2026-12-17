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
import { SegmentedToggle } from '../../shared/components/SegmentedToggle';
import { TimeInput } from '../../shared/components/TimeInput';
import type {
  UniversityActivityItem,
  UniversityAttendanceStatus,
  UniversityCourseActivity,
} from '../../types/atrium';
import {
  getActivityDescriptor,
  getActivityDisplayTitle,
  getAttendanceStatusLabel,
  type CreateActivityItemInput,
  type UpdateActivityItemInput,
} from './universityClient';
import {
  addMinutesToTime,
  ATTENDANCE_STATUSES,
  itemScheduleToForm,
} from './universityFormHelpers';

interface ItemFormModalProps {
  activity: UniversityCourseActivity;
  item: UniversityActivityItem | null;
  selectedDateKey: string;
  timeFormat?: '24h' | '12h';
  onCreateItem: (
    activityId: string,
    input: CreateActivityItemInput,
  ) => Promise<void>;
  onUpdateItem: (
    itemId: string,
    input: UpdateActivityItemInput,
  ) => Promise<void>;
  onClose: () => void;
  onSaved: () => void;
}

export function ItemFormModal({
  activity,
  item,
  selectedDateKey,
  timeFormat = '24h',
  onCreateItem,
  onUpdateItem,
  onClose,
  onSaved,
}: ItemFormModalProps) {
  const { dialogRef, dialogProps } = useNativeDialog({
    isOpen: true,
    onClose,
  });

  const descriptor = getActivityDescriptor(activity.activityType);
  const nextSeq =
    activity.items.reduce(
      (max, candidate) => Math.max(max, candidate.sequenceNumber ?? 0),
      activity.items.length,
    ) + 1;
  const scheduleForm = item ? itemScheduleToForm(item, selectedDateKey) : null;
  const initialGradeUsesScore =
    item !== null &&
    item.gradeScore !== undefined &&
    item.gradeScore !== null &&
    item.gradeMaxScore !== undefined &&
    item.gradeMaxScore !== null;

  const [itemTitle, setItemTitle] = useState(
    item ? item.title : `${getActivityDisplayTitle(activity)} ${nextSeq}`,
  );
  const [itemTheme, setItemTheme] = useState(item ? item.theme ?? '' : '');
  const [itemNotes, setItemNotes] = useState(item ? item.notes ?? '' : '');
  const [itemSequence, setItemSequence] = useState(
    item && item.sequenceNumber !== null ? String(item.sequenceNumber) : item ? '' : String(nextSeq),
  );
  const [itemStatus, setItemStatus] = useState<UniversityAttendanceStatus>(
    item ? item.attendanceStatus : 'pending',
  );
  const [itemGradeMode, setItemGradeMode] = useState<'percent' | 'score'>(
    initialGradeUsesScore ? 'score' : 'percent',
  );
  const [itemGradePercent, setItemGradePercent] = useState(
    !initialGradeUsesScore &&
      item &&
      item.gradePercent !== undefined &&
      item.gradePercent !== null
      ? String(item.gradePercent)
      : '',
  );
  const [itemGradeScore, setItemGradeScore] = useState(
    initialGradeUsesScore && item
      ? String(item.gradeScore)
      : '',
  );
  const [itemGradeMaxScore, setItemGradeMaxScore] = useState(
    initialGradeUsesScore && item
      ? String(item.gradeMaxScore)
      : '',
  );
  const [itemPassingGrade, setItemPassingGrade] = useState(
    item &&
      item.passingGradePercent !== undefined &&
      item.passingGradePercent !== null
      ? String(item.passingGradePercent)
      : '',
  );
  const [itemSignatureOverride, setItemSignatureOverride] = useState<
    'inherit' | 'yes' | 'no'
  >(
    item
      ? item.requiredForSignature === true
        ? 'yes'
        : item.requiredForSignature === false
          ? 'no'
          : 'inherit'
      : 'inherit',
  );
  const [itemHasSchedule, setItemHasSchedule] = useState(
    item ? scheduleForm?.hasSchedule ?? false : false,
  );
  const [itemIsAllDay, setItemIsAllDay] = useState(
    item ? scheduleForm?.isAllDay ?? false : false,
  );
  const [itemStartDate, setItemStartDate] = useState(
    item ? scheduleForm?.startDate ?? selectedDateKey : selectedDateKey,
  );
  const [itemStartTime, setItemStartTime] = useState(
    item ? scheduleForm?.startTime ?? '10:00' : '10:00',
  );
  const [itemEndDate, setItemEndDate] = useState(
    item ? scheduleForm?.endDate ?? selectedDateKey : selectedDateKey,
  );
  const [itemEndTime, setItemEndTime] = useState(
    item
      ? scheduleForm?.endTime ?? '11:30'
      : addMinutesToTime('10:00', descriptor.defaultDurationMinutes),
  );
  const [itemLocation, setItemLocation] = useState(
    item
      ? scheduleForm?.hasSchedule
        ? scheduleForm.location
        : activity.defaultLocation ?? ''
      : activity.defaultLocation ?? '',
  );
  const { saving, error, setError, clearError, run } = useSubmitAction();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    clearError();

    const trimmedTitle = itemTitle.trim();
    if (!trimmedTitle) {
      setError('Title is required.');
      return;
    }

    let seqNum: number | null = null;
    if (itemSequence.trim()) {
      const parsed = Number.parseInt(itemSequence.trim(), 10);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10_000) {
        setError('Number must be 0–10000.');
        return;
      }
      seqNum = parsed;
    }

    let gradePercentVal: number | null = null;
    let gradeScoreVal: number | null = null;
    let gradeMaxScoreVal: number | null = null;
    if (itemGradeMode === 'percent') {
      if (itemGradePercent.trim()) {
        const parsed = Number(itemGradePercent.trim());
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1000) {
          setError('Grade percentage must be 0–1000.');
          return;
        }
        gradePercentVal = parsed;
      }
    } else if (itemGradeScore.trim() || itemGradeMaxScore.trim()) {
      const s = Number(itemGradeScore.trim());
      const m = Number(itemGradeMaxScore.trim());
      if (
        !itemGradeScore.trim() ||
        !itemGradeMaxScore.trim() ||
        !Number.isFinite(s) ||
        !Number.isFinite(m) ||
        s < 0 ||
        s > 999999.99 ||
        m <= 0 ||
        m > 999999.99
      ) {
        setError('Enter valid score (0–999999.99) and max score (> 0, ≤ 999999.99).');
        return;
      }
      gradeScoreVal = s;
      gradeMaxScoreVal = m;
    }

    let passingGradeVal: number | null = null;
    if (itemPassingGrade.trim()) {
      const parsed = Number(itemPassingGrade.trim());
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
        setError('Passing grade must be 0–100%.');
        return;
      }
      passingGradeVal = parsed;
    }

    const requiredForSigVal =
      itemSignatureOverride === 'inherit'
        ? null
        : itemSignatureOverride === 'yes';

    let schedule: CreateActivityItemInput['schedule'] = null;
    if (itemHasSchedule) {
      if (itemIsAllDay) {
        const { startAt, endAt } = allDayDatesToIsoRange(
          itemStartDate,
          itemEndDate || itemStartDate,
        );
        schedule = {
          startAt,
          endAt,
          isAllDay: true,
          location: itemLocation.trim() || null,
        };
      } else {
        const startIso = localDateTimeToIso(itemStartDate, itemStartTime);
        const endIso = localDateTimeToIso(
          itemEndDate || itemStartDate,
          itemEndTime,
        );
        if (new Date(endIso).getTime() < new Date(startIso).getTime()) {
          setError('End time must be on or after start time.');
          return;
        }
        schedule = {
          startAt: startIso,
          endAt: endIso,
          isAllDay: false,
          location: itemLocation.trim() || null,
        };
      }
    }

    await run(async () => {
      if (item) {
        await onUpdateItem(item.id, {
          title: trimmedTitle,
          theme: itemTheme.trim() || null,
          notes: itemNotes.trim() || null,
          sequenceNumber: seqNum,
          attendanceStatus: itemStatus,
          schedule,
          removeCalendarEvent: !itemHasSchedule && !!item.calendarEventId,
          gradePercent: gradePercentVal,
          gradeScore: gradeScoreVal,
          gradeMaxScore: gradeMaxScoreVal,
          passingGradePercent: passingGradeVal,
          requiredForSignature: requiredForSigVal,
        });
      } else {
        await onCreateItem(activity.id, {
          title: trimmedTitle,
          theme: itemTheme.trim() || null,
          notes: itemNotes.trim() || null,
          sequenceNumber: seqNum,
          attendanceStatus: itemStatus,
          schedule,
          gradePercent: gradePercentVal,
          gradeScore: gradeScoreVal,
          gradeMaxScore: gradeMaxScoreVal,
          passingGradePercent: passingGradeVal,
          requiredForSignature: requiredForSigVal,
        });
      }
      onSaved();
    }, 'Could not save item.');
  };

  return (
    <dialog
      ref={dialogRef}
      className="atrium-dialog"
      aria-labelledby="uni-item-dialog-title"
      {...dialogProps}
    >
      <DialogHeader
        titleId="uni-item-dialog-title"
        kicker={getActivityDisplayTitle(activity)}
        title={item ? 'Edit item' : 'Add item'}
        onClose={onClose}
        closeLabel="Close dialog"
        closeButtonClassName="btn btn-ghost btn-icon"
      />

      <form className="uni-form" onSubmit={handleSubmit}>
        <div className="uni-form-grid-title-seq">
          <FormField
            htmlFor="uni-item-title"
            label="Title *"
            rootAs="label"
            className="field-group"
          >
            <input
              id="uni-item-title"
              type="text"
              className="input-control"
              value={itemTitle}
              onChange={(e) => setItemTitle(e.target.value)}
              placeholder="e.g. Lecture 3 or Homework 1"
              maxLength={200}
              required
            />
          </FormField>

          <FormField
            htmlFor="uni-item-sequence"
            label="# (optional)"
            rootAs="label"
            className="field-group"
          >
            <input
              id="uni-item-sequence"
              type="number"
              min="0"
              max="10000"
              className="input-control mono-num"
              value={itemSequence}
              onChange={(e) => setItemSequence(e.target.value)}
              placeholder="1"
            />
          </FormField>
        </div>

        <FormField
          htmlFor="uni-item-theme"
          label="Theme / Topic description (optional)"
          rootAs="label"
          className="field-group"
        >
          <textarea
            id="uni-item-theme"
            className="input-control uni-textarea"
            rows={2}
            value={itemTheme}
            onChange={(e) => setItemTheme(e.target.value)}
            placeholder="Topic covered in this lecture, homework brief, exam chapters…"
          />
        </FormField>

        <FormGrid className="uni-form-grid-2">
          <FormField
            htmlFor="uni-item-status"
            label="Attendance / Status"
            rootAs="label"
            className="field-group"
          >
            <select
              id="uni-item-status"
              className="input-control"
              value={itemStatus}
              onChange={(e) =>
                setItemStatus(e.target.value as UniversityAttendanceStatus)
              }
            >
              {ATTENDANCE_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {getAttendanceStatusLabel(st, activity.activityType)}
                </option>
              ))}
            </select>
          </FormField>

          <FormField
            htmlFor="uni-item-notes"
            label="Notes (optional)"
            rootAs="label"
            className="field-group"
          >
            <input
              id="uni-item-notes"
              type="text"
              className="input-control"
              value={itemNotes}
              onChange={(e) => setItemNotes(e.target.value)}
              placeholder="Prep checklist, reminders…"
            />
          </FormField>
        </FormGrid>

        <fieldset className="uni-fieldset">
          <legend className="kicker">Grade &amp; Signature (Optional)</legend>
          <SegmentedToggle
            value={itemGradeMode}
            onChange={setItemGradeMode}
            ariaLabel="Item grade input mode"
            options={[
              { id: 'percent', label: 'Percentage (%)' },
              { id: 'score', label: 'Score / Max' },
            ]}
          />

          {itemGradeMode === 'percent' ? (
            <FormField
              htmlFor="uni-item-grade-percent"
              label="Grade (%)"
              rootAs="label"
              className="field-group"
            >
              <input
                id="uni-item-grade-percent"
                type="number"
                min="0"
                max="1000"
                step="any"
                className="input-control mono-num"
                value={itemGradePercent}
                onChange={(e) => setItemGradePercent(e.target.value)}
                placeholder="e.g. 75"
              />
            </FormField>
          ) : (
            <FormGrid className="uni-form-grid-2">
              <FormField
                htmlFor="uni-item-grade-score"
                label="Score"
                rootAs="label"
                className="field-group"
              >
                <input
                  id="uni-item-grade-score"
                  type="number"
                  min="0"
                  max="999999.99"
                  step="any"
                  className="input-control mono-num"
                  value={itemGradeScore}
                  onChange={(e) => setItemGradeScore(e.target.value)}
                  placeholder="e.g. 18"
                />
              </FormField>
              <FormField
                htmlFor="uni-item-grade-max-score"
                label="Max score"
                rootAs="label"
                className="field-group"
              >
                <input
                  id="uni-item-grade-max-score"
                  type="number"
                  min="0.01"
                  max="999999.99"
                  step="any"
                  className="input-control mono-num"
                  value={itemGradeMaxScore}
                  onChange={(e) => setItemGradeMaxScore(e.target.value)}
                  placeholder="e.g. 25"
                />
              </FormField>
            </FormGrid>
          )}

          <FormGrid className="uni-form-grid-2">
            <FormField
              htmlFor="uni-item-passing-grade"
              label={`Passing grade % (default ${activity.defaultPassingGradePercent ?? 40}%)`}
              rootAs="label"
              className="field-group"
            >
              <input
                id="uni-item-passing-grade"
                type="number"
                min="0"
                max="100"
                step="any"
                className="input-control mono-num"
                value={itemPassingGrade}
                onChange={(e) => setItemPassingGrade(e.target.value)}
                placeholder={String(activity.defaultPassingGradePercent ?? 40)}
              />
            </FormField>

            <FormField
              htmlFor="uni-item-signature"
              label="Required for signature"
              rootAs="label"
              className="field-group"
            >
              <select
                id="uni-item-signature"
                className="input-control"
                value={itemSignatureOverride}
                onChange={(e) =>
                  setItemSignatureOverride(
                    e.target.value as 'inherit' | 'yes' | 'no',
                  )
                }
              >
                <option value="inherit">
                  Default (
                  {(activity.requiredForSignature ??
                    activity.activityType !== 'exam')
                    ? 'Required'
                    : 'Not required'}
                  )
                </option>
                <option value="yes">Required</option>
                <option value="no">Not required</option>
              </select>
            </FormField>
          </FormGrid>
        </fieldset>

        <fieldset className="uni-fieldset">
          <label className="uni-checkbox-label">
            <input
              type="checkbox"
              checked={itemHasSchedule}
              onChange={(e) => setItemHasSchedule(e.target.checked)}
            />
            <span>Tie to University Calendar event</span>
          </label>

          {itemHasSchedule && (
            <div className="uni-schedule-fields">
              <label className="uni-checkbox-label">
                <input
                  type="checkbox"
                  checked={itemIsAllDay}
                  onChange={(e) => setItemIsAllDay(e.target.checked)}
                />
                <span>All-day event / deadline</span>
              </label>

              <FormGrid className="uni-form-grid-2">
                <FormField
                  htmlFor="uni-item-start-date"
                  label="Start date"
                  rootAs="label"
                  className="field-group"
                >
                  <input
                    id="uni-item-start-date"
                    type="date"
                    className="input-control mono-num"
                    value={itemStartDate}
                    onChange={(e) => {
                      setItemStartDate(e.target.value);
                      if (itemEndDate < e.target.value) {
                        setItemEndDate(e.target.value);
                      }
                    }}
                    required
                  />
                </FormField>

                {!itemIsAllDay && (
                  <FormField
                    htmlFor="uni-item-start-time"
                    label="Start time"
                    rootAs="label"
                    className="field-group"
                  >
                    <TimeInput
                      id="uni-item-start-time"
                      className="input-control mono-num"
                      timeFormat={timeFormat}
                      value={itemStartTime}
                      onChange={setItemStartTime}
                      required
                    />
                  </FormField>
                )}
              </FormGrid>

              <FormGrid className="uni-form-grid-2">
                <FormField
                  htmlFor="uni-item-end-date"
                  label="End date"
                  rootAs="label"
                  className="field-group"
                >
                  <input
                    id="uni-item-end-date"
                    type="date"
                    className="input-control mono-num"
                    value={itemEndDate}
                    onChange={(e) => setItemEndDate(e.target.value)}
                    required
                  />
                </FormField>

                {!itemIsAllDay && (
                  <FormField
                    htmlFor="uni-item-end-time"
                    label="End time"
                    rootAs="label"
                    className="field-group"
                  >
                    <TimeInput
                      id="uni-item-end-time"
                      className="input-control mono-num"
                      timeFormat={timeFormat}
                      value={itemEndTime}
                      onChange={setItemEndTime}
                      required
                    />
                  </FormField>
                )}
              </FormGrid>

              <FormField
                htmlFor="uni-item-location"
                label="Location (optional)"
                rootAs="label"
                className="field-group"
              >
                <input
                  id="uni-item-location"
                  type="text"
                  className="input-control"
                  value={itemLocation}
                  onChange={(e) => setItemLocation(e.target.value)}
                  placeholder="Room / building / link"
                  maxLength={280}
                />
              </FormField>
            </div>
          )}
        </fieldset>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <FormFooter
          className="uni-dialog-footer"
          submitLabel={item ? 'Save changes' : 'Add item'}
          savingLabel="Saving…"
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

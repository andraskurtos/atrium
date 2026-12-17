import { useState, type FormEvent } from 'react';
import { useNativeDialog } from '../../shared/hooks/useNativeDialog';
import { useSubmitAction } from '../../shared/hooks/useSubmitAction';
import { DialogHeader } from '../../shared/components/DialogHeader';
import { FormField } from '../../shared/components/FormField';
import { FormFooter } from '../../shared/components/FormFooter';
import { FormGrid } from '../../shared/components/FormGrid';
import type {
  UniversityActivityType,
  UniversityCourseActivity,
} from '../../types/atrium';
import {
  defaultRequiredForSignature,
  getActivityDescriptor,
  UNIVERSITY_ACTIVITY_TYPES,
  type CreateActivityInput,
  type UpdateActivityInput,
} from './universityClient';

interface ActivityFormModalProps {
  courseId: string | null;
  activity: UniversityCourseActivity | null;
  onCreateActivity: (
    courseId: string,
    input: CreateActivityInput,
  ) => Promise<void>;
  onUpdateActivity: (
    activityId: string,
    input: UpdateActivityInput,
  ) => Promise<void>;
  onClose: () => void;
  onSaved: () => void;
}

export function ActivityFormModal({
  courseId,
  activity,
  onCreateActivity,
  onUpdateActivity,
  onClose,
  onSaved,
}: ActivityFormModalProps) {
  const { dialogRef, dialogProps } = useNativeDialog({
    isOpen: true,
    onClose,
  });

  const [actType, setActType] = useState<UniversityActivityType>(
    activity ? activity.activityType : 'lecture',
  );
  const [actTitle, setActTitle] = useState(activity ? activity.title ?? '' : '');
  const [actLocation, setActLocation] = useState(
    activity ? activity.defaultLocation ?? '' : '',
  );
  const [actDescription, setActDescription] = useState(
    activity ? activity.description ?? '' : '',
  );
  const [actMinCount, setActMinCount] = useState(
    activity && activity.minAttendanceCount !== null
      ? String(activity.minAttendanceCount)
      : '',
  );
  const [actMinPercent, setActMinPercent] = useState(
    activity && activity.minAttendancePercent !== null
      ? String(activity.minAttendancePercent)
      : '',
  );
  const [actPlannedTotal, setActPlannedTotal] = useState(
    activity && activity.plannedTotalCount !== null
      ? String(activity.plannedTotalCount)
      : '',
  );
  const [actRequiredForSignature, setActRequiredForSignature] = useState(
    activity
      ? activity.requiredForSignature ??
          defaultRequiredForSignature(activity.activityType)
      : defaultRequiredForSignature('lecture'),
  );
  const [actDefaultPassingGrade, setActDefaultPassingGrade] = useState(
    activity &&
      activity.defaultPassingGradePercent !== undefined &&
      activity.defaultPassingGradePercent !== null
      ? String(activity.defaultPassingGradePercent)
      : '',
  );
  const { saving, error, setError, clearError, run } = useSubmitAction();

  const actSupportsAttendance = getActivityDescriptor(actType).supportsAttendance;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!courseId) return;
    clearError();

    const descriptor = getActivityDescriptor(actType);
    let minCount: number | null = null;
    let minPercent: number | null = null;
    let plannedTotal: number | null = null;
    let defaultPassing: number | null = null;

    if (descriptor.supportsAttendance) {
      if (actMinCount.trim()) {
        const parsed = Number.parseInt(actMinCount.trim(), 10);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1000) {
          setError('Minimum attendance count must be 0–1000.');
          return;
        }
        minCount = parsed;
      }
      if (actMinPercent.trim()) {
        const parsed = Number(actMinPercent.trim());
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
          setError('Minimum attendance percentage must be 0–100.');
          return;
        }
        minPercent = parsed;
      }
      if (actPlannedTotal.trim()) {
        const parsed = Number.parseInt(actPlannedTotal.trim(), 10);
        if (!Number.isFinite(parsed) || parsed < 1 || parsed > 1000) {
          setError('Planned total must be 1–1000.');
          return;
        }
        plannedTotal = parsed;
      }
    }

    if (actDefaultPassingGrade.trim()) {
      const parsed = Number(actDefaultPassingGrade.trim());
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
        setError('Default passing grade must be 0–100%.');
        return;
      }
      defaultPassing = parsed;
    }

    await run(async () => {
      if (activity) {
        await onUpdateActivity(activity.id, {
          title: actTitle.trim() || null,
          description: actDescription.trim() || null,
          defaultLocation: actLocation.trim() || null,
          minAttendanceCount: minCount,
          minAttendancePercent: minPercent,
          plannedTotalCount: plannedTotal,
          requiredForSignature: actRequiredForSignature,
          defaultPassingGradePercent: defaultPassing,
        });
      } else {
        await onCreateActivity(courseId, {
          activityType: actType,
          title: actTitle.trim() || null,
          description: actDescription.trim() || null,
          defaultLocation: actLocation.trim() || null,
          minAttendanceCount: minCount,
          minAttendancePercent: minPercent,
          plannedTotalCount: plannedTotal,
          requiredForSignature: actRequiredForSignature,
          defaultPassingGradePercent: defaultPassing,
        });
      }
      onSaved();
    }, 'Could not save activity.');
  };

  return (
    <dialog
      ref={dialogRef}
      className="atrium-dialog"
      aria-labelledby="uni-activity-dialog-title"
      {...dialogProps}
    >
      <DialogHeader
        titleId="uni-activity-dialog-title"
        kicker="Course Activity"
        title={activity ? 'Edit activity' : 'Add activity'}
        onClose={onClose}
        closeLabel="Close dialog"
        closeButtonClassName="btn btn-ghost btn-icon"
      />

      <form className="uni-form" onSubmit={handleSubmit}>
        <FormField
          htmlFor="uni-activity-type"
          label="Activity type"
          labelAs="span"
          className="field-group"
        >
          <select
            id="uni-activity-type"
            className="input-control"
            value={actType}
            disabled={activity !== null}
            onChange={(e) => {
              const nextType = e.target.value as UniversityActivityType;
              setActType(nextType);
              if (!activity) {
                setActRequiredForSignature(defaultRequiredForSignature(nextType));
              }
            }}
          >
            {UNIVERSITY_ACTIVITY_TYPES.map((t) => (
              <option key={t.type} value={t.type}>
                {t.label}
              </option>
            ))}
          </select>
        </FormField>

        <FormGrid className="uni-form-grid-2">
          <FormField
            htmlFor="uni-activity-title"
            label="Custom title (optional)"
            labelAs="span"
            className="field-group"
          >
            <input
              id="uni-activity-title"
              type="text"
              className="input-control"
              value={actTitle}
              onChange={(e) => setActTitle(e.target.value)}
              placeholder={getActivityDescriptor(actType).label}
              maxLength={120}
            />
          </FormField>

          <FormField
            htmlFor="uni-activity-location"
            label="Default location (optional)"
            labelAs="span"
            className="field-group"
          >
            <input
              id="uni-activity-location"
              type="text"
              className="input-control"
              value={actLocation}
              onChange={(e) => setActLocation(e.target.value)}
              placeholder="e.g. Building Q, Room 102"
              maxLength={280}
            />
          </FormField>
        </FormGrid>

        <FormField
          htmlFor="uni-activity-description"
          label="Description (optional)"
          labelAs="span"
          className="field-group"
        >
          <textarea
            id="uni-activity-description"
            className="input-control uni-textarea"
            rows={2}
            value={actDescription}
            onChange={(e) => setActDescription(e.target.value)}
            placeholder="Requirements, submission rules, materials…"
          />
        </FormField>

        {actSupportsAttendance && (
          <fieldset className="uni-fieldset">
            <legend className="kicker">
              Attendance / Completion Minimum (Optional)
            </legend>
            <p className="meta-text">
              Leave blank if this activity has no attendance requirement yet.
            </p>
            <FormGrid columns={3} className="uni-form-grid-3">
              <FormField
                htmlFor="uni-activity-min-count"
                label="Min count"
                labelAs="span"
                className="field-group"
              >
                <input
                  id="uni-activity-min-count"
                  type="number"
                  min="0"
                  max="1000"
                  className="input-control mono-num"
                  value={actMinCount}
                  onChange={(e) => setActMinCount(e.target.value)}
                  placeholder="e.g. 10"
                />
              </FormField>

              <FormField
                htmlFor="uni-activity-min-percent"
                label="Min rate (%)"
                labelAs="span"
                className="field-group"
              >
                <input
                  id="uni-activity-min-percent"
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  className="input-control mono-num"
                  value={actMinPercent}
                  onChange={(e) => setActMinPercent(e.target.value)}
                  placeholder="e.g. 70"
                />
              </FormField>

              <FormField
                htmlFor="uni-activity-planned-total"
                label="Planned total"
                labelAs="span"
                className="field-group"
              >
                <input
                  id="uni-activity-planned-total"
                  type="number"
                  min="1"
                  max="1000"
                  className="input-control mono-num"
                  value={actPlannedTotal}
                  onChange={(e) => setActPlannedTotal(e.target.value)}
                  placeholder="e.g. 14"
                />
              </FormField>
            </FormGrid>
          </fieldset>
        )}

        <fieldset className="uni-fieldset">
          <legend className="kicker">Signature &amp; Passing Grade</legend>
          <label className="uni-checkbox-label">
            <input
              type="checkbox"
              checked={actRequiredForSignature}
              onChange={(e) => setActRequiredForSignature(e.target.checked)}
            />
            <span>Required for signature (all except Exam by default)</span>
          </label>
          <FormField
            htmlFor="uni-activity-default-passing"
            label="Default passing grade % (optional, defaults to 40%)"
            labelAs="span"
            className="field-group"
          >
            <input
              id="uni-activity-default-passing"
              type="number"
              min="0"
              max="100"
              step="any"
              className="input-control mono-num"
              value={actDefaultPassingGrade}
              onChange={(e) => setActDefaultPassingGrade(e.target.value)}
              placeholder="40"
            />
          </FormField>
        </fieldset>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <FormFooter
          className="uni-dialog-footer"
          submitLabel={activity ? 'Save activity' : 'Add activity'}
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

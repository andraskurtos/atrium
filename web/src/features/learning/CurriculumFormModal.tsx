import { useState, type FormEvent } from 'react';
import { CALENDAR_COLOR_PALETTE } from '../calendar/calendarClient';
import { useNativeDialog } from '../../shared/hooks/useNativeDialog';
import { useSubmitAction } from '../../shared/hooks/useSubmitAction';
import { DialogHeader } from '../../shared/components/DialogHeader';
import { FormField } from '../../shared/components/FormField';
import { FormFooter } from '../../shared/components/FormFooter';
import type {
  LearningCurriculumDetail,
  LearningCurriculumStatus,
  LearningCurriculumSummary,
} from '../../types/atrium';
import {
  createCurriculum,
  updateCurriculum,
} from './learningClient';

interface CurriculumFormModalProps {
  curriculum: LearningCurriculumSummary | null;
  defaultColor: string;
  onClose: () => void;
  onSaved: (result: {
    curriculum: LearningCurriculumDetail;
    created: boolean;
  }) => void | Promise<void>;
}

export function CurriculumFormModal({
  curriculum,
  defaultColor,
  onClose,
  onSaved,
}: CurriculumFormModalProps) {
  const { dialogRef, dialogProps } = useNativeDialog({
    isOpen: true,
    onClose,
  });

  const [currTitle, setCurrTitle] = useState(curriculum ? curriculum.title : '');
  const [currGoal, setCurrGoal] = useState(
    curriculum ? curriculum.goal ?? '' : '',
  );
  const [currDescription, setCurrDescription] = useState(
    curriculum ? curriculum.description ?? '' : '',
  );
  const [currColor, setCurrColor] = useState<string>(
    curriculum ? curriculum.color : defaultColor,
  );
  const [currStatus, setCurrStatus] = useState<LearningCurriculumStatus>(
    curriculum ? curriculum.status : 'active',
  );
  const { saving, error, setError, clearError, run } = useSubmitAction();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    clearError();
    const trimmed = currTitle.trim();
    if (!trimmed) {
      setError('Curriculum title is required.');
      return;
    }

    await run(async () => {
      if (curriculum) {
        const updated = await updateCurriculum(curriculum.id, {
          title: trimmed,
          goal: currGoal.trim() || null,
          description: currDescription.trim() || null,
          color: currColor,
          status: currStatus,
        });
        await onSaved({ curriculum: updated, created: false });
      } else {
        const created = await createCurriculum({
          title: trimmed,
          goal: currGoal.trim() || null,
          description: currDescription.trim() || null,
          color: currColor,
          status: currStatus,
        });
        await onSaved({ curriculum: created, created: true });
      }
    }, 'Could not save curriculum.');
  };

  return (
    <dialog
      ref={dialogRef}
      className="atrium-dialog"
      aria-labelledby="learn-curriculum-dialog-title"
      {...dialogProps}
    >
      <DialogHeader
        titleId="learn-curriculum-dialog-title"
        kicker="Curriculum"
        title={curriculum ? 'Edit curriculum' : 'New curriculum'}
        onClose={onClose}
        closeLabel="Close dialog"
      />

      <form className="uni-form" onSubmit={handleSubmit}>
        <FormField
          htmlFor="learn-curriculum-title"
          label="Title *"
          rootAs="label"
          className="field-group"
        >
          <input
            id="learn-curriculum-title"
            type="text"
            className="input-control"
            value={currTitle}
            onChange={(e) => setCurrTitle(e.target.value)}
            placeholder="e.g. Distributed Systems Foundations"
            required
          />
        </FormField>

        <FormField
          htmlFor="learn-curriculum-goal"
          label="Goal (optional)"
          rootAs="label"
          className="field-group"
        >
          <input
            id="learn-curriculum-goal"
            type="text"
            className="input-control"
            value={currGoal}
            onChange={(e) => setCurrGoal(e.target.value)}
            placeholder="e.g. Implement Raft & pass systems interviews"
          />
        </FormField>

        <FormField
          htmlFor="learn-curriculum-status"
          label="Status"
          rootAs="label"
          className="field-group"
        >
          <select
            id="learn-curriculum-status"
            className="input-control"
            value={currStatus}
            onChange={(e) =>
              setCurrStatus(e.target.value as LearningCurriculumStatus)
            }
          >
            <option value="active">Active</option>
            <option value="completed">Completed</option>
            <option value="archived">Archived</option>
          </select>
        </FormField>

        <FormField label="Accent Color" labelAs="span" bare className="field-group">
          <div className="uni-color-swatches">
            {CALENDAR_COLOR_PALETTE.map((hex) => (
              <button
                key={hex}
                type="button"
                className={`uni-color-swatch ${
                  currColor.toLowerCase() === hex.toLowerCase()
                    ? 'is-selected'
                    : ''
                }`}
                style={{ backgroundColor: hex }}
                aria-label={`Select color ${hex}`}
                aria-pressed={currColor.toLowerCase() === hex.toLowerCase()}
                onClick={() => setCurrColor(hex)}
              />
            ))}
          </div>
        </FormField>

        <FormField
          htmlFor="learn-curriculum-description"
          label="Description (optional)"
          rootAs="label"
          className="field-group"
        >
          <textarea
            id="learn-curriculum-description"
            className="input-control uni-textarea"
            rows={3}
            value={currDescription}
            onChange={(e) => setCurrDescription(e.target.value)}
            placeholder="Scope, key textbooks, or milestones…"
          />
        </FormField>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <FormFooter
          className="uni-dialog-footer"
          submitLabel={curriculum ? 'Save changes' : 'Create curriculum'}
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

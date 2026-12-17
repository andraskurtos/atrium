import { useState, type FormEvent } from 'react';
import { useNativeDialog } from '../../shared/hooks/useNativeDialog';
import { useSubmitAction } from '../../shared/hooks/useSubmitAction';
import { DialogHeader } from '../../shared/components/DialogHeader';
import { FormField } from '../../shared/components/FormField';
import { FormFooter } from '../../shared/components/FormFooter';
import { FormGrid } from '../../shared/components/FormGrid';
import type {
  LearningCurriculumDetail,
  LearningModule,
} from '../../types/atrium';
import {
  createLearningModule,
  updateLearningModule,
} from './learningClient';

interface ModuleFormModalProps {
  curriculum: LearningCurriculumDetail | null;
  module: LearningModule | null;
  onClose: () => void;
  onSaved: (result: {
    title: string;
    created: boolean;
  }) => void | Promise<void>;
}

export function ModuleFormModal({
  curriculum,
  module,
  onClose,
  onSaved,
}: ModuleFormModalProps) {
  const { dialogRef, dialogProps } = useNativeDialog({
    isOpen: true,
    onClose,
  });

  const [modTitle, setModTitle] = useState(module ? module.title : '');
  const [modDescription, setModDescription] = useState(
    module ? module.description ?? '' : '',
  );
  const [modSortOrder, setModSortOrder] = useState(
    module
      ? String(module.sortOrder)
      : curriculum
        ? String(curriculum.modules.length + 1)
        : '1',
  );
  const { saving, error, setError, clearError, run } = useSubmitAction();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!curriculum) return;
    clearError();
    const trimmed = modTitle.trim();
    if (!trimmed) {
      setError('Module title is required.');
      return;
    }

    let parsedOrder: number | null = null;
    if (modSortOrder.trim()) {
      const n = Number.parseInt(modSortOrder.trim(), 10);
      if (!Number.isFinite(n) || n < 0 || n > 10_000) {
        setError('Order must be an integer between 0 and 10000.');
        return;
      }
      parsedOrder = n;
    }

    await run(async () => {
      if (module) {
        await updateLearningModule(module.id, {
          title: trimmed,
          description: modDescription.trim() || null,
          sortOrder: parsedOrder,
        });
        await onSaved({ title: trimmed, created: false });
      } else {
        await createLearningModule(curriculum.id, {
          title: trimmed,
          description: modDescription.trim() || null,
          sortOrder: parsedOrder,
        });
        await onSaved({ title: trimmed, created: true });
      }
    }, 'Could not save module.');
  };

  return (
    <dialog
      ref={dialogRef}
      className="atrium-dialog"
      aria-labelledby="learn-module-dialog-title"
      {...dialogProps}
    >
      <DialogHeader
        titleId="learn-module-dialog-title"
        kicker="Module"
        title={module ? 'Edit module' : 'Add module'}
        onClose={onClose}
        closeLabel="Close dialog"
      />

      <form className="uni-form" onSubmit={handleSubmit}>
        <FormGrid>
          <FormField
            htmlFor="learn-module-title"
            label="Module Title *"
            labelAs="span"
            className="field-group"
          >
            <input
              id="learn-module-title"
              type="text"
              className="input-control"
              value={modTitle}
              onChange={(e) => setModTitle(e.target.value)}
              placeholder="e.g. Consensus & Replication"
              required
            />
          </FormField>
          <FormField
            htmlFor="learn-module-sort-order"
            label="Sort Order"
            labelAs="span"
            className="field-group"
          >
            <input
              id="learn-module-sort-order"
              type="number"
              min="0"
              max="10000"
              className="input-control mono-num"
              value={modSortOrder}
              onChange={(e) => setModSortOrder(e.target.value)}
            />
          </FormField>
        </FormGrid>

        <FormField
          htmlFor="learn-module-description"
          label="Description (optional)"
          labelAs="span"
          className="field-group"
        >
          <textarea
            id="learn-module-description"
            className="input-control uni-textarea"
            rows={3}
            value={modDescription}
            onChange={(e) => setModDescription(e.target.value)}
            placeholder="What this module covers…"
          />
        </FormField>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <FormFooter
          className="uni-dialog-footer"
          submitLabel={module ? 'Save changes' : 'Add module'}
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

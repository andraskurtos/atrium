import { useEffect, useId } from 'react';
import { DialogHeader } from '../../shared/components/DialogHeader';
import { useNativeDialog } from '../../shared/hooks/useNativeDialog';
import { useSubmitAction } from '../../shared/hooks/useSubmitAction';
import type { OfflineConflictState } from './conflicts.ts';
import {
  availableConflictChoices,
  conflictChoiceDescription,
  conflictChoiceLabel,
  conflictEntityLabel,
  isDeleteVsEditConflict,
  type ConflictResolutionChoice,
  type ConflictResolutionResult,
} from './conflictResolution.ts';
import { resolveConflict } from './runtime.ts';

function readStringField(
  value: unknown,
  field: 'title' | 'name',
): string | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = (value as Record<string, unknown>)[field];
  return typeof candidate === 'string' && candidate.trim()
    ? candidate.trim()
    : null;
}

function conflictItemTitle(
  conflict: OfflineConflictState,
  entityLabel: string,
): string {
  return (
    readStringField(conflict.serverCopy, conflict.entityType === 'noteFolder' ? 'name' : 'title') ??
    readStringField(conflict.localPayload, conflict.entityType === 'noteFolder' ? 'name' : 'title') ??
    `Untitled ${entityLabel}`
  );
}

function readServerVersion(conflict: OfflineConflictState): number | null {
  if (!conflict.serverCopy || typeof conflict.serverCopy !== 'object') {
    return null;
  }
  const version = (conflict.serverCopy as { version?: unknown }).version;
  return typeof version === 'number' ? version : null;
}

export interface ConflictResolutionDialogProps {
  isOpen: boolean;
  conflict: OfflineConflictState | null;
  onClose: () => void;
  /** Called after a resolution succeeds (before the dialog closes). */
  onResolved?: (result: ConflictResolutionResult) => void | Promise<void>;
  /**
   * Optional override for the resolution call. Defaults to the runtime
   * `resolveConflict(entityType, entityId, choice)`.
   */
  resolve?: (choice: ConflictResolutionChoice) => Promise<ConflictResolutionResult>;
}

/**
 * Reusable conflict-resolution dialog for notes, folders, and calendar events.
 * Driven by `OfflineConflictState`: keep-mine/keep-server/keep-both for
 * edit-vs-edit conflicts, keep-delete/keep-server for delete-vs-edit conflicts.
 */
export function ConflictResolutionDialog({
  isOpen,
  conflict,
  onClose,
  onResolved,
  resolve,
}: ConflictResolutionDialogProps) {
  const titleId = useId();
  const { dialogRef, dialogProps } = useNativeDialog({ isOpen, onClose });
  const { saving, error, clearError, run } = useSubmitAction();

  useEffect(() => {
    if (isOpen) clearError();
  }, [isOpen, conflict?.entityId, conflict?.entityType, clearError]);

  const handleResolve = async (choice: ConflictResolutionChoice) => {
    if (!conflict) return;
    const result = await run(
      () =>
        resolve
          ? resolve(choice)
          : resolveConflict(conflict.entityType, conflict.entityId, choice),
      'Could not resolve this sync conflict.',
    );
    if (!result) return;
    await onResolved?.(result);
    onClose();
  };

  const entityLabel = conflict ? conflictEntityLabel(conflict.entityType) : 'item';
  const choices = conflict ? availableConflictChoices(conflict) : [];
  const deleteVsEdit = conflict ? isDeleteVsEditConflict(conflict) : false;
  const serverVersion = conflict ? readServerVersion(conflict) : null;
  const itemTitle = conflict ? conflictItemTitle(conflict, entityLabel) : '';

  return (
    <dialog
      ref={dialogRef}
      className="atrium-dialog conflict-dialog"
      aria-labelledby={titleId}
      {...dialogProps}
    >
      {conflict && (
        <>
          <DialogHeader
            titleId={titleId}
            title="Resolve sync conflict"
            kicker={`${entityLabel} · sync conflict`}
            subtitle={itemTitle}
            onClose={onClose}
            closeLabel="Close conflict dialog"
          />
          <div className="conflict-dialog-body">
            <p className="conflict-dialog-summary">
              This {entityLabel} changed on the server while you had local
              changes that could not be synced
              {serverVersion !== null ? ` (server version ${serverVersion})` : ''}.
              Nothing is discarded until you choose how to resolve it.
            </p>
            {deleteVsEdit && (
              <p className="conflict-dialog-note" role="note">
                A deletion is involved in this conflict, so Keep both is not
                available.
              </p>
            )}
            <div className="conflict-dialog-choices">
              {choices.map((choice) => (
                <button
                  key={choice}
                  type="button"
                  className={`btn btn-secondary conflict-choice is-${choice}`}
                  disabled={saving}
                  onClick={() => void handleResolve(choice)}
                >
                  <span className="conflict-choice-label">
                    {conflictChoiceLabel(conflict, choice)}
                  </span>
                  <span className="conflict-choice-description">
                    {conflictChoiceDescription(conflict, choice)}
                  </span>
                </button>
              ))}
            </div>
            {error && (
              <p className="calendar-inline-error" role="alert">
                {error}
              </p>
            )}
            <div className="conflict-dialog-actions">
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                disabled={saving}
                onClick={onClose}
              >
                Cancel
              </button>
            </div>
          </div>
        </>
      )}
    </dialog>
  );
}

import { useCallback, useState } from 'react';
import type { OfflineConflictState } from './conflicts.ts';
import type { OfflineEntityType } from './outbox.ts';
import { getActiveConflict } from './runtime.ts';

export interface ConflictResolutionDialogController {
  conflictDialog: OfflineConflictState | null;
  openConflictDialog: (
    entityType: OfflineEntityType,
    entityId: string,
  ) => Promise<void>;
  closeConflictDialog: () => void;
}

/**
 * Shared conflict-dialog open/close state for the app shell and notes page.
 * Looks up the persisted conflict before opening and announces when it is
 * already resolved.
 */
export function useConflictResolutionDialog(
  announce: (message: string) => void,
): ConflictResolutionDialogController {
  const [conflictDialog, setConflictDialog] =
    useState<OfflineConflictState | null>(null);

  const openConflictDialog = useCallback(
    async (entityType: OfflineEntityType, entityId: string) => {
      const conflict = await getActiveConflict(entityType, entityId);
      if (!conflict) {
        announce('That sync conflict is no longer active.');
        return;
      }
      setConflictDialog(conflict);
    },
    [announce],
  );

  const closeConflictDialog = useCallback(() => {
    setConflictDialog(null);
  }, []);

  return { conflictDialog, openConflictDialog, closeConflictDialog };
}

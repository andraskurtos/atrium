import type { OfflineSessionMarker } from './types.ts';

export type RefreshFailureOutcome = 'rejected' | 'unreachable';

export interface SessionPreservation {
  preserveOutbox: boolean;
  preserveMirror: boolean;
  preserveMarker: boolean;
}

export type OfflineRecoveryAction =
  | 'stay-offline'
  | 'prompt-relogin'
  | 'signed-out';

export interface OfflineRecoveryDecision {
  action: OfflineRecoveryAction;
  authExpired: boolean;
  preservation: SessionPreservation;
  pendingOperationCount: number;
}

export interface RefreshFailureInput {
  outcome: RefreshFailureOutcome;
  marker: OfflineSessionMarker | null;
  mirrorHasData: boolean;
  pendingOperationCount: number;
}

/**
 * Decides what to do when the access token could not be refreshed.
 *
 * - A network failure never wipes or invalidates the local session: the user
 *   keeps reading from the mirror and pending work stays queued.
 * - A definite auth rejection with local data preserves the mirror, outbox,
 *   and marker and prompts a non-destructive re-login so pending operations
 *   can replay after the same user signs back in.
 */
export function decideRefreshFailureRecovery(
  input: RefreshFailureInput,
): OfflineRecoveryDecision {
  const preservation: SessionPreservation = {
    preserveOutbox: true,
    preserveMirror: true,
    preserveMarker: true,
  };
  if (input.outcome === 'unreachable') {
    return {
      action: 'stay-offline',
      authExpired: false,
      preservation,
      pendingOperationCount: input.pendingOperationCount,
    };
  }
  const hasLocalData =
    Boolean(input.marker) &&
    (input.mirrorHasData || input.pendingOperationCount > 0);
  if (hasLocalData) {
    return {
      action: 'prompt-relogin',
      authExpired: true,
      preservation,
      pendingOperationCount: input.pendingOperationCount,
    };
  }
  return {
    action: 'signed-out',
    authExpired: false,
    preservation,
    pendingOperationCount: input.pendingOperationCount,
  };
}

export interface AccountTransitionInput {
  previousUserId: string | null;
  nextUserId: string;
  nextUserPendingCount: number;
}

export interface AccountTransition {
  sameUser: boolean;
  accountSwitched: boolean;
  activateUserId: string;
  previousUserPartitionUntouched: boolean;
  replayPending: boolean;
  pendingOperationCount: number;
}

/**
 * Resolves a sign-in against the previously active account. Switching accounts
 * activates only the signing-in user's partition; the previous user's partition
 * stays untouched until that user signs back in.
 */
export function decideAccountTransition(
  input: AccountTransitionInput,
): AccountTransition {
  const sameUser =
    input.previousUserId !== null && input.previousUserId === input.nextUserId;
  return {
    sameUser,
    accountSwitched: input.previousUserId !== null && !sameUser,
    activateUserId: input.nextUserId,
    previousUserPartitionUntouched: true,
    replayPending: input.nextUserPendingCount > 0,
    pendingOperationCount: input.nextUserPendingCount,
  };
}

export function sessionRecoveryNotice(
  decision: Pick<OfflineRecoveryDecision, 'pendingOperationCount'>,
): string {
  const pending = decision.pendingOperationCount;
  if (pending === 1) {
    return 'Your session expired. Sign in again as the same account to sync 1 unsaved change — nothing was discarded.';
  }
  if (pending > 1) {
    return `Your session expired. Sign in again as the same account to sync ${pending} unsaved changes — nothing was discarded.`;
  }
  return 'Your session expired. Sign in again to continue.';
}

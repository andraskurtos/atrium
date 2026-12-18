import { useCallback, useEffect, useState } from 'react';
import { errorMessage } from '../../shared/lib/errorMessage';
import type { ProposalRecord } from '../../types/email';
import { approveProposal, listProposals, rejectProposal } from './proposalsClient.ts';

export interface UsePendingProposalsOptions {
  /** Authenticated user id (or null when signed out); resets state on change. */
  scopeKey: string | null;
  /** Called after an approval applies so calendar/university data can refresh. */
  onApproveApplied: () => Promise<unknown>;
  announce: (message: string) => void;
}

export interface UsePendingProposalsResult {
  pendingProposals: ProposalRecord[];
  proposalsLoading: boolean;
  proposalsLoadError: string | null;
  loadPendingProposals: () => Promise<void>;
  handleApproveProposal: (id: string) => Promise<void>;
  handleRejectProposal: (id: string) => Promise<void>;
}

/**
 * Shared pending-proposals state for the dashboard card, inline calendar and
 * university badges, and auth resets. Clears whenever the authenticated scope
 * changes (including sign-out).
 */
export function usePendingProposals({
  scopeKey,
  onApproveApplied,
  announce,
}: UsePendingProposalsOptions): UsePendingProposalsResult {
  const [pendingProposals, setPendingProposals] = useState<ProposalRecord[]>([]);
  const [proposalsLoading, setProposalsLoading] = useState(false);
  const [proposalsLoadError, setProposalsLoadError] = useState<string | null>(null);

  useEffect(() => {
    setPendingProposals([]);
    setProposalsLoading(false);
    setProposalsLoadError(null);
  }, [scopeKey]);

  const loadPendingProposals = useCallback(async () => {
    setProposalsLoading(true);
    setProposalsLoadError(null);
    try {
      const data = await listProposals('pending');
      setPendingProposals(data);
    } catch (err) {
      setProposalsLoadError(errorMessage(err, 'Could not load proposals.'));
    } finally {
      setProposalsLoading(false);
    }
  }, []);

  const handleApproveProposal = useCallback(
    async (id: string) => {
      await approveProposal(id);
      setPendingProposals((prev) => prev.filter((p) => p.id !== id));
      await onApproveApplied().catch(() => undefined);
      announce('Approved proposal');
    },
    [onApproveApplied, announce],
  );

  const handleRejectProposal = useCallback(
    async (id: string) => {
      await rejectProposal(id);
      setPendingProposals((prev) => prev.filter((p) => p.id !== id));
      announce('Rejected proposal');
    },
    [announce],
  );

  return {
    pendingProposals,
    proposalsLoading,
    proposalsLoadError,
    loadPendingProposals,
    handleApproveProposal,
    handleRejectProposal,
  };
}

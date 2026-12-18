import { apiFetch } from '../account/authClient';
import type { ProposalRecord, ProposalStatus } from '../../types/email';

export type ProposalStatusFilter = ProposalStatus | 'all';

export function listProposals(
  status: ProposalStatusFilter = 'pending',
): Promise<ProposalRecord[]> {
  return apiFetch<ProposalRecord[]>(
    `/api/proposals?status=${encodeURIComponent(status)}`,
    { method: 'GET' },
  );
}

export function approveProposal(id: string): Promise<ProposalRecord> {
  return apiFetch<ProposalRecord>(`/api/proposals/${id}/approve`, {
    method: 'POST',
  });
}

export function rejectProposal(id: string): Promise<ProposalRecord> {
  return apiFetch<ProposalRecord>(`/api/proposals/${id}/reject`, {
    method: 'POST',
  });
}

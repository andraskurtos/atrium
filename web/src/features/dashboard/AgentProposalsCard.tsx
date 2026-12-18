import { useCallback, useEffect, useState } from 'react';
import { InlineConfirm } from '../../shared/components/InlineConfirm';
import { useBusyIds } from '../../shared/hooks/useBusyIds';
import { useConfirmTarget } from '../../shared/hooks/useConfirmTarget';
import { useSubmitAction } from '../../shared/hooks/useSubmitAction';
import { errorMessage } from '../../shared/lib/errorMessage';
import type { ProposalRecord } from '../../types/email';
import {
  approveProposal,
  listProposals,
  rejectProposal,
} from '../email/proposalsClient';
import {
  describeProposalAction,
  formatProposalAge,
  formatProposalChange,
  formatProposalSource,
  groupProposalsByTarget,
} from '../email/proposalHelpers';

export function AgentProposalsCard() {
  const [proposals, setProposals] = useState<ProposalRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const submit = useSubmitAction();
  const busy = useBusyIds();
  const confirm = useConfirmTarget<string>();

  const loadProposals = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await listProposals('pending');
      setProposals(data);
    } catch (err) {
      setLoadError(errorMessage(err, 'Could not load proposals.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProposals();
  }, [loadProposals]);

  const handleApprove = (id: string) => {
    void busy.run(id, async () => {
      const updated = await submit.run(
        () => approveProposal(id),
        'Could not approve proposal.',
      );
      if (updated) {
        setProposals((prev) => prev.filter((p) => p.id !== id));
      }
    });
  };

  const handleReject = (id: string) => {
    void busy.run(id, async () => {
      const updated = await submit.run(
        () => rejectProposal(id),
        'Could not reject proposal.',
      );
      if (updated) {
        setProposals((prev) => prev.filter((p) => p.id !== id));
        confirm.cancel();
      }
    });
  };

  const groups = groupProposalsByTarget(proposals);
  const nowMs = Date.now();

  return (
    <section className="card" aria-labelledby="proposals-heading">
      <div className="card-header">
        <div className="card-header-group">
          <h2 id="proposals-heading" className="card-title">
            Agent Proposals
          </h2>
          <span className="pill-accent">Suggestions</span>
        </div>

        <span className="status-inline">
          <span
            className="status-dot"
            data-state={proposals.length > 0 ? 'degraded' : 'ok'}
            aria-hidden="true"
          />
          <span className="meta-text mono-num">
            {proposals.length > 0 ? `${proposals.length} pending` : 'All reviewed'}
          </span>
        </span>
      </div>

      {submit.error && (
        <p className="proposal-error meta-text" role="alert">
          {submit.error}
        </p>
      )}

      {loading ? (
        <p className="empty-state meta-text">Loading proposals…</p>
      ) : loadError ? (
        <div className="proposal-load-error">
          <p className="meta-text">{loadError}</p>
          <button
            type="button"
            className="btn btn-secondary btn-compact"
            onClick={() => void loadProposals()}
          >
            Retry
          </button>
        </div>
      ) : proposals.length === 0 ? (
        <p className="empty-state meta-text">
          No pending agent proposals. Suggestions from email and chat awaiting your
          approval will appear here.
        </p>
      ) : (
        <div className="stack-sm">
          {groups.map((group) => (
            <div key={group.targetType} className="proposal-group">
              <h3 className="kicker proposal-group-label">{group.label}</h3>
              <div className="stack-sm">
                {group.proposals.map((proposal) => {
                  const isCreate = proposal.targetId === null;
                  const isBusy = busy.isBusy(proposal.id) || submit.saving;
                  return (
                    <article key={proposal.id} className="card-soft proposal-item">
                      <div className="proposal-meta">
                        <span className="status-inline">
                          <span
                            className="status-dot"
                            data-state="degraded"
                            aria-hidden="true"
                          />
                          <span className="proposal-source">
                            {formatProposalSource(proposal)}
                          </span>
                        </span>
                        <span className="meta-text mono-num">
                          {formatProposalAge(proposal.createdAt, nowMs)}
                        </span>
                      </div>

                      <h4 className="row-title">
                        {describeProposalAction(proposal)}
                      </h4>
                      {(proposal.sourceSubject || proposal.sourceSnippet) && (
                        <p className="meta-text proposal-summary">
                          {proposal.sourceSubject ?? proposal.sourceSnippet}
                        </p>
                      )}

                      <ul className="proposal-change-list">
                        {proposal.changes.map((change, index) => {
                          const formatted = formatProposalChange(change, isCreate);
                          return (
                            <li
                              key={`${change.field}-${index}`}
                              className="proposal-change-row"
                            >
                              <span className="proposal-field">
                                {formatted.fieldLabel}
                              </span>
                              <span className="proposal-diff">
                                {formatted.before !== null && (
                                  <>
                                    <span className="proposal-before">
                                      {formatted.before}
                                    </span>
                                    <span
                                      className="proposal-arrow"
                                      aria-hidden="true"
                                    >
                                      →
                                    </span>
                                  </>
                                )}
                                <span className="proposal-after">
                                  {formatted.after}
                                </span>
                              </span>
                            </li>
                          );
                        })}
                      </ul>

                      <div className="proposal-actions">
                        <button
                          id={`proposal-approve-${proposal.id}`}
                          type="button"
                          className="btn btn-primary btn-compact"
                          disabled={isBusy}
                          onClick={() => handleApprove(proposal.id)}
                        >
                          Approve
                        </button>
                        {confirm.isConfirming(proposal.id) ? (
                          <InlineConfirm
                            confirmLabel="Reject"
                            busy={busy.isBusy(proposal.id) || submit.saving}
                            busyLabel="Rejecting…"
                            onConfirm={() => handleReject(proposal.id)}
                            onCancel={confirm.cancel}
                            confirmClassName="btn btn-danger btn-compact"
                            cancelClassName="btn btn-ghost btn-compact"
                          />
                        ) : (
                          <button
                            id={`proposal-dismiss-${proposal.id}`}
                            type="button"
                            className="btn btn-ghost btn-compact"
                            disabled={isBusy}
                            onClick={() => confirm.request(proposal.id)}
                          >
                            Dismiss
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

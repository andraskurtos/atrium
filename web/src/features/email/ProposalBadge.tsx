import { useId, useState } from 'react';
import { useBusyIds } from '../../shared/hooks/useBusyIds';
import { errorMessage } from '../../shared/lib/errorMessage';
import type { ProposalRecord } from '../../types/email';
import {
  formatProposalAge,
  formatProposalSource,
  summarizeProposalDiff,
} from './proposalHelpers';

export interface ProposalBadgeProps {
  proposals: ProposalRecord[];
  onApprove: (id: string) => Promise<void>;
  onReject: (id: string) => Promise<void>;
  targetTitle: string;
  headingLevel?: 'h3' | 'h4';
}

/**
 * Inline approve/reject badge for pending proposals attached to a rendered
 * calendar or university target. Renders nothing when the target has no
 * pending proposals; the collapsed pill expands to a before→after diff panel
 * with Approve/Reject actions wired to the shared proposal write path.
 */
export function ProposalBadge({
  proposals,
  onApprove,
  onReject,
  targetTitle,
  headingLevel = 'h4',
}: ProposalBadgeProps) {
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useBusyIds();
  const panelId = useId();

  if (proposals.length === 0) {
    return null;
  }

  const nowMs = Date.now();
  const Heading = headingLevel;
  const label =
    proposals.length === 1 ? 'Proposal' : `Proposal · ${proposals.length}`;
  const title = proposals
    .map((proposal) =>
      [formatProposalSource(proposal), proposal.sourceSubject]
        .filter(Boolean)
        .join(' — '),
    )
    .join(' | ');

  const runAction = async (
    id: string,
    action: (proposalId: string) => Promise<void>,
    fallback: string,
  ) => {
    setError(null);
    await busy.run(id, async () => {
      try {
        await action(id);
      } catch (err) {
        setError(errorMessage(err, fallback));
      }
    });
  };

  return (
    <>
      <button
        type="button"
        className="pill-accent proposal-badge"
        aria-expanded={expanded}
        aria-controls={panelId}
        title={title}
        onClick={(event) => {
          event.stopPropagation();
          setExpanded((prev) => !prev);
        }}
      >
        {label}
      </button>
      {expanded && (
        <div
          id={panelId}
          className="proposal-badge-panel"
          role="group"
          aria-label={`Pending proposals for ${targetTitle}`}
          onClick={(event) => event.stopPropagation()}
        >
          <Heading className="proposal-badge-heading">
            Proposed change
          </Heading>
          {error && (
            <p className="meta-text proposal-badge-error" role="alert">
              {error}
            </p>
          )}
          {proposals.map((proposal) => (
            <article key={proposal.id} className="proposal-badge-item">
              <div className="proposal-badge-meta">
                <span className="meta-text">
                  {formatProposalSource(proposal)}
                </span>
                <span className="meta-text mono-num">
                  {formatProposalAge(proposal.createdAt, nowMs)}
                </span>
              </div>
              {proposal.sourceSubject && (
                <p className="meta-text proposal-badge-summary">
                  {proposal.sourceSubject}
                </p>
              )}
              <ul className="proposal-badge-diff">
                {summarizeProposalDiff(proposal).map((row, index) => (
                  <li
                    key={`${proposal.id}-${row.label}-${index}`}
                    className="proposal-badge-diff-row"
                  >
                    <span className="proposal-badge-field">{row.label}</span>
                    <span className="proposal-badge-values">
                      {row.before !== null && (
                        <>
                          <span className="proposal-badge-before">
                            {row.before}
                          </span>
                          <span
                            className="proposal-badge-arrow"
                            aria-hidden="true"
                          >
                            →
                          </span>
                        </>
                      )}
                      <span className="proposal-badge-after">
                        {row.after}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
              <div className="proposal-badge-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  disabled={busy.isBusy(proposal.id)}
                  onClick={() =>
                    void runAction(
                      proposal.id,
                      onApprove,
                      'Could not approve proposal.',
                    )
                  }
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  disabled={busy.isBusy(proposal.id)}
                  onClick={() =>
                    void runAction(
                      proposal.id,
                      onReject,
                      'Could not reject proposal.',
                    )
                  }
                >
                  Reject
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}

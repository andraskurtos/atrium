import { useEffect, useState } from 'react';
import { ApiError } from '../account/authClient';
import { errorMessage } from '../../shared/lib/errorMessage';
import { useSubmitAction } from '../../shared/hooks/useSubmitAction';
import type { EmailDigest } from '../../types/email';
import { getEmailDigest, runEmailDigest } from './emailClient';
import {
  DEFAULT_DIGEST_PREVIEW_COUNT,
  DIGEST_CATEGORY_LABELS,
  digestItemCountLabel,
  digestSenderLabel,
  emptyDigestMessage,
  urgencyLabel,
  urgencyTone,
  visibleDigestItems,
} from './digestHelpers';

export interface EmailDigestCardProps {
  dateKey: string;
  dateLabel: string;
  isToday: boolean;
  onOpenSummaries: () => void;
  onAnnounce?: (message: string) => void;
}

export function EmailDigestCard({
  dateKey,
  dateLabel,
  isToday,
  onOpenSummaries,
  onAnnounce,
}: EmailDigestCardProps) {
  const [digest, setDigest] = useState<EmailDigest | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const submit = useSubmitAction();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError('');
    setNotFound(false);
    setExpanded(false);
    setDigest(null);

    void (async () => {
      try {
        const loaded = await getEmailDigest(dateKey);
        if (!cancelled) setDigest(loaded);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404) {
          setNotFound(true);
        } else {
          setLoadError(errorMessage(err, 'Could not load email digest.'));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [dateKey, reloadKey]);

  const handleRunDigest = () => {
    void submit.run(async () => {
      const saved = await runEmailDigest(dateKey);
      setDigest(saved);
      setNotFound(false);
      setExpanded(false);
      onAnnounce?.('Email digest updated');
      return saved;
    }, 'Could not run email digest.');
  };

  const totalItems = digest?.items.length ?? 0;
  const visibleItems = digest ? visibleDigestItems(digest.items, expanded) : [];
  const hasMore = totalItems > DEFAULT_DIGEST_PREVIEW_COUNT;
  const runDigestButton = isToday ? (
    <button
      id="email-digest-run-btn"
      type="button"
      className="btn btn-secondary btn-compact"
      disabled={submit.saving}
      onClick={handleRunDigest}
    >
      {submit.saving ? 'Running…' : 'Run digest'}
    </button>
  ) : null;

  return (
    <section className="card email-digest-card" aria-labelledby="email-digest-heading">
      <div className="card-header">
        <div className="card-header-group">
          <h2 id="email-digest-heading" className="card-title">
            Email Digest
          </h2>
          <span className="pill-accent">{dateLabel}</span>
        </div>
        {digest && (
          <span className="meta-text mono-num">{digestItemCountLabel(totalItems)}</span>
        )}
      </div>

      {submit.error && (
        <p className="email-digest-error meta-text" role="alert">
          {submit.error}
        </p>
      )}

      {loading ? (
        <p className="empty-state meta-text" role="status">
          Loading email digest…
        </p>
      ) : loadError ? (
        <div className="stack-sm">
          <p className="email-digest-error meta-text" role="alert">
            {loadError}
          </p>
          <div className="email-digest-actions">
            <button
              type="button"
              className="btn btn-secondary btn-compact"
              onClick={() => setReloadKey((key) => key + 1)}
            >
              Retry
            </button>
          </div>
        </div>
      ) : !digest ? (
        <div className="stack-sm">
          <p className="empty-state meta-text email-digest-empty">
            {notFound
              ? isToday
                ? emptyDigestMessage(dateKey, dateKey, true)
                : `No digest for this day (${dateKey}).`
              : emptyDigestMessage(dateKey, dateKey, isToday)}
          </p>
          <div className="email-digest-actions">
            {runDigestButton}
            <button
              type="button"
              className="btn btn-primary btn-compact"
              onClick={onOpenSummaries}
            >
              All summaries →
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="meta-text email-digest-summary">{digest.overallSummary}</p>

          {visibleItems.length === 0 ? (
            <p className="empty-state meta-text">
              No important emails in this digest.
            </p>
          ) : (
            <ul className="email-digest-list">
              {visibleItems.map((item, index) => (
                <li
                  key={`${item.senderAddress}-${item.receivedAt}-${index}`}
                  className="email-digest-item"
                >
                  <div className="email-digest-item-main">
                    <span className="pill-neutral email-digest-category">
                      {DIGEST_CATEGORY_LABELS[item.category]}
                    </span>
                    <span
                      className={`email-digest-urgency is-${urgencyTone(item.urgency)}`}
                    >
                      {urgencyLabel(item.urgency)}
                    </span>
                  </div>
                  <p className="row-title email-digest-item-title">{item.subject}</p>
                  <div className="email-digest-item-meta">
                    <span className="meta-text">{digestSenderLabel(item)}</span>
                    {item.mailboxLabel && (
                      <span className="meta-text">· {item.mailboxLabel}</span>
                    )}
                  </div>
                  <p className="meta-text email-digest-item-summary">{item.summary}</p>
                </li>
              ))}
            </ul>
          )}

          <div className="email-digest-actions">
            {hasMore && (
              <button
                id="email-digest-expand-btn"
                type="button"
                className="btn btn-ghost btn-compact"
                aria-expanded={expanded}
                onClick={() => setExpanded((prev) => !prev)}
              >
                {expanded ? 'Show less' : `Show all (${totalItems})`}
              </button>
            )}
            {runDigestButton}
            <button
              type="button"
              className="btn btn-primary btn-compact"
              onClick={onOpenSummaries}
            >
              All summaries →
            </button>
          </div>
        </>
      )}
    </section>
  );
}

import { useEffect, useState } from 'react';
import { ArrowLeftIcon } from '../../shared/components/Icons';
import { useI18n } from '../../shared/i18n';
import { useSubmitAction } from '../../shared/hooks/useSubmitAction';
import { errorMessage } from '../../shared/lib/errorMessage';
import { formatDateTime } from '../../shared/lib/dateTime';
import type { EmailDigest } from '../../types/email';
import { listEmailDigests, runEmailDigest } from './emailClient';
import { OfflineFeatureGate } from '../offline/OfflineFeatureGate';
import {
  DIGEST_CATEGORY_LABELS,
  DIGEST_HISTORY_PAGE_SIZE,
  digestDayHeading,
  digestItemCountLabel,
  digestSenderLabel,
  groupDigestsByDay,
  nextDigestHistoryLimit,
  showLoadMoreDigestHistory,
  urgencyLabel,
  urgencyTone,
} from './digestHelpers';

export interface EmailSummariesPageProps {
  todayKey: string;
  onBackToDashboard: () => void;
  onAnnounce?: (message: string) => void;
}

export function EmailSummariesPage({
  todayKey,
  onBackToDashboard,
  onAnnounce,
}: EmailSummariesPageProps) {
  const [digests, setDigests] = useState<EmailDigest[]>([]);
  const [limit, setLimit] = useState(DIGEST_HISTORY_PAGE_SIZE);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const submit = useSubmitAction();
  const { t } = useI18n();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError('');

    void (async () => {
      try {
        const rows = await listEmailDigests(limit);
        if (!cancelled) setDigests(rows);
      } catch (err) {
        if (!cancelled) {
          setLoadError(errorMessage(err, 'Could not load email summaries.'));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [limit, reloadKey]);

  const handleRunDigest = () => {
    void submit.run(async () => {
      await runEmailDigest(todayKey);
      const rows = await listEmailDigests(limit);
      setDigests(rows);
      onAnnounce?.('Email digest updated');
      return rows;
    }, 'Could not run email digest.');
  };

  const groups = groupDigestsByDay(digests);

  return (
    <OfflineFeatureGate feature="email">
    <div className="page-container email-summaries-page">
      <main className="email-summaries-main">
        <header className="stream-header email-summaries-header">
          <div className="account-back-row">
            <button
              id="email-summaries-back-btn"
              type="button"
              className="btn btn-ghost btn-compact"
              onClick={onBackToDashboard}
            >
              <ArrowLeftIcon />
              <span>{t('email.backToToday')}</span>
            </button>
          </div>
          <p className="kicker">{t('email.kicker')}</p>
          <h1 className="page-title">{t('email.title')}</h1>
          <p className="stream-summary">
            {t('email.subtitle')}
          </p>
          <div className="email-digest-actions">
            <button
              id="email-summaries-run-btn"
              type="button"
              className="btn btn-primary btn-compact"
              disabled={submit.saving}
              onClick={handleRunDigest}
            >
              {submit.saving ? t('email.runningDigest') : t('email.runDigest')}
            </button>
          </div>
        </header>

        {submit.error && (
          <p className="email-digest-error meta-text" role="alert">
            {submit.error}
          </p>
        )}

        {loading ? (
          <p className="empty-state meta-text" role="status">
            Loading email summaries…
          </p>
        ) : loadError ? (
          <section className="card">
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
          </section>
        ) : groups.length === 0 ? (
          <section className="card email-summaries-empty">
            <p className="empty-state meta-text">
              No email digests yet. Run a digest to summarize the day's important
              mail.
            </p>
          </section>
        ) : (
          <div className="email-summaries-list">
            {groups.map((group) => {
              const dayItemCount = group.digests.reduce(
                (sum, digest) => sum + digest.items.length,
                0,
              );
              const dayHeadingId = `email-summaries-day-${group.dateKey}`;
              return (
                <section
                  key={group.dateKey}
                  className="card email-summaries-day"
                  aria-labelledby={dayHeadingId}
                >
                  <div className="card-header">
                    <div className="card-header-group">
                      <h2 id={dayHeadingId} className="card-title">
                        {digestDayHeading(group.dateKey, todayKey)}
                      </h2>
                    </div>
                    <span className="pill-accent">
                      {digestItemCountLabel(dayItemCount)}
                    </span>
                  </div>

                  {group.digests.map((digest) => (
                    <article key={digest.id} className="email-summaries-digest">
                      <p className="meta-text email-digest-summary">
                        {digest.overallSummary}
                      </p>

                      {digest.items.length === 0 ? (
                        <p className="empty-state meta-text">
                          No important emails in this digest.
                        </p>
                      ) : (
                        <ul className="email-digest-list">
                          {digest.items.map((item, index) => {
                            const itemKey = `${digest.id}-${index}`;
                            const isExpanded = expandedId === itemKey;
                            return (
                              <li key={itemKey} className="email-digest-item">
                                <button
                                  type="button"
                                  className="email-digest-item-toggle"
                                  aria-expanded={isExpanded}
                                  onClick={() =>
                                    setExpandedId((prev) =>
                                      prev === itemKey ? null : itemKey,
                                    )
                                  }
                                >
                                  <span className="email-digest-item-main">
                                    <span className="pill-neutral email-digest-category">
                                      {DIGEST_CATEGORY_LABELS[item.category]}
                                    </span>
                                    <span
                                      className={`email-digest-urgency is-${urgencyTone(item.urgency)}`}
                                    >
                                      {urgencyLabel(item.urgency)}
                                    </span>
                                  </span>
                                  <span className="row-title email-digest-item-title">
                                    {item.subject}
                                  </span>
                                  <span className="email-digest-item-meta">
                                    <span className="meta-text">
                                      {digestSenderLabel(item)}
                                    </span>
                                    {item.mailboxLabel && (
                                      <span className="meta-text">
                                        · {item.mailboxLabel}
                                      </span>
                                    )}
                                  </span>
                                  <span className="meta-text email-digest-item-summary">
                                    {item.summary}
                                  </span>
                                </button>

                                {isExpanded && (
                                  <div className="email-digest-item-details">
                                    <p className="meta-text">
                                      From {digestSenderLabel(item)}
                                      {item.senderAddress
                                        ? ` <${item.senderAddress}>`
                                        : ''}
                                    </p>
                                    <p className="meta-text">
                                      Received {formatDateTime(item.receivedAt)}
                                    </p>
                                    <p className="meta-text">{item.summary}</p>
                                  </div>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </article>
                  ))}
                </section>
              );
            })}
          </div>
        )}
        {!loading && !loadError && groups.length > 0
          && showLoadMoreDigestHistory(digests.length, limit) && (
          <div className="email-digest-actions">
            <button
              id="email-summaries-load-more-btn"
              type="button"
              className="btn btn-secondary btn-compact"
              onClick={() => setLimit(nextDigestHistoryLimit(limit))}
            >
              Load older summaries
            </button>
          </div>
        )}
      </main>
    </div>
    </OfflineFeatureGate>
  );
}

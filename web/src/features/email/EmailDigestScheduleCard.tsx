import { useEffect, useState, type FormEvent } from 'react';
import { FormField } from '../../shared/components/FormField';
import { FormFooter } from '../../shared/components/FormFooter';
import { FormGrid } from '../../shared/components/FormGrid';
import { TimeInput } from '../../shared/components/TimeInput';
import { errorMessage } from '../../shared/lib/errorMessage';
import { useSubmitAction } from '../../shared/hooks/useSubmitAction';
import type { EmailDigestCategory, EmailSettings } from '../../types/email';
import { getEmailSettings, updateEmailSettings } from './emailClient';
import {
  DIGEST_CATEGORIES,
  DIGEST_CATEGORY_LABELS,
  buildUpdateEmailSettingsPayload,
  scheduleDraftFromSettings,
  validateDigestScheduleDraft,
  type DigestScheduleDraft,
} from './digestHelpers';

interface EmailDigestScheduleCardProps {
  onAnnounce: (message: string) => void;
}

const WINDOW_DAY_OPTIONS = [1, 2, 3, 4, 5, 6, 7];

export function EmailDigestScheduleCard({ onAnnounce }: EmailDigestScheduleCardProps) {
  const [settings, setSettings] = useState<EmailSettings | null>(null);
  const [draft, setDraft] = useState<DigestScheduleDraft | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const submit = useSubmitAction();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const loaded = await getEmailSettings();
        if (!cancelled) {
          setSettings(loaded);
          setDraft(scheduleDraftFromSettings(loaded));
        }
      } catch (err) {
        if (!cancelled) setLoadError(errorMessage(err, 'Could not load digest settings.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleExcludedCategory = (category: EmailDigestCategory, checked: boolean) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = checked
        ? [...prev.excludedCategories, category]
        : prev.excludedCategories.filter((item) => item !== category);
      return { ...prev, excludedCategories: next };
    });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!settings || !draft) return;

    const validation = validateDigestScheduleDraft(draft);
    if (validation) {
      submit.setError(validation);
      return;
    }

    const saved = await submit.run(
      async () => {
        const latest = await getEmailSettings();
        const payload = buildUpdateEmailSettingsPayload(latest, draft);
        return updateEmailSettings(payload);
      },
      'Could not save digest schedule.',
    );
    if (!saved) return;

    setSettings(saved);
    setDraft(scheduleDraftFromSettings(saved));
    onAnnounce('Digest schedule saved');
  };

  return (
    <section className="card email-schedule-card" aria-labelledby="defaults-email-digest-heading">
      <div className="card-header">
        <div className="card-header-group">
          <h2 id="defaults-email-digest-heading" className="card-title">
            Daily Digest
          </h2>
          <span className="pill-accent">Scheduled</span>
        </div>
      </div>

      <p className="meta-text email-settings-intro">
        Summarize unread mail on a schedule. Only mailboxes with Summaries enabled are
        aggregated, and raw message bodies are never stored.
      </p>

      {loadError && (
        <p className="field-error" role="alert">
          {loadError}
        </p>
      )}

      {loading ? (
        <p className="meta-text">Loading digest settings…</p>
      ) : !settings || !draft ? (
        <p className="meta-text">Digest settings are unavailable.</p>
      ) : (
        <form className="settings-form" onSubmit={(e) => void handleSubmit(e)}>
          <ul className="hairline-list">
            <li className="checklist-row">
              <label className="checklist-label">
                <input
                  id="email-digest-enabled"
                  type="checkbox"
                  className="native-checkbox"
                  checked={draft.enabled}
                  onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
                />
                <span className="checklist-content">
                  <span className="checklist-title">Run digest on a schedule</span>
                  <span className="meta-text">
                    When off, you can still run the digest manually.
                  </span>
                </span>
              </label>
            </li>
          </ul>

          <FormGrid className="email-schedule-grid">
            <FormField htmlFor="email-digest-frequency" label="Frequency">
              <select
                id="email-digest-frequency"
                className="input"
                value={draft.frequency}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    frequency: e.target.value as DigestScheduleDraft['frequency'],
                  })
                }
              >
                <option value="daily">Daily</option>
                <option value="every_n_hours">Every N hours</option>
              </select>
            </FormField>

            {draft.frequency === 'every_n_hours' && (
              <FormField htmlFor="email-digest-interval" label="Every (hours)">
                <input
                  id="email-digest-interval"
                  type="number"
                  min={1}
                  max={24}
                  className="input mono-num"
                  value={draft.intervalHours}
                  onChange={(e) => setDraft({ ...draft, intervalHours: e.target.value })}
                />
              </FormField>
            )}

            <FormField htmlFor="email-digest-time" label="Run at">
              <TimeInput
                id="email-digest-time"
                value={draft.time}
                onChange={(time) => setDraft({ ...draft, time })}
              />
            </FormField>

            <FormField htmlFor="email-digest-window" label="Importance window">
              <select
                id="email-digest-window"
                className="input"
                value={draft.windowDays}
                onChange={(e) => setDraft({ ...draft, windowDays: e.target.value })}
              >
                {WINDOW_DAY_OPTIONS.map((days) => (
                  <option key={days} value={String(days)}>
                    {days === 1 ? 'Today' : `${days} days`}
                  </option>
                ))}
              </select>
            </FormField>
          </FormGrid>

          <fieldset className="email-schedule-toggle">
            <legend className="field-label">Excluded categories</legend>
            <p className="meta-text">
              Checked categories are hidden from the digest. Uncheck any to include them.
            </p>
            <div className="email-mailbox-toggles">
              {DIGEST_CATEGORIES.map((category) => (
                <label key={category} className="email-toggle">
                  <input
                    id={`email-digest-exclude-${category}`}
                    type="checkbox"
                    className="native-checkbox"
                    checked={draft.excludedCategories.includes(category)}
                    onChange={(e) => toggleExcludedCategory(category, e.target.checked)}
                  />
                  <span>{DIGEST_CATEGORY_LABELS[category]}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {submit.error && (
            <p className="field-error" role="alert">
              {submit.error}
            </p>
          )}

          <FormFooter
            submitId="email-digest-schedule-save"
            submitLabel="Save Digest Schedule"
            saving={submit.saving}
            savingLabel="Saving…"
          />
        </form>
      )}
    </section>
  );
}

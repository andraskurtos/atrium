import { useEffect, useState, type FormEvent } from 'react';
import { FormField } from '../../shared/components/FormField';
import { FormFooter } from '../../shared/components/FormFooter';
import { FormGrid } from '../../shared/components/FormGrid';
import { TimeInput } from '../../shared/components/TimeInput';
import { errorMessage } from '../../shared/lib/errorMessage';
import { useSubmitAction } from '../../shared/hooks/useSubmitAction';
import type { EmailSettings } from '../../types/email';
import { getEmailSettings, runEmailChangeExtraction, updateEmailSettings } from './emailClient';
import {
  buildUpdateExtractionSettingsPayload,
  extractionScheduleDraftFromSettings,
  formatExtractionRunSummary,
  validateExtractionScheduleDraft,
  type ExtractionScheduleDraft,
} from './extractionHelpers';

interface EmailExtractionScheduleCardProps {
  onAnnounce: (message: string) => void;
  onProposalsChanged?: () => Promise<void> | void;
}

export function EmailExtractionScheduleCard({
  onAnnounce,
  onProposalsChanged,
}: EmailExtractionScheduleCardProps) {
  const [settings, setSettings] = useState<EmailSettings | null>(null);
  const [draft, setDraft] = useState<ExtractionScheduleDraft | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [runStatus, setRunStatus] = useState('');
  const [runErrors, setRunErrors] = useState<string[]>([]);

  const submit = useSubmitAction();
  const manualRun = useSubmitAction();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const loaded = await getEmailSettings();
        if (!cancelled) {
          setSettings(loaded);
          setDraft(extractionScheduleDraftFromSettings(loaded));
        }
      } catch (err) {
        if (!cancelled) setLoadError(errorMessage(err, 'Could not load extraction settings.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!settings || !draft) return;

    const validation = validateExtractionScheduleDraft(draft);
    if (validation) {
      submit.setError(validation);
      return;
    }

    const saved = await submit.run(
      async () => {
        const latest = await getEmailSettings();
        const payload = buildUpdateExtractionSettingsPayload(latest, draft);
        return updateEmailSettings(payload);
      },
      'Could not save extraction schedule.',
    );
    if (!saved) return;

    setSettings(saved);
    setDraft(extractionScheduleDraftFromSettings(saved));
    onAnnounce('Extraction schedule saved');
  };

  const handleRun = async () => {
    const result = await manualRun.run(
      () => runEmailChangeExtraction(),
      'Could not run change extraction.',
    );
    if (!result) return;

    setRunStatus(formatExtractionRunSummary(result));
    setRunErrors(result.errors);
    void onProposalsChanged?.();
    onAnnounce(
      result.proposalsCreated === 0
        ? 'Change extraction finished with no new proposals'
        : `Change extraction created ${result.proposalsCreated} proposal(s)`,
    );
  };

  return (
    <section className="card email-schedule-card" aria-labelledby="defaults-email-extraction-heading">
      <div className="card-header">
        <div className="card-header-group">
          <h2 id="defaults-email-extraction-heading" className="card-title">
            Change Extraction
          </h2>
          <span className="pill-accent">Scheduled</span>
        </div>
      </div>

      <p className="meta-text email-settings-intro">
        Scan mailboxes with Suggestions enabled for calendar and university logistics changes.
        Proposals are only created — nothing is applied until you approve it.
      </p>

      {loadError && (
        <p className="field-error" role="alert">
          {loadError}
        </p>
      )}

      {loading ? (
        <p className="meta-text">Loading extraction settings…</p>
      ) : !settings || !draft ? (
        <p className="meta-text">Extraction settings are unavailable.</p>
      ) : (
        <form className="settings-form" onSubmit={(e) => void handleSubmit(e)}>
          <ul className="hairline-list">
            <li className="checklist-row">
              <label className="checklist-label">
                <input
                  id="email-extraction-enabled"
                  type="checkbox"
                  className="native-checkbox"
                  checked={draft.enabled}
                  onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
                />
                <span className="checklist-content">
                  <span className="checklist-title">Run change extraction on a schedule</span>
                  <span className="meta-text">
                    When off, you can still run change extraction manually.
                  </span>
                </span>
              </label>
            </li>
          </ul>

          <FormGrid className="email-schedule-grid">
            <FormField htmlFor="email-extraction-frequency" label="Frequency">
              <select
                id="email-extraction-frequency"
                className="input"
                value={draft.frequency}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    frequency: e.target.value as ExtractionScheduleDraft['frequency'],
                  })
                }
              >
                <option value="daily">Daily</option>
                <option value="every_n_hours">Every N hours</option>
              </select>
            </FormField>

            {draft.frequency === 'every_n_hours' && (
              <FormField htmlFor="email-extraction-interval" label="Every (hours)">
                <input
                  id="email-extraction-interval"
                  type="number"
                  min={1}
                  max={24}
                  className="input mono-num"
                  value={draft.intervalHours}
                  onChange={(e) => setDraft({ ...draft, intervalHours: e.target.value })}
                />
              </FormField>
            )}

            <FormField htmlFor="email-extraction-time" label="Run at">
              <TimeInput
                id="email-extraction-time"
                value={draft.time}
                onChange={(time) => setDraft({ ...draft, time })}
              />
            </FormField>
          </FormGrid>

          {submit.error && (
            <p className="field-error" role="alert">
              {submit.error}
            </p>
          )}

          <FormFooter
            submitId="email-extraction-schedule-save"
            submitLabel="Save Extraction Schedule"
            saving={submit.saving}
            savingLabel="Saving…"
          />
        </form>
      )}

      {!loading && settings && (
        <div className="email-extraction-run">
          <button
            type="button"
            className="btn btn-secondary btn-compact"
            disabled={manualRun.saving}
            onClick={() => void handleRun()}
          >
            {manualRun.saving ? 'Running…' : 'Run change extraction'}
          </button>
          {runStatus && (
            <p className="email-extraction-run-status" role="status">
              {runStatus}
            </p>
          )}
        </div>
      )}

      {manualRun.error && (
        <p className="field-error" role="alert">
          {manualRun.error}
        </p>
      )}

      {runErrors.length > 0 && (
        <ul className="email-extraction-errors">
          {runErrors.map((runError) => (
            <li key={runError}>{runError}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

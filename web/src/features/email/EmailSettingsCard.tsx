import { useEffect, useState, type FormEvent } from 'react';
import { useNativeDialog } from '../../shared/hooks/useNativeDialog';
import { useSubmitAction } from '../../shared/hooks/useSubmitAction';
import { useConfirmTarget } from '../../shared/hooks/useConfirmTarget';
import { DialogHeader } from '../../shared/components/DialogHeader';
import { FormField } from '../../shared/components/FormField';
import { FormFooter } from '../../shared/components/FormFooter';
import { FormGrid } from '../../shared/components/FormGrid';
import { SecretField } from '../../shared/components/SecretField';
import { InlineConfirm } from '../../shared/components/InlineConfirm';
import { PlusIcon } from '../../shared/components/Icons';
import { errorMessage } from '../../shared/lib/errorMessage';
import type {
  EmailMailbox,
  EmailMailboxPayload,
  TestEmailConnectionPayload,
} from '../../types/email';
import {
  buildMailboxPayload,
  defaultMailboxPort,
  draftFromMailbox,
  emptyMailboxDraft,
  parseMailboxPort,
  validateMailboxDraft,
  type EmailMailboxDraft,
} from './emailHelpers';
import {
  createEmailMailbox,
  deleteEmailMailbox,
  listEmailMailboxes,
  testEmailConnection,
  testEmailMailboxConnection,
  updateEmailMailbox,
} from './emailClient';

type TestOutcome =
  | { status: 'testing' }
  | { status: 'success' }
  | { status: 'failure'; message: string };

interface EmailSettingsCardProps {
  onAnnounce: (message: string) => void;
}

export function EmailSettingsCard({ onAnnounce }: EmailSettingsCardProps) {
  const [mailboxes, setMailboxes] = useState<EmailMailbox[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<EmailMailboxDraft>(() => emptyMailboxDraft());
  const [dialogTest, setDialogTest] = useState<TestOutcome | null>(null);

  const [rowTests, setRowTests] = useState<Record<string, TestOutcome>>({});
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const submit = useSubmitAction();
  const confirmTarget = useConfirmTarget<string>();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const rows = await listEmailMailboxes();
        if (!cancelled) setMailboxes(rows);
      } catch (err) {
        if (!cancelled) setLoadError(errorMessage(err, 'Could not load mailboxes.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const closeDialog = () => {
    setDialogOpen(false);
    setEditingId(null);
    setDialogTest(null);
    submit.clearError();
  };

  const { dialogRef, dialogProps } = useNativeDialog({
    isOpen: dialogOpen,
    onClose: closeDialog,
  });

  const openAddDialog = () => {
    setEditingId(null);
    setDraft(emptyMailboxDraft());
    setDialogTest(null);
    submit.clearError();
    setDialogOpen(true);
  };

  const openEditDialog = (mailbox: EmailMailbox) => {
    setEditingId(mailbox.id);
    setDraft(draftFromMailbox(mailbox));
    setDialogTest(null);
    submit.clearError();
    setDialogOpen(true);
  };

  const handleUseSslChange = (useSsl: boolean) => {
    setDraft((prev) => {
      const nextDefault = String(defaultMailboxPort(useSsl));
      const port =
        prev.port === String(defaultMailboxPort(prev.useSsl)) ? nextDefault : prev.port;
      return { ...prev, useSsl, port };
    });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const editingIdValue = editingId;
    const validation = validateMailboxDraft(draft, { requirePassword: editingIdValue === null });
    if (validation) {
      submit.setError(validation);
      return;
    }

    const payload = buildMailboxPayload(draft, { includePassword: editingIdValue === null });
    const saved = await submit.run(
      () =>
        editingIdValue === null
          ? createEmailMailbox(payload)
          : updateEmailMailbox(editingIdValue, payload),
      editingIdValue === null ? 'Could not add mailbox.' : 'Could not save mailbox.',
    );
    if (!saved) return;

    setMailboxes((prev) =>
      editingIdValue === null
        ? [...prev, saved]
        : prev.map((item) => (item.id === saved.id ? saved : item)),
    );
    onAnnounce(editingIdValue === null ? `${saved.label} connected` : `${saved.label} updated`);
    setDialogOpen(false);
    setEditingId(null);
    setDialogTest(null);
    submit.clearError();
  };

  const handleTestDraft = async () => {
    const editingIdValue = editingId;
    const hasNewPassword = draft.password.trim().length > 0;
    const validation = validateMailboxDraft(draft, {
      requirePassword: editingIdValue === null || hasNewPassword,
    });
    if (validation) {
      setDialogTest({ status: 'failure', message: validation });
      return;
    }

    const payload: TestEmailConnectionPayload = {
      host: draft.host.trim(),
      port: parseMailboxPort(draft.port) ?? defaultMailboxPort(draft.useSsl),
      username: draft.username.trim(),
      password: hasNewPassword ? draft.password.trim() : null,
      useSsl: draft.useSsl,
      mailboxId: editingIdValue !== null && !hasNewPassword ? editingIdValue : null,
    };

    setDialogTest({ status: 'testing' });
    try {
      const result = await testEmailConnection(payload);
      if (result.success) {
        setDialogTest({ status: 'success' });
      } else {
        setDialogTest({
          status: 'failure',
          message: result.error || 'Connection failed.',
        });
      }
    } catch (err) {
      setDialogTest({ status: 'failure', message: errorMessage(err, 'Connection test failed.') });
    }
  };

  const handleTestStored = async (mailbox: EmailMailbox) => {
    setRowTests((prev) => ({ ...prev, [mailbox.id]: { status: 'testing' } }));
    try {
      const result = await testEmailMailboxConnection(mailbox.id);
      setRowTests((prev) => ({
        ...prev,
        [mailbox.id]: result.success
          ? { status: 'success' }
          : { status: 'failure', message: result.error || 'Connection failed.' },
      }));
    } catch (err) {
      setRowTests((prev) => ({
        ...prev,
        [mailbox.id]: {
          status: 'failure',
          message: errorMessage(err, 'Connection test failed.'),
        },
      }));
    }
  };

  const handleToggle = async (
    mailbox: EmailMailbox,
    field: 'summariesEnabled' | 'suggestionsEnabled',
    next: boolean,
  ) => {
    const previous = mailboxes;
    const updated: EmailMailbox = { ...mailbox, [field]: next };
    setMailboxes((prev) => prev.map((item) => (item.id === mailbox.id ? updated : item)));
    setTogglingId(mailbox.id);

    const payload: EmailMailboxPayload = {
      label: mailbox.label,
      host: mailbox.host,
      port: mailbox.port,
      username: mailbox.username,
      useSsl: mailbox.useSsl,
      summariesEnabled: field === 'summariesEnabled' ? next : mailbox.summariesEnabled,
      suggestionsEnabled: field === 'suggestionsEnabled' ? next : mailbox.suggestionsEnabled,
    };
    try {
      const saved = await updateEmailMailbox(mailbox.id, payload);
      setMailboxes((prev) => prev.map((item) => (item.id === saved.id ? saved : item)));
    } catch (err) {
      setMailboxes(previous);
      onAnnounce(errorMessage(err, 'Could not save mailbox setting.'));
    } finally {
      setTogglingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await deleteEmailMailbox(id);
      setMailboxes((prev) => prev.filter((item) => item.id !== id));
      setRowTests((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      confirmTarget.cancel();
      onAnnounce('Mailbox removed');
    } catch (err) {
      onAnnounce(errorMessage(err, 'Could not remove mailbox.'));
    } finally {
      setDeletingId(null);
    }
  };

  const renderOutcome = (outcome: TestOutcome | undefined) => {
    if (!outcome) return null;
    if (outcome.status === 'testing') {
      return (
        <p className="email-test-status" role="status">
          Testing connection…
        </p>
      );
    }
    if (outcome.status === 'success') {
      return (
        <p className="email-test-status is-success" role="status">
          Connection successful.
        </p>
      );
    }
    return (
      <p className="email-test-status is-failure" role="alert">
        Connection failed: {outcome.message}
      </p>
    );
  };

  return (
    <section className="card email-settings-card" aria-labelledby="defaults-email-heading">
      <div className="card-header">
        <div className="card-header-group">
          <h2 id="defaults-email-heading" className="card-title">
            Email Mailboxes
          </h2>
          <span className="pill-accent">IMAP · Read-only</span>
        </div>
        <button
          id="email-add-mailbox-btn"
          type="button"
          className="btn btn-secondary btn-xs"
          onClick={openAddDialog}
        >
          <PlusIcon />
          <span>Add mailbox</span>
        </button>
      </div>

      <p className="meta-text email-settings-intro">
        Connect IMAP mailboxes with an app password. Credentials are encrypted at rest and
        never returned by the API. Atrium only reads mail — sending is impossible.
      </p>

      {loadError && (
        <p className="field-error" role="alert">
          {loadError}
        </p>
      )}

      {loading ? (
        <p className="meta-text">Loading mailboxes…</p>
      ) : mailboxes.length === 0 ? (
        <p className="empty-state meta-text">No mailboxes connected yet.</p>
      ) : (
        <ul className="email-mailbox-list">
          {mailboxes.map((mailbox) => {
            const testOutcome = rowTests[mailbox.id];
            const isTesting = testOutcome?.status === 'testing';
            const isConfirming = confirmTarget.isConfirming(mailbox.id);
            return (
              <li key={mailbox.id} className="email-mailbox-row">
                <div className="email-mailbox-main">
                  <div className="email-mailbox-heading">
                    <span className="row-title">{mailbox.label}</span>
                    <span className="meta-text mono-num">
                      {mailbox.username}@{mailbox.host}:{mailbox.port}
                    </span>
                    {!mailbox.useSsl && <span className="pill-neutral">No SSL</span>}
                  </div>

                  <div className="email-mailbox-toggles">
                    <label className="email-toggle">
                      <input
                        type="checkbox"
                        className="native-checkbox"
                        checked={mailbox.summariesEnabled}
                        disabled={togglingId === mailbox.id}
                        onChange={(e) =>
                          void handleToggle(mailbox, 'summariesEnabled', e.target.checked)
                        }
                      />
                      <span>Summaries</span>
                    </label>
                    <label className="email-toggle">
                      <input
                        type="checkbox"
                        className="native-checkbox"
                        checked={mailbox.suggestionsEnabled}
                        disabled={togglingId === mailbox.id}
                        onChange={(e) =>
                          void handleToggle(mailbox, 'suggestionsEnabled', e.target.checked)
                        }
                      />
                      <span>Suggestions</span>
                    </label>
                  </div>

                  {renderOutcome(testOutcome)}
                </div>

                <div className="email-mailbox-actions">
                  <button
                    type="button"
                    className="btn btn-outline btn-xs"
                    disabled={isTesting}
                    onClick={() => void handleTestStored(mailbox)}
                  >
                    {isTesting ? 'Testing…' : 'Test connection'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    onClick={() => openEditDialog(mailbox)}
                  >
                    Edit
                  </button>
                  {isConfirming ? (
                    <InlineConfirm
                      confirmLabel="Remove"
                      busy={deletingId === mailbox.id}
                      busyLabel="Removing…"
                      onConfirm={() => void handleDelete(mailbox.id)}
                      onCancel={confirmTarget.cancel}
                    />
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => confirmTarget.request(mailbox.id)}
                    >
                      Remove
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <dialog
        ref={dialogRef}
        className="atrium-dialog email-mailbox-dialog"
        aria-labelledby="email-mailbox-dialog-title"
        {...dialogProps}
      >
        <DialogHeader
          titleId="email-mailbox-dialog-title"
          kicker="EMAIL · IMAP"
          title={editingId ? 'Edit Mailbox' : 'Add Mailbox'}
          subtitle="Stored encrypted; the app password is never returned by the API."
          onClose={closeDialog}
          closeLabel="Close mailbox dialog"
        />
        <form className="settings-form" onSubmit={(e) => void handleSubmit(e)}>
          <FormGrid>
            <FormField htmlFor="email-mailbox-label" label="Label">
              <input
                id="email-mailbox-label"
                className="input"
                value={draft.label}
                maxLength={80}
                placeholder="University Mail"
                onChange={(e) => setDraft((prev) => ({ ...prev, label: e.target.value }))}
                required
              />
            </FormField>
            <FormField htmlFor="email-mailbox-username" label="Username">
              <input
                id="email-mailbox-username"
                className="input"
                value={draft.username}
                maxLength={255}
                placeholder="you@example.edu"
                autoComplete="username"
                onChange={(e) => setDraft((prev) => ({ ...prev, username: e.target.value }))}
                required
              />
            </FormField>
            <FormField htmlFor="email-mailbox-host" label="IMAP host">
              <input
                id="email-mailbox-host"
                className="input"
                value={draft.host}
                maxLength={255}
                placeholder="imap.example.edu"
                onChange={(e) => setDraft((prev) => ({ ...prev, host: e.target.value }))}
                required
              />
            </FormField>
            <FormField htmlFor="email-mailbox-port" label="Port">
              <input
                id="email-mailbox-port"
                type="number"
                min={1}
                max={65535}
                className="input"
                value={draft.port}
                onChange={(e) => setDraft((prev) => ({ ...prev, port: e.target.value }))}
                required
              />
            </FormField>
          </FormGrid>

          <label className="email-checkbox-row">
            <input
              id="email-mailbox-ssl"
              type="checkbox"
              className="native-checkbox"
              checked={draft.useSsl}
              onChange={(e) => handleUseSslChange(e.target.checked)}
            />
            <span>Use SSL/TLS</span>
          </label>

          <SecretField
            id="email-mailbox-password"
            label={editingId ? 'App password (leave blank to keep stored)' : 'App password'}
            value={draft.password}
            onChange={(password) => setDraft((prev) => ({ ...prev, password }))}
            placeholder={editingId ? 'Leave blank to keep stored password' : 'App-specific password'}
            autoComplete="new-password"
            hint="Encrypted at rest; never returned by the API."
          />

          <div className="email-mailbox-toggles">
            <label className="email-toggle">
              <input
                id="email-mailbox-summaries"
                type="checkbox"
                className="native-checkbox"
                checked={draft.summariesEnabled}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, summariesEnabled: e.target.checked }))
                }
              />
              <span>Summaries (daily digest)</span>
            </label>
            <label className="email-toggle">
              <input
                id="email-mailbox-suggestions"
                type="checkbox"
                className="native-checkbox"
                checked={draft.suggestionsEnabled}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, suggestionsEnabled: e.target.checked }))
                }
              />
              <span>Suggestions (change proposals)</span>
            </label>
          </div>

          {submit.error && (
            <p className="field-error" role="alert">
              {submit.error}
            </p>
          )}
          {renderOutcome(dialogTest ?? undefined)}

          <FormFooter
            submitId="email-mailbox-submit-btn"
            submitLabel={editingId ? 'Save Mailbox' : 'Add Mailbox'}
            saving={submit.saving}
            savingLabel="Saving…"
          >
            <button
              type="button"
              className="btn btn-outline btn-compact"
              disabled={dialogTest?.status === 'testing' || submit.saving}
              onClick={() => void handleTestDraft()}
            >
              Test connection
            </button>
          </FormFooter>
        </form>
      </dialog>
    </section>
  );
}

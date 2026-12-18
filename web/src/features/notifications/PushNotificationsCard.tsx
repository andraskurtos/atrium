import { useCallback, useEffect, useState } from 'react';
import { errorMessage } from '../../shared/lib/errorMessage';
import { FormField } from '../../shared/components/FormField';
import { DEFAULT_DEVICE_LABEL, listPushDeviceRows } from './pushHelpers';
import {
  deletePushSubscription,
  disablePush,
  enablePush,
  loadPushState,
  sendTestPush,
  type PushState,
  type TestPushResult,
} from './pushClient';

interface PushNotificationsCardProps {
  onAnnounce: (message: string) => void;
  refreshToken?: number;
}

function testPushSummary(result: TestPushResult): string {
  if (!result.enabled) {
    return 'Push notifications are not configured on this server.';
  }
  if (result.subscriptionCount === 0) {
    return 'No devices are subscribed yet.';
  }
  const parts = [`Sent ${result.sent} of ${result.subscriptionCount} test notification${result.subscriptionCount === 1 ? '' : 's'}.`];
  if (result.removed > 0) {
    parts.push(`Removed ${result.removed} expired device subscription${result.removed === 1 ? '' : 's'}.`);
  }
  if (result.failed > 0) {
    parts.push(`${result.failed} failed to deliver.`);
  }
  return parts.join(' ');
}

export function PushNotificationsCard({ onAnnounce, refreshToken = 0 }: PushNotificationsCardProps) {
  const [state, setState] = useState<PushState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [testMessage, setTestMessage] = useState('');
  const [deviceLabel, setDeviceLabel] = useState('');

  const refresh = useCallback(async () => {
    const next = await loadPushState();
    setState(next);
    setDeviceLabel((current) =>
      current || (next.deviceLabel === DEFAULT_DEVICE_LABEL ? '' : next.deviceLabel),
    );
    return next;
  }, []);

  useEffect(() => {
    let cancelled = false;
    refresh()
      .catch(() => {
        // Status loading is best-effort; the enable button still works.
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [refresh, refreshToken]);

  const handleEnable = async () => {
    setBusy(true);
    setError('');
    setTestMessage('');
    try {
      const saved = await enablePush(deviceLabel || undefined);
      await refresh();
      onAnnounce(`Push notifications enabled for ${saved.deviceLabel}`);
    } catch (err) {
      setError(errorMessage(err, 'Could not enable push notifications.'));
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    setBusy(true);
    setError('');
    setTestMessage('');
    try {
      await disablePush();
      await refresh();
      onAnnounce('Push notifications disabled on this device');
    } catch (err) {
      setError(errorMessage(err, 'Could not disable push notifications.'));
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveDevice = async (id: string, label: string) => {
    setBusy(true);
    setError('');
    setTestMessage('');
    try {
      await deletePushSubscription(id);
      await refresh();
      onAnnounce(`Removed push device ${label}`);
    } catch (err) {
      setError(errorMessage(err, 'Could not remove that device.'));
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    setBusy(true);
    setError('');
    setTestMessage('');
    try {
      const result = await sendTestPush();
      setTestMessage(testPushSummary(result));
      await refresh();
    } catch (err) {
      setError(errorMessage(err, 'Could not send a test notification.'));
    } finally {
      setBusy(false);
    }
  };

  const subscribed = Boolean(state?.subscriptionId && state.browserSubscribed);
  const blocked = state?.permission === 'denied';
  const deviceRows = state ? listPushDeviceRows(state.subscriptions, state.subscriptionId) : [];

  return (
    <section className="card" aria-labelledby="push-notifications-heading">
      <div className="card-header">
        <h2 id="push-notifications-heading" className="card-title">
          Push notifications on this device
        </h2>
      </div>

      {loading ? (
        <p className="meta-text">Checking push notification support…</p>
      ) : state ? (
        <div className="preferences-stack">
          {state.iosNeedsInstall && (
            <p className="meta-text">
              On iPhone and iPad, add Atrium to your Home Screen to receive push notifications.
            </p>
          )}

          {!state.supported ? (
            <p className="meta-text">{state.supportReason}</p>
          ) : !state.serverEnabled ? (
            <p className="meta-text">
              Push notifications are not configured on this server (VAPID keys are missing).
            </p>
          ) : (
            <>
              {blocked ? (
                <p className="meta-text">
                  Notifications are blocked for this site. Allow them in your browser settings, then reload.
                </p>
              ) : (
                <FormField htmlFor="push-device-label" label="Device label">
                  <input
                    id="push-device-label"
                    className="input"
                    value={deviceLabel}
                    onChange={(e) => setDeviceLabel(e.target.value)}
                    placeholder={state.deviceLabel}
                    disabled={busy || subscribed}
                  />
                </FormField>
              )}

              <ul className="hairline-list">
                <li className="checklist-row">
                  <div className="checklist-content">
                    <span className="checklist-title">
                      {subscribed
                        ? `This device is subscribed${state.deviceLabel ? ` (${state.deviceLabel})` : ''}`
                        : 'Enable push notifications on this device'}
                    </span>
                    <span className="meta-text">
                      Permission is requested only when you press Enable. You can unsubscribe this device at any time.
                    </span>
                  </div>
                </li>
              </ul>

              <div className="form-actions">
                {subscribed ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void handleTest()}
                      disabled={busy}
                    >
                      Send test notification
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => void handleDisable()}
                      disabled={busy}
                    >
                      Disable on this device
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void handleEnable()}
                    disabled={busy || blocked}
                  >
                    Enable push notifications
                  </button>
                )}
              </div>

              {deviceRows.length > 0 && (
                <div>
                  <h3 className="row-title">Registered devices</h3>
                  <ul className="hairline-list">
                    {deviceRows.map((row) => (
                      <li key={row.id} className="checklist-row">
                        <div className="checklist-content">
                          <span className="checklist-title">
                            {row.isCurrent ? `${row.deviceLabel} (this device)` : row.deviceLabel}
                          </span>
                          <span className="meta-text">
                            {row.isCurrent
                              ? 'This browser session receives pushes when enabled.'
                              : 'Also receives pushes for your account.'}
                          </span>
                        </div>
                        {row.canRemove && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs"
                            onClick={() => void handleRemoveDevice(row.id, row.deviceLabel)}
                            disabled={busy}
                          >
                            Remove
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}

          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          {testMessage && (
            <p className="meta-text" role="status">
              {testMessage}
            </p>
          )}
        </div>
      ) : (
        <p className="meta-text">Unable to determine push notification support.</p>
      )}
    </section>
  );
}

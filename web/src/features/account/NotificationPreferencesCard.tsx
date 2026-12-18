import { useEffect, useState } from 'react';
import { errorMessage } from '../../shared/lib/errorMessage';
import { FormField } from '../../shared/components/FormField';
import { FormGrid } from '../../shared/components/FormGrid';
import { TimeInput } from '../../shared/components/TimeInput';
import type {
  AccountPreferences,
  UpdatePreferencesPayload,
} from '../../types/atrium';
import { enablePush } from '../notifications/pushClient';
import {
  NOTIFY_HORIZON_DAYS,
  NOTIFY_INTERVAL_HOURS,
  clampNotifyInt,
  type NotifyIntRange,
} from './notificationPreferences';

interface NotificationPreferencesCardProps {
  preferences: AccountPreferences;
  onUpdatePreferences: (next: UpdatePreferencesPayload) => Promise<void>;
  onAnnounce?: (message: string) => void;
  onDevicePushChanged?: () => void;
}

type NotifyToggleKey =
  | 'notifyExamRisk'
  | 'notifyStudyNext'
  | 'notifyEmailDigest'
  | 'notifyProposals'
  | 'notifyEvents'
  | 'notifyDeadlines';

const CATEGORY_TOGGLES: Array<{
  key: NotifyToggleKey;
  id: string;
  title: string;
  meta: string;
}> = [
  {
    key: 'notifyExamRisk',
    id: 'pref-notify-exam-risk',
    title: 'Exam risk',
    meta: 'Warn when an upcoming exam is behind on projected mastery within the exam-risk horizon.',
  },
  {
    key: 'notifyStudyNext',
    id: 'pref-notify-study-next',
    title: 'Study next',
    meta: 'Remind me when my study-next queue has due items, including how many are waiting.',
  },
  {
    key: 'notifyEmailDigest',
    id: 'pref-notify-email-digest',
    title: 'Email digest',
    meta: 'Notify when a scheduled email digest contains new mail. Manual digests stay quiet.',
  },
  {
    key: 'notifyProposals',
    id: 'pref-notify-proposals',
    title: 'Agent proposals',
    meta: 'Notify when an agent creates a new pending proposal that needs review.',
  },
  {
    key: 'notifyEvents',
    id: 'pref-notify-events',
    title: 'Calendar event alerts',
    meta: 'Remind before flagged events start. Also gated by the calendar reminders switch above.',
  },
  {
    key: 'notifyDeadlines',
    id: 'pref-notify-deadlines',
    title: 'Deadlines',
    meta: 'Remind about upcoming deadlines inside the deadline horizon, repeating through the due date.',
  },
];

interface NumberPreferenceFieldProps {
  id: string;
  label: string;
  value: number;
  range: NotifyIntRange;
  onCommit: (next: number) => void;
}

function NumberPreferenceField({
  id,
  label,
  value,
  range,
  onCommit,
}: NumberPreferenceFieldProps) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = () => {
    const next = clampNotifyInt(draft, range, value);
    setDraft(String(next));
    if (next !== value) onCommit(next);
  };

  return (
    <FormField htmlFor={id} label={label}>
      <input
        id={id}
        type="number"
        min={range.min}
        max={range.max}
        className="input mono-num"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          }
        }}
      />
    </FormField>
  );
}

export function NotificationPreferencesCard({
  preferences,
  onUpdatePreferences,
  onAnnounce,
  onDevicePushChanged,
}: NotificationPreferencesCardProps) {
  const [masterBusy, setMasterBusy] = useState(false);
  const [masterError, setMasterError] = useState('');

  const handleMasterToggle = async (checked: boolean) => {
    setMasterError('');
    if (!checked) {
      // Pausing reminders never silently unsubscribes devices; remove them in the
      // device card if they should stop receiving pushes.
      await onUpdatePreferences({
        ...preferences,
        enablePushNotifications: false,
      });
      onAnnounce?.('Push notifications paused for this account');
      return;
    }

    setMasterBusy(true);
    try {
      const saved = await enablePush();
      await onUpdatePreferences({
        ...preferences,
        enablePushNotifications: true,
      });
      onAnnounce?.(`Push notifications enabled for ${saved.deviceLabel}`);
      onDevicePushChanged?.();
    } catch (err) {
      setMasterError(errorMessage(err, 'Could not enable push notifications.'));
    } finally {
      setMasterBusy(false);
    }
  };

  return (
    <section className="card" aria-labelledby="notification-prefs-heading">
      <div className="card-header">
        <div className="card-header-group">
          <h2 id="notification-prefs-heading" className="card-title">
            Notification preferences
          </h2>
          <span className="pill-neutral">Categories &amp; schedule</span>
        </div>
      </div>

      <div className="preferences-stack">
        <ul className="hairline-list">
          <li className="checklist-row">
            <label className="checklist-label">
              <input
                id="pref-enable-push"
                type="checkbox"
                className="native-checkbox"
                checked={preferences.enablePushNotifications}
                disabled={masterBusy}
                onChange={(e) => void handleMasterToggle(e.target.checked)}
              />
              <span className="checklist-content">
                <span className="checklist-title">
                  Enable push notifications
                </span>
                <span className="meta-text">
                  Master switch for device notifications. Turning this on asks
                  your browser for permission and subscribes this device. Turning
                  it off pauses all categories without unsubscribing your devices.
                </span>
              </span>
            </label>
          </li>
        </ul>

        {masterError && (
          <p className="field-error" role="alert">
            {masterError}
          </p>
        )}

        <div>
          <h3 className="row-title">Categories</h3>
          <p className="meta-text">
            Choose which reminders are delivered. All categories start off.
          </p>
        </div>

        <ul className="hairline-list">
          {CATEGORY_TOGGLES.map((toggle) => (
            <li key={toggle.key} className="checklist-row">
              <label className="checklist-label">
                <input
                  id={toggle.id}
                  type="checkbox"
                  className="native-checkbox"
                  checked={preferences[toggle.key]}
                  onChange={(e) =>
                    void onUpdatePreferences({
                      ...preferences,
                      [toggle.key]: e.target.checked,
                    })
                  }
                />
                <span className="checklist-content">
                  <span className="checklist-title">{toggle.title}</span>
                  <span className="meta-text">{toggle.meta}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>

        <div>
          <h3 className="row-title">Notification schedule</h3>
          <p className="meta-text">
            Recurring reminders repeat every set number of hours inside your
            daily window, evaluated in your profile timezone.
          </p>
        </div>

        <FormGrid>
          <NumberPreferenceField
            id="pref-notify-interval"
            label="Repeat every (hours)"
            value={preferences.notifyIntervalHours}
            range={NOTIFY_INTERVAL_HOURS}
            onCommit={(next) =>
              void onUpdatePreferences({
                ...preferences,
                notifyIntervalHours: next,
              })
            }
          />

          <FormField htmlFor="pref-notify-window-start" label="Daily window start">
            <TimeInput
              id="pref-notify-window-start"
              value={preferences.notifyWindowStart}
              timeFormat={preferences.timeFormat}
              onChange={(time) =>
                void onUpdatePreferences({
                  ...preferences,
                  notifyWindowStart: time,
                })
              }
            />
          </FormField>

          <FormField htmlFor="pref-notify-window-end" label="Daily window end">
            <TimeInput
              id="pref-notify-window-end"
              value={preferences.notifyWindowEnd}
              timeFormat={preferences.timeFormat}
              onChange={(time) =>
                void onUpdatePreferences({
                  ...preferences,
                  notifyWindowEnd: time,
                })
              }
            />
          </FormField>

          <NumberPreferenceField
            id="pref-notify-exam-horizon"
            label="Exam-risk horizon (days)"
            value={preferences.notifyExamHorizonDays}
            range={NOTIFY_HORIZON_DAYS}
            onCommit={(next) =>
              void onUpdatePreferences({
                ...preferences,
                notifyExamHorizonDays: next,
              })
            }
          />

          <NumberPreferenceField
            id="pref-notify-deadline-horizon"
            label="Deadline horizon (days)"
            value={preferences.notifyDeadlineHorizonDays}
            range={NOTIFY_HORIZON_DAYS}
            onCommit={(next) =>
              void onUpdatePreferences({
                ...preferences,
                notifyDeadlineHorizonDays: next,
              })
            }
          />
        </FormGrid>
      </div>
    </section>
  );
}

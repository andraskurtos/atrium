import type { ApiState } from '../../types/atrium';
import { isOfflineForScope } from './offlineScope';

export interface OfflineBannerProps {
  apiState: ApiState;
  offlineSession: boolean;
  lastSyncedAt: string | null;
  pendingCount?: number;
  conflictCount?: number;
  syncing?: boolean;
  onSyncNow?: () => void;
}

function formatLastSynced(iso: string | null): string {
  if (!iso) return 'No local sync yet';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'No local sync yet';
  const formatted = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
  return `Last synced ${formatted}`;
}

function plural(count: number, singular: string, pluralLabel: string): string {
  return count === 1 ? singular : pluralLabel;
}

export function OfflineBanner({
  apiState,
  offlineSession,
  lastSyncedAt,
  pendingCount = 0,
  conflictCount = 0,
  syncing = false,
  onSyncNow,
}: OfflineBannerProps) {
  const isOffline = isOfflineForScope(
    apiState,
    offlineSession,
    typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  );
  const hasPending = pendingCount > 0 || conflictCount > 0;
  if (!isOffline && !hasPending && !syncing) return null;

  const pendingLabel =
    pendingCount === 1 ? '1 unsynced change' : `${pendingCount} unsynced changes`;
  const conflictLabel =
    conflictCount === 1 ? '1 sync conflict' : `${conflictCount} sync conflicts`;

  let label = offlineSession
    ? 'Offline · reading from your local mirror'
    : 'Offline · showing cached notes and calendar when available';
  if (!isOffline) {
    if (conflictCount > 0) {
      label = conflictLabel;
    } else if (syncing) {
      label = pendingCount > 0 ? `Syncing ${pendingCount} ${plural(pendingCount, 'change', 'changes')}…` : 'Syncing…';
    } else if (pendingCount > 0) {
      label = `${pendingLabel} waiting to sync`;
    }
  }

  return (
    <div className="offline-banner" role="status" aria-live="polite">
      <span
        className="status-dot"
        data-state={isOffline ? 'offline' : syncing ? 'checking' : 'degraded'}
        aria-hidden="true"
      />
      <span className="offline-banner-label">{label}</span>
      {!isOffline && conflictCount > 0 && pendingCount > 0 && (
        <span className="offline-banner-pill">{pendingLabel}</span>
      )}
      {!isOffline && conflictCount === 0 && pendingCount > 0 && syncing && (
        <span className="offline-banner-pill">{pendingLabel}</span>
      )}
      <span className="offline-banner-meta meta-text">
        {formatLastSynced(lastSyncedAt)}
      </span>
      {onSyncNow && !isOffline && (
        <button
          type="button"
          className="btn btn-ghost btn-xs offline-banner-sync"
          disabled={syncing}
          onClick={onSyncNow}
        >
          {syncing ? 'Syncing…' : 'Sync now'}
        </button>
      )}
    </div>
  );
}

import type { ApiState } from '../../types/atrium';
import { isOfflineForScope } from './offlineScope';

export interface OfflineBannerProps {
  apiState: ApiState;
  offlineSession: boolean;
  lastSyncedAt: string | null;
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

export function OfflineBanner({
  apiState,
  offlineSession,
  lastSyncedAt,
}: OfflineBannerProps) {
  const isOffline = isOfflineForScope(
    apiState,
    offlineSession,
    typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  );
  if (!isOffline) return null;
  return (
    <div className="offline-banner" role="status" aria-live="polite">
      <span className="status-dot" data-state="offline" aria-hidden="true" />
      <span className="offline-banner-label">
        {offlineSession
          ? 'Offline · reading from your local mirror'
          : 'Offline · showing cached notes and calendar when available'}
      </span>
      <span className="offline-banner-meta meta-text">{formatLastSynced(lastSyncedAt)}</span>
    </div>
  );
}

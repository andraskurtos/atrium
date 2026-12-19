import type { ReactNode } from 'react';
import { useOfflineStatus } from './OfflineStatus.tsx';
import {
  OFFLINE_NEEDS_CONNECTION_LABEL,
  type OfflineGatedFeature,
} from './offlineScope.ts';

export interface NeedsConnectionNoticeProps {
  feature: OfflineGatedFeature;
  compact?: boolean;
  className?: string;
}

/**
 * Inline "needs connection" hint for online-only actions. Renders nothing
 * while connectivity is available.
 */
export function NeedsConnectionNotice({
  feature,
  compact = false,
  className = '',
}: NeedsConnectionNoticeProps) {
  const { isOffline, availability } = useOfflineStatus();
  if (!isOffline) return null;
  const state = availability(feature);
  return (
    <div
      className={`offline-needs-connection${compact ? ' is-compact' : ''}${
        className ? ` ${className}` : ''
      }`}
      role="status"
      aria-live="polite"
      data-offline-feature={feature}
    >
      <span className="pill-neutral offline-needs-connection-badge">
        {OFFLINE_NEEDS_CONNECTION_LABEL}
      </span>
      <span className="offline-needs-connection-text">{state.message}</span>
    </div>
  );
}

export interface OfflineFeatureGateProps {
  feature: OfflineGatedFeature;
  title?: string;
  children?: ReactNode;
}

/**
 * Replaces an online-only feature surface with a clear needs-connection state
 * while offline. Online, children render unchanged.
 */
export function OfflineFeatureGate({
  feature,
  title,
  children,
}: OfflineFeatureGateProps) {
  const { isOffline, availability } = useOfflineStatus();
  if (!isOffline) return <>{children}</>;
  const state = availability(feature);
  return (
    <section
      className="offline-gated-panel card"
      role="status"
      aria-live="polite"
      data-offline-feature={feature}
    >
      <span className="kicker">{OFFLINE_NEEDS_CONNECTION_LABEL.toUpperCase()}</span>
      <h2 className="card-title">{title ?? state.label}</h2>
      <p className="meta-text">{state.message}</p>
      <p className="meta-text offline-gated-panel-hint">
        Notes and calendar stay available from your local mirror. This feature
        re-enables automatically when the server is reachable again.
      </p>
    </section>
  );
}

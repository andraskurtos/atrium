export interface SyncStatusBadgeProps {
  pending?: boolean;
  conflicted?: boolean;
  onResolve?: () => void;
}

/**
 * Shared pending/conflict indicator for offline-capable notes, folders, and
 * calendar events. Conflicted badges are clickable to open the conflict dialog.
 */
export function SyncStatusBadge({
  pending = false,
  conflicted = false,
  onResolve,
}: SyncStatusBadgeProps) {
  if (conflicted) {
    const handleResolve = () => onResolve?.();
    return (
      <span
        className="offline-sync-badge is-conflict is-actionable"
        role="button"
        tabIndex={0}
        title="Sync conflict — click to resolve"
        aria-label="Resolve sync conflict"
        onClick={(event) => {
          event.stopPropagation();
          handleResolve();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            event.stopPropagation();
            handleResolve();
          }
        }}
      >
        !
      </span>
    );
  }
  if (pending) {
    return (
      <span
        className="offline-sync-badge is-pending"
        title="Waiting to sync"
        aria-label="Pending sync"
      >
        •
      </span>
    );
  }
  return null;
}

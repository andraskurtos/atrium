import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { attachClosedByFallback } from '../lib/dialogDismiss';
import { CloseIcon } from './Icons';

export interface ActionSheetItem {
  id: string;
  label: string;
  description?: string;
  tone?: 'default' | 'primary' | 'danger';
  disabled?: boolean;
  badge?: string;
  confirmLabel?: string;
  keepOpen?: boolean;
  onSelect: () => void;
}

interface MobileActionSheetProps {
  isOpen: boolean;
  title: string;
  subtitle?: string;
  actions: ActionSheetItem[];
  onClose: () => void;
  children?: ReactNode;
}

export function MobileActionSheet({
  isOpen,
  title,
  subtitle,
  actions,
  onClose,
  children,
}: MobileActionSheetProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const onCloseRef = useRef(onClose);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  onCloseRef.current = onClose;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen && !dialog.open) {
      setConfirmingId(null);
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      setConfirmingId(null);
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !isOpen) return;
    return attachClosedByFallback(dialog, () => onCloseRef.current());
  }, [isOpen]);

  return (
    <dialog
      ref={dialogRef}
      className="mobile-action-sheet"
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        setConfirmingId(null);
        if (isOpen) onClose();
      }}
    >
      <div className="mobile-sheet-grab" aria-hidden="true" />
      <header className="mobile-sheet-header">
        <div className="mobile-sheet-title-wrap">
          <h2 id={titleId} className="card-title mobile-sheet-title">
            {title}
          </h2>
          {subtitle && (
            <p className="meta-text mobile-sheet-subtitle">{subtitle}</p>
          )}
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon-sm"
          onClick={onClose}
          aria-label="Close actions"
        >
          <CloseIcon />
        </button>
      </header>

      {children && <div className="mobile-sheet-custom">{children}</div>}

      <div className="mobile-sheet-list">
        {actions.map((action) => {
          const isConfirming = Boolean(
            action.confirmLabel && confirmingId === action.id,
          );

          if (isConfirming) {
            return (
              <div key={action.id} className="mobile-sheet-confirm-row">
                <button
                  type="button"
                  className="btn btn-danger mobile-sheet-confirm-btn"
                  disabled={action.disabled}
                  onClick={() => {
                    setConfirmingId(null);
                    action.onSelect();
                    if (!action.keepOpen) onClose();
                  }}
                >
                  {action.confirmLabel}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setConfirmingId(null)}
                >
                  Cancel
                </button>
              </div>
            );
          }

          return (
            <button
              key={action.id}
              type="button"
              className={`mobile-sheet-item ${
                action.tone === 'danger'
                  ? 'is-danger'
                  : action.tone === 'primary'
                    ? 'is-primary'
                    : ''
              }`}
              disabled={action.disabled}
              onClick={() => {
                if (action.confirmLabel) {
                  setConfirmingId(action.id);
                  return;
                }
                action.onSelect();
                if (!action.keepOpen) onClose();
              }}
            >
              <span className="mobile-sheet-item-text">
                <span className="mobile-sheet-item-label">{action.label}</span>
                {action.description && (
                  <span className="meta-text mobile-sheet-item-desc">
                    {action.description}
                  </span>
                )}
              </span>
              {action.badge && (
                <span className="pill-neutral mono-num">{action.badge}</span>
              )}
            </button>
          );
        })}
      </div>

      <div className="mobile-sheet-footer">
        <button
          type="button"
          className="btn btn-secondary mobile-sheet-cancel-btn"
          onClick={onClose}
        >
          Cancel
        </button>
      </div>
    </dialog>
  );
}


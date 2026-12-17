import type { ReactNode } from 'react';

export interface InlineConfirmProps {
  confirmLabel: ReactNode;
  busy?: boolean;
  busyLabel?: ReactNode;
  onConfirm: () => void;
  onCancel?: () => void;
  cancelLabel?: ReactNode;
  className?: string;
  confirmClassName?: string;
  cancelClassName?: string;
  cancelDisabled?: boolean;
  cancelFirst?: boolean;
  as?: 'div' | 'span';
  role?: string;
  ariaLabel?: string;
  children?: ReactNode;
}

/**
 * Controlled inline delete confirmation: renders the confirm action and (when
 * `onCancel` is supplied) the cancel action. Pending state is owned by the
 * caller (usually `useConfirmTarget`); existing per-feature classes pass
 * through unchanged so layouts stay identical.
 */
export function InlineConfirm({
  confirmLabel,
  busy = false,
  busyLabel,
  onConfirm,
  onCancel,
  cancelLabel = 'Cancel',
  className,
  confirmClassName = 'btn btn-danger btn-xs',
  cancelClassName = 'btn btn-ghost btn-xs',
  cancelDisabled = false,
  cancelFirst = false,
  as: Root = 'div',
  role,
  ariaLabel,
  children,
}: InlineConfirmProps) {
  const label = busy && busyLabel !== undefined ? busyLabel : confirmLabel;
  const confirmButton = (
    <button
      type="button"
      className={confirmClassName}
      disabled={busy}
      onClick={onConfirm}
    >
      {label}
    </button>
  );
  const cancelButton =
    onCancel != null ? (
      <button
        type="button"
        className={cancelClassName}
        disabled={cancelDisabled}
        onClick={onCancel}
      >
        {cancelLabel}
      </button>
    ) : null;

  if (
    className === undefined &&
    children == null &&
    role == null &&
    ariaLabel == null
  ) {
    return (
      <>
        {cancelFirst ? cancelButton : null}
        {confirmButton}
        {cancelFirst ? null : cancelButton}
      </>
    );
  }

  return (
    <Root className={className} role={role} aria-label={ariaLabel}>
      {children}
      {cancelFirst ? cancelButton : null}
      {confirmButton}
      {cancelFirst ? null : cancelButton}
    </Root>
  );
}

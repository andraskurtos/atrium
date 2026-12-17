import type { ReactNode } from 'react';
import { joinClasses } from '../lib/joinClasses';

export interface FormFooterProps {
  className?: string;
  hint?: ReactNode;
  hintClassName?: string;
  children?: ReactNode;
  submitLabel: ReactNode;
  savingLabel?: ReactNode;
  saving?: boolean;
  submitId?: string;
  submitClassName?: string;
  submitDisabled?: boolean;
}

/**
 * Canonical form footer: optional left hint/content slot plus a submit button
 * with an optional saving label. Existing id/class/disabled attributes pass
 * through unchanged.
 */
export function FormFooter({
  className,
  hint,
  hintClassName,
  children,
  submitLabel,
  savingLabel,
  saving = false,
  submitId,
  submitClassName,
  submitDisabled = false,
}: FormFooterProps) {
  const label = saving && savingLabel != null ? savingLabel : submitLabel;
  return (
    <div className={joinClasses('form-footer', className)}>
      {children ??
        (hint != null ? (
          <span className={joinClasses('meta-text', hintClassName)}>{hint}</span>
        ) : null)}
      <button
        id={submitId}
        type="submit"
        className={submitClassName ?? 'btn btn-primary'}
        disabled={submitDisabled || saving}
      >
        {label}
      </button>
    </div>
  );
}

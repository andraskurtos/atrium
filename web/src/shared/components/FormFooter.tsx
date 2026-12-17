import type { ReactNode } from 'react';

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
  submitType?: 'submit' | 'button';
}

function joinClasses(...parts: Array<string | undefined | null | false>): string {
  return parts.filter(Boolean).join(' ');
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
  submitType = 'submit',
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
        type={submitType}
        className={submitClassName ?? 'btn btn-primary'}
        disabled={submitDisabled || saving}
      >
        {label}
      </button>
    </div>
  );
}

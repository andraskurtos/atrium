import type { ReactNode } from 'react';

export interface FormFieldProps {
  htmlFor?: string;
  label?: ReactNode;
  labelAs?: 'label' | 'span';
  action?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  className?: string;
  labelClassName?: string;
  labelRowClassName?: string;
  hintClassName?: string;
  errorClassName?: string;
  children: ReactNode;
}

function joinClasses(...parts: Array<string | undefined | null | false>): string {
  return parts.filter(Boolean).join(' ');
}

/**
 * Canonical form field wrapper: label (with optional label-row action slot),
 * control slot, hint and error. Callers keep their existing CSS classes via
 * className pass-through so no form changes appearance.
 */
export function FormField({
  htmlFor,
  label,
  labelAs = 'label',
  action,
  hint,
  error,
  className,
  labelClassName,
  labelRowClassName,
  hintClassName,
  errorClassName,
  children,
}: FormFieldProps) {
  const labelContent =
    label == null ? null : labelAs === 'span' ? (
      <span className={joinClasses('field-label', labelClassName)}>{label}</span>
    ) : (
      <label className={joinClasses('field-label', labelClassName)} htmlFor={htmlFor}>
        {label}
      </label>
    );

  const labelBlock =
    action != null ? (
      <div className={joinClasses('field-label-row', labelRowClassName)}>
        {labelContent}
        {action}
      </div>
    ) : (
      labelContent
    );

  return (
    <div className={joinClasses('form-field', className)}>
      {labelBlock}
      {children}
      {hint != null && (
        <p className={joinClasses('meta-text', hintClassName)}>{hint}</p>
      )}
      {error != null && (
        <p className={joinClasses('field-error', errorClassName)} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

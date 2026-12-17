import type { ReactNode } from 'react';
import { joinClasses } from '../lib/joinClasses';

export interface FormFieldProps {
  htmlFor?: string;
  label?: ReactNode;
  /**
   * Root element: a wrapping `<label>` for label-associated controls (modal
   * `field-group` markup) or a `<div>` (standalone form fields and groups).
   */
  rootAs?: 'div' | 'label';
  /** Render the label as a `<span>` instead of a `<label>` (non-input groups). */
  labelAs?: 'label' | 'span';
  /** Omit the default `form-field` root class (preserves modal `field-group` markup). */
  bare?: boolean;
  action?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  className?: string;
  labelRowClassName?: string;
  hintClassName?: string;
  errorClassName?: string;
  children: ReactNode;
}

/**
 * Canonical form field wrapper: label (with optional label-row action slot),
 * control slot, hint and error. Callers keep their existing CSS classes via
 * className pass-through so no form changes appearance.
 */
export function FormField({
  htmlFor,
  label,
  rootAs = 'div',
  labelAs = 'label',
  bare = false,
  action,
  hint,
  error,
  className,
  labelRowClassName,
  hintClassName,
  errorClassName,
  children,
}: FormFieldProps) {
  const labelIsSpan = rootAs === 'label' || labelAs === 'span';
  const labelContent =
    label == null ? null : labelIsSpan ? (
      <span className="field-label">{label}</span>
    ) : (
      <label className="field-label" htmlFor={htmlFor}>
        {label}
      </label>
    );

  const labelBlock =
    action != null ? (
      <div className={labelRowClassName ?? 'field-label-row'}>
        {labelContent}
        {action}
      </div>
    ) : (
      labelContent
    );

  const rootClassName =
    rootAs === 'label' || bare ? className : joinClasses('form-field', className);

  const content = (
    <>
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
    </>
  );

  if (rootAs === 'label') {
    return (
      <label className={rootClassName} htmlFor={htmlFor}>
        {content}
      </label>
    );
  }

  return <div className={rootClassName}>{content}</div>;
}

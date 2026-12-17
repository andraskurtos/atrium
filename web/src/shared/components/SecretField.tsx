import { useState, type MouseEvent, type ReactNode } from 'react';
import { EyeIcon, EyeOffIcon } from './Icons';
import { FormField } from './FormField';

export interface SecretFieldClearAction {
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  label?: string;
  className?: string;
}

export interface SecretFieldProps {
  id: string;
  label: ReactNode;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  inputClassName?: string;
  className?: string;
  labelClassName?: string;
  labelRowClassName?: string;
  required?: boolean;
  disabled?: boolean;
  visible?: boolean;
  onVisibleChange?: (visible: boolean) => void;
  showToggle?: boolean;
  showToggleText?: boolean;
  toggleId?: string;
  toggleClassName?: string;
  /** Noun used to build the existing "Show/Hide <noun>" aria-label. */
  toggleAriaLabel?: string;
  actionsClassName?: string;
  clearAction?: SecretFieldClearAction;
  hint?: ReactNode;
  error?: ReactNode;
  children?: ReactNode;
}

function joinClasses(...parts: Array<string | undefined | null | false>): string {
  return parts.filter(Boolean).join(' ');
}

/**
 * Password / API-key field with a show/hide toggle, optional clear button and
 * configured placeholder. Visibility state is internal by default; pass
 * `visible` (+ `onVisibleChange`) to share one toggle across several inputs.
 */
export function SecretField({
  id,
  label,
  value,
  onChange,
  placeholder,
  autoComplete = 'off',
  inputClassName,
  className,
  labelClassName,
  labelRowClassName,
  required,
  disabled,
  visible,
  onVisibleChange,
  showToggle = true,
  showToggleText = false,
  toggleId,
  toggleClassName,
  toggleAriaLabel,
  actionsClassName,
  clearAction,
  hint,
  error,
  children,
}: SecretFieldProps) {
  const [internalVisible, setInternalVisible] = useState(false);
  const isVisible = visible ?? internalVisible;

  const handleToggle = () => {
    const next = !isVisible;
    if (visible === undefined) setInternalVisible(next);
    onVisibleChange?.(next);
  };

  const toggleButton = showToggle ? (
    <button
      id={toggleId}
      type="button"
      className={toggleClassName ?? 'btn btn-ghost btn-xs'}
      aria-label={
        toggleAriaLabel ? `${isVisible ? 'Hide' : 'Show'} ${toggleAriaLabel}` : undefined
      }
      onClick={handleToggle}
    >
      {isVisible ? <EyeOffIcon /> : <EyeIcon />}
      {showToggleText && <span>{isVisible ? 'Hide' : 'Show'}</span>}
    </button>
  ) : null;

  const clearButton = clearAction ? (
    <button
      type="button"
      className={clearAction.className ?? 'btn btn-ghost btn-xs'}
      disabled={clearAction.disabled}
      onClick={clearAction.onClick}
    >
      {clearAction.label ?? 'Clear'}
    </button>
  ) : null;

  const actions =
    toggleButton || clearButton ? (
      actionsClassName ? (
        <div className={actionsClassName}>
          {toggleButton}
          {clearButton}
        </div>
      ) : (
        <>
          {toggleButton}
          {clearButton}
        </>
      )
    ) : undefined;

  return (
    <FormField
      htmlFor={id}
      label={label}
      action={actions}
      hint={hint}
      error={error}
      className={className}
      labelClassName={labelClassName}
      labelRowClassName={labelRowClassName}
    >
      <input
        id={id}
        type={isVisible ? 'text' : 'password'}
        className={joinClasses('input', inputClassName)}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        required={required}
        disabled={disabled}
      />
      {children}
    </FormField>
  );
}

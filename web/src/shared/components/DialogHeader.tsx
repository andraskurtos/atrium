import type { ReactNode } from 'react';
import { CloseIcon } from './Icons';

export interface DialogHeaderProps {
  titleId: string;
  title: ReactNode;
  onClose: () => void;
  closeLabel: string;
  kicker?: ReactNode;
  subtitle?: ReactNode;
  className?: string;
  titleClassName?: string;
  closeButtonClassName?: string;
}

export function DialogHeader({
  titleId,
  title,
  onClose,
  closeLabel,
  kicker,
  subtitle,
  className,
  titleClassName = 'dialog-title',
  closeButtonClassName = 'btn btn-ghost btn-icon-sm',
}: DialogHeaderProps) {
  const headerClassName = className
    ? `dialog-header ${className}`
    : 'dialog-header';

  return (
    <div className={headerClassName}>
      <div>
        {kicker != null && <p className="kicker">{kicker}</p>}
        <h2 id={titleId} className={titleClassName}>
          {title}
        </h2>
        {subtitle != null && <p className="meta-text">{subtitle}</p>}
      </div>
      <button
        type="button"
        className={closeButtonClassName}
        onClick={onClose}
        aria-label={closeLabel}
      >
        <CloseIcon />
      </button>
    </div>
  );
}

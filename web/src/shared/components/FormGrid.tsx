import type { ReactNode } from 'react';

export interface FormGridProps {
  columns?: 2 | 3;
  className?: string;
  children: ReactNode;
}

/** 2- or 3-column form layout wrapper preserving and extending caller classes. */
export function FormGrid({ columns = 2, className, children }: FormGridProps) {
  const rootClass = `form-grid-${columns}${className ? ` ${className}` : ''}`;
  return <div className={rootClass}>{children}</div>;
}

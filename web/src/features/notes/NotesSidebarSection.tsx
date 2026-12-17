import type { ReactNode } from 'react';
import { ChevronRightIcon } from '../../shared/components/Icons';

interface NotesSidebarSectionProps {
  title: string;
  expanded: boolean;
  onToggle: () => void;
  count?: number;
  headerAction?: ReactNode;
  children: ReactNode;
}

export function SidebarSection({
  title,
  expanded,
  onToggle,
  count,
  headerAction,
  children,
}: NotesSidebarSectionProps) {
  const header = (
    <button
      type="button"
      className="notes-sidebar-section-header"
      onClick={onToggle}
      aria-expanded={expanded}
    >
      <ChevronRightIcon
        className={`notes-tree-chevron ${expanded ? 'is-expanded' : ''}`}
      />
      <span>{title}</span>
      {count !== undefined && (
        <span className="meta-text mono-num">{count}</span>
      )}
    </button>
  );

  return (
    <section className="notes-sidebar-section">
      {headerAction ? (
        <div className="notes-sidebar-section-header-row">
          {header}
          {headerAction}
        </div>
      ) : (
        header
      )}
      {expanded && <div className="notes-tree-list">{children}</div>}
    </section>
  );
}

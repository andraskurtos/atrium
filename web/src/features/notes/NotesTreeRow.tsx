import type { DragEvent, ReactNode } from 'react';
import { ChevronRightIcon } from '../../shared/components/Icons';

export interface TreeRowDropProps {
  'data-file-drop'?: string;
  onDragOver?: (event: DragEvent<HTMLElement>) => void;
  onDragLeave?: () => void;
  onDrop?: (event: DragEvent<HTMLElement>) => void;
}

export function treeRowIndent(depth: number): string {
  return `${8 + depth * 12}px`;
}

export function treeNoteIndent(depth: number): string {
  return `${12 + depth * 12}px`;
}

export function TreeBranch({ children }: { children: ReactNode }) {
  return <div className="notes-tree-branch">{children}</div>;
}

interface TreeChevronProps {
  expanded: boolean;
  onToggle: () => void;
  ariaLabel: string;
}

export function TreeChevron({
  expanded,
  onToggle,
  ariaLabel,
}: TreeChevronProps) {
  return (
    <button
      type="button"
      className={`notes-tree-chevron ${expanded ? 'is-expanded' : ''}`}
      aria-label={ariaLabel}
      onClick={onToggle}
    >
      <ChevronRightIcon />
    </button>
  );
}

interface TreeRowProps {
  indent?: number;
  expanded: boolean;
  onToggle: () => void;
  toggleLabel: string;
  selected?: boolean;
  dropTarget?: boolean;
  dropProps?: TreeRowDropProps;
  label: ReactNode;
  actions?: ReactNode;
}

export function TreeRow({
  indent = 0,
  expanded,
  onToggle,
  toggleLabel,
  selected = false,
  dropTarget = false,
  dropProps,
  label,
  actions,
}: TreeRowProps) {
  const rowClass = [
    'notes-tree-folder-row',
    dropTarget ? 'is-drop-target' : '',
    selected ? 'is-selected-container' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={rowClass}
      style={{ paddingLeft: treeRowIndent(indent) }}
      {...dropProps}
    >
      <TreeChevron
        expanded={expanded}
        onToggle={onToggle}
        ariaLabel={toggleLabel}
      />
      {label}
      {actions !== undefined && actions !== null && (
        <div className="notes-tree-folder-actions">{actions}</div>
      )}
    </div>
  );
}

interface TreeRowLabelProps {
  onClick: () => void;
  onDoubleClick?: () => void;
  title?: string;
  children: ReactNode;
}

export function TreeRowLabel({
  onClick,
  onDoubleClick,
  title,
  children,
}: TreeRowLabelProps) {
  return (
    <button
      type="button"
      className="notes-tree-folder-name"
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      title={title}
    >
      {children}
    </button>
  );
}

interface TreeQuickActionButtonProps {
  title: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}

export function TreeQuickActionButton({
  title,
  ariaLabel,
  className = 'btn btn-ghost btn-icon-sm',
  disabled,
  onClick,
  children,
}: TreeQuickActionButtonProps) {
  return (
    <button
      type="button"
      className={className}
      title={title}
      aria-label={ariaLabel ?? title}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

interface TreeOccurrenceLabelProps {
  depth?: number;
  children: ReactNode;
}

export function TreeOccurrenceLabel({
  depth = 1,
  children,
}: TreeOccurrenceLabelProps) {
  return (
    <div
      className="meta-text notes-tree-occ-label"
      style={{ paddingLeft: treeNoteIndent(depth) }}
    >
      {children}
    </div>
  );
}

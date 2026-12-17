import { createElement, type ReactNode } from 'react';
import { joinClasses } from '../lib/joinClasses.ts';
import { createIconElement } from './iconGlyphs.ts';

export type SplitSide = 'left' | 'right';

export interface SplitViewProps {
  /** Primary slot (e.g. the note editor or textbook). */
  children?: ReactNode;
  /** Optional secondary pane rendered beside the primary slot. */
  pane?: ReactNode | null;
  /** Which side of the primary slot hosts the secondary pane. */
  side?: SplitSide;
  className?: string;
}

/**
 * Shared two-slot split layout with proportional columns. Renders the primary
 * slot alone when no pane is given, and adds `is-split` when a pane is present.
 * Written with `createElement` so it can be statically rendered in Node tests.
 */
export function SplitView({
  children,
  pane = null,
  side = 'right',
  className,
}: SplitViewProps) {
  const hasPane = pane != null;
  return createElement(
    'div',
    {
      className: joinClasses('split-view', hasPane && 'is-split', className),
      'data-split-side': hasPane ? side : undefined,
    },
    hasPane && side === 'left' ? pane : null,
    children,
    hasPane && side === 'right' ? pane : null,
  );
}

export interface SplitPaneProps {
  title: string;
  subtitle?: ReactNode;
  /** Extra header actions rendered before swap/close controls. */
  actions?: ReactNode;
  /** When provided, renders the desktop swap-sides control. */
  onSwap?: () => void;
  /** When provided, renders the desktop close control and mobile Back button. */
  onClose?: () => void;
  /** Label of the mobile Back control (defaults to "Back"). */
  backLabel?: string;
  /** Accessible label of the mobile Back control (defaults to the Back label). */
  backAriaLabel?: string;
  closeLabel?: string;
  className?: string;
  children?: ReactNode;
}

function createBackIcon() {
  return createIconElement('arrowLeft');
}

/**
 * Shared split-pane chrome: title/subtitle header with action slots, optional
 * swap-sides and close controls, and a mobile Back button (via `onClose`).
 */
export function SplitPane({
  title,
  subtitle,
  actions,
  onSwap,
  onClose,
  backLabel = 'Back',
  backAriaLabel,
  closeLabel = 'Close split view',
  className,
  children,
}: SplitPaneProps) {
  return createElement(
    'section',
    { className: joinClasses('split-pane', className), 'aria-label': title },
    createElement(
      'header',
      { className: 'split-pane-header' },
      onClose
        ? createElement(
            'button',
            {
              type: 'button',
              className: 'btn btn-ghost btn-xs split-pane-mobile-back',
              onClick: onClose,
              'aria-label': backAriaLabel ?? backLabel,
            },
            createBackIcon(),
            createElement('span', null, backLabel),
          )
        : null,
      createElement(
        'div',
        { className: 'split-pane-title' },
        createElement(
          'span',
          { className: 'split-pane-name', title },
          title,
        ),
        subtitle != null
          ? createElement('span', { className: 'meta-text' }, subtitle)
          : null,
      ),
      createElement(
        'div',
        { className: 'split-pane-actions' },
        actions ?? null,
        onSwap
          ? createElement(
              'button',
              {
                type: 'button',
                className: 'btn btn-ghost btn-xs split-pane-swap-btn',
                onClick: onSwap,
                title: 'Swap sides',
                'aria-label': 'Swap sides',
              },
              '⇄',
            )
          : null,
        onClose
          ? createElement(
              'button',
              {
                type: 'button',
                className: 'btn btn-ghost btn-xs split-pane-close-desktop',
                onClick: onClose,
                title: closeLabel,
                'aria-label': closeLabel,
              },
              '×',
            )
          : null,
      ),
    ),
    createElement(
      'div',
      { className: joinClasses('split-pane-body') },
      children,
    ),
  );
}

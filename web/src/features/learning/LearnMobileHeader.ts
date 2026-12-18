import { createElement } from 'react';
import { createIconElement } from '../../shared/components/iconGlyphs.ts';

export interface LearnMobileHeaderProps {
  title: string;
  stageLabel: string | null;
  sessionReady: boolean;
  hasPages: boolean;
  scratchpadOpen: boolean;
  planDrawerOpen: boolean;
  completedPages: number;
  totalPages: number;
  onClose: () => void;
  onToggleScratchpad: () => void;
  onTogglePlan: () => void;
  onOpenOverflow: () => void;
}

/**
 * Compact Learn workspace header row shown only at mobile breakpoints.
 * Keeps Back, a truncated title, the compact stage badge, icon-only
 * Scratchpad and Study Plan controls (with completion count), and the
 * overflow action sheet trigger. Source chips and the goal pill live in the
 * overflow sheet instead of the compact header.
 * Written with `createElement` so it can be statically rendered in Node tests.
 */
export function LearnMobileHeader({
  title,
  stageLabel,
  sessionReady,
  hasPages,
  scratchpadOpen,
  planDrawerOpen,
  completedPages,
  totalPages,
  onClose,
  onToggleScratchpad,
  onTogglePlan,
  onOpenOverflow,
}: LearnMobileHeaderProps) {
  const backIcon = createIconElement('chevronLeft', { width: 15, height: 15 });
  const scratchpadIcon = createIconElement('pencil', { width: 14, height: 14 });
  const planIcon = createIconElement('cards', { width: 14, height: 14 });
  const moreIcon = createIconElement('moreHorizontal', { width: 16, height: 16 });

  return createElement(
    'div',
    { className: 'learn-ws-mobile-bar', 'data-learn-mobile-header': 'compact' },
    createElement(
      'button',
      {
        type: 'button',
        className: 'btn btn-ghost btn-compact learn-ws-mobile-back',
        onClick: onClose,
        'aria-label': 'Exit Learn Mode',
      },
      backIcon,
      createElement('span', null, 'Back'),
    ),
    createElement(
      'div',
      { className: 'learn-ws-mobile-title-group' },
      createElement('span', { className: 'learn-ws-title learn-ws-mobile-title' }, title),
      stageLabel
        ? createElement(
            'span',
            { className: 'learn-stage-badge learn-ws-mobile-stage-badge' },
            stageLabel,
          )
        : null,
    ),
    createElement(
      'div',
      { className: 'learn-ws-mobile-actions' },
      sessionReady
        ? createElement(
            'button',
            {
              type: 'button',
              className: `btn btn-icon-sm ${scratchpadOpen ? 'btn-primary' : 'btn-outline'} learn-ws-mobile-scratchpad`,
              onClick: onToggleScratchpad,
              'aria-label': 'Scratchpad',
              'aria-expanded': scratchpadOpen,
              title: 'Scratchpad',
            },
            scratchpadIcon,
          )
        : null,
      sessionReady && hasPages
        ? createElement(
            'button',
            {
              type: 'button',
              className: `btn btn-icon-sm ${planDrawerOpen ? 'btn-primary' : 'btn-outline'} learn-ws-mobile-plan learn-ws-mobile-plan-btn`,
              onClick: onTogglePlan,
              'aria-label': `Study Plan (${completedPages}/${totalPages})`,
              'aria-expanded': planDrawerOpen,
              title: 'Study Plan',
            },
            planIcon,
            createElement(
              'span',
              { className: 'learn-ws-mobile-plan-count mono-num' },
              `${completedPages}/${totalPages}`,
            ),
          )
        : null,
      createElement(
        'button',
        {
          type: 'button',
          className: 'btn btn-ghost btn-icon-sm learn-ws-mobile-more',
          onClick: onOpenOverflow,
          'aria-label': 'Session options',
          'aria-haspopup': 'dialog',
          title: 'More options',
        },
        moreIcon,
      ),
    ),
  );
}

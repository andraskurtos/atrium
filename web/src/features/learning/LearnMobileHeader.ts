import { createElement } from 'react';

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
  const backIcon = createElement(
    'svg',
    {
      width: 15,
      height: 15,
      viewBox: '0 0 16 16',
      fill: 'none',
      'aria-hidden': 'true',
    },
    createElement('path', {
      d: 'M9.75 3.75L5.5 8L9.75 12.25',
      stroke: 'currentColor',
      strokeWidth: 1.5,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    }),
  );

  const scratchpadIcon = createElement(
    'svg',
    {
      width: 14,
      height: 14,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.9,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
    },
    createElement('path', { d: 'M12 20h9' }),
    createElement('path', { d: 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z' }),
  );

  const planIcon = createElement(
    'svg',
    {
      width: 14,
      height: 14,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.9,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
    },
    createElement('rect', { x: 3, y: 6, width: 13, height: 15, rx: 2 }),
    createElement('path', { d: 'M8 3h11a2 2 0 0 1 2 2v12' }),
  );

  const moreIcon = createElement(
    'svg',
    {
      width: 16,
      height: 16,
      viewBox: '0 0 16 16',
      fill: 'none',
      'aria-hidden': 'true',
    },
    createElement('circle', { cx: 3.5, cy: 8, r: 1.25, fill: 'currentColor' }),
    createElement('circle', { cx: 8, cy: 8, r: 1.25, fill: 'currentColor' }),
    createElement('circle', { cx: 12.5, cy: 8, r: 1.25, fill: 'currentColor' }),
  );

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
      createElement('h1', { className: 'learn-ws-title learn-ws-mobile-title' }, title),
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

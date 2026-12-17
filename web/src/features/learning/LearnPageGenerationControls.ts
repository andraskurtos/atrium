import { createElement } from 'react';
import type {
  LearnFooterAction,
  LearnPagePlaceholderView,
} from './learnHelpers.ts';

export interface LearnFooterPageControlProps {
  action: LearnFooterAction;
  disabled?: boolean;
  onAction: () => void;
  onRetry?: () => void;
}

/**
 * Bottom-right textbook footer control for the teaching stage. Renders the
 * state-dependent primary action plus inline generation error/retry feedback.
 * Uses `createElement` so it can be statically rendered in Node tests.
 */
export function LearnFooterPageControl({
  action,
  disabled = false,
  onAction,
  onRetry,
}: LearnFooterPageControlProps) {
  const isDisabled = disabled || action.disabled;
  return createElement(
    'div',
    { className: 'learn-footer-next-group' },
    action.error
      ? createElement(
          'div',
          { className: 'learn-footer-generation-error', role: 'alert' },
          createElement('span', null, action.error),
          createElement(
            'button',
            {
              type: 'button',
              className: 'btn btn-ghost btn-xs',
              onClick: onRetry ?? onAction,
            },
            'Retry',
          ),
        )
      : null,
    createElement(
      'button',
      {
        type: 'button',
        className: 'btn btn-primary btn-compact',
        disabled: isDisabled,
        'data-page-generation-action': action.kind,
        onClick: action.kind === 'generating' ? undefined : onAction,
      },
      action.label,
    ),
  );
}

export interface LearnUnpublishedPagePlaceholderProps {
  view: LearnPagePlaceholderView;
  disabled?: boolean;
  onGenerate: () => void;
}

/**
 * Compact placeholder shown when the active teaching-stage Page is not yet
 * published. Replaces the full Study Plan preview card during teaching.
 */
export function LearnUnpublishedPagePlaceholder({
  view,
  disabled = false,
  onGenerate,
}: LearnUnpublishedPagePlaceholderProps) {
  return createElement(
    'div',
    {
      className: 'learn-page-placeholder',
      'data-page-placeholder': 'unpublished',
    },
    createElement('span', { className: 'kicker' }, view.kicker),
    createElement('h2', { className: 'learn-page-title' }, view.heading),
    view.objective
      ? createElement(
          'p',
          { className: 'learn-page-objective muted' },
          view.objective,
        )
      : null,
    view.error
      ? createElement(
          'div',
          { className: 'learn-footer-generation-error', role: 'alert' },
          createElement('span', null, view.error),
        )
      : null,
    createElement(
      'div',
      { className: 'learn-page-placeholder-actions' },
      createElement(
        'button',
        {
          type: 'button',
          className: 'btn btn-primary btn-compact',
          disabled: disabled || view.buttonDisabled,
          onClick: view.generating ? undefined : onGenerate,
        },
        view.buttonLabel,
      ),
    ),
  );
}

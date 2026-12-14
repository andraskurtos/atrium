import {
  createElement,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type SyntheticEvent,
} from 'react';
import { attachClosedByFallback } from '../../shared/lib/dialogDismiss.ts';
import {
  resolveSvgCssVarsForExport,
  sanitizeSvgMarkup,
} from './svgSanitizer.ts';

export interface StaticSvgFigureProps {
  svg: string;
  isStreaming?: boolean;
  allowSourceToggle?: boolean;
}

function CloseIconSvg() {
  return createElement(
    'svg',
    {
      width: 16,
      height: 16,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
    },
    createElement('path', { d: 'M18 6 6 18' }),
    createElement('path', { d: 'm6 6 12 12' }),
  );
}

export function StaticSvgFigure({
  svg,
  isStreaming = false,
  allowSourceToggle = false,
}: StaticSvgFigureProps) {
  const reactId = useId();
  const basePrefix = useMemo(
    () => `svg_${reactId.replace(/[^A-Za-z0-9_-]/g, '')}_`,
    [reactId],
  );
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [showSource, setShowSource] = useState(false);

  const sanitizedInline = useMemo(() => {
    if (isStreaming) return { valid: false, svg: null };
    return sanitizeSvgMarkup(svg, { idPrefix: `${basePrefix}in_` });
  }, [svg, isStreaming, basePrefix]);

  const sanitizedModal = useMemo(() => {
    if (!expanded || isStreaming) return { valid: false, svg: null };
    return sanitizeSvgMarkup(svg, { idPrefix: `${basePrefix}mod_` });
  }, [svg, expanded, isStreaming, basePrefix]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (expanded && !dialog.open) {
      dialog.showModal();
    } else if (!expanded && dialog.open) {
      dialog.close();
    }
  }, [expanded]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !expanded) return;
    return attachClosedByFallback(dialog, () => setExpanded(false));
  }, [expanded]);

  if (isStreaming) {
    return createElement(
      'div',
      { className: 'chat-inline-explainer-placeholder', role: 'status' },
      createElement('span', {
        className: 'status-dot',
        'data-state': 'checking',
        'aria-hidden': 'true',
      }),
      createElement('span', null, 'Drawing illustration…'),
    );
  }

  if (!sanitizedInline.valid || !sanitizedInline.svg) {
    return createElement(
      'pre',
      { className: 'notes-codeblock-pre' },
      createElement('code', null, svg),
    );
  }

  const handleDownload = () => {
    const base = sanitizeSvgMarkup(svg);
    if (!base.valid || !base.svg) return;
    const exportSvg = resolveSvgCssVarsForExport(base.svg);
    const blob = new Blob([exportSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'illustration.svg';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return createElement(
    'figure',
    { className: 'svg-figure-card' },
    createElement(
      'div',
      { className: 'svg-figure-toolbar' },
      createElement('span', { className: 'svg-figure-label' }, 'Illustration'),
      createElement(
        'div',
        { className: 'svg-figure-actions' },
        allowSourceToggle
          ? createElement(
              'button',
              {
                type: 'button',
                className: 'btn btn-ghost btn-xs',
                onClick: () => setShowSource((v) => !v),
              },
              showSource ? 'Preview' : 'SVG',
            )
          : null,
        createElement(
          'button',
          {
            type: 'button',
            className: 'btn btn-ghost btn-xs',
            onClick: handleDownload,
            title: 'Download SVG file',
          },
          'Download',
        ),
        createElement(
          'button',
          {
            type: 'button',
            className: 'btn btn-ghost btn-xs',
            onClick: () => setExpanded(true),
            title: 'Expand illustration',
          },
          'Expand',
        ),
      ),
    ),
    showSource
      ? createElement(
          'pre',
          { className: 'notes-codeblock-pre' },
          createElement('code', null, svg),
        )
      : createElement('div', {
          className: 'svg-figure-canvas',
          dangerouslySetInnerHTML: { __html: sanitizedInline.svg },
        }),
    createElement(
      'dialog',
      {
        ref: dialogRef,
        className: 'atrium-dialog svg-figure-modal',
        'aria-label': 'Expanded illustration',
        ...({ closedby: 'any' } as Record<string, string>),
        onCancel: (e: SyntheticEvent<HTMLDialogElement>) => {
          e.preventDefault();
          setExpanded(false);
        },
        onClose: () => {
          if (expanded) setExpanded(false);
        },
      },
      expanded && sanitizedModal.svg
        ? createElement(
            'div',
            { className: 'svg-figure-modal-shell' },
            createElement(
              'div',
              { className: 'dialog-header explainer-viewer-header' },
              createElement('h2', { className: 'card-title' }, 'Illustration'),
              createElement(
                'div',
                { className: 'explainer-viewer-actions' },
                createElement(
                  'button',
                  {
                    type: 'button',
                    className: 'btn btn-ghost btn-xs',
                    onClick: handleDownload,
                  },
                  'Download SVG',
                ),
                createElement(
                  'button',
                  {
                    type: 'button',
                    className: 'btn btn-ghost btn-icon-sm',
                    onClick: () => setExpanded(false),
                    'aria-label': 'Close expanded illustration',
                  },
                  createElement(CloseIconSvg, null),
                ),
              ),
            ),
            createElement('div', {
              className: 'svg-figure-modal-body',
              dangerouslySetInnerHTML: { __html: sanitizedModal.svg },
            }),
          )
        : null,
    ),
  );
}


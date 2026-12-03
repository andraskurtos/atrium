import { useEffect, useMemo, useRef, useState } from 'react';
import { attachClosedByFallback } from '../lib/dialogDismiss';
import { sanitizeSvgMarkup } from '../lib/svgSanitizer';
import { CloseIcon } from './Icons';

interface StaticSvgFigureProps {
  svg: string;
  isStreaming?: boolean;
  allowSourceToggle?: boolean;
}

export function StaticSvgFigure({
  svg,
  isStreaming = false,
  allowSourceToggle = false,
}: StaticSvgFigureProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [showSource, setShowSource] = useState(false);

  const sanitized = useMemo(() => {
    if (isStreaming) return { valid: false, svg: null };
    return sanitizeSvgMarkup(svg);
  }, [svg, isStreaming]);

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
    return (
      <div className="chat-inline-explainer-placeholder" role="status">
        <span className="status-dot" data-state="checking" aria-hidden="true" />
        <span>Drawing illustration…</span>
      </div>
    );
  }

  if (!sanitized.valid || !sanitized.svg) {
    return (
      <pre className="notes-codeblock-pre">
        <code>{svg}</code>
      </pre>
    );
  }

  const handleDownload = () => {
    if (!sanitized.svg) return;
    const blob = new Blob([sanitized.svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'illustration.svg';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <figure className="svg-figure-card">
      <div className="svg-figure-toolbar">
        <span className="svg-figure-label">Illustration</span>
        <div className="svg-figure-actions">
          {allowSourceToggle && (
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => setShowSource((v) => !v)}
            >
              {showSource ? 'Preview' : 'SVG'}
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={handleDownload}
            title="Download SVG file"
          >
            Download
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={() => setExpanded(true)}
            title="Expand illustration"
          >
            Expand
          </button>
        </div>
      </div>

      {showSource ? (
        <pre className="notes-codeblock-pre">
          <code>{svg}</code>
        </pre>
      ) : (
        <div
          className="svg-figure-canvas"
          dangerouslySetInnerHTML={{ __html: sanitized.svg }}
        />
      )}

      <dialog
        ref={dialogRef}
        className="atrium-dialog svg-figure-modal"
        aria-label="Expanded illustration"
        {...({ closedby: 'any' } as Record<string, string>)}
        onCancel={(e) => {
          e.preventDefault();
          setExpanded(false);
        }}
        onClose={() => {
          if (expanded) setExpanded(false);
        }}
      >
        {expanded && (
          <div className="svg-figure-modal-shell">
            <div className="dialog-header explainer-viewer-header">
              <h2 className="card-title">Illustration</h2>
              <div className="explainer-viewer-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={handleDownload}
                >
                  Download SVG
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon-sm"
                  onClick={() => setExpanded(false)}
                  aria-label="Close expanded illustration"
                >
                  <CloseIcon />
                </button>
              </div>
            </div>
            <div
              className="svg-figure-modal-body"
              dangerouslySetInnerHTML={{ __html: sanitized.svg }}
            />
          </div>
        )}
      </dialog>
    </figure>
  );
}

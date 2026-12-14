import { useEffect, useMemo, useRef, useState } from 'react';
import { attachClosedByFallback } from '../../shared/lib/dialogDismiss';
import { buildExplainerSrcDoc } from './explainerShell';
import type { ThemePreference } from '../../types/atrium';
import { CloseIcon } from '../../shared/components/Icons';

interface InlineExplainerFrameProps {
  html: string;
  theme: ThemePreference;
  isFullscreen: boolean;
  isStreaming?: boolean;
  onExpandChat?: () => void;
}

const MIN_INLINE_HEIGHT = 160;
const MAX_INLINE_HEIGHT = 640;

export function InlineExplainerFrame({
  html,
  theme,
  isFullscreen,
  isStreaming = false,
  onExpandChat,
}: InlineExplainerFrameProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const expandedIframeRef = useRef<HTMLIFrameElement | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const [height, setHeight] = useState(280);
  const [resetNonce, setResetNonce] = useState(0);
  const [expanded, setExpanded] = useState(false);

  const initialThemeRef = useRef<ThemePreference>(theme);
  initialThemeRef.current = theme;

  const compactSrcDoc = useMemo(() => {
    if (!isFullscreen || isStreaming || !html.trim()) return '';
    return buildExplainerSrcDoc(html, initialThemeRef.current, { compact: true });
  }, [html, isFullscreen, isStreaming, resetNonce]);

  const expandedSrcDoc = useMemo(() => {
    if (!expanded || !html.trim()) return '';
    return buildExplainerSrcDoc(html, initialThemeRef.current, { compact: false });
  }, [html, expanded, resetNonce]);

  // Live theme sync for both inline and expanded frames
  useEffect(() => {
    iframeRef.current?.contentWindow?.postMessage(
      { type: 'atrium:theme', theme },
      '*',
    );
    expandedIframeRef.current?.contentWindow?.postMessage(
      { type: 'atrium:theme', theme },
      '*',
    );
  }, [theme]);

  // Listen for auto-height messages from the inline iframe
  useEffect(() => {
    if (!isFullscreen || isStreaming) return;
    const handleMessage = (ev: MessageEvent) => {
      if (ev.source !== iframeRef.current?.contentWindow) return;
      const data = ev.data as { type?: string; height?: number } | null;
      if (
        data?.type === 'atrium:explainer-height' &&
        typeof data.height === 'number' &&
        Number.isFinite(data.height)
      ) {
        const clamped = Math.max(
          MIN_INLINE_HEIGHT,
          Math.min(MAX_INLINE_HEIGHT, Math.round(data.height)),
        );
        setHeight(clamped);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [isFullscreen, isStreaming]);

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
        <span>Building interactive infographic…</span>
      </div>
    );
  }

  return (
    <div className="chat-inline-explainer">
      {isFullscreen ? (
        <>
          <div className="chat-inline-explainer-bar">
            <span className="chat-inline-explainer-label">
              ✨ Interactive visual
            </span>
            <div className="chat-inline-explainer-actions">
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => setResetNonce((n) => n + 1)}
                title="Reset interactive state"
              >
                Reset
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => setExpanded(true)}
                title="Expand visual to full viewer"
              >
                Expand
              </button>
            </div>
          </div>

          <iframe
            key={resetNonce}
            ref={iframeRef}
            title="Interactive chat infographic"
            className="chat-inline-explainer-iframe"
            style={{ height: `${height}px` }}
            sandbox="allow-scripts"
            srcDoc={compactSrcDoc}
            onLoad={() => {
              iframeRef.current?.contentWindow?.postMessage(
                { type: 'atrium:theme', theme },
                '*',
              );
            }}
          />
        </>
      ) : (
        <div className="chat-inline-explainer-collapsed">
          <div className="chat-inline-explainer-collapsed-info">
            <span className="chat-inline-explainer-label">
              ✨ Interactive infographic
            </span>
            <span className="meta-text">
              View in fullscreen chat or open viewer
            </span>
          </div>
          <div className="chat-inline-explainer-actions">
            {onExpandChat && (
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={onExpandChat}
              >
                Fullscreen
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary btn-xs"
              onClick={() => setExpanded(true)}
            >
              Open
            </button>
          </div>
        </div>
      )}

      <dialog
        ref={dialogRef}
        className="atrium-dialog explainer-viewer-modal"
        aria-label="Expanded interactive visual"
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
          <div className="explainer-viewer-shell">
            <div className="dialog-header explainer-viewer-header">
              <div className="explainer-viewer-title-block">
                <h2 className="card-title">✨ Interactive Visual</h2>
              </div>
              <div className="explainer-viewer-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => setResetNonce((n) => n + 1)}
                >
                  Reset
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon-sm"
                  onClick={() => setExpanded(false)}
                  aria-label="Close expanded visual"
                >
                  <CloseIcon />
                </button>
              </div>
            </div>
            <div className="explainer-iframe-wrap">
              <iframe
                key={`exp-${resetNonce}`}
                ref={expandedIframeRef}
                title="Expanded interactive visual"
                className="explainer-iframe"
                sandbox="allow-scripts"
                srcDoc={expandedSrcDoc}
                onLoad={() => {
                  expandedIframeRef.current?.contentWindow?.postMessage(
                    { type: 'atrium:theme', theme },
                    '*',
                  );
                }}
              />
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}

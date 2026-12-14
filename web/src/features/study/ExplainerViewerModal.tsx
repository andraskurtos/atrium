import { useEffect, useMemo, useRef, useState } from 'react';
import { attachClosedByFallback } from '../../shared/lib/dialogDismiss';
import { buildExplainerSrcDoc } from './explainerShell';
import type {
  ThemePreference,
  UniversityExplainerDetail,
} from '../../types/atrium';
import { CloseIcon } from '../../shared/components/Icons';

interface ExplainerViewerModalProps {
  explainer: UniversityExplainerDetail | null;
  loading: boolean;
  theme: ThemePreference;
  onClose: () => void;
  onIterateInChat: (
    explainer: UniversityExplainerDetail,
    errorContext?: string,
  ) => void;
  onRestoreRevision: (explainerId: string, version: number) => Promise<void>;
  onDelete: (explainerId: string) => Promise<void>;
}

export function ExplainerViewerModal({
  explainer,
  loading,
  theme,
  onClose,
  onIterateInChat,
  onRestoreRevision,
  onDelete,
}: ExplainerViewerModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [resetNonce, setResetNonce] = useState(0);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [restoringVersion, setRestoringVersion] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const isOpen = Boolean(explainer || loading);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !isOpen) return;
    return attachClosedByFallback(dialog, () => onCloseRef.current());
  }, [isOpen]);

  // Reset runtime error & delete confirm when explainer or version changes
  useEffect(() => {
    setRuntimeError(null);
    setConfirmDelete(false);
    setDeleting(false);
  }, [explainer?.id, explainer?.version, resetNonce]);

  // Build srcdoc only when explainer HTML or resetNonce changes;
  // theme updates are synced live via postMessage so simulation state is preserved.
  const initialThemeRef = useRef<ThemePreference>(theme);
  initialThemeRef.current = theme;

  const srcDoc = useMemo(() => {
    if (!explainer) return '';
    return buildExplainerSrcDoc(explainer.htmlContent, initialThemeRef.current);
  }, [explainer?.id, explainer?.version, explainer?.htmlContent, resetNonce]);

  // Live theme sync to the sandboxed iframe
  useEffect(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win || !explainer) return;
    win.postMessage({ type: 'atrium:theme', theme }, '*');
  }, [theme, explainer?.id, explainer?.version]);

  // Listen for runtime error reports from the sandboxed iframe
  useEffect(() => {
    if (!isOpen) return;
    const handleMessage = (ev: MessageEvent) => {
      if (ev.source !== iframeRef.current?.contentWindow) return;
      const data = ev.data as
        | { type?: string; message?: string; line?: number | null }
        | null;
      if (data?.type === 'atrium:explainer-error' && typeof data.message === 'string' && data.message) {
        const truncated =
          data.message.length > 500
            ? `${data.message.slice(0, 500)}…`
            : data.message;
        const suffix =
          typeof data.line === 'number' && data.line > 0
            ? ` (line ${data.line})`
            : '';
        setRuntimeError(`${truncated}${suffix}`);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [isOpen]);

  async function handleRestoreChange(versionStr: string) {
    if (!explainer || !versionStr) return;
    const targetVersion = Number(versionStr);
    if (!Number.isFinite(targetVersion)) return;
    setRestoringVersion(true);
    try {
      await onRestoreRevision(explainer.id, targetVersion);
    } finally {
      setRestoringVersion(false);
    }
  }

  async function handleConfirmDelete() {
    if (!explainer || deleting) return;
    setDeleting(true);
    try {
      await onDelete(explainer.id);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="atrium-dialog explainer-viewer-modal"
      aria-labelledby="explainer-viewer-title"
      {...({ closedby: 'any' } as Record<string, string>)}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (isOpen) onClose();
      }}
    >
      {!isOpen ? null : loading || !explainer ? (
        <div className="quiz-player-loading">
          <p className="meta-text">Loading interactive explainer…</p>
        </div>
      ) : (
        <div className="explainer-viewer-shell">
          <div className="dialog-header explainer-viewer-header">
            <div className="explainer-viewer-title-block">
              <div className="explainer-viewer-title-row">
                <h2 id="explainer-viewer-title" className="card-title">
                  {explainer.title}
                </h2>
                <span className="badge mono-num">v{explainer.version}</span>
              </div>
              {explainer.description && (
                <p className="meta-text">{explainer.description}</p>
              )}
            </div>

            <div className="explainer-viewer-actions">
              {explainer.revisions.length > 0 && (
                <select
                  className="input explainer-revision-select"
                  aria-label="Restore previous version"
                  value=""
                  disabled={restoringVersion}
                  onChange={(e) => void handleRestoreChange(e.target.value)}
                >
                  <option value="">
                    {restoringVersion ? 'Restoring…' : 'History…'}
                  </option>
                  {explainer.revisions.map((rev) => (
                    <option key={rev.version} value={rev.version}>
                      Restore v{rev.version}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                className="btn btn-primary btn-xs"
                onClick={() => onIterateInChat(explainer)}
                title="Open chat thread to refine, extend, or tweak this explainer"
              >
                Iterate in chat
              </button>

              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => setResetNonce((n) => n + 1)}
                title="Reset interactive state"
              >
                Reset
              </button>

              {confirmDelete ? (
                <button
                  type="button"
                  className="btn btn-danger btn-xs"
                  disabled={deleting}
                  onClick={() => void handleConfirmDelete()}
                >
                  {deleting ? 'Deleting…' : 'Confirm delete'}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => setConfirmDelete(true)}
                  title="Delete explainer"
                >
                  Delete
                </button>
              )}

              <button
                type="button"
                className="btn btn-ghost btn-icon-sm"
                onClick={onClose}
                aria-label="Close explainer"
              >
                <CloseIcon />
              </button>
            </div>
          </div>

          {runtimeError && (
            <div className="explainer-error-bar" role="alert">
              <span className="explainer-error-text">
                Script error: {runtimeError}
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() => onIterateInChat(explainer, runtimeError)}
              >
                Fix in chat
              </button>
            </div>
          )}

          <div className="explainer-iframe-wrap">
            <iframe
              key={`${explainer.id}-${explainer.version}-${resetNonce}`}
              ref={iframeRef}
              title={explainer.title}
              className="explainer-iframe"
              sandbox="allow-scripts"
              srcDoc={srcDoc}
              onLoad={() => {
                iframeRef.current?.contentWindow?.postMessage(
                  { type: 'atrium:theme', theme },
                  '*',
                );
              }}
            />
          </div>
        </div>
      )}
    </dialog>
  );
}

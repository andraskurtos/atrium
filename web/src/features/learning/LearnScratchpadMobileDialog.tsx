import type { MutableRefObject } from 'react';
import { CloseIcon } from '../../shared/components/Icons';
import { useNativeDialog } from '../../shared/hooks/useNativeDialog';
import type { ThemePreference } from '../../types/atrium';
import type { InkDocument } from '../notes/inkEngine';
import { InkCanvas } from '../notes/InkCanvas';

export interface LearnScratchpadMobileDialogProps {
  isOpen: boolean;
  sessionId: string | null;
  doc: InkDocument;
  loading: boolean;
  error: string | null;
  saveStatus: 'idle' | 'saving' | 'saved' | 'error';
  theme: ThemePreference;
  sending: boolean;
  uploadingFiles: boolean;
  exportPngRef: MutableRefObject<(() => Promise<Blob>) | null>;
  onClose: () => void;
  onChange: (doc: InkDocument) => void;
  onSendToTutor: () => void;
}

/**
 * Mobile Scratchpad native dialog sheet. Desktop uses the shared right-pane
 * SplitView occupant instead.
 */
export function LearnScratchpadMobileDialog({
  isOpen,
  sessionId,
  doc,
  loading,
  error,
  saveStatus,
  theme,
  sending,
  uploadingFiles,
  exportPngRef,
  onClose,
  onChange,
  onSendToTutor,
}: LearnScratchpadMobileDialogProps) {
  const { dialogRef, dialogProps } = useNativeDialog({ isOpen, onClose });

  return (
    <dialog
      ref={dialogRef}
      className="atrium-dialog ink-modal-dialog"
      aria-label="Scratchpad"
      {...dialogProps}
    >
      <div className="dialog-header">
        <div>
          <h2 className="dialog-title">Scratchpad</h2>
          <span className="meta-text">
            {saveStatus === 'saving'
              ? 'Saving…'
              : saveStatus === 'saved'
                ? 'Saved'
                : 'Draw work to share with your Vision Tutor'}
          </span>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon-sm"
          aria-label="Close scratchpad"
          onClick={onClose}
        >
          <CloseIcon />
        </button>
      </div>
      {error && <div className="alert alert-danger">{error}</div>}
      <div className="ink-modal-body">
        {isOpen && sessionId && !loading ? (
          <InkCanvas
            key={`learn-pad-mobile-${sessionId}`}
            document={doc}
            onChange={onChange}
            theme={theme}
            multiPage
            compact
            onExportPngRef={exportPngRef}
            extraActions={
              <button
                type="button"
                className="btn btn-primary btn-xs"
                disabled={sending || uploadingFiles}
                onClick={onSendToTutor}
              >
                {sending ? 'Attaching…' : 'Send Sketch to Tutor'}
              </button>
            }
          />
        ) : (
          <div className="learn-scratchpad-loading muted">
            Loading scratchpad…
          </div>
        )}
      </div>
    </dialog>
  );
}

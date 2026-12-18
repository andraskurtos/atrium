import type { MutableRefObject } from 'react';
import { SplitPane } from '../../shared/components/SplitView';
import type { ThemePreference } from '../../types/atrium';
import type { InkDocument } from '../notes/inkEngine';
import { InkCanvas } from '../notes/InkCanvas';

export interface LearnScratchpadPaneProps {
  sessionId: string;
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
 * Desktop right-pane Scratchpad occupant composed onto the shared SplitPane.
 * Mobile keeps its separate native dialog sheet.
 */
export function LearnScratchpadPane({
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
}: LearnScratchpadPaneProps) {
  return (
    <SplitPane
      title="Scratchpad"
      subtitle={
        saveStatus === 'saving'
          ? 'Saving…'
          : saveStatus === 'saved'
            ? 'Saved'
            : null
      }
      className="learn-scratchpad-pane"
      onClose={onClose}
      closeLabel="Close Scratchpad"
      backLabel="Back to textbook"
    >
      {error && (
        <div className="alert alert-danger learn-scratchpad-error">{error}</div>
      )}
      <div className="learn-scratchpad-drawer" aria-label="Scratchpad">
        {loading ? (
          <div className="learn-scratchpad-loading muted">
            Loading scratchpad…
          </div>
        ) : (
          <InkCanvas
            key={`learn-pad-${sessionId}`}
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
        )}
      </div>
    </SplitPane>
  );
}

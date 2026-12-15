import { useEffect, useState } from 'react';

export interface ReadAloudScriptPanelProps {
  script: string | null | undefined;
  readOnly?: boolean;
  saving?: boolean;
  onSave?: (nextScript: string | null) => Promise<void> | void;
  onClose?: () => void;
}

export function ReadAloudScriptPanel({
  script,
  readOnly = false,
  saving = false,
  onSave,
  onClose,
}: ReadAloudScriptPanelProps) {
  const [draft, setDraft] = useState(script ?? '');

  useEffect(() => {
    setDraft(script ?? '');
  }, [script]);

  const trimmedOriginal = (script ?? '').trim();
  const trimmedDraft = draft.trim();
  const isDirty = trimmedDraft !== trimmedOriginal;

  return (
    <section
      className="voice-script-panel"
      aria-label="Read aloud script"
    >
      <div className="voice-script-panel-head">
        <div className="voice-script-panel-title">
          <span className="kicker">Read Aloud Script</span>
          <span className="meta-text">
            {trimmedOriginal
              ? 'Used when reading aloud (equations & visuals narrated in plain speech).'
              : 'No custom script yet — Read Aloud automatically cleans Markdown, LaTeX, and image captions.'}
          </span>
        </div>
        {onClose && (
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={onClose}
            aria-label="Hide read aloud script"
          >
            Hide
          </button>
        )}
      </div>

      {readOnly ? (
        <p className="voice-script-panel-text">{trimmedOriginal}</p>
      ) : (
        <div className="voice-script-panel-editor">
          <textarea
            className="input voice-script-textarea"
            rows={4}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Optional natural spoken narration script for this note…"
            aria-label="Read aloud script text"
          />
          <div className="voice-script-panel-actions">
            {trimmedOriginal.length > 0 && onSave && (
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                disabled={saving}
                onClick={() => void onSave(null)}
              >
                Use auto-fallback
              </button>
            )}
            {onSave && (
              <button
                type="button"
                className="btn btn-primary btn-xs"
                disabled={saving || !isDirty}
                onClick={() => void onSave(trimmedDraft.length > 0 ? trimmedDraft : null)}
              >
                {saving ? 'Saving…' : 'Save Script'}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

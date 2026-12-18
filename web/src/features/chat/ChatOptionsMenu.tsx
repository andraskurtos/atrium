import { useEffect, useId, useRef, useState } from 'react';

interface ChatOptionsMenuProps {
  enableWebSearch: boolean;
  allowWriteTools: boolean;
  enableEmailRead: boolean;
  disabled?: boolean;
  learnDisabled?: boolean;
  onToggleWebSearch: () => void;
  onToggleWriteTools: () => void;
  onToggleEmailRead: () => void;
  onLearn?: () => void;
}

export function ChatOptionsMenu({
  enableWebSearch,
  allowWriteTools,
  enableEmailRead,
  disabled = false,
  learnDisabled = false,
  onToggleWebSearch,
  onToggleWriteTools,
  onToggleEmailRead,
  onLearn,
}: ChatOptionsMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const activeCount = [enableWebSearch, allowWriteTools, enableEmailRead].filter(Boolean).length;

  return (
    <div className="chat-options-menu" ref={rootRef}>
      <button
        type="button"
        className={`chat-mode-toggle chat-options-trigger ${open ? 'is-open' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={panelId}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        title="Chat options: web search, write tools, email, learn"
      >
        Options
        <span className="chat-options-count mono-num">{activeCount}/3</span>
      </button>
      {open && (
        <div
          className="chat-options-panel"
          id={panelId}
          role="menu"
          aria-label="Chat options"
        >
          <label
            className={`chat-options-item ${enableWebSearch ? 'is-checked' : ''}`}
            role="menuitemcheckbox"
            aria-checked={enableWebSearch}
            title={
              enableWebSearch
                ? 'Web search enabled (uncheck to disable)'
                : 'Web search disabled (check to enable)'
            }
          >
            <input
              type="checkbox"
              checked={enableWebSearch}
              disabled={disabled}
              onChange={onToggleWebSearch}
            />
            <span>Web search</span>
          </label>
          <label
            className={`chat-options-item ${allowWriteTools ? 'is-checked' : ''}`}
            role="menuitemcheckbox"
            aria-checked={allowWriteTools}
            title={
              allowWriteTools
                ? 'Assistant can read and create/edit items (uncheck for Read-only)'
                : 'Assistant is Read-only (check to allow Read + Write)'
            }
          >
            <input
              type="checkbox"
              checked={allowWriteTools}
              disabled={disabled}
              onChange={onToggleWriteTools}
            />
            <span>Write tools</span>
          </label>
          <label
            className={`chat-options-item ${enableEmailRead ? 'is-checked' : ''}`}
            role="menuitemcheckbox"
            aria-checked={enableEmailRead}
            title={
              enableEmailRead
                ? 'Email reading enabled for connected mailboxes (read-only; uncheck to disable)'
                : 'Email reading is off by default (check to let the assistant read your connected mailboxes; read-only, never sends)'
            }
          >
            <input
              type="checkbox"
              checked={enableEmailRead}
              disabled={disabled}
              onChange={onToggleEmailRead}
            />
            <span>Email (read-only)</span>
          </label>
          {onLearn && (
            <button
              type="button"
              role="menuitem"
              className="chat-options-item chat-options-action"
              disabled={learnDisabled}
              onClick={() => {
                setOpen(false);
                onLearn();
              }}
              title="Launch structured Learn Mode with split-view textbook & diagnostic check"
            >
              <span>Learn mode</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

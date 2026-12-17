import { useState, type FormEvent, type RefObject } from 'react';
import type { CaptureKind } from '../../types/atrium';
import { TimeInput } from '../../shared/components/TimeInput';

interface QuickCaptureProps {
  inputRef: RefObject<HTMLInputElement | null>;
  selectedDateLabel: string;
  timeFormat?: '24h' | '12h';
  onCapture: (payload: {
    kind: CaptureKind;
    text: string;
    time?: string;
  }) => void;
}

export function QuickCapture({
  inputRef,
  selectedDateLabel,
  timeFormat = '24h',
  onCapture,
}: QuickCaptureProps) {
  const [kind, setKind] = useState<CaptureKind>('task');
  const [hasToggledKind, setHasToggledKind] = useState(false);
  const [text, setText] = useState('');
  const [eventTime, setEventTime] = useState('15:30');

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    onCapture({
      kind,
      text: trimmed,
      time: kind === 'event' ? eventTime : undefined,
    });
    setText('');
  };

  const placeholder =
    kind === 'task'
      ? `Add a checklist item for ${selectedDateLabel}…`
      : `Schedule an event for ${selectedDateLabel}…`;

  return (
    <section className="composer-pill" aria-label="Quick capture">
      <form className="composer-pill-form" onSubmit={handleSubmit}>
        <div
          className="composer-segmented"
          data-kind={kind}
          role="radiogroup"
          aria-label="Capture type"
        >
          <span
            key={kind}
            className={`composer-seg-thumb is-${kind} ${hasToggledKind ? 'is-animating' : ''}`}
            aria-hidden="true"
          />
          {(['task', 'event'] as const).map((option) => (
            <button
              key={option}
              id={`capture-mode-${option}`}
              type="button"
              role="radio"
              aria-checked={kind === option}
              className={`composer-seg-btn ${kind === option ? 'is-active' : ''}`}
              onClick={() => {
                if (option !== kind) {
                  setHasToggledKind(true);
                  setKind(option);
                }
              }}
            >
              {option === 'task' ? 'Task' : 'Event'}
            </button>
          ))}
        </div>

        <div className="composer-pill-input-wrap">
          <label className="sr-only" htmlFor="quick-capture-input">
            Quick capture
          </label>
          <input
            ref={inputRef}
            id="quick-capture-input"
            type="text"
            className="composer-pill-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={placeholder}
          />
          {kind === 'event' && (
            <label className="sr-only-wrapper">
              <span className="sr-only">Event start time</span>
              <TimeInput
                id="quick-capture-time"
                className="composer-time"
                timeFormat={timeFormat}
                value={eventTime}
                onChange={setEventTime}
                ariaLabel="Event start time"
              />
            </label>
          )}
          <button
            id="quick-capture-submit"
            type="submit"
            className="composer-send-btn"
            disabled={!text.trim()}
            aria-label={kind === 'task' ? 'Add task' : 'Schedule event'}
            title={kind === 'task' ? 'Add task' : 'Schedule event'}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M8 12.5V3.5M8 3.5L4 7.5M8 3.5L12 7.5"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      </form>
    </section>
  );
}

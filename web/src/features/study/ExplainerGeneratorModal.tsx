import { useEffect, useRef, useState, type FormEvent } from 'react';
import { attachClosedByFallback } from '../../shared/lib/dialogDismiss';
import type { ExplainerGenerateOptions } from '../../types/atrium';
import { CloseIcon } from '../../shared/components/Icons';

interface ExplainerGeneratorModalProps {
  isOpen: boolean;
  targetLabel: string;
  scopeKind: 'lecture' | 'course' | 'topic' | 'curriculum';
  onClose: () => void;
  onSubmit: (options: ExplainerGenerateOptions) => void;
}

const DEFAULT_LECTURE_INSTRUCTIONS =
  'Build an immersive, interactive visual explainer of the core concepts from this session. Start with intuition, include at least one hands-on interactive visualization (SVG/Canvas simulation, step-by-step algorithm tracer, or parameter slider), render formulas cleanly with LaTeX, and finish with a quick interactive self-check.';

const DEFAULT_COURSE_INSTRUCTIONS =
  'Build a high-level interactive explainer connecting the major concepts, mental models, and tradeoffs across this course. Include an interactive visual explorer or comparison playground and quick sanity checks.';

const DEFAULT_CURRICULUM_INSTRUCTIONS =
  'Build a high-level interactive explainer connecting the major concepts, mental models, and tradeoffs across this learning curriculum. Include an interactive visual explorer or comparison playground and quick sanity checks.';

function isAggregateScope(
  scopeKind: ExplainerGeneratorModalProps['scopeKind'],
): boolean {
  return scopeKind === 'course' || scopeKind === 'curriculum';
}

function getExplainerScopeTitle(
  scopeKind: ExplainerGeneratorModalProps['scopeKind'],
): string {
  switch (scopeKind) {
    case 'course':
      return 'Course';
    case 'curriculum':
      return 'Curriculum';
    case 'topic':
      return 'Topic';
    default:
      return 'Interactive';
  }
}

export function ExplainerGeneratorModal({
  isOpen,
  targetLabel,
  scopeKind,
  onClose,
  onSubmit,
}: ExplainerGeneratorModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [conceptFocus, setConceptFocus] = useState('');
  const [stylePreset, setStylePreset] =
    useState<ExplainerGenerateOptions['stylePreset']>('interactive-deep-dive');
  const [customInstructions, setCustomInstructions] = useState<string>(
    scopeKind === 'curriculum'
      ? DEFAULT_CURRICULUM_INSTRUCTIONS
      : isAggregateScope(scopeKind)
        ? DEFAULT_COURSE_INSTRUCTIONS
        : DEFAULT_LECTURE_INSTRUCTIONS,
  );

  useEffect(() => {
    if (!isOpen) return;
    setConceptFocus('');
    setStylePreset('interactive-deep-dive');
    setCustomInstructions(
      scopeKind === 'curriculum'
        ? DEFAULT_CURRICULUM_INSTRUCTIONS
        : isAggregateScope(scopeKind)
          ? DEFAULT_COURSE_INSTRUCTIONS
          : DEFAULT_LECTURE_INSTRUCTIONS,
    );
  }, [isOpen, scopeKind, targetLabel]);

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

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    onSubmit({
      conceptFocus: conceptFocus.trim(),
      stylePreset,
      customInstructions: customInstructions.trim(),
    });
    onClose();
  }

  return (
    <dialog
      ref={dialogRef}
      className="atrium-dialog quiz-gen-modal"
      aria-labelledby="explainer-gen-title"
      {...({ closedby: 'any' } as Record<string, string>)}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (isOpen) onClose();
      }}
    >
      <div className="dialog-header">
        <div>
          <h2 id="explainer-gen-title" className="dialog-title">
            Generate {getExplainerScopeTitle(scopeKind)} Explainer
          </h2>
          <p className="meta-text">{targetLabel}</p>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon-sm"
          onClick={onClose}
          aria-label="Close explainer generator"
        >
          <CloseIcon />
        </button>
      </div>

      <form className="settings-form" onSubmit={handleSubmit}>
        <div className="form-grid-2">
          <div className="form-field">
            <label className="field-label" htmlFor="explainer-gen-concept">
              Specific Concept <span className="meta-text">(optional)</span>
            </label>
            <input
              id="explainer-gen-concept"
              type="text"
              className="input"
              value={conceptFocus}
              onChange={(e) => setConceptFocus(e.target.value)}
              placeholder="e.g. Dijkstra relaxation, Fourier transform…"
              maxLength={160}
            />
          </div>

          <div className="form-field">
            <label className="field-label" htmlFor="explainer-gen-style">
              Interactive Style
            </label>
            <select
              id="explainer-gen-style"
              className="input"
              value={stylePreset}
              onChange={(e) =>
                setStylePreset(
                  e.target.value as ExplainerGenerateOptions['stylePreset'],
                )
              }
            >
              <option value="interactive-deep-dive">
                Interactive Deep Dive
              </option>
              <option value="visual-playground">
                Visual Playground &amp; Simulation
              </option>
              <option value="step-by-step">Step-by-Step Walkthrough</option>
              <option value="exam-concept-map">
                Exam Concept Map &amp; Checks
              </option>
            </select>
          </div>
        </div>

        <div className="form-field">
          <label className="field-label" htmlFor="explainer-gen-prompt">
            Content &amp; Visualization Instructions{' '}
            <span className="meta-text">(editable)</span>
          </label>
          <textarea
            id="explainer-gen-prompt"
            className="input"
            rows={4}
            value={customInstructions}
            onChange={(e) => setCustomInstructions(e.target.value)}
            placeholder="e.g. Build a step-by-step animated graph visualizer with sliders for edge weights, explain in English with LaTeX proofs…"
            maxLength={2000}
          />
        </div>

        <p className="meta-text quiz-gen-locked-note">
          Atrium&apos;s Atelier Shell (theme tokens, offline KaTeX math, sandbox
          isolation, and source reading tools) is configured automatically. You
          can iterate on the result anytime in chat.
        </p>

        <div className="form-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            Generate Explainer
          </button>
        </div>
      </form>
    </dialog>
  );
}

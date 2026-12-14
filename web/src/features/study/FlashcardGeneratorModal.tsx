import { useEffect, useRef, useState, type FormEvent } from 'react';
import { attachClosedByFallback } from '../../shared/lib/dialogDismiss';
import type { FlashcardGenerateOptions } from '../../types/atrium';
import { CloseIcon } from '../../shared/components/Icons';

interface FlashcardGeneratorModalProps {
  isOpen: boolean;
  targetLabel: string;
  scopeKind: 'lecture' | 'course' | 'topic' | 'curriculum';
  onClose: () => void;
  onSubmit: (options: FlashcardGenerateOptions) => void;
}

const DEFAULT_LECTURE_INSTRUCTIONS =
  'Extract the most important concepts, glossary terms, definitions, formulas, and key distinctions from this lecture. Keep fronts concise and backs clear and memorable, with helpful hints where useful.';

const DEFAULT_COURSE_INSTRUCTIONS =
  'Build a comprehensive study deck of key concepts, glossary terminology, theorems, formulas, and comparisons spanning the entire course so I can drill and memorize everything for the exam.';

const DEFAULT_TOPIC_INSTRUCTIONS =
  'Extract the most important concepts, glossary terms, definitions, formulas, and key distinctions from this topic. Keep fronts concise and backs clear and memorable, with helpful hints where useful.';

const DEFAULT_CURRICULUM_INSTRUCTIONS =
  'Build a comprehensive study deck of key concepts, glossary terminology, theorems, formulas, and comparisons spanning this curriculum so I can retain and review everything cleanly.';

function isAggregateScope(scopeKind: FlashcardGeneratorModalProps['scopeKind']): boolean {
  return scopeKind === 'course' || scopeKind === 'curriculum';
}

function getDefaultFlashcardInstructions(
  scopeKind: FlashcardGeneratorModalProps['scopeKind'],
): string {
  switch (scopeKind) {
    case 'course':
      return DEFAULT_COURSE_INSTRUCTIONS;
    case 'curriculum':
      return DEFAULT_CURRICULUM_INSTRUCTIONS;
    case 'topic':
      return DEFAULT_TOPIC_INSTRUCTIONS;
    default:
      return DEFAULT_LECTURE_INSTRUCTIONS;
  }
}

function getFlashcardScopeTitle(scopeKind: FlashcardGeneratorModalProps['scopeKind']): string {
  switch (scopeKind) {
    case 'course':
      return 'Course';
    case 'curriculum':
      return 'Curriculum';
    case 'topic':
      return 'Topic';
    default:
      return 'Lecture';
  }
}

export function FlashcardGeneratorModal({
  isOpen,
  targetLabel,
  scopeKind,
  onClose,
  onSubmit,
}: FlashcardGeneratorModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [cardCount, setCardCount] = useState<number>(
    isAggregateScope(scopeKind) ? 25 : 15,
  );
  const [focus, setFocus] =
    useState<FlashcardGenerateOptions['focus']>('balanced');
  const [customInstructions, setCustomInstructions] = useState<string>(() =>
    getDefaultFlashcardInstructions(scopeKind),
  );

  useEffect(() => {
    if (!isOpen) return;
    setCardCount(isAggregateScope(scopeKind) ? 25 : 15);
    setFocus('balanced');
    setCustomInstructions(getDefaultFlashcardInstructions(scopeKind));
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
      cardCount,
      focus,
      customInstructions: customInstructions.trim(),
    });
    onClose();
  }

  return (
    <dialog
      ref={dialogRef}
      className="atrium-dialog quiz-gen-modal"
      aria-labelledby="flashcard-gen-title"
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
          <h2 id="flashcard-gen-title" className="dialog-title">
            Generate {getFlashcardScopeTitle(scopeKind)} Flashcards
          </h2>
          <p className="meta-text">{targetLabel}</p>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon-sm"
          onClick={onClose}
          aria-label="Close flashcard generator"
        >
          <CloseIcon />
        </button>
      </div>

      <form className="settings-form" onSubmit={handleSubmit}>
        <div className="form-grid-2">
          <div className="form-field">
            <label className="field-label" htmlFor="flashcard-gen-count">
              Number of Cards
            </label>
            <select
              id="flashcard-gen-count"
              className="input"
              value={cardCount}
              onChange={(e) => setCardCount(Number(e.target.value))}
            >
              <option value={10}>10 cards (quick review)</option>
              <option value={15}>15 cards</option>
              <option value={20}>20 cards</option>
              <option value={25}>25 cards</option>
              <option value={35}>35 cards (comprehensive)</option>
            </select>
          </div>

          <div className="form-field">
            <label className="field-label" htmlFor="flashcard-gen-focus">
              Deck Focus
            </label>
            <select
              id="flashcard-gen-focus"
              className="input"
              value={focus}
              onChange={(e) =>
                setFocus(e.target.value as FlashcardGenerateOptions['focus'])
              }
            >
              <option value="balanced">Key Concepts &amp; Glossary</option>
              <option value="glossary">Glossary &amp; Definitions</option>
              <option value="formulas">Formulas, Theorems &amp; Proofs</option>
              <option value="exam_cram">High-Yield Exam Cram</option>
            </select>
          </div>
        </div>

        <div className="form-field">
          <label className="field-label" htmlFor="flashcard-gen-prompt">
            Content &amp; Focus Instructions{' '}
            <span className="meta-text">(editable)</span>
          </label>
          <textarea
            id="flashcard-gen-prompt"
            className="input"
            rows={4}
            value={customInstructions}
            onChange={(e) => setCustomInstructions(e.target.value)}
            placeholder="e.g. Focus on glossary terms and Big-O complexity, write cards in Hungarian, include short hints…"
            maxLength={2000}
          />
        </div>

        <p className="meta-text quiz-gen-locked-note">
          Structured front/back cards with Markdown &amp; LaTeX math, optional
          hints, and category tags are locked automatically so the deck is
          always playable.
        </p>

        <div className="form-footer">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onClose}
          >
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            Generate Flashcards
          </button>
        </div>
      </form>
    </dialog>
  );
}

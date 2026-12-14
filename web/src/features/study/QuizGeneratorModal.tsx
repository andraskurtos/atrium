import { useEffect, useRef, useState, type FormEvent } from 'react';
import { attachClosedByFallback } from '../../shared/lib/dialogDismiss';
import type { QuizGenerateOptions } from '../../types/atrium';
import { CloseIcon } from '../../shared/components/Icons';

interface QuizGeneratorModalProps {
  isOpen: boolean;
  targetLabel: string;
  scopeKind: 'lecture' | 'course' | 'topic' | 'curriculum';
  onClose: () => void;
  onSubmit: (options: QuizGenerateOptions) => void;
}

const DEFAULT_LECTURE_INSTRUCTIONS =
  'Test deep understanding of the key concepts, definitions, formulas, and practical examples from this lecture. Include plausible distractors and clear explanations for every answer.';

const DEFAULT_COURSE_INSTRUCTIONS =
  'Create a comprehensive exam-prep quiz spanning all major lectures, topics, and concepts in this course. Balance conceptual understanding, comparisons, and applied problem-solving.';

const DEFAULT_TOPIC_INSTRUCTIONS =
  'Test deep understanding of the key concepts, definitions, formulas, and practical examples from this topic. Include plausible distractors and clear explanations for every answer.';

const DEFAULT_CURRICULUM_INSTRUCTIONS =
  'Create a comprehensive quiz spanning the modules and topics in this learning curriculum. Balance conceptual understanding, comparisons, and applied problem-solving.';

function isAggregateScope(scopeKind: QuizGeneratorModalProps['scopeKind']): boolean {
  return scopeKind === 'course' || scopeKind === 'curriculum';
}

function getDefaultQuizInstructions(scopeKind: QuizGeneratorModalProps['scopeKind']): string {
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

function getQuizScopeTitle(scopeKind: QuizGeneratorModalProps['scopeKind']): string {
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

export function QuizGeneratorModal({
  isOpen,
  targetLabel,
  scopeKind,
  onClose,
  onSubmit,
}: QuizGeneratorModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [questionCount, setQuestionCount] = useState<number>(
    isAggregateScope(scopeKind) ? 15 : 8,
  );
  const [difficulty, setDifficulty] =
    useState<QuizGenerateOptions['difficulty']>('mixed');
  const [customInstructions, setCustomInstructions] = useState<string>(() =>
    getDefaultQuizInstructions(scopeKind),
  );

  useEffect(() => {
    if (!isOpen) return;
    setQuestionCount(isAggregateScope(scopeKind) ? 15 : 8);
    setDifficulty('mixed');
    setCustomInstructions(getDefaultQuizInstructions(scopeKind));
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
      questionCount,
      difficulty,
      customInstructions: customInstructions.trim(),
    });
    onClose();
  }

  return (
    <dialog
      ref={dialogRef}
      className="atrium-dialog quiz-gen-modal"
      aria-labelledby="quiz-gen-title"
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
          <h2 id="quiz-gen-title" className="dialog-title">
            Generate {getQuizScopeTitle(scopeKind)} Quiz
          </h2>
          <p className="meta-text">{targetLabel}</p>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon-sm"
          onClick={onClose}
          aria-label="Close quiz generator"
        >
          <CloseIcon />
        </button>
      </div>

      <form className="settings-form" onSubmit={handleSubmit}>
        <div className="form-grid-2">
          <div className="form-field">
            <label className="field-label" htmlFor="quiz-gen-count">
              Number of Questions
            </label>
            <select
              id="quiz-gen-count"
              className="input"
              value={questionCount}
              onChange={(e) => setQuestionCount(Number(e.target.value))}
            >
              <option value={5}>5 questions (quick check)</option>
              <option value={8}>8 questions</option>
              <option value={10}>10 questions</option>
              <option value={15}>15 questions</option>
              <option value={20}>20 questions (full exam)</option>
            </select>
          </div>

          <div className="form-field">
            <label className="field-label" htmlFor="quiz-gen-difficulty">
              Difficulty
            </label>
            <select
              id="quiz-gen-difficulty"
              className="input"
              value={difficulty}
              onChange={(e) =>
                setDifficulty(
                  e.target.value as QuizGenerateOptions['difficulty'],
                )
              }
            >
              <option value="mixed">Mixed (easy → hard)</option>
              <option value="easy">Easy (fundamentals)</option>
              <option value="medium">Medium (exam level)</option>
              <option value="hard">Hard (tricky &amp; applied)</option>
            </select>
          </div>
        </div>

        <div className="form-field">
          <label className="field-label" htmlFor="quiz-gen-prompt">
            Content &amp; Focus Instructions{' '}
            <span className="meta-text">(editable)</span>
          </label>
          <textarea
            id="quiz-gen-prompt"
            className="input"
            rows={4}
            value={customInstructions}
            onChange={(e) => setCustomInstructions(e.target.value)}
            placeholder="e.g. Focus on algorithms and complexity, skip introductory history, write questions in Hungarian…"
            maxLength={2000}
          />
        </div>

        <p className="meta-text quiz-gen-locked-note">
          Structured multiple-choice JSON schema, answer explanations, and
          source reading tools are locked automatically so the quiz is always
          playable.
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
            Generate Quiz
          </button>
        </div>
      </form>
    </dialog>
  );
}

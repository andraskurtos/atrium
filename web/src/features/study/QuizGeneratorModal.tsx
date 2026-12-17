import { useEffect, useState, type FormEvent } from 'react';
import { useNativeDialog } from '../../shared/hooks/useNativeDialog';
import { DialogHeader } from '../../shared/components/DialogHeader';
import type { QuizGenerateOptions } from '../../types/atrium';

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
  const { dialogRef, dialogProps } = useNativeDialog({ isOpen, onClose });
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
      {...dialogProps}
    >
      <DialogHeader
        titleId="quiz-gen-title"
        title={`Generate ${getQuizScopeTitle(scopeKind)} Quiz`}
        subtitle={targetLabel}
        onClose={onClose}
        closeLabel="Close quiz generator"
      />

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

import { FormField } from '../../shared/components/FormField';
import type { QuizGenerateOptions } from '../../types/atrium';
import {
  STUDY_GENERATOR_CONFIGS,
  StudyGeneratorModal,
} from './StudyGeneratorModal';

interface QuizGeneratorModalProps {
  isOpen: boolean;
  targetLabel: string;
  scopeKind: 'lecture' | 'course' | 'topic' | 'curriculum';
  onClose: () => void;
  onSubmit: (options: QuizGenerateOptions) => void;
}

interface QuizControlState {
  questionCount: number;
  difficulty: QuizGenerateOptions['difficulty'];
}

function createQuizControlState(aggregate: boolean): QuizControlState {
  return {
    questionCount: aggregate ? 15 : 8,
    difficulty: 'mixed',
  };
}

function buildQuizOptions(
  state: QuizControlState,
  customInstructions: string,
): QuizGenerateOptions {
  return {
    questionCount: state.questionCount,
    difficulty: state.difficulty,
    customInstructions,
  };
}

export function QuizGeneratorModal({
  isOpen,
  targetLabel,
  scopeKind,
  onClose,
  onSubmit,
}: QuizGeneratorModalProps) {
  return (
    <StudyGeneratorModal<QuizControlState, QuizGenerateOptions>
      isOpen={isOpen}
      targetLabel={targetLabel}
      scopeKind={scopeKind}
      onClose={onClose}
      onSubmit={onSubmit}
      config={STUDY_GENERATOR_CONFIGS.quiz}
      createControlState={createQuizControlState}
      buildOptions={buildQuizOptions}
      renderControls={({ state, update, idPrefix }) => (
        <>
          <FormField
            htmlFor={`${idPrefix}-count`}
            label="Number of Questions"
          >
            <select
              id={`${idPrefix}-count`}
              className="input"
              value={state.questionCount}
              onChange={(e) =>
                update({ questionCount: Number(e.target.value) })
              }
            >
              <option value={5}>5 questions (quick check)</option>
              <option value={8}>8 questions</option>
              <option value={10}>10 questions</option>
              <option value={15}>15 questions</option>
              <option value={20}>20 questions (full exam)</option>
            </select>
          </FormField>

          <FormField htmlFor={`${idPrefix}-difficulty`} label="Difficulty">
            <select
              id={`${idPrefix}-difficulty`}
              className="input"
              value={state.difficulty}
              onChange={(e) =>
                update({
                  difficulty: e.target
                    .value as QuizGenerateOptions['difficulty'],
                })
              }
            >
              <option value="mixed">Mixed (easy → hard)</option>
              <option value="easy">Easy (fundamentals)</option>
              <option value="medium">Medium (exam level)</option>
              <option value="hard">Hard (tricky &amp; applied)</option>
            </select>
          </FormField>
        </>
      )}
    />
  );
}

import { FormField } from '../../shared/components/FormField';
import type { FlashcardGenerateOptions } from '../../types/atrium';
import {
  STUDY_GENERATOR_CONFIGS,
  StudyGeneratorModal,
} from './StudyGeneratorModal';

interface FlashcardGeneratorModalProps {
  isOpen: boolean;
  targetLabel: string;
  scopeKind: 'lecture' | 'course' | 'topic' | 'curriculum';
  onClose: () => void;
  onSubmit: (options: FlashcardGenerateOptions) => void;
}

interface FlashcardControlState {
  cardCount: number;
  focus: FlashcardGenerateOptions['focus'];
}

function createFlashcardControlState(aggregate: boolean): FlashcardControlState {
  return {
    cardCount: aggregate ? 25 : 15,
    focus: 'balanced',
  };
}

function buildFlashcardOptions(
  state: FlashcardControlState,
  customInstructions: string,
): FlashcardGenerateOptions {
  return {
    cardCount: state.cardCount,
    focus: state.focus,
    customInstructions,
  };
}

export function FlashcardGeneratorModal({
  isOpen,
  targetLabel,
  scopeKind,
  onClose,
  onSubmit,
}: FlashcardGeneratorModalProps) {
  return (
    <StudyGeneratorModal<FlashcardControlState, FlashcardGenerateOptions>
      isOpen={isOpen}
      targetLabel={targetLabel}
      scopeKind={scopeKind}
      onClose={onClose}
      onSubmit={onSubmit}
      config={STUDY_GENERATOR_CONFIGS.flashcards}
      createControlState={createFlashcardControlState}
      buildOptions={buildFlashcardOptions}
      renderControls={({ state, update, idPrefix }) => (
        <>
          <FormField htmlFor={`${idPrefix}-count`} label="Number of Cards">
            <select
              id={`${idPrefix}-count`}
              className="input"
              value={state.cardCount}
              onChange={(e) => update({ cardCount: Number(e.target.value) })}
            >
              <option value={10}>10 cards (quick review)</option>
              <option value={15}>15 cards</option>
              <option value={20}>20 cards</option>
              <option value={25}>25 cards</option>
              <option value={35}>35 cards (comprehensive)</option>
            </select>
          </FormField>

          <FormField htmlFor={`${idPrefix}-focus`} label="Deck Focus">
            <select
              id={`${idPrefix}-focus`}
              className="input"
              value={state.focus}
              onChange={(e) =>
                update({
                  focus: e.target
                    .value as FlashcardGenerateOptions['focus'],
                })
              }
            >
              <option value="balanced">Key Concepts &amp; Glossary</option>
              <option value="glossary">Glossary &amp; Definitions</option>
              <option value="formulas">
                Formulas, Theorems &amp; Proofs
              </option>
              <option value="exam_cram">High-Yield Exam Cram</option>
            </select>
          </FormField>
        </>
      )}
    />
  );
}

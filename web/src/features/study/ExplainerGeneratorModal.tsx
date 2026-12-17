import { FormField } from '../../shared/components/FormField';
import type { ExplainerGenerateOptions } from '../../types/atrium';
import {
  STUDY_GENERATOR_CONFIGS,
  StudyGeneratorModal,
} from './StudyGeneratorModal';

interface ExplainerGeneratorModalProps {
  isOpen: boolean;
  targetLabel: string;
  scopeKind: 'lecture' | 'course' | 'topic' | 'curriculum';
  onClose: () => void;
  onSubmit: (options: ExplainerGenerateOptions) => void;
}

interface ExplainerControlState {
  conceptFocus: string;
  stylePreset: ExplainerGenerateOptions['stylePreset'];
}

function createExplainerControlState(): ExplainerControlState {
  return {
    conceptFocus: '',
    stylePreset: 'interactive-deep-dive',
  };
}

function buildExplainerOptions(
  state: ExplainerControlState,
  customInstructions: string,
): ExplainerGenerateOptions {
  return {
    conceptFocus: state.conceptFocus.trim(),
    stylePreset: state.stylePreset,
    customInstructions,
  };
}

export function ExplainerGeneratorModal({
  isOpen,
  targetLabel,
  scopeKind,
  onClose,
  onSubmit,
}: ExplainerGeneratorModalProps) {
  return (
    <StudyGeneratorModal<ExplainerControlState, ExplainerGenerateOptions>
      isOpen={isOpen}
      targetLabel={targetLabel}
      scopeKind={scopeKind}
      onClose={onClose}
      onSubmit={onSubmit}
      config={STUDY_GENERATOR_CONFIGS.explainer}
      createControlState={createExplainerControlState}
      buildOptions={buildExplainerOptions}
      renderControls={({ state, update, idPrefix }) => (
        <>
          <FormField
            htmlFor={`${idPrefix}-concept`}
            label={
              <>
                Specific Concept{' '}
                <span className="meta-text">(optional)</span>
              </>
            }
          >
            <input
              id={`${idPrefix}-concept`}
              type="text"
              className="input"
              value={state.conceptFocus}
              onChange={(e) => update({ conceptFocus: e.target.value })}
              placeholder="e.g. Dijkstra relaxation, Fourier transform…"
              maxLength={160}
            />
          </FormField>

          <FormField htmlFor={`${idPrefix}-style`} label="Interactive Style">
            <select
              id={`${idPrefix}-style`}
              className="input"
              value={state.stylePreset}
              onChange={(e) =>
                update({
                  stylePreset: e.target
                    .value as ExplainerGenerateOptions['stylePreset'],
                })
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
          </FormField>
        </>
      )}
    />
  );
}

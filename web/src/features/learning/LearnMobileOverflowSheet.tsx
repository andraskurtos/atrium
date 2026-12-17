import { MobileActionSheet } from '../../shared/components/MobileActionSheet';
import type { AiModel, LearnSessionDetail } from '../../types/atrium';
import type { LearnMobileSheetAction } from './learnMobileSheet';

export interface LearnMobileOverflowSheetProps {
  isOpen: boolean;
  session: LearnSessionDetail | null;
  models: AiModel[];
  selectedModelId: string | null;
  visionActiveModel: AiModel | undefined;
  goalPillLabel: string | null;
  sourceChips: string[];
  actions: LearnMobileSheetAction[];
  streaming: boolean;
  onSelectModel: (modelId: string | null) => void;
  onClose: () => void;
}

/**
 * Compact mobile overflow action sheet for the Learn workspace: model select,
 * Web/Tutor Q&A actions, goal pill, and source chips moved out of the header.
 */
export function LearnMobileOverflowSheet({
  isOpen,
  session,
  models,
  selectedModelId,
  visionActiveModel,
  goalPillLabel,
  sourceChips,
  actions,
  streaming,
  onSelectModel,
  onClose,
}: LearnMobileOverflowSheetProps) {
  return (
    <MobileActionSheet
      isOpen={isOpen}
      title="Session options"
      subtitle={session?.title}
      actions={actions}
      onClose={onClose}
    >
      {session && (
        <div className="learn-mobile-sheet-body">
          {models.length > 0 && (
            <div className="form-field">
              <label
                className="field-label"
                htmlFor="learn-mobile-model-select"
              >
                Model
              </label>
              <select
                id="learn-mobile-model-select"
                className="input learn-ws-model-select"
                value={selectedModelId ?? ''}
                onChange={(e) => onSelectModel(e.target.value || null)}
                aria-label="AI model"
                disabled={streaming}
              >
                <option value="">
                  Default ({visionActiveModel?.displayName ?? 'Auto'})
                </option>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.displayName}
                    {m.supportsVision ? ' (vision)' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
          {goalPillLabel && (
            <div className="learn-mobile-sheet-section">
              <span className="kicker">Goal</span>
              <div className="learn-mobile-sheet-chip-row">
                <span className="learn-goal-pill">{goalPillLabel}</span>
              </div>
            </div>
          )}
          {sourceChips.length > 0 && (
            <div className="learn-mobile-sheet-section">
              <span className="kicker">Sources</span>
              <div className="learn-ws-source-chips">
                {sourceChips.map((chip) => (
                  <span key={chip} className="learn-source-chip">
                    {chip}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </MobileActionSheet>
  );
}

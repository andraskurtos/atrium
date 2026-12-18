import type { LearnStage } from '../../types/atrium';
import { LEARN_STAGE_PIPELINE } from './learnHelpers';

export interface LearnStagePillsProps {
  stage?: LearnStage;
  stageIndex: number;
}

/**
 * Desktop Learn header stage pipeline indicator.
 */
export function LearnStagePills({ stage, stageIndex }: LearnStagePillsProps) {
  return (
    <ol className="learn-stage-pills" aria-label="Session stages">
      {LEARN_STAGE_PIPELINE.map((item, idx) => {
        const isDone = stage === 'completed' || stageIndex > idx;
        const isActive = stage !== 'completed' && stageIndex === idx;
        return (
          <li
            key={item.stage}
            className={`learn-stage-pill ${isDone ? 'is-done' : ''} ${isActive ? 'is-active' : ''}`}
          >
            <span className="learn-stage-num mono-num">{idx + 1}</span>
            <span>{item.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

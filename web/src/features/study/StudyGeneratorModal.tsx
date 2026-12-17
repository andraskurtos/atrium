import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNativeDialog } from '../../shared/hooks/useNativeDialog';
import { DialogHeader } from '../../shared/components/DialogHeader';
import { FormField } from '../../shared/components/FormField';
import { FormFooter } from '../../shared/components/FormFooter';
import { FormGrid } from '../../shared/components/FormGrid';

export type StudyGeneratorScopeKind = 'lecture' | 'course' | 'topic' | 'curriculum';
export type StudyGeneratorKind = 'quiz' | 'flashcards' | 'explainer';

export interface StudyGeneratorKindConfig {
  kind: StudyGeneratorKind;
  idPrefix: string;
  titleNoun: string;
  scopeTitles: Record<StudyGeneratorScopeKind, string>;
  defaultInstructions: Record<StudyGeneratorScopeKind, string>;
  instructionsLabel: string;
  instructionsPlaceholder: string;
  lockedNote: string;
  closeLabel: string;
  submitLabel: string;
}

const QUIZ_DEFAULT_INSTRUCTIONS: Record<StudyGeneratorScopeKind, string> = {
  lecture:
    'Test deep understanding of the key concepts, definitions, formulas, and practical examples from this lecture. Include plausible distractors and clear explanations for every answer.',
  course:
    'Create a comprehensive exam-prep quiz spanning all major lectures, topics, and concepts in this course. Balance conceptual understanding, comparisons, and applied problem-solving.',
  topic:
    'Test deep understanding of the key concepts, definitions, formulas, and practical examples from this topic. Include plausible distractors and clear explanations for every answer.',
  curriculum:
    'Create a comprehensive quiz spanning the modules and topics in this learning curriculum. Balance conceptual understanding, comparisons, and applied problem-solving.',
};

const FLASHCARD_DEFAULT_INSTRUCTIONS: Record<StudyGeneratorScopeKind, string> = {
  lecture:
    'Extract the most important concepts, glossary terms, definitions, formulas, and key distinctions from this lecture. Keep fronts concise and backs clear and memorable, with helpful hints where useful.',
  course:
    'Build a comprehensive study deck of key concepts, glossary terminology, theorems, formulas, and comparisons spanning the entire course so I can drill and memorize everything for the exam.',
  topic:
    'Extract the most important concepts, glossary terms, definitions, formulas, and key distinctions from this topic. Keep fronts concise and backs clear and memorable, with helpful hints where useful.',
  curriculum:
    'Build a comprehensive study deck of key concepts, glossary terminology, theorems, formulas, and comparisons spanning this curriculum so I can retain and review everything cleanly.',
};

const EXPLAINER_LECTURE_INSTRUCTIONS =
  'Build an immersive, interactive visual explainer of the core concepts from this session. Start with intuition, include at least one hands-on interactive visualization (SVG/Canvas simulation, step-by-step algorithm tracer, or parameter slider), render formulas cleanly with LaTeX, and finish with a quick interactive self-check.';

const EXPLAINER_DEFAULT_INSTRUCTIONS: Record<StudyGeneratorScopeKind, string> = {
  lecture: EXPLAINER_LECTURE_INSTRUCTIONS,
  course:
    'Build a high-level interactive explainer connecting the major concepts, mental models, and tradeoffs across this course. Include an interactive visual explorer or comparison playground and quick sanity checks.',
  topic: EXPLAINER_LECTURE_INSTRUCTIONS,
  curriculum:
    'Build a high-level interactive explainer connecting the major concepts, mental models, and tradeoffs across this learning curriculum. Include an interactive visual explorer or comparison playground and quick sanity checks.',
};

export const STUDY_GENERATOR_CONFIGS: Record<StudyGeneratorKind, StudyGeneratorKindConfig> = {
  quiz: {
    kind: 'quiz',
    idPrefix: 'quiz-gen',
    titleNoun: 'Quiz',
    scopeTitles: {
      lecture: 'Lecture',
      course: 'Course',
      topic: 'Topic',
      curriculum: 'Curriculum',
    },
    defaultInstructions: QUIZ_DEFAULT_INSTRUCTIONS,
    instructionsLabel: 'Content & Focus Instructions',
    instructionsPlaceholder:
      'e.g. Focus on algorithms and complexity, skip introductory history, write questions in Hungarian…',
    lockedNote:
      'Structured multiple-choice JSON schema, answer explanations, and source reading tools are locked automatically so the quiz is always playable.',
    closeLabel: 'Close quiz generator',
    submitLabel: 'Generate Quiz',
  },
  flashcards: {
    kind: 'flashcards',
    idPrefix: 'flashcard-gen',
    titleNoun: 'Flashcards',
    scopeTitles: {
      lecture: 'Lecture',
      course: 'Course',
      topic: 'Topic',
      curriculum: 'Curriculum',
    },
    defaultInstructions: FLASHCARD_DEFAULT_INSTRUCTIONS,
    instructionsLabel: 'Content & Focus Instructions',
    instructionsPlaceholder:
      'e.g. Focus on glossary terms and Big-O complexity, write cards in Hungarian, include short hints…',
    lockedNote:
      'Structured front/back cards with Markdown & LaTeX math, optional hints, and category tags are locked automatically so the deck is always playable.',
    closeLabel: 'Close flashcard generator',
    submitLabel: 'Generate Flashcards',
  },
  explainer: {
    kind: 'explainer',
    idPrefix: 'explainer-gen',
    titleNoun: 'Explainer',
    scopeTitles: {
      lecture: 'Interactive',
      course: 'Course',
      topic: 'Topic',
      curriculum: 'Curriculum',
    },
    defaultInstructions: EXPLAINER_DEFAULT_INSTRUCTIONS,
    instructionsLabel: 'Content & Visualization Instructions',
    instructionsPlaceholder:
      'e.g. Build a step-by-step animated graph visualizer with sliders for edge weights, explain in English with LaTeX proofs…',
    lockedNote:
      "Atrium's Atelier Shell (theme tokens, offline KaTeX math, sandbox isolation, and source reading tools) is configured automatically. You can iterate on the result anytime in chat.",
    closeLabel: 'Close explainer generator',
    submitLabel: 'Generate Explainer',
  },
};

export function isAggregateScope(scopeKind: StudyGeneratorScopeKind): boolean {
  return scopeKind === 'course' || scopeKind === 'curriculum';
}

export interface StudyGeneratorControlRenderProps<TControlState> {
  state: TControlState;
  update: (patch: Partial<TControlState>) => void;
  idPrefix: string;
}

export interface StudyGeneratorModalProps<TControlState, TOptions> {
  isOpen: boolean;
  targetLabel: string;
  scopeKind: StudyGeneratorScopeKind;
  onClose: () => void;
  onSubmit: (options: TOptions) => void;
  config: StudyGeneratorKindConfig;
  createControlState: (aggregate: boolean) => TControlState;
  renderControls: (props: StudyGeneratorControlRenderProps<TControlState>) => ReactNode;
  buildOptions: (state: TControlState, customInstructions: string) => TOptions;
}

/**
 * Config-driven study generator dialog shared by the quiz, flashcard and
 * explainer generators. Owns the native dialog lifecycle, target/scope header,
 * instructions textarea, locked-scope note, cancel/submit footer, the
 * per-kind default prompt tables and the aggregate-scope rule. Each wrapper
 * supplies its one contrasting control row and submit payload builder.
 */
export function StudyGeneratorModal<TControlState, TOptions>({
  isOpen,
  targetLabel,
  scopeKind,
  onClose,
  onSubmit,
  config,
  createControlState,
  renderControls,
  buildOptions,
}: StudyGeneratorModalProps<TControlState, TOptions>) {
  const { dialogRef, dialogProps } = useNativeDialog({ isOpen, onClose });
  const createControlStateRef = useRef(createControlState);
  createControlStateRef.current = createControlState;
  const configRef = useRef(config);
  configRef.current = config;
  const buildOptionsRef = useRef(buildOptions);
  buildOptionsRef.current = buildOptions;

  const [controlState, setControlState] = useState<TControlState>(() =>
    createControlState(isAggregateScope(scopeKind)),
  );
  const [customInstructions, setCustomInstructions] = useState<string>(
    () => config.defaultInstructions[scopeKind],
  );

  useEffect(() => {
    if (!isOpen) return;
    setControlState(
      createControlStateRef.current(isAggregateScope(scopeKind)),
    );
    setCustomInstructions(configRef.current.defaultInstructions[scopeKind]);
  }, [isOpen, scopeKind, targetLabel]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    onSubmit(
      buildOptionsRef.current(controlState, customInstructions.trim()),
    );
    onClose();
  }

  const titleId = `${config.idPrefix}-title`;
  const promptId = `${config.idPrefix}-prompt`;

  return (
    <dialog
      ref={dialogRef}
      className="atrium-dialog quiz-gen-modal"
      aria-labelledby={titleId}
      {...dialogProps}
    >
      <DialogHeader
        titleId={titleId}
        title={`Generate ${config.scopeTitles[scopeKind]} ${config.titleNoun}`}
        subtitle={targetLabel}
        onClose={onClose}
        closeLabel={config.closeLabel}
      />

      <form className="settings-form" onSubmit={handleSubmit}>
        <FormGrid columns={2}>
          {renderControls({
            state: controlState,
            update: (patch) =>
              setControlState((prev) => ({ ...prev, ...patch })),
            idPrefix: config.idPrefix,
          })}
        </FormGrid>

        <FormField
          htmlFor={promptId}
          label={
            <>
              {config.instructionsLabel}{' '}
              <span className="meta-text">(editable)</span>
            </>
          }
        >
          <textarea
            id={promptId}
            className="input"
            rows={4}
            value={customInstructions}
            onChange={(e) => setCustomInstructions(e.target.value)}
            placeholder={config.instructionsPlaceholder}
            maxLength={2000}
          />
        </FormField>

        <p className="meta-text quiz-gen-locked-note">{config.lockedNote}</p>

        <FormFooter submitLabel={config.submitLabel}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
        </FormFooter>
      </form>
    </dialog>
  );
}

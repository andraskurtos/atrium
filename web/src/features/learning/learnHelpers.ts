import type {
  ChatMessage,
  DesktopChatMode,
  LearnEventKind,
  LearnPage,
  LearnScope,
  LearnScopeSourceLabel,
  LearnSessionDetail,
  LearnStage,
} from '../../types/atrium.ts';
import { applyDesktopChatShortcut } from '../chat/chatModeHelpers.ts';

export const LEARN_STAGE_PIPELINE: ReadonlyArray<{
  stage: LearnStage;
  label: string;
}> = [
  { stage: 'intake', label: 'Intake' },
  { stage: 'diagnostic', label: 'Probe' },
  { stage: 'planning', label: 'Plan' },
  { stage: 'teaching', label: 'Teach' },
  { stage: 'verifying', label: 'Verify' },
];

const STAGE_INDEX_MAP: Record<string, number> = {
  intake: 0,
  diagnostic: 1,
  planning: 2,
  teaching: 3,
  verifying: 4,
  completed: 5,
};

export interface LearnQuickReply {
  label: string;
  prompt: string;
  eventKind?: LearnEventKind;
}

export function getLearnStageIndex(stage: string): number {
  return STAGE_INDEX_MAP[stage] ?? 0;
}

export function formatLearnStageLabel(stage: string): string {
  switch (stage) {
    case 'intake':
      return 'Intake';
    case 'diagnostic':
      return 'Diagnostic';
    case 'planning':
      return 'Planning';
    case 'teaching':
      return 'Teaching';
    case 'verifying':
      return 'Verifying';
    case 'completed':
      return 'Completed';
    default:
      return stage;
  }
}

export function buildLearnScopeSummary(
  scope: LearnScope,
  sourceLabels: readonly LearnScopeSourceLabel[] = [],
): string[] {
  const chips: string[] = [];
  const labelMap = new Map<string, LearnScopeSourceLabel>();
  const normalizeSourceKind = (raw: string): string =>
    raw === 'uni_item'
      ? 'activity_item'
      : raw === 'learning_topic'
        ? 'topic'
        : raw;

  for (const item of sourceLabels) {
    labelMap.set(`${normalizeSourceKind(item.kind)}:${item.id ?? ''}`, item);
  }

  const formatBucket = (
    kind: string,
    ids: readonly string[] | undefined,
    singularNoun: string,
    pluralNoun: string,
  ) => {
    const count = ids?.length ?? 0;
    if (count === 0) return;
    if (count === 1) {
      const resolved = labelMap.get(`${kind}:${ids![0]}`)?.label;
      chips.push(resolved ?? `1 ${singularNoun}`);
      return;
    }
    const firstLabel = labelMap.get(`${kind}:${ids![0]}`)?.label;
    chips.push(
      firstLabel ? `${count} ${pluralNoun} · ${firstLabel}…` : `${count} ${pluralNoun}`,
    );
  };

  formatBucket('course', scope.courseIds, 'course', 'courses');
  formatBucket('activity_item', scope.activityItemIds, 'lecture', 'lectures');
  formatBucket('curriculum', scope.curriculumIds, 'curriculum', 'curriculums');
  formatBucket('topic', scope.topicIds, 'topic', 'topics');

  const freeform = scope.freeformTopic?.trim();
  if (freeform) {
    chips.push(`Topic: ${freeform}`);
  }

  chips.push(scope.allowWebSearch ? 'Web enabled' : 'Sources-only');
  return chips;
}

export function isHiddenLearnMessage(
  message: Pick<ChatMessage, 'learnEventKind'>,
): boolean {
  return message.learnEventKind === 'page_generation';
}

/**
 * Page-generation failures must surface inline near the generation control
 * without appending an assistant error bubble to Tutor Q&A.
 */
export function shouldAppendChatErrorBubble(
  eventKind: LearnEventKind | null | undefined,
): boolean {
  return eventKind !== 'page_generation';
}

export function filterMessagesForLearnPage<
  T extends Pick<ChatMessage, 'learnPageIndex' | 'learnEventKind'>,
>(
  messages: readonly T[],
  activePageIndex: number | null,
  showAll: boolean,
): T[] {
  const visible = messages.filter((m) => !isHiddenLearnMessage(m));
  if (showAll || activePageIndex === null) {
    return visible;
  }
  return visible.filter((m) => m.learnPageIndex === activePageIndex);
}

export function formatQuotedSelection(rawSelection: string): string {
  const collapsed = rawSelection.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  const clamped =
    collapsed.length <= 240 ? collapsed : `${collapsed.slice(0, 239).trimEnd()}…`;
  return `> "${clamped}"\n\n`;
}

export function getQuickRepliesForStage(
  stage: string,
  goalKind?: string | null,
  examFormat?: string | null,
): LearnQuickReply[] {
  switch (stage) {
    case 'intake':
      return [
        {
          label: 'Exam Recall (MCQ)',
          prompt:
            'Help me prepare for an MCQ exam on these topics with a target mastery of 80%.',
        },
        {
          label: 'Exam Recall (Detailed Answer)',
          prompt:
            'Help me prepare for a detailed written/oral exam (open-ended questions) with a target mastery of 80%.',
        },
        {
          label: 'Deepen Understanding',
          prompt:
            'I want to deepen my conceptual understanding and build strong mental models without formal recall drills.',
        },
      ];
    case 'diagnostic':
      if (examFormat === 'detailed_answer') {
        return [
          {
            label: 'Evaluate & build study plan',
            prompt:
              'Please summarize my baseline understanding and generate our study plan.',
          },
          {
            label: 'Ask me one more baseline question',
            prompt: 'Ask one more diagnostic question before creating the study plan.',
          },
        ];
      }
      return [
        {
          label: 'Explain my quiz gaps',
          prompt: 'Explain the concepts from any missed diagnostic questions.',
        },
        {
          label: 'Ready for study plan',
          prompt: 'I am ready for the personalized study plan.',
        },
      ];
    case 'planning':
      return [
        {
          label: 'Approve Plan & Start Page 1',
          prompt: 'Approve the study plan and generate Page 1 now!',
          eventKind: 'stage_transition',
        },
        {
          label: 'Adjust depth or pace',
          prompt: 'Can we adjust the depth or reorder pages in the study plan?',
        },
      ];
    case 'teaching':
      return [
        {
          label: "I'm ready for the next page",
          prompt: "I've understood this page — ready to continue to the next page.",
          eventKind: 'stage_transition',
        },
        {
          label: 'Give me a worked example',
          prompt: 'Walk through another concrete worked example of this concept.',
          eventKind: 'side_question',
        },
        {
          label: 'Move to wrap-up & verify',
          prompt:
            goalKind === 'deepen'
              ? 'Ready to wrap up the teaching phase and summarize insights.'
              : 'Ready to wrap up the teaching phase and move to verification.',
          eventKind: 'stage_transition',
        },
      ];
    case 'verifying':
      return [
        {
          label: 'Save a reference note',
          prompt:
            'Please save a structured Reference Note summarizing all key ideas and citations from this session.',
        },
        {
          label: 'Complete session',
          prompt: 'Please wrap up and complete this Learn session.',
          eventKind: 'stage_transition',
        },
      ];
    case 'completed':
      return [
        {
          label: 'Save a reference note',
          prompt:
            'Please save a polished Reference Note summarizing what we covered.',
        },
        {
          label: 'Extra practice quiz',
          prompt: 'Create a short extra practice quiz on these concepts.',
        },
      ];
    default:
      return [];
  }
}

export interface LearnQuizCardState {
  quizId: string;
  purpose: 'diagnostic' | 'verification';
  title: string;
  description: string;
  buttonLabel: string;
  badgeLabel: string;
  attempted: boolean;
}

export function buildNextPageAdvancePrompt(
  currentPage: Pick<LearnPage, 'pageIndex' | 'title'> | null | undefined,
  nextPage: Pick<LearnPage, 'pageIndex' | 'title' | 'objective'>,
  pageMessages: readonly Pick<
    ChatMessage,
    'role' | 'content' | 'learnPageIndex' | 'learnEventKind'
  >[] = [],
): string {
  const nextPageNumber = nextPage.pageIndex + 1;
  const header = `Please teach Page ${nextPageNumber}: "${nextPage.title}" (objective: ${nextPage.objective}).`;

  const userQuestions = pageMessages
    .filter(
      (m) =>
        m.role === 'user' &&
        !isHiddenLearnMessage(m) &&
        (currentPage == null ||
          m.learnPageIndex === undefined ||
          m.learnPageIndex === null ||
          m.learnPageIndex === currentPage.pageIndex),
    )
    .slice(-4);

  if (userQuestions.length === 0) {
    return header.length <= 800 ? header : `${header.slice(0, 799).trimEnd()}…`;
  }

  const lines: string[] = [];
  for (const q of userQuestions) {
    const cleaned = q.content.replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;
    const shortQ = cleaned.length <= 130 ? cleaned : `${cleaned.slice(0, 129).trimEnd()}…`;
    lines.push(`- ${shortQ}`);
  }

  const prefix = currentPage
    ? `${header} Keep in mind these questions from Page ${currentPage.pageIndex + 1} (${currentPage.title}):\n`
    : `${header} Keep in mind these learner questions:\n`;

  const base = header.length <= 360 ? prefix : `${prefix.slice(0, 357).trimEnd()}:\n`;
  let assembled = base;
  for (const line of lines) {
    if (assembled.length + line.length + 1 > 798) {
      break;
    }
    assembled += `${line}\n`;
  }

  const result = assembled.trim();
  return result.length <= 800 ? result : `${result.slice(0, 799).trimEnd()}…`;
}

export type LearnPageGenerationPhase = 'generating' | 'ready' | 'failed';

export interface LearnPageGenerationEntry {
  phase: LearnPageGenerationPhase;
  error: string | null;
}

export type LearnPageGenerationState = Readonly<
  Record<number, LearnPageGenerationEntry>
>;

export function beginPageGeneration(
  state: LearnPageGenerationState,
  targetPageIndex: number,
): LearnPageGenerationState {
  return {
    ...state,
    [targetPageIndex]: { phase: 'generating', error: null },
  };
}

export function completePageGeneration(
  state: LearnPageGenerationState,
  targetPageIndex: number,
): LearnPageGenerationState {
  return {
    ...state,
    [targetPageIndex]: { phase: 'ready', error: null },
  };
}

export function failPageGeneration(
  state: LearnPageGenerationState,
  targetPageIndex: number,
  error: string,
): LearnPageGenerationState {
  return {
    ...state,
    [targetPageIndex]: {
      phase: 'failed',
      error: error.trim() || `Could not generate Page ${targetPageIndex + 1}.`,
    },
  };
}

export function isPageGenerating(
  state: LearnPageGenerationState,
  pageIndex: number,
): boolean {
  return state[pageIndex]?.phase === 'generating';
}

export function hasInFlightPageGeneration(
  state: LearnPageGenerationState,
): boolean {
  return Object.values(state).some((entry) => entry.phase === 'generating');
}

export type LearnFooterActionKind =
  | 'generate'
  | 'generating'
  | 'turn-page'
  | 'wrap-up';

export interface LearnFooterAction {
  kind: LearnFooterActionKind;
  label: string;
  disabled: boolean;
  targetPageIndex: number | null;
  error: string | null;
}

export interface ResolveLearnFooterActionInput {
  stage: LearnStage;
  pageCount: number;
  activePageIndex: number;
  nextPagePublished?: boolean | null;
  generationState?: LearnPageGenerationState;
}

export function resolveLearnFooterAction(
  input: ResolveLearnFooterActionInput,
): LearnFooterAction | null {
  if (
    input.stage !== 'teaching' ||
    input.pageCount <= 0 ||
    input.activePageIndex < 0 ||
    input.activePageIndex >= input.pageCount
  ) {
    return null;
  }

  const nextIdx = input.activePageIndex + 1;
  if (nextIdx >= input.pageCount) {
    return {
      kind: 'wrap-up',
      label: 'Wrap Up & Verify →',
      disabled: false,
      targetPageIndex: null,
      error: null,
    };
  }

  const nextPageNumber = nextIdx + 1;
  const entry = input.generationState?.[nextIdx];
  if (entry?.phase === 'generating') {
    return {
      kind: 'generating',
      label: `Generating Page ${nextPageNumber}…`,
      disabled: true,
      targetPageIndex: nextIdx,
      error: null,
    };
  }

  if (entry?.phase === 'ready' || input.nextPagePublished) {
    return {
      kind: 'turn-page',
      label: `Page ${nextPageNumber} →`,
      disabled: false,
      targetPageIndex: nextIdx,
      error: null,
    };
  }

  const error =
    entry?.phase === 'failed'
      ? (entry.error ?? `Could not generate Page ${nextPageNumber}. Please retry.`)
      : null;
  return {
    kind: 'generate',
    label: `Generate Page ${nextPageNumber}`,
    disabled: false,
    targetPageIndex: nextIdx,
    error,
  };
}

export function shouldShowFullStudyPlanPreview(
  stage: LearnStage,
  hasPages: boolean,
): boolean {
  return stage === 'planning' || (stage === 'teaching' && !hasPages);
}

export interface LearnPagePlaceholderView {
  kicker: string;
  heading: string;
  objective: string | null;
  buttonLabel: string;
  buttonDisabled: boolean;
  generating: boolean;
  error: string | null;
}

export interface ResolveLearnPagePlaceholderInput {
  stage: LearnStage;
  pageCount: number;
  activePage: Pick<
    LearnPage,
    'pageIndex' | 'title' | 'objective' | 'markdownContent'
  > | null;
  generationState?: LearnPageGenerationState;
}

export function resolveLearnPagePlaceholderView(
  input: ResolveLearnPagePlaceholderInput,
): LearnPagePlaceholderView | null {
  if (
    input.stage !== 'teaching' ||
    !input.activePage ||
    input.activePage.markdownContent
  ) {
    return null;
  }

  const state = input.generationState ?? {};
  const pageIndex = input.activePage.pageIndex;
  const pageNumber = pageIndex + 1;
  const entry = state[pageIndex];
  const generating = entry?.phase === 'generating';
  const otherGenerating = hasInFlightPageGeneration(state) && !generating;
  const title = input.activePage.title?.trim();
  const objective = input.activePage.objective?.trim();

  return {
    kicker: `Page ${pageNumber} of ${input.pageCount} · Not yet published`,
    heading: title ? `Page ${pageNumber}: ${title}` : `Page ${pageNumber}`,
    objective: objective || null,
    buttonLabel: generating
      ? `Generating Page ${pageNumber}…`
      : `Generate Page ${pageNumber}`,
    buttonDisabled: generating || otherGenerating,
    generating,
    error:
      entry?.phase === 'failed'
        ? (entry.error ?? `Could not generate Page ${pageNumber}. Please retry.`)
        : null,
  };
}

export interface ResolveLearnPlanPreviewActionInput {
  stage: LearnStage;
  pageCount: number;
  activePageIndex: number;
  generationState?: LearnPageGenerationState;
}

export interface LearnPlanPreviewAction {
  targetPageIndex: number;
  label: string;
  disabled: boolean;
  generating: boolean;
  error: string | null;
}

/**
 * Plan-preview generate control state. Plan-preview generation is a silent
 * page_generation turn (no chat bubble); failures stay inline near the button.
 */
export function resolveLearnPlanPreviewAction(
  input: ResolveLearnPlanPreviewActionInput,
): LearnPlanPreviewAction | null {
  if (
    !shouldShowFullStudyPlanPreview(input.stage, input.pageCount > 0) ||
    input.pageCount <= 0
  ) {
    return null;
  }

  const targetPageIndex =
    input.activePageIndex >= 0 && input.activePageIndex < input.pageCount
      ? input.activePageIndex
      : 0;
  const pageNumber = targetPageIndex + 1;
  const state = input.generationState ?? {};
  const entry = state[targetPageIndex];
  const generating = entry?.phase === 'generating';
  const otherGenerating = hasInFlightPageGeneration(state) && !generating;
  const failed = entry?.phase === 'failed';

  return {
    targetPageIndex,
    label: generating
      ? `Generating Page ${pageNumber}…`
      : targetPageIndex === 0
        ? 'Approve Plan & Start Page 1'
        : `Generate Page ${pageNumber}`,
    disabled: generating || otherGenerating,
    generating,
    error: failed
      ? (entry.error ?? `Could not generate Page ${pageNumber}. Please retry.`)
      : null,
  };
}

export function resolveLearnQuizCardState(
  session: Pick<
    LearnSessionDetail,
    'stage' | 'diagnosticQuizId' | 'verificationQuizId' | 'quizzes'
  >,
): LearnQuizCardState | null {
  if (session.stage === 'diagnostic' && session.diagnosticQuizId) {
    const quiz = session.quizzes.find((q) => q.id === session.diagnosticQuizId);
    const attempted = (quiz?.attemptCount ?? 0) > 0;
    const scoreText = quiz
      ? attempted
        ? `Last score: ${quiz.lastScore ?? 0}/${quiz.questionCount} · Best: ${quiz.bestScore ?? 0}/${quiz.questionCount}`
        : `${quiz.questionCount} MCQ questions to benchmark baseline understanding`
      : 'Interactive diagnostic check ready';

    return {
      quizId: session.diagnosticQuizId,
      purpose: 'diagnostic',
      title: quiz?.title ?? 'Diagnostic Baseline Quiz',
      description: scoreText,
      buttonLabel: attempted ? 'Retake Diagnostic Quiz' : 'Start Diagnostic Quiz',
      badgeLabel: 'Diagnostic',
      attempted,
    };
  }

  if (
    (session.stage === 'verifying' || session.stage === 'completed') &&
    session.verificationQuizId
  ) {
    const quiz = session.quizzes.find((q) => q.id === session.verificationQuizId);
    const attempted = (quiz?.attemptCount ?? 0) > 0;
    const scoreText = quiz
      ? attempted
        ? `Last score: ${quiz.lastScore ?? 0}/${quiz.questionCount} · Best: ${quiz.bestScore ?? 0}/${quiz.questionCount}`
        : `${quiz.questionCount} MCQ questions to verify session mastery`
      : 'Interactive verification check ready';

    return {
      quizId: session.verificationQuizId,
      purpose: 'verification',
      title: quiz?.title ?? 'Verification Quiz',
      description: scoreText,
      buttonLabel: attempted ? 'Retake Verification Quiz' : 'Start Verification Quiz',
      badgeLabel: 'Verification',
      attempted,
    };
  }

  return null;
}

export function buildLearnScopeFromPreExamReadiness(
  courseId: string,
  weakItemIds: readonly string[],
): LearnScope {
  const uniqueWeakIds: string[] = [];
  const seen = new Set<string>();
  for (const id of weakItemIds) {
    if (id && !seen.has(id)) {
      seen.add(id);
      uniqueWeakIds.push(id);
    }
  }

  if (uniqueWeakIds.length > 0) {
    return {
      courseIds: [],
      activityItemIds: uniqueWeakIds,
      curriculumIds: [],
      topicIds: [],
      allowWebSearch: true,
    };
  }

  return {
    courseIds: courseId ? [courseId] : [],
    activityItemIds: [],
    curriculumIds: [],
    topicIds: [],
    allowWebSearch: true,
  };
}

export function beginQuizResultSubmission(
  sentAttemptIds: ReadonlySet<string>,
  inFlightAttemptIds: Set<string>,
  attemptId: string,
): boolean {
  if (!attemptId || sentAttemptIds.has(attemptId) || inFlightAttemptIds.has(attemptId)) {
    return false;
  }
  inFlightAttemptIds.add(attemptId);
  return true;
}

export function finishQuizResultSubmission(
  sentAttemptIds: Set<string>,
  inFlightAttemptIds: Set<string>,
  attemptId: string,
  succeeded: boolean,
): void {
  inFlightAttemptIds.delete(attemptId);
  if (succeeded && attemptId) {
    sentAttemptIds.add(attemptId);
  } else if (attemptId) {
    sentAttemptIds.delete(attemptId);
  }
}

export function buildLearnScopeFromTarget(target: {
  kind: 'course' | 'activity_item' | 'curriculum' | 'topic';
  id: string;
}): LearnScope {
  switch (target.kind) {
    case 'course':
      return {
        courseIds: [target.id],
        activityItemIds: [],
        curriculumIds: [],
        topicIds: [],
        allowWebSearch: true,
      };
    case 'activity_item':
      return {
        courseIds: [],
        activityItemIds: [target.id],
        curriculumIds: [],
        topicIds: [],
        allowWebSearch: true,
      };
    case 'curriculum':
      return {
        courseIds: [],
        activityItemIds: [],
        curriculumIds: [target.id],
        topicIds: [],
        allowWebSearch: true,
      };
    case 'topic':
      return {
        courseIds: [],
        activityItemIds: [],
        curriculumIds: [],
        topicIds: [target.id],
        allowWebSearch: true,
      };
  }
}

export type LearnRightPaneOccupant = 'chat' | 'scratchpad' | null;

export interface LearnWorkspaceChatLayoutInput {
  desktopChatMode: DesktopChatMode;
  isMobile?: boolean;
  isSidecarOpen?: boolean;
  isSpotlightOpen?: boolean;
  isScratchpadOpen?: boolean;
}

export interface LearnWorkspaceChatLayout {
  effectiveMode: DesktopChatMode;
  isMobile: boolean;
  isSidecarMode: boolean;
  isSpotlightMode: boolean;
  isSidecarOpen: boolean;
  isSpotlightOpen: boolean;
  isChatVisible: boolean;
  rightPaneOccupant: LearnRightPaneOccupant;
  isTextbookFullWidth: boolean;
}

export function resolveLearnWorkspaceChatLayout(
  input: LearnWorkspaceChatLayoutInput,
): LearnWorkspaceChatLayout {
  const isMobile = input.isMobile ?? false;
  const effectiveMode = isMobile ? 'sidecar' : input.desktopChatMode;
  const isSidecarOpen = input.isSidecarOpen ?? true;
  const isSpotlightOpen = input.isSpotlightOpen ?? false;
  const isScratchpadOpen = input.isScratchpadOpen ?? false;

  if (isMobile) {
    return {
      effectiveMode: 'sidecar',
      isMobile: true,
      isSidecarMode: true,
      isSpotlightMode: false,
      isSidecarOpen: true,
      isSpotlightOpen: false,
      isChatVisible: true,
      rightPaneOccupant: 'chat',
      isTextbookFullWidth: false,
    };
  }

  if (effectiveMode === 'spotlight') {
    const rightPaneOccupant: LearnRightPaneOccupant = isScratchpadOpen
      ? 'scratchpad'
      : null;
    return {
      effectiveMode,
      isMobile: false,
      isSidecarMode: false,
      isSpotlightMode: true,
      isSidecarOpen,
      isSpotlightOpen,
      isChatVisible: isSpotlightOpen,
      rightPaneOccupant,
      isTextbookFullWidth: rightPaneOccupant === null,
    };
  }

  const rightPaneOccupant: LearnRightPaneOccupant = isScratchpadOpen
    ? 'scratchpad'
    : isSidecarOpen
      ? 'chat'
      : null;
  return {
    effectiveMode,
    isMobile: false,
    isSidecarMode: true,
    isSpotlightMode: false,
    isSidecarOpen,
    isSpotlightOpen: false,
    isChatVisible: isSidecarOpen && !isScratchpadOpen,
    rightPaneOccupant,
    isTextbookFullWidth: rightPaneOccupant === null,
  };
}

/**
 * Entering a Learn Session always opens the visible Sidecar with Tutor Q&A,
 * regardless of the persisted desktop chat presentation. The persisted global
 * mode is left untouched until an explicit shortcut/mode switch inside Learn.
 */
export interface LearnChatEntryState extends LearnChatShortcutState {
  persistedDesktopChatMode: DesktopChatMode;
}

export function resolveLearnChatEntryState(
  persistedDesktopChatMode: DesktopChatMode,
): LearnChatEntryState {
  return {
    desktopChatMode: 'sidecar',
    isSidecarOpen: true,
    isSpotlightOpen: false,
    persistedDesktopChatMode,
  };
}

export interface LearnTutorQaToggleState extends LearnChatShortcutState {
  isScratchpadOpen: boolean;
}

/**
 * Toggles the Tutor Q&A control from the header/overflow sheet. Spotlight
 * toggles its floating overlay; when the Scratchpad occupies the right pane,
 * clicking Tutor Q&A reveals the Sidecar by closing the Scratchpad instead of
 * flipping a hidden Sidecar flag behind it.
 */
export function applyLearnTutorQaToggle(
  state: LearnTutorQaToggleState,
): LearnTutorQaToggleState {
  const layout = resolveLearnWorkspaceChatLayout({
    desktopChatMode: state.desktopChatMode,
    isSidecarOpen: state.isSidecarOpen,
    isSpotlightOpen: state.isSpotlightOpen,
    isScratchpadOpen: state.isScratchpadOpen,
  });

  if (layout.isSpotlightMode) {
    return {
      ...state,
      isSpotlightOpen: !state.isSpotlightOpen,
    };
  }

  if (layout.rightPaneOccupant === 'scratchpad') {
    return {
      ...state,
      isScratchpadOpen: false,
      isSidecarOpen: true,
    };
  }

  return {
    ...state,
    isSidecarOpen: !state.isSidecarOpen,
  };
}

export interface LearnChatShortcutState {
  desktopChatMode: DesktopChatMode;
  isSidecarOpen: boolean;
  isSpotlightOpen: boolean;
}

export interface LearnChatShortcutTransition extends LearnChatShortcutState {
  persistDesktopChatMode: boolean;
}

export function applyLearnChatShortcut(
  state: LearnChatShortcutState,
  shortcutMode: 'sidecar' | 'spotlight',
): LearnChatShortcutTransition {
  if (shortcutMode === 'sidecar') {
    const next = applyDesktopChatShortcut(
      {
        isOpen: state.isSidecarOpen,
        mode: state.desktopChatMode === 'sidecar' ? 'sidecar' : state.desktopChatMode,
      },
      'sidecar',
    );
    return {
      desktopChatMode: next.mode,
      isSidecarOpen: next.isOpen,
      isSpotlightOpen: false,
      persistDesktopChatMode: next.mode !== state.desktopChatMode,
    };
  }

  const next = applyDesktopChatShortcut(
    {
      isOpen:
        state.desktopChatMode === 'spotlight' ? state.isSpotlightOpen : false,
      mode: state.desktopChatMode,
    },
    'spotlight',
  );
  return {
    desktopChatMode: next.mode,
    isSidecarOpen: state.isSidecarOpen,
    isSpotlightOpen: next.mode === 'spotlight' ? next.isOpen : false,
    persistDesktopChatMode: next.mode !== state.desktopChatMode,
  };
}

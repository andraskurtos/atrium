import type {
  ChatMessage,
  LearnEventKind,
  LearnScope,
  LearnScopeSourceLabel,
  LearnStage,
} from '../types/atrium.ts';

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
  for (const item of sourceLabels) {
    labelMap.set(`${item.kind}:${item.id ?? ''}`, item);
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

export function filterMessagesForLearnPage<
  T extends Pick<ChatMessage, 'learnPageIndex'>,
>(
  messages: readonly T[],
  activePageIndex: number | null,
  showAll: boolean,
): T[] {
  if (showAll || activePageIndex === null) {
    return [...messages];
  }
  return messages.filter((m) => m.learnPageIndex === activePageIndex);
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

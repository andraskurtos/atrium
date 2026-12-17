import type {
  AppView,
  CourseExamReadiness,
  QuizQuestion,
  QuizQuestionAnswerInput,
} from '../../types/atrium.ts';

const INTERNAL_ATTACHMENT_URL_RE =
  /^\/api\/attachments\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export interface BuiltQuizAttemptAnswers {
  answers: QuizQuestionAnswerInput[];
  score: number;
  missedCount: number;
  answeredCount: number;
  totalCount: number;
}

/**
 * Converts a map of `{ [originalQuestionIndex]: selectedOptionIndex }` into
 * canonically ordered answer entries, omitting unanswered or out-of-range
 * entries and computing score & missed question counts accurately.
 */
export function buildQuizAttemptAnswers(
  questions: readonly Pick<QuizQuestion, 'correctIndex' | 'options'>[],
  answersMap: Record<number, number | undefined>,
): BuiltQuizAttemptAnswers {
  const answers: QuizQuestionAnswerInput[] = [];
  let score = 0;
  let missedCount = 0;

  for (let questionIndex = 0; questionIndex < questions.length; questionIndex += 1) {
    const selectedOptionIndex = answersMap[questionIndex];
    if (
      typeof selectedOptionIndex !== 'number' ||
      !Number.isInteger(selectedOptionIndex) ||
      selectedOptionIndex < 0
    ) {
      continue;
    }

    const question = questions[questionIndex];
    if (
      Array.isArray(question.options) &&
      selectedOptionIndex >= question.options.length
    ) {
      continue;
    }

    answers.push({ questionIndex, selectedOptionIndex });
    if (selectedOptionIndex === question.correctIndex) {
      score += 1;
    } else {
      missedCount += 1;
    }
  }

  return {
    answers,
    score,
    missedCount,
    answeredCount: answers.length,
    totalCount: questions.length,
  };
}

/**
 * Extracts the UUID from an internal Atrium `/api/attachments/<uuid>` path,
 * returning `null` for external URLs, data URLs, or malformed paths.
 */
export function extractInternalAttachmentId(
  src: string | null | undefined,
): string | null {
  if (typeof src !== 'string') return null;
  const trimmed = src.trim();
  if (!trimmed) return null;
  const match = INTERNAL_ATTACHMENT_URL_RE.exec(trimmed);
  return match ? match[1] : null;
}

/**
 * Formats a concise pre-exam readiness summary for an upcoming exam window.
 */
export function formatExamReadinessSummary(
  readiness: Pick<
    CourseExamReadiness,
    | 'hasUpcomingExam'
    | 'daysUntilExam'
    | 'belowTargetCount'
    | 'targetMasteryPercent'
    | 'unassessedCount'
  >,
): string {
  if (!readiness.hasUpcomingExam) {
    return '';
  }

  const days = readiness.daysUntilExam;
  const examTiming =
    days === null || days === undefined
      ? 'Upcoming exam'
      : days <= 0
        ? 'Exam today'
        : days === 1
          ? 'Exam in 1 day'
          : `Exam in ${days} days`;

  if (readiness.belowTargetCount <= 0) {
    return `${examTiming} · All items at or above ${readiness.targetMasteryPercent}% target`;
  }

  const itemWord = readiness.belowTargetCount === 1 ? 'item' : 'items';
  const unassessedSuffix =
    readiness.unassessedCount > 0
      ? ` (${readiness.unassessedCount} unassessed)`
      : '';

  return `${examTiming} · ${readiness.belowTargetCount} ${itemWord} below ${readiness.targetMasteryPercent}% target${unassessedSuffix}`;
}

export function sanitizeExternalUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Returns true only when the mobile Uni | Learn top switcher should be shown.
 */
export function shouldShowUniLearnSwitcher(activeView: AppView): boolean {
  return activeView === 'university' || activeView === 'learning';
}

export interface GroupableLearningModule<TTopic = GroupableLearningTopic> {
  id: string;
  sortOrder: number;
  topics?: readonly TTopic[];
}

export interface GroupableLearningTopic {
  id: string;
  moduleId: string;
  title: string;
  sortOrder: number;
  prerequisiteTopicIds?: readonly string[];
}

export type GroupedLearningTopic<TTopic extends GroupableLearningTopic> =
  TTopic & {
    prerequisiteTitles: string[];
  };

export type GroupedLearningModule<
  TModule extends GroupableLearningModule<TTopic>,
  TTopic extends GroupableLearningTopic,
> = Omit<TModule, 'topics'> & {
  topics: Array<GroupedLearningTopic<TTopic>>;
};

/**
 * Sorts modules and topics by `sortOrder`, groups topics under their parent
 * module, and resolves cross-module prerequisite topic titles cleanly.
 */
export function groupTopicsByModule<
  TModule extends GroupableLearningModule<TTopic>,
  TTopic extends GroupableLearningTopic,
>(
  modules: readonly TModule[],
  topics?: readonly TTopic[],
): Array<GroupedLearningModule<TModule, TTopic>> {
  const flatTopics: TTopic[] =
    topics !== undefined
      ? [...topics]
      : modules.flatMap((m) => (m.topics ? [...m.topics] : []));

  const titleById = new Map<string, string>();
  for (const mod of modules) {
    for (const embedded of mod.topics ?? []) {
      titleById.set(embedded.id, embedded.title);
    }
  }
  for (const topic of flatTopics) {
    titleById.set(topic.id, topic.title);
  }

  const topicsByModuleId = new Map<string, TTopic[]>();
  for (const topic of flatTopics) {
    const list = topicsByModuleId.get(topic.moduleId) ?? [];
    list.push(topic);
    topicsByModuleId.set(topic.moduleId, list);
  }

  const sortedModules = [...modules].sort(
    (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
  );

  return sortedModules.map((mod) => {
    const modTopics = [...(topicsByModuleId.get(mod.id) ?? [])].sort(
      (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
    );
    const enrichedTopics: Array<GroupedLearningTopic<TTopic>> = modTopics.map(
      (topic) => {
        const prerequisiteTitles: string[] = [];
        const seen = new Set<string>();
        for (const prereqId of topic.prerequisiteTopicIds ?? []) {
          if (seen.has(prereqId)) continue;
          seen.add(prereqId);
          const resolvedTitle = titleById.get(prereqId);
          if (resolvedTitle) {
            prerequisiteTitles.push(resolvedTitle);
          }
        }
        return {
          ...topic,
          prerequisiteTitles,
        };
      },
    );

    return {
      ...mod,
      topics: enrichedTopics,
    };
  });
}

/**
 * Computes the next sensible 30-minute local review slot (>= 15 minutes from now).
 */
export function computeNextReviewEventWindow(now = new Date()): {
  startAt: string;
  endAt: string;
  label: string;
} {
  const candidate = new Date(now.getTime() + 15 * 60_000);
  const minutes = candidate.getMinutes();
  const roundedMinutes = minutes === 0 ? 0 : minutes <= 30 ? 30 : 60;
  candidate.setMinutes(roundedMinutes, 0, 0);

  if (candidate.getHours() >= 22 && candidate.getMinutes() > 0) {
    candidate.setDate(candidate.getDate() + 1);
    candidate.setHours(9, 0, 0, 0);
  }

  const end = new Date(candidate.getTime() + 30 * 60_000);
  const label = candidate.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return {
    startAt: candidate.toISOString(),
    endAt: end.toISOString(),
    label,
  };
}

/**
 * Builds a prefilled course-scoped AI prompt targeting weak/unassessed lectures
 * before an upcoming exam.
 */
export function buildPreExamReviewPrompt(
  readiness: CourseExamReadiness,
  courseLabel: string,
): string {
  const examName = readiness.nextExamTitle?.trim() || 'upcoming exam';
  const timing =
    readiness.daysUntilExam === null || readiness.daysUntilExam === undefined
      ? 'soon'
      : readiness.daysUntilExam <= 0
        ? 'today'
        : readiness.daysUntilExam === 1
          ? 'in 1 day'
          : `in ${readiness.daysUntilExam} days`;

  const lines = readiness.weakItems.slice(0, 12).map((item) => {
    const status =
      item.isAssessed && item.effectiveMasteryPercent !== null
        ? `${Math.round(item.effectiveMasteryPercent)}% effective mastery`
        : 'unassessed';
    const themeSuffix = item.theme ? ` — ${item.theme}` : '';
    return `- ${item.title}${themeSuffix} (${status}, universityActivityItemId: ${item.itemId})`;
  });

  return [
    `Help me prepare for "${examName}" (${timing}) in ${courseLabel}.`,
    `My target mastery is ${readiness.targetMasteryPercent}%, and these items are currently below target:`,
    ...lines,
    '',
    'Please:',
    '1. Summarize the highest-yield concepts and common exam traps across these lectures/labs based on my notes and uploaded materials.',
    '2. Generate a targeted diagnostic/review quiz using `create_quiz` covering these weak items (tagging each question with `targetKind: "uni_item"` and `targetId`) so I can test my readiness right away.',
  ].join('\n');
}

/**
 * Builds a prefilled unscoped AI prompt for generating a structured learning curriculum.
 */
export function buildCurriculumBuilderPrompt(topicHint?: string): string {
  const subject = topicHint?.trim() || '<topic or skill you want to learn>';
  return [
    `Create a structured self-paced learning curriculum for: ${subject}`,
    '',
    'Please design a clear progression from fundamentals to applied mastery and call the `create_curriculum` tool with:',
    '- A motivating `title`, concise `description`, clear `goal`, and a `color` hex',
    '- Ordered `modules`, each containing ordered `topics` with `tempKey` and `prerequisiteTempKeys` dependencies (and `targetMasteryPercent`, default 80)',
    'After creating it, summarize the roadmap and suggest which topic to start with.',
  ].join('\n');
}

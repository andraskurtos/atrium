import type {
  CourseExamReadiness,
  QuizQuestion,
  QuizQuestionAnswerInput,
} from '../types/atrium.ts';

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

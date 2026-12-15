import type { LearnScope, ReviewRecommendation } from '../../types/learning';

export type StudyNextRoute =
  | { kind: 'quiz'; quizId: string; title: string }
  | { kind: 'flashcard'; deckId: string; title: string }
  | { kind: 'learn'; scope: LearnScope; title: string; autoPrompt: string }
  | {
      kind: 'university_item';
      courseId: string;
      itemId: string;
      needsMaterials: boolean;
      isExam: boolean;
    }
  | { kind: 'learning_topic'; curriculumId: string; topicId: string };

/**
 * Deterministic 1-click launch routing for the Main Dashboard "Study Next" card:
 *
 * Regular Study Target (4 branches):
 *  1. Existing Quiz or Flashcard Deck -> launch it directly.
 *  2. No Quiz/Deck and no uploaded materials or linked notes -> navigate to University lecture page (upload materials).
 *  3. No Quiz/Deck, materials exist, and no prior Learn Harness session -> launch pre-scoped Learn Harness session.
 *  4. No Quiz/Deck, materials exist, and a prior Learn Harness session exists -> navigate to University lecture page.
 *
 * Whole-Exam Practice (3 branches):
 *  1. Existing exam-linked Quiz or Flashcard Deck -> launch it directly.
 *  2. Materials exist in Exam Scope and no prior Learn Harness session -> launch pre-scoped Whole-Exam Learn session.
 *  3. Otherwise -> navigate to the course/exam page.
 */
export function resolveStudyNextAction(rec: ReviewRecommendation): StudyNextRoute {
  // Branch 1: existing Quiz or Flashcard Deck
  if (rec.quizId) {
    return { kind: 'quiz', quizId: rec.quizId, title: rec.title };
  }
  if (rec.flashcardDeckId) {
    return { kind: 'flashcard', deckId: rec.flashcardDeckId, title: rec.title };
  }

  const hasMaterials = Boolean(rec.hasStudyMaterials);
  const hasPriorLearn = Boolean(rec.hasPriorLearnSession);
  const isWholeExam = Boolean(rec.isWholeExamPractice);

  // Branch 3 (or Whole-Exam Learn): materials exist and no prior Learn session
  if (hasMaterials && !hasPriorLearn) {
    if (rec.targetKind === 'learning_topic' && rec.curriculumId) {
      return {
        kind: 'learn',
        scope: {
          courseIds: [],
          activityItemIds: [],
          curriculumIds: [rec.curriculumId],
          topicIds: [rec.targetId],
          allowWebSearch: true,
        },
        title: rec.title,
        autoPrompt: `Let's study "${rec.title}" and verify my understanding with a quiz.`,
      };
    }

    if (rec.courseId) {
      return {
        kind: 'learn',
        scope: {
          courseIds: [rec.courseId],
          activityItemIds: [rec.targetId],
          curriculumIds: [],
          topicIds: [],
          allowWebSearch: true,
        },
        title: rec.title,
        autoPrompt: isWholeExam
          ? `Let's run a whole-exam practice session for "${rec.title}" covering the exam scope.`
          : `Let's study "${rec.title}" using my course materials and verify with a quiz.`,
      };
    }
  }

  // Branch 2 & Branch 4 (and Whole-Exam fallback): navigate to course/lecture/exam or learning topic
  if (rec.targetKind === 'learning_topic' && rec.curriculumId) {
    return {
      kind: 'learning_topic',
      curriculumId: rec.curriculumId,
      topicId: rec.targetId,
    };
  }

  return {
    kind: 'university_item',
    courseId: rec.courseId ?? '',
    itemId: rec.targetId,
    needsMaterials: !hasMaterials,
    isExam: isWholeExam,
  };
}

export interface StudyNextItemViewModel {
  route: StudyNextRoute;
  actionLabel: string;
  isPrimaryAction: boolean;
  badgeLabel: string | null;
  badgeTone: 'accent' | 'neutral' | null;
  masteryLabel: string;
}

export interface StudyNextActionHandlers {
  onLaunchQuiz: (quizId: string) => void;
  onLaunchFlashcardDeck: (deckId: string) => void;
  onStartLearn: (scope: LearnScope, title?: string, autoPrompt?: string) => void;
  onOpenUniversityItem: (courseId: string, itemId?: string) => void;
  onOpenLearningTopic: (curriculumId: string, topicId?: string) => void;
}

export function getStudyNextActionLabel(route: StudyNextRoute): string {
  switch (route.kind) {
    case 'quiz':
      return 'Start quiz';
    case 'flashcard':
      return 'Study flashcards';
    case 'learn':
      return 'Start Learn';
    case 'learning_topic':
      return 'Open topic';
    case 'university_item':
      if (route.isExam) return 'Open exam';
      return route.needsMaterials ? 'Upload materials' : 'Open lecture';
  }
}

export function buildStudyNextItem(rec: ReviewRecommendation): StudyNextItemViewModel {
  const route = resolveStudyNextAction(rec);
  const actionLabel = getStudyNextActionLabel(route);
  const isPrimaryAction =
    route.kind === 'quiz' ||
    route.kind === 'flashcard' ||
    route.kind === 'learn';

  let badgeLabel: string | null = null;
  let badgeTone: 'accent' | 'neutral' | null = null;
  if (rec.isWholeExamPractice) {
    badgeLabel = 'Whole Exam';
    badgeTone = 'accent';
  } else if (rec.isNew) {
    badgeLabel = 'New';
    badgeTone = 'neutral';
  }

  const masteryLabel = rec.isNew
    ? 'Unassessed'
    : `${Math.round(rec.effectiveMasteryPercent)}% / ${rec.targetMasteryPercent}%`;

  return {
    route,
    actionLabel,
    isPrimaryAction,
    badgeLabel,
    badgeTone,
    masteryLabel,
  };
}

export function dispatchStudyNextAction(
  rec: ReviewRecommendation,
  handlers: StudyNextActionHandlers,
): StudyNextRoute {
  const route = resolveStudyNextAction(rec);
  switch (route.kind) {
    case 'quiz':
      handlers.onLaunchQuiz(route.quizId);
      break;
    case 'flashcard':
      handlers.onLaunchFlashcardDeck(route.deckId);
      break;
    case 'learn':
      handlers.onStartLearn(route.scope, route.title, route.autoPrompt);
      break;
    case 'university_item':
      if (route.courseId) {
        handlers.onOpenUniversityItem(route.courseId, route.itemId);
      }
      break;
    case 'learning_topic':
      handlers.onOpenLearningTopic(route.curriculumId, route.topicId);
      break;
  }
  return route;
}

export function formatExamCountdown(daysRemaining: number): string {
  if (daysRemaining <= 0) return 'Today';
  if (daysRemaining === 1) return 'Tomorrow';
  return `In ${daysRemaining}d`;
}

export function formatDeadlineCountdown(
  dueAtIso: string,
  nowMs: number = Date.now(),
): { label: string; isOverdue: boolean; isUrgent: boolean } {
  const dueMs = Date.parse(dueAtIso);
  if (!Number.isFinite(dueMs)) {
    return { label: 'Upcoming', isOverdue: false, isUrgent: false };
  }

  const diffMs = dueMs - nowMs;
  const dayMs = 24 * 60 * 60 * 1000;

  if (diffMs < 0) {
    const overdueDays = Math.max(1, Math.floor(Math.abs(diffMs) / dayMs));
    return {
      label: `${overdueDays}d overdue`,
      isOverdue: true,
      isUrgent: true,
    };
  }

  const nowDate = new Date(nowMs);
  const dueDate = new Date(dueMs);
  const isSameUtcDay =
    nowDate.getUTCFullYear() === dueDate.getUTCFullYear() &&
    nowDate.getUTCMonth() === dueDate.getUTCMonth() &&
    nowDate.getUTCDate() === dueDate.getUTCDate();

  if (isSameUtcDay) {
    return { label: 'Due today', isOverdue: false, isUrgent: true };
  }

  const daysUntil = Math.max(1, Math.round(diffMs / dayMs));
  if (daysUntil === 1) {
    return { label: 'Due tomorrow', isOverdue: false, isUrgent: true };
  }

  return {
    label: `Due in ${daysUntil}d`,
    isOverdue: false,
    isUrgent: daysUntil <= 2,
  };
}

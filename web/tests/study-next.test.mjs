import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveStudyNextAction,
  formatExamCountdown,
  formatDeadlineCountdown,
  getStudyNextActionLabel,
} from '../src/features/dashboard/studyNextHelpers.ts';

function makeRec(overrides = {}) {
  return {
    targetKind: 'university_activity_item',
    targetId: 'item-1',
    title: 'L1: Sorting',
    parentTitle: 'CS201 · Algorithms',
    courseId: 'course-1',
    curriculumId: null,
    masteryPercent: 0,
    effectiveMasteryPercent: 0,
    targetMasteryPercent: 80,
    attemptCount: 0,
    lastAssessedAt: null,
    nextReviewAt: null,
    daysOverdue: 0,
    isDue: true,
    hasUpcomingExam: false,
    upcomingExamDaysRemaining: null,
    upcomingExamTitle: null,
    quizId: null,
    flashcardDeckId: null,
    weakConcepts: [],
    priorityScore: 50,
    isNew: true,
    isWholeExamPractice: false,
    hasStudyMaterials: false,
    hasPriorLearnSession: false,
    ...overrides,
  };
}

test('Branch 1: launches existing quiz directly when quizId is present', () => {
  const route = resolveStudyNextAction(makeRec({ quizId: 'quiz-42', flashcardDeckId: 'deck-9' }));
  assert.deepEqual(route, {
    kind: 'quiz',
    quizId: 'quiz-42',
    title: 'L1: Sorting',
  });
  assert.equal(getStudyNextActionLabel(route), 'Start quiz');
});

test('Branch 1b: launches existing flashcard deck directly when no quizId but flashcardDeckId is present', () => {
  const route = resolveStudyNextAction(makeRec({ quizId: null, flashcardDeckId: 'deck-9' }));
  assert.deepEqual(route, {
    kind: 'flashcard',
    deckId: 'deck-9',
    title: 'L1: Sorting',
  });
  assert.equal(getStudyNextActionLabel(route), 'Study flashcards');
});

test('Branch 2: navigates to University course lecture to upload materials when no quiz/deck and no materials', () => {
  const route = resolveStudyNextAction(makeRec({
    quizId: null,
    flashcardDeckId: null,
    hasStudyMaterials: false,
    hasPriorLearnSession: false,
  }));
  assert.deepEqual(route, {
    kind: 'university_item',
    courseId: 'course-1',
    itemId: 'item-1',
    needsMaterials: true,
    isExam: false,
  });
  assert.equal(getStudyNextActionLabel(route), 'Upload materials');
});

test('Branch 3: launches pre-scoped Learn Harness session when materials exist and no prior Learn session', () => {
  const route = resolveStudyNextAction(makeRec({
    quizId: null,
    flashcardDeckId: null,
    hasStudyMaterials: true,
    hasPriorLearnSession: false,
  }));
  assert.equal(route.kind, 'learn');
  assert.deepEqual(route.scope, {
    courseIds: ['course-1'],
    activityItemIds: ['item-1'],
    curriculumIds: [],
    topicIds: [],
    allowWebSearch: true,
  });
  assert.equal(route.title, 'L1: Sorting');
  assert.equal(getStudyNextActionLabel(route), 'Start Learn');
});

test('Branch 4: navigates to University course lecture when materials exist and prior Learn session was done', () => {
  const route = resolveStudyNextAction(makeRec({
    quizId: null,
    flashcardDeckId: null,
    hasStudyMaterials: true,
    hasPriorLearnSession: true,
  }));
  assert.deepEqual(route, {
    kind: 'university_item',
    courseId: 'course-1',
    itemId: 'item-1',
    needsMaterials: false,
    isExam: false,
  });
  assert.equal(getStudyNextActionLabel(route), 'Open lecture');
});

test('Whole-Exam Practice: launches exam-linked quiz/deck when available', () => {
  const route = resolveStudyNextAction(makeRec({
    targetId: 'exam-1',
    title: 'Whole-Exam Practice: Midterm 1',
    isWholeExamPractice: true,
    flashcardDeckId: 'deck-exam',
    hasStudyMaterials: true,
  }));
  assert.deepEqual(route, {
    kind: 'flashcard',
    deckId: 'deck-exam',
    title: 'Whole-Exam Practice: Midterm 1',
  });
});

test('Whole-Exam Practice: launches pre-scoped Whole-Exam Learn session when scope has materials and no prior Learn session', () => {
  const route = resolveStudyNextAction(makeRec({
    targetId: 'exam-1',
    title: 'Whole-Exam Practice: Midterm 1',
    isWholeExamPractice: true,
    hasStudyMaterials: true,
    hasPriorLearnSession: false,
  }));
  assert.equal(route.kind, 'learn');
  assert.deepEqual(route.scope.activityItemIds, ['exam-1']);
  assert.deepEqual(route.scope.courseIds, ['course-1']);
  assert.equal(getStudyNextActionLabel(route), 'Start Learn');
});

test('Whole-Exam Practice: navigates to course/exam page when no materials or prior Learn session already done', () => {
  const noMaterials = resolveStudyNextAction(makeRec({
    targetId: 'exam-1',
    isWholeExamPractice: true,
    hasStudyMaterials: false,
    hasPriorLearnSession: false,
  }));
  assert.deepEqual(noMaterials, {
    kind: 'university_item',
    courseId: 'course-1',
    itemId: 'exam-1',
    needsMaterials: true,
    isExam: true,
  });
  assert.equal(getStudyNextActionLabel(noMaterials), 'Open exam');

  const priorLearn = resolveStudyNextAction(makeRec({
    targetId: 'exam-1',
    isWholeExamPractice: true,
    hasStudyMaterials: true,
    hasPriorLearnSession: true,
  }));
  assert.deepEqual(priorLearn, {
    kind: 'university_item',
    courseId: 'course-1',
    itemId: 'exam-1',
    needsMaterials: false,
    isExam: true,
  });
  assert.equal(getStudyNextActionLabel(priorLearn), 'Open exam');
});

test('Learning topic fallback routes to learning_topic or pre-scoped Learn session', () => {
  const learnRoute = resolveStudyNextAction(makeRec({
    targetKind: 'learning_topic',
    targetId: 'topic-7',
    courseId: null,
    curriculumId: 'curr-2',
    hasStudyMaterials: true,
    hasPriorLearnSession: false,
  }));
  assert.equal(learnRoute.kind, 'learn');
  assert.deepEqual(learnRoute.scope.curriculumIds, ['curr-2']);
  assert.deepEqual(learnRoute.scope.topicIds, ['topic-7']);

  const topicPage = resolveStudyNextAction(makeRec({
    targetKind: 'learning_topic',
    targetId: 'topic-7',
    courseId: null,
    curriculumId: 'curr-2',
    hasStudyMaterials: true,
    hasPriorLearnSession: true,
  }));
  assert.deepEqual(topicPage, {
    kind: 'learning_topic',
    curriculumId: 'curr-2',
    topicId: 'topic-7',
  });
  assert.equal(getStudyNextActionLabel(topicPage), 'Open topic');
});

test('formatExamCountdown formats 0, 1, and multi-day countdowns cleanly', () => {
  assert.equal(formatExamCountdown(0), 'Today');
  assert.equal(formatExamCountdown(1), 'Tomorrow');
  assert.equal(formatExamCountdown(5), 'In 5d');
});

test('formatDeadlineCountdown flags overdue, today, tomorrow, and future deadlines', () => {
  const now = Date.parse('2026-04-10T12:00:00Z');
  assert.deepEqual(formatDeadlineCountdown('2026-04-09T10:00:00Z', now), {
    label: '1d overdue',
    isOverdue: true,
    isUrgent: true,
  });
  assert.deepEqual(formatDeadlineCountdown('2026-04-10T18:00:00Z', now), {
    label: 'Due today',
    isOverdue: false,
    isUrgent: true,
  });
  assert.deepEqual(formatDeadlineCountdown('2026-04-11T12:00:00Z', now), {
    label: 'Due tomorrow',
    isOverdue: false,
    isUrgent: true,
  });
  assert.deepEqual(formatDeadlineCountdown('2026-04-15T12:00:00Z', now), {
    label: 'Due in 5d',
    isOverdue: false,
    isUrgent: false,
  });
});

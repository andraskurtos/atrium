import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildQuizAttemptAnswers,
  extractInternalAttachmentId,
  formatExamReadinessSummary,
} from '../src/lib/learningHelpers.ts';

const SAMPLE_QUESTIONS = [
  { options: ['A', 'B', 'C', 'D'], correctIndex: 1 },
  { options: ['A', 'B', 'C', 'D'], correctIndex: 0 },
  { options: ['A', 'B', 'C', 'D'], correctIndex: 3 },
  { options: ['A', 'B', 'C', 'D'], correctIndex: 2 },
];

test('buildQuizAttemptAnswers produces ordered entries, omits unanswered questions, and calculates score/missedCount', () => {
  // Insert out of order (simulating shuffled presentation where Q3 is answered before Q0)
  const answersMap = {
    3: 0, // wrong (correct is 2)
    0: 1, // right (correct is 1)
    1: 2, // wrong (correct is 0)
    // Q2 omitted (unanswered)
  };

  const result = buildQuizAttemptAnswers(SAMPLE_QUESTIONS, answersMap);

  assert.deepEqual(result.answers, [
    { questionIndex: 0, selectedOptionIndex: 1 },
    { questionIndex: 1, selectedOptionIndex: 2 },
    { questionIndex: 3, selectedOptionIndex: 0 },
  ]);
  assert.equal(result.score, 1);
  assert.equal(result.missedCount, 2);
  assert.equal(result.answeredCount, 3);
  assert.equal(result.totalCount, 4);
});

test('buildQuizAttemptAnswers handles all-correct partial attempts and ignores out-of-range indices', () => {
  const answersMap = {
    2: 3, // right
    0: 1, // right
    99: 0, // out-of-range question index
    1: -1, // invalid negative option index
    3: 8, // out-of-range option index
  };

  const result = buildQuizAttemptAnswers(SAMPLE_QUESTIONS, answersMap);

  assert.deepEqual(result.answers, [
    { questionIndex: 0, selectedOptionIndex: 1 },
    { questionIndex: 2, selectedOptionIndex: 3 },
  ]);
  assert.equal(result.score, 2);
  assert.equal(result.missedCount, 0);
  assert.equal(result.answeredCount, 2);
  assert.equal(result.totalCount, 4);
});

test('extractInternalAttachmentId extracts UUID from /api/attachments/<uuid> and rejects external/data/invalid URLs', () => {
  const id = '11111111-2222-3333-4444-555555555555';
  assert.equal(extractInternalAttachmentId(`/api/attachments/${id}`), id);
  assert.equal(extractInternalAttachmentId(`  /api/attachments/${id}  `), id);

  assert.equal(
    extractInternalAttachmentId(`https://example.com/api/attachments/${id}`),
    null,
  );
  assert.equal(
    extractInternalAttachmentId(`http://localhost/api/attachments/${id}`),
    null,
  );
  assert.equal(
    extractInternalAttachmentId('data:image/png;base64,iVBORw0KGgo='),
    null,
  );
  assert.equal(
    extractInternalAttachmentId(`/api/attachments/${id}/meta`),
    null,
  );
  assert.equal(extractInternalAttachmentId('/api/attachments/not-a-uuid'), null);
  assert.equal(extractInternalAttachmentId(''), null);
  assert.equal(extractInternalAttachmentId(null), null);
  assert.equal(extractInternalAttachmentId(undefined), null);
});

test('formatExamReadinessSummary formats plural, singular, today, all-on-target, and no-exam states cleanly', () => {
  assert.equal(
    formatExamReadinessSummary({
      hasUpcomingExam: true,
      daysUntilExam: 5,
      belowTargetCount: 2,
      targetMasteryPercent: 80,
      unassessedCount: 1,
    }),
    'Exam in 5 days · 2 items below 80% target (1 unassessed)',
  );

  assert.equal(
    formatExamReadinessSummary({
      hasUpcomingExam: true,
      daysUntilExam: 1,
      belowTargetCount: 1,
      targetMasteryPercent: 80,
      unassessedCount: 0,
    }),
    'Exam in 1 day · 1 item below 80% target',
  );

  assert.equal(
    formatExamReadinessSummary({
      hasUpcomingExam: true,
      daysUntilExam: 0,
      belowTargetCount: 0,
      targetMasteryPercent: 85,
      unassessedCount: 0,
    }),
    'Exam today · All items at or above 85% target',
  );

  assert.equal(
    formatExamReadinessSummary({
      hasUpcomingExam: false,
      daysUntilExam: null,
      belowTargetCount: 0,
      targetMasteryPercent: 80,
      unassessedCount: 0,
    }),
    '',
  );
});

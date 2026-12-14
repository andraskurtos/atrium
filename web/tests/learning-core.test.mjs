import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCurriculumBuilderPrompt,
  buildPreExamReviewPrompt,
  buildQuizAttemptAnswers,
  computeNextReviewEventWindow,
  extractInternalAttachmentId,
  formatExamReadinessSummary,
  groupTopicsByModule,
  shouldShowUniLearnSwitcher,
} from '../src/features/learning/learningHelpers.ts';
import { fetchAttachmentObjectUrl } from '../src/features/notes/attachmentsClient.ts';
import { ApiError } from '../src/features/account/authClient.ts';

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

test('shouldShowUniLearnSwitcher returns true only for university and learning views', () => {
  assert.equal(shouldShowUniLearnSwitcher('university'), true);
  assert.equal(shouldShowUniLearnSwitcher('learning'), true);
  assert.equal(shouldShowUniLearnSwitcher('dashboard'), false);
  assert.equal(shouldShowUniLearnSwitcher('notes'), false);
  assert.equal(shouldShowUniLearnSwitcher('account'), false);
});

test('groupTopicsByModule preserves sortOrder and resolves prerequisite topic titles cleanly', () => {
  const modules = [
    { id: 'mod-2', title: 'Concurrency', sortOrder: 2 },
    { id: 'mod-1', title: 'Ownership', sortOrder: 1 },
  ];
  const topics = [
    {
      id: 'top-3',
      moduleId: 'mod-2',
      title: 'Send & Sync',
      sortOrder: 1,
      prerequisiteTopicIds: ['top-2', 'missing-id'],
    },
    {
      id: 'top-2',
      moduleId: 'mod-1',
      title: 'Lifetimes',
      sortOrder: 2,
      prerequisiteTopicIds: ['top-1'],
    },
    {
      id: 'top-1',
      moduleId: 'mod-1',
      title: 'Move Semantics',
      sortOrder: 1,
      prerequisiteTopicIds: [],
    },
  ];

  const grouped = groupTopicsByModule(modules, topics);

  assert.deepEqual(
    grouped.map((m) => m.id),
    ['mod-1', 'mod-2'],
  );
  assert.deepEqual(
    grouped[0].topics.map((t) => t.id),
    ['top-1', 'top-2'],
  );
  assert.deepEqual(grouped[0].topics[0].prerequisiteTitles, []);
  assert.deepEqual(grouped[0].topics[1].prerequisiteTitles, ['Move Semantics']);
  assert.deepEqual(
    grouped[1].topics.map((t) => t.id),
    ['top-3'],
  );
  assert.deepEqual(grouped[1].topics[0].prerequisiteTitles, ['Lifetimes']);
});

test('computeNextReviewEventWindow returns a valid 30-minute future window', () => {
  const base = new Date('2026-12-10T10:10:00.000Z');
  const win = computeNextReviewEventWindow(base);
  const startMs = Date.parse(win.startAt);
  const endMs = Date.parse(win.endAt);

  assert.ok(startMs >= base.getTime() + 15 * 60_000 - 60_000);
  assert.equal(endMs - startMs, 30 * 60_000);
  assert.ok(win.label.length > 0);
});

test('buildPreExamReviewPrompt includes weak item ids and create_quiz instruction', () => {
  const prompt = buildPreExamReviewPrompt(
    {
      courseId: 'course-1',
      courseName: 'Distributed Systems',
      targetMasteryPercent: 80,
      hasUpcomingExam: true,
      nextExamItemId: 'exam-1',
      nextExamTitle: 'Midterm Exam',
      nextExamActivityType: 'midterm',
      nextExamAt: '2026-12-14T09:00:00Z',
      daysUntilExam: 4,
      totalWindowItemCount: 3,
      belowTargetCount: 1,
      unassessedCount: 0,
      weakItems: [
        {
          itemId: 'item-42',
          activityId: 'act-1',
          activityType: 'lecture',
          title: 'Lecture 4',
          theme: 'Paxos & Raft',
          startAt: '2026-12-01T10:00:00Z',
          masteryPercent: 52,
          effectiveMasteryPercent: 48,
          isAssessed: true,
          isBelowTarget: true,
        },
      ],
    },
    'CS-301 · Distributed Systems',
  );

  assert.match(prompt, /Midterm Exam/);
  assert.match(prompt, /in 4 days/);
  assert.match(prompt, /item-42/);
  assert.match(prompt, /48% effective mastery/);
  assert.match(prompt, /create_quiz/);
});

test('buildCurriculumBuilderPrompt guides AI to call create_curriculum', () => {
  const prompt = buildCurriculumBuilderPrompt('Rust Async Runtime');
  assert.match(prompt, /Rust Async Runtime/);
  assert.match(prompt, /create_curriculum/);
  assert.match(prompt, /prerequisiteTempKeys/);
});

test('fetchAttachmentObjectUrl does not cache failed HTTP responses in blobUrlCache and retries cleanly', async () => {
  const originalCreateObjectUrl = URL.createObjectURL;
  let fetchCalls = 0;
  let createCalls = 0;
  let blobCallsOnFailure = 0;

  URL.createObjectURL = () => {
    createCalls += 1;
    return `blob:mock-${createCalls}`;
  };

  try {
    const fetcher = async () => {
      fetchCalls += 1;
      if (fetchCalls === 1) {
        return {
          ok: false,
          status: 503,
          blob: async () => {
            blobCallsOnFailure += 1;
            return new Blob(['fail']);
          },
        };
      }
      return {
        ok: true,
        status: 200,
        blob: async () => new Blob(['<svg/>'], { type: 'image/svg+xml' }),
      };
    };

    const id = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    await assert.rejects(
      () => fetchAttachmentObjectUrl(id, fetcher),
      (err) => err instanceof ApiError && err.status === 503,
    );
    assert.equal(blobCallsOnFailure, 0);
    assert.equal(createCalls, 0);

    const url1 = await fetchAttachmentObjectUrl(id, fetcher);
    const url2 = await fetchAttachmentObjectUrl(id, fetcher);
    assert.equal(url1, 'blob:mock-1');
    assert.equal(url2, 'blob:mock-1');
    assert.equal(fetchCalls, 2);
    assert.equal(createCalls, 1);
  } finally {
    URL.createObjectURL = originalCreateObjectUrl;
  }
});

test('fetchAttachmentObjectUrl cleans up inFlightBlobLoads when concurrent callers fail', async () => {
  const originalCreateObjectUrl = URL.createObjectURL;
  let fetchCalls = 0;
  let createCalls = 0;
  let releaseFirst;
  const firstGate = new Promise((resolve) => {
    releaseFirst = resolve;
  });

  URL.createObjectURL = () => {
    createCalls += 1;
    return `blob:concurrent-${createCalls}`;
  };

  try {
    const fetcher = async () => {
      fetchCalls += 1;
      if (fetchCalls === 1) {
        await firstGate;
        return { ok: false, status: 404, blob: async () => new Blob([]) };
      }
      return {
        ok: true,
        status: 200,
        blob: async () => new Blob(['ok']),
      };
    };

    const id = '12121212-3434-5656-7878-909090909090';
    const p1 = fetchAttachmentObjectUrl(id, fetcher);
    const p2 = fetchAttachmentObjectUrl(id, fetcher);
    releaseFirst();

    await assert.rejects(p1, (err) => err instanceof ApiError && err.status === 404);
    await assert.rejects(p2, (err) => err instanceof ApiError && err.status === 500);
    assert.equal(createCalls, 0);

    const recoveredUrl = await fetchAttachmentObjectUrl(id, fetcher);
    assert.equal(recoveredUrl, 'blob:concurrent-1');
    assert.equal(fetchCalls, 2);
    assert.equal(createCalls, 1);
  } finally {
    URL.createObjectURL = originalCreateObjectUrl;
  }
});

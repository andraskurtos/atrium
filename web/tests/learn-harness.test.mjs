import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLearnScopeSummary,
  filterMessagesForLearnPage,
  formatQuotedSelection,
  getLearnStageIndex,
  getQuickRepliesForStage,
} from '../src/lib/learnHelpers.ts';

test('getLearnStageIndex maps all 6 Learn harness stages cleanly', () => {
  assert.equal(getLearnStageIndex('intake'), 0);
  assert.equal(getLearnStageIndex('diagnostic'), 1);
  assert.equal(getLearnStageIndex('planning'), 2);
  assert.equal(getLearnStageIndex('teaching'), 3);
  assert.equal(getLearnStageIndex('verifying'), 4);
  assert.equal(getLearnStageIndex('completed'), 5);
  assert.equal(getLearnStageIndex('unknown'), 0);
});

test('buildLearnScopeSummary summarizes multi-course, lectures, curriculum topics, freeform, and web toggle', () => {
  const chips = buildLearnScopeSummary(
    {
      courseIds: ['c1', 'c2'],
      activityItemIds: ['i1'],
      curriculumIds: ['cur1'],
      topicIds: ['t1', 't2', 't3'],
      freeformTopic: 'Graph Shortest Paths',
      allowWebSearch: true,
    },
    [
      { kind: 'course', id: 'c1', label: 'CS101 · Intro CS' },
      { kind: 'course', id: 'c2', label: 'MATH201 · Linear Algebra' },
      { kind: 'activity_item', id: 'i1', label: 'Lecture 4: Dijkstra' },
      { kind: 'curriculum', id: 'cur1', label: 'Algorithms Roadmap' },
      { kind: 'topic', id: 't1', label: 'BFS' },
      { kind: 'topic', id: 't2', label: 'DFS' },
      { kind: 'topic', id: 't3', label: 'Bellman-Ford' },
    ],
  );

  assert.ok(chips.some((c) => c.includes('2 courses') || c.includes('CS101')));
  assert.ok(chips.some((c) => c.includes('Lecture 4: Dijkstra')));
  assert.ok(chips.some((c) => c.includes('Algorithms Roadmap')));
  assert.ok(chips.some((c) => c.includes('3 topics')));
  assert.ok(chips.some((c) => c.includes('Graph Shortest Paths')));
  assert.ok(chips.some((c) => c.includes('Web enabled')));

  const offlineFreeform = buildLearnScopeSummary(
    {
      courseIds: [],
      activityItemIds: [],
      curriculumIds: [],
      topicIds: [],
      freeformTopic: 'Rust Ownership',
      allowWebSearch: false,
    },
    [],
  );
  assert.deepEqual(offlineFreeform, ['Topic: Rust Ownership', 'Sources-only']);
});

test('filterMessagesForLearnPage scopes messages to activePageIndex when showAll is false and returns all when true', () => {
  const messages = [
    { id: 'm0', role: 'user', content: 'Goal', learnPageIndex: null },
    { id: 'm1', role: 'assistant', content: 'Page 0 intro', learnPageIndex: 0 },
    { id: 'm2', role: 'user', content: 'Side Q on 0', learnPageIndex: 0 },
    { id: 'm3', role: 'assistant', content: 'Page 1 intro', learnPageIndex: 1 },
    { id: 'm4', role: 'user', content: 'Side Q on 1', learnPageIndex: 1 },
  ];

  const page0Only = filterMessagesForLearnPage(messages, 0, false);
  assert.deepEqual(
    page0Only.map((m) => m.id),
    ['m1', 'm2'],
  );

  const page1Only = filterMessagesForLearnPage(messages, 1, false);
  assert.deepEqual(
    page1Only.map((m) => m.id),
    ['m3', 'm4'],
  );

  const allMessages = filterMessagesForLearnPage(messages, 1, true);
  assert.deepEqual(
    allMessages.map((m) => m.id),
    ['m0', 'm1', 'm2', 'm3', 'm4'],
  );

  const preTeaching = filterMessagesForLearnPage(messages, null, false);
  assert.deepEqual(
    preTeaching.map((m) => m.id),
    ['m0', 'm1', 'm2', 'm3', 'm4'],
  );
});

test('formatQuotedSelection collapses whitespace, clamps >240 chars, and produces a Markdown blockquote', () => {
  assert.equal(formatQuotedSelection('   hello\n   world  \t! '), '> "hello world !"\n\n');
  assert.equal(formatQuotedSelection('   '), '');

  const longText = 'A'.repeat(280);
  const formatted = formatQuotedSelection(longText);
  assert.ok(formatted.startsWith('> "'));
  assert.ok(formatted.endsWith('…"\n\n'));
  const inner = formatted.slice(3, -3);
  assert.ok(inner.length <= 240);
});

test('getQuickRepliesForStage returns stage-appropriate quick reply chips', () => {
  const intakeReplies = getQuickRepliesForStage('intake');
  assert.ok(intakeReplies.some((r) => r.label.includes('Exam Recall (MCQ)')));
  assert.ok(intakeReplies.some((r) => r.label.includes('Exam Recall (Detailed Answer)')));
  assert.ok(intakeReplies.some((r) => r.label.includes('Deepen Understanding')));

  const diagnosticDetailed = getQuickRepliesForStage('diagnostic', null, 'detailed_answer');
  assert.ok(diagnosticDetailed.length > 0);

  const planningReplies = getQuickRepliesForStage('planning');
  assert.ok(planningReplies.some((r) => r.label.includes('Approve Plan & Start Page 1')));

  const teachingReplies = getQuickRepliesForStage('teaching');
  assert.ok(teachingReplies.some((r) => r.label.includes("I'm ready for the next page")));
  assert.ok(teachingReplies.some((r) => r.label.includes('Move to wrap-up & verify')));

  const verifyingReplies = getQuickRepliesForStage('verifying', 'recall');
  assert.ok(verifyingReplies.some((r) => r.label.includes('Save a reference note')));

  const completedReplies = getQuickRepliesForStage('completed');
  assert.ok(completedReplies.some((r) => r.label.includes('Save a reference note')));
});

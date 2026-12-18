import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  beginPageGeneration,
  beginQuizResultSubmission,
  buildLearnScopeFromPreExamReadiness,
  buildLearnScopeFromTarget,
  buildLearnScopeSummary,
  buildNextPageAdvancePrompt,
  completePageGeneration,
  failPageGeneration,
  filterMessagesForLearnPage,
  finishQuizResultSubmission,
  formatQuotedSelection,
  getLearnStageIndex,
  getQuickRepliesForStage,
  hasInFlightPageGeneration,
  isPageGenerating,
  applyLearnChatShortcut,
  applyLearnTutorQaToggle,
  resolveLearnChatEntryState,
  resolveLearnFooterAction,
  resolveLearnPagePlaceholderView,
  resolveLearnPlanPreviewAction,
  resolveLearnQuizCardState,
  resolveLearnWorkspaceChatLayout,
  shouldAppendChatErrorBubble,
  shouldShowFullStudyPlanPreview,
} from '../src/features/learning/learnHelpers.ts';
import {
  LearnFooterPageControl,
  LearnUnpublishedPagePlaceholder,
} from '../src/features/learning/LearnPageGenerationControls.ts';
import {
  createReadingMarkdownComponents,
  readingRehypePlugins,
  readingRemarkPlugins,
  readingUrlTransform,
} from '../src/features/notes/markdownReading.ts';
import { SplitPane, SplitView } from '../src/shared/components/SplitView.ts';
import { readCombinedStyles } from './helpers/readStyles.mjs';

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

test('filterMessagesForLearnPage hides page_generation messages in page and all scopes while keeping regular messages visible', () => {
  const messages = [
    { id: 'm0', role: 'user', content: 'Goal', learnPageIndex: null, learnEventKind: null },
    { id: 'pg-user', role: 'user', content: 'Generate Page 1.', learnPageIndex: 0, learnEventKind: 'page_generation' },
    { id: 'pg-assistant', role: 'assistant', content: 'Published.', learnPageIndex: 0, learnEventKind: 'page_generation' },
    { id: 'm1', role: 'user', content: 'Side Q on 0', learnPageIndex: 0, learnEventKind: 'side_question' },
    { id: 'm2', role: 'assistant', content: 'Tutor reply', learnPageIndex: 0, learnEventKind: 'side_question' },
    { id: 'pg-user-1', role: 'user', content: 'Generate Page 2.', learnPageIndex: 1, learnEventKind: 'page_generation' },
    { id: 'm3', role: 'user', content: 'Side Q on 1', learnPageIndex: 1, learnEventKind: 'side_question' },
  ];

  assert.deepEqual(
    filterMessagesForLearnPage(messages, 0, false).map((m) => m.id),
    ['m1', 'm2'],
  );
  assert.deepEqual(
    filterMessagesForLearnPage(messages, 1, false).map((m) => m.id),
    ['m3'],
  );
  assert.deepEqual(
    filterMessagesForLearnPage(messages, 1, true).map((m) => m.id),
    ['m0', 'm1', 'm2', 'm3'],
  );
  assert.deepEqual(
    filterMessagesForLearnPage(messages, null, false).map((m) => m.id),
    ['m0', 'm1', 'm2', 'm3'],
  );
});

test('page_generation messages are excluded from Tutor Q&A SSR output in page and all scopes', () => {
  const messages = [
    { id: 'visible', role: 'user', content: 'My side question', learnPageIndex: 0, learnEventKind: 'side_question' },
    { id: 'hidden-user', role: 'user', content: 'Generate Page 1.', learnPageIndex: 0, learnEventKind: 'page_generation' },
    { id: 'hidden-assistant', role: 'assistant', content: 'Synthetic page reply', learnPageIndex: 0, learnEventKind: 'page_generation' },
  ];

  for (const showAll of [false, true]) {
    const visible = filterMessagesForLearnPage(messages, 0, showAll);
    const html = renderToStaticMarkup(
      createElement(
        'div',
        null,
        visible.map((m) => createElement('p', { key: m.id }, m.content)),
      ),
    );
    assert.match(html, /My side question/);
    assert.doesNotMatch(html, /Generate Page 1\./);
    assert.doesNotMatch(html, /Synthetic page reply/);
  }
});

test('quick replies never use page_generation so learner-chosen turns remain visible', () => {
  for (const stage of ['intake', 'diagnostic', 'planning', 'teaching', 'verifying', 'completed']) {
    const replies = getQuickRepliesForStage(stage, 'recall', 'mcq');
    assert.ok(replies.every((r) => r.eventKind !== 'page_generation'));
  }
});

test('LearnWorkspace routes plan-preview and silent page generation through page_generation without chat bubbles', () => {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const wsSource = readFileSync(
    resolve(__dirname, '..', 'src', 'features', 'learning', 'LearnWorkspace.tsx'),
    'utf8',
  );
  assert.equal((wsSource.match(/eventKind: 'page_generation'/g) ?? []).length, 1);
  assert.match(wsSource, /eventKind: 'page_generation'/);
  assert.match(wsSource, /Approve the study plan and generate Page 1 now!/);
  assert.match(wsSource, /<LearnTutorQaPane/);
  assert.match(wsSource, /<LearnTextbookFooter/);
  // Plan-card Generate uses the silent page-generation path, not runStreamTurn.
  assert.match(wsSource, /startSilentPageGeneration\(\s*planPreviewAction\.targetPageIndex/);
  assert.match(wsSource, /shouldAppendChatErrorBubble\(/);
  assert.doesNotMatch(wsSource, /Generate textbook Page \$\{targetIdx \+ 1\}/);
});

test('page_generation failures never append a Tutor Q&A chat error bubble', () => {
  assert.equal(shouldAppendChatErrorBubble('page_generation'), false);
  assert.equal(shouldAppendChatErrorBubble('side_question'), true);
  assert.equal(shouldAppendChatErrorBubble(null), true);
  assert.equal(shouldAppendChatErrorBubble(undefined), true);

  const __dirname = dirname(fileURLToPath(import.meta.url));
  const wsSource = readFileSync(
    resolve(__dirname, '..', 'src', 'features', 'learning', 'LearnWorkspace.tsx'),
    'utf8',
  );
  const failureFn = wsSource.match(/const handleStreamFailure =[\s\S]*?\n      \};/)?.[0] ?? '';
  assert.ok(failureFn, 'runStreamTurn must route errors through handleStreamFailure');
  assert.match(failureFn, /if \(!showChatErrors\)/);
  assert.match(failureFn, /failPageGeneration\(/);
  assert.match(failureFn, /error: true/);
});

test('buildNextPageAdvancePrompt excludes page_generation messages from learner questions', () => {
  const prompt = buildNextPageAdvancePrompt(
    { pageIndex: 0, title: 'BFS Foundations' },
    { pageIndex: 1, title: 'DFS & Recursion', objective: 'Master call-stack traversal.' },
    [
      { role: 'user', content: 'Generate Page 1.', learnPageIndex: 0, learnEventKind: 'page_generation' },
      { role: 'user', content: 'Why does BFS use a queue?', learnPageIndex: 0, learnEventKind: 'side_question' },
    ],
  );
  assert.ok(prompt.includes('Why does BFS use a queue?'));
  assert.ok(!prompt.includes('Generate Page 1.'));
});

test('resolveLearnFooterAction models generate-next, generating, turn-page, failure retry, and last-Page wrap-up', () => {
  const base = {
    stage: 'teaching',
    pageCount: 3,
    activePageIndex: 0,
    nextPagePublished: false,
    generationState: {},
  };

  assert.deepEqual(resolveLearnFooterAction(base), {
    kind: 'generate',
    label: 'Generate Page 2',
    disabled: false,
    targetPageIndex: 1,
    error: null,
  });

  let state = beginPageGeneration({}, 1);
  assert.equal(isPageGenerating(state, 1), true);
  assert.equal(isPageGenerating(state, 0), false);
  assert.equal(hasInFlightPageGeneration(state), true);
  assert.deepEqual(resolveLearnFooterAction({ ...base, generationState: state }), {
    kind: 'generating',
    label: 'Generating Page 2…',
    disabled: true,
    targetPageIndex: 1,
    error: null,
  });

  state = completePageGeneration(state, 1);
  assert.equal(isPageGenerating(state, 1), false);
  assert.equal(hasInFlightPageGeneration(state), false);
  assert.deepEqual(
    resolveLearnFooterAction({ ...base, nextPagePublished: true, generationState: state }),
    {
      kind: 'turn-page',
      label: 'Page 2 →',
      disabled: false,
      targetPageIndex: 1,
      error: null,
    },
  );
  assert.equal(resolveLearnFooterAction({ ...base, generationState: state }).kind, 'turn-page');

  state = failPageGeneration(state, 1, 'Tutor offline');
  assert.equal(hasInFlightPageGeneration(state), false);
  assert.deepEqual(resolveLearnFooterAction({ ...base, generationState: state }), {
    kind: 'generate',
    label: 'Generate Page 2',
    disabled: false,
    targetPageIndex: 1,
    error: 'Tutor offline',
  });

  assert.deepEqual(
    resolveLearnFooterAction({ stage: 'teaching', pageCount: 1, activePageIndex: 0, nextPagePublished: false }),
    {
      kind: 'wrap-up',
      label: 'Wrap Up & Verify →',
      disabled: false,
      targetPageIndex: null,
      error: null,
    },
  );
  assert.equal(resolveLearnFooterAction({ ...base, stage: 'planning' }), null);
  assert.equal(resolveLearnFooterAction({ ...base, pageCount: 0, activePageIndex: 0 }), null);
});

test('Study Plan preview only shows during planning / before pages; teaching unpublished pages get a compact placeholder', () => {
  assert.equal(shouldShowFullStudyPlanPreview('planning', false), true);
  assert.equal(shouldShowFullStudyPlanPreview('planning', true), true);
  assert.equal(shouldShowFullStudyPlanPreview('teaching', true), false);
  assert.equal(shouldShowFullStudyPlanPreview('teaching', false), true);
  assert.equal(shouldShowFullStudyPlanPreview('verifying', true), false);

  const publishedPage = {
    pageIndex: 1,
    title: 'DFS & Recursion',
    objective: 'Master call-stack traversal.',
    markdownContent: '# DFS',
  };
  assert.equal(
    resolveLearnPagePlaceholderView({ stage: 'teaching', pageCount: 3, activePage: publishedPage }),
    null,
  );
  assert.equal(
    resolveLearnPagePlaceholderView({ stage: 'planning', pageCount: 3, activePage: { ...publishedPage, markdownContent: null } }),
    null,
  );

  const unpublishedPage = { ...publishedPage, markdownContent: null };
  const view = resolveLearnPagePlaceholderView({
    stage: 'teaching',
    pageCount: 3,
    activePage: unpublishedPage,
  });
  assert.match(view.kicker, /Page 2 of 3/);
  assert.equal(view.heading, 'Page 2: DFS & Recursion');
  assert.equal(view.objective, 'Master call-stack traversal.');
  assert.equal(view.buttonLabel, 'Generate Page 2');
  assert.equal(view.buttonDisabled, false);
  assert.equal(view.generating, false);
  assert.equal(view.error, null);

  const generating = resolveLearnPagePlaceholderView({
    stage: 'teaching',
    pageCount: 3,
    activePage: unpublishedPage,
    generationState: beginPageGeneration({}, 1),
  });
  assert.equal(generating.generating, true);
  assert.equal(generating.buttonDisabled, true);
  assert.equal(generating.buttonLabel, 'Generating Page 2…');

  const failed = resolveLearnPagePlaceholderView({
    stage: 'teaching',
    pageCount: 3,
    activePage: unpublishedPage,
    generationState: failPageGeneration({}, 1, 'Network down'),
  });
  assert.equal(failed.generating, false);
  assert.equal(failed.buttonDisabled, false);
  assert.equal(failed.buttonLabel, 'Generate Page 2');
  assert.equal(failed.error, 'Network down');
});

test('SSR: LearnFooterPageControl renders generating disabled state, turn-page state, and inline failure retry', () => {
  const generatingHtml = renderToStaticMarkup(
    createElement(LearnFooterPageControl, {
      action: {
        kind: 'generating',
        label: 'Generating Page 2…',
        disabled: true,
        targetPageIndex: 1,
        error: null,
      },
      onAction: () => {},
    }),
  );
  assert.match(generatingHtml, /learn-footer-next-group/);
  assert.match(generatingHtml, /Generating Page 2…/);
  assert.match(generatingHtml, /disabled=""/);
  assert.doesNotMatch(generatingHtml, /role="alert"/);

  const turnHtml = renderToStaticMarkup(
    createElement(LearnFooterPageControl, {
      action: {
        kind: 'turn-page',
        label: 'Page 2 →',
        disabled: false,
        targetPageIndex: 1,
        error: null,
      },
      onAction: () => {},
    }),
  );
  assert.match(turnHtml, /Page 2 →/);
  assert.doesNotMatch(turnHtml, /disabled/);
  assert.doesNotMatch(turnHtml, /role="alert"/);

  const failedHtml = renderToStaticMarkup(
    createElement(LearnFooterPageControl, {
      action: {
        kind: 'generate',
        label: 'Generate Page 2',
        disabled: false,
        targetPageIndex: 1,
        error: 'Tutor offline',
      },
      onAction: () => {},
      onRetry: () => {},
    }),
  );
  assert.match(failedHtml, /role="alert"/);
  assert.match(failedHtml, /Tutor offline/);
  assert.match(failedHtml, />Retry</);
  assert.match(failedHtml, /Generate Page 2/);
  assert.doesNotMatch(failedHtml, /disabled/);
});

test('SSR: LearnUnpublishedPagePlaceholder renders compact placeholder with Generate Page button and generating disabled state', () => {
  const baseView = {
    kicker: 'Page 2 of 3 · Not yet published',
    heading: 'Page 2: DFS & Recursion',
    objective: 'Master call-stack traversal.',
    buttonLabel: 'Generate Page 2',
    buttonDisabled: false,
    generating: false,
    error: null,
  };
  const html = renderToStaticMarkup(
    createElement(LearnUnpublishedPagePlaceholder, {
      view: baseView,
      onGenerate: () => {},
    }),
  );
  assert.match(html, /learn-page-placeholder/);
  assert.match(html, /Page 2 of 3 · Not yet published/);
  assert.match(html, /Page 2: DFS &amp; Recursion/);
  assert.match(html, /Master call-stack traversal\./);
  assert.match(html, />Generate Page 2</);
  assert.doesNotMatch(html, /learn-plan-outline-list/);

  const generatingHtml = renderToStaticMarkup(
    createElement(LearnUnpublishedPagePlaceholder, {
      view: {
        ...baseView,
        buttonLabel: 'Generating Page 2…',
        buttonDisabled: true,
        generating: true,
      },
      onGenerate: () => {},
    }),
  );
  assert.match(generatingHtml, /Generating Page 2…/);
  assert.match(generatingHtml, /disabled=""/);

  const failedHtml = renderToStaticMarkup(
    createElement(LearnUnpublishedPagePlaceholder, {
      view: { ...baseView, error: 'Network down' },
      onGenerate: () => {},
    }),
  );
  assert.match(failedHtml, /role="alert"/);
  assert.match(failedHtml, /Network down/);
  assert.match(failedHtml, />Generate Page 2</);
});

test('LearnWorkspace wires silent next-Page generation, aborts on close, and locks only Tutor Q&A', () => {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const wsSource = readFileSync(
    resolve(__dirname, '..', 'src', 'features', 'learning', 'LearnWorkspace.tsx'),
    'utf8',
  );
  const footerSource = readFileSync(
    resolve(__dirname, '..', 'src', 'features', 'learning', 'LearnTextbookFooter.tsx'),
    'utf8',
  );
  const tutorPaneSource = readFileSync(
    resolve(__dirname, '..', 'src', 'features', 'learning', 'LearnTutorQaPane.tsx'),
    'utf8',
  );
  assert.match(wsSource, /resolveLearnFooterAction\(/);
  assert.match(wsSource, /resolveLearnPagePlaceholderView\(/);
  assert.match(wsSource, /shouldShowFullStudyPlanPreview\(/);
  assert.match(wsSource, /hasInFlightPageGeneration\(/);
  assert.match(wsSource, /pageGenAbortRef/);
  assert.match(wsSource, /abortPageGeneration/);
  assert.match(wsSource, /<LearnTextbookFooter/);
  assert.match(footerSource, /LearnFooterPageControl/);
  assert.match(wsSource, /LearnUnpublishedPagePlaceholder/);
  assert.match(wsSource, /<LearnTutorQaPane/);
  assert.match(tutorPaneSource, /<ChatComposer[\s\S]*?disabled=\{isPageGenerating\}/);
  assert.match(tutorPaneSource, /disabled=\{qaDisabled\}/);
});

test('resolveLearnPlanPreviewAction models plan-preview generate, generating, and inline failure retry states', () => {
  const base = { stage: 'planning', pageCount: 1, activePageIndex: 0 };
  assert.deepEqual(resolveLearnPlanPreviewAction(base), {
    targetPageIndex: 0,
    label: 'Approve Plan & Start Page 1',
    disabled: false,
    generating: false,
    error: null,
  });
  const generating = resolveLearnPlanPreviewAction({
    ...base,
    generationState: beginPageGeneration({}, 0),
  });
  assert.equal(generating.generating, true);
  assert.equal(generating.disabled, true);
  assert.equal(generating.label, 'Generating Page 1…');
  const failed = resolveLearnPlanPreviewAction({
    ...base,
    generationState: failPageGeneration({}, 0, 'Tutor offline'),
  });
  assert.equal(failed.generating, false);
  assert.equal(failed.disabled, false);
  assert.equal(failed.error, 'Tutor offline');
  assert.equal(failed.label, 'Approve Plan & Start Page 1');
  assert.equal(
    resolveLearnPlanPreviewAction({ stage: 'teaching', pageCount: 1, activePageIndex: 0 }),
    null,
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

test('buildNextPageAdvancePrompt includes next page info, current-page Q&A confusions, and clamps to <= 800 chars', () => {
  const prompt = buildNextPageAdvancePrompt(
    { pageIndex: 0, title: 'BFS Foundations' },
    { pageIndex: 1, title: 'DFS & Recursion', objective: 'Master call-stack traversal.' },
    [
      { role: 'user', content: 'Wait, why does BFS use a queue instead of a stack?', learnPageIndex: 0 },
      { role: 'assistant', content: 'Because FIFO visits closest neighbors first.', learnPageIndex: 0 },
      { role: 'user', content: 'Could recursion cause stack overflow on deep trees?', learnPageIndex: 0 },
    ],
  );
  assert.ok(prompt.includes('Page 2'));
  assert.ok(prompt.includes('DFS & Recursion'));
  assert.ok(prompt.includes('queue instead of a stack'));
  assert.ok(prompt.length <= 800);

  const longPrompt = buildNextPageAdvancePrompt(
    { pageIndex: 0, title: 'Intro' },
    { pageIndex: 1, title: 'Next Topic', objective: 'Objective '.repeat(40) },
    Array.from({ length: 12 }, (_, idx) => ({
      role: 'user',
      content: `Very detailed confusion #${idx}: ` + 'x'.repeat(180),
      learnPageIndex: 0,
    })),
  );
  assert.ok(longPrompt.length <= 800);
});

test('resolveLearnQuizCardState resolves active diagnostic or verification quiz CTA metadata cleanly', () => {
  assert.equal(
    resolveLearnQuizCardState({
      stage: 'intake',
      diagnosticQuizId: null,
      verificationQuizId: null,
      quizzes: [],
    }),
    null,
  );

  const diag = resolveLearnQuizCardState({
    stage: 'diagnostic',
    diagnosticQuizId: 'q-diag',
    verificationQuizId: null,
    quizzes: [
      {
        id: 'q-diag',
        title: 'Diagnostic Baseline',
        questionCount: 5,
        attemptCount: 0,
        lastScore: null,
        bestScore: null,
      },
    ],
  });
  assert.ok(diag);
  assert.equal(diag.quizId, 'q-diag');
  assert.equal(diag.purpose, 'diagnostic');
  assert.match(diag.buttonLabel, /Diagnostic/i);

  const verifyAttempted = resolveLearnQuizCardState({
    stage: 'verifying',
    diagnosticQuizId: 'q-diag',
    verificationQuizId: 'q-ver',
    quizzes: [
      {
        id: 'q-diag',
        title: 'Diagnostic Baseline',
        questionCount: 5,
        attemptCount: 1,
        lastScore: 3,
        bestScore: 3,
      },
      {
        id: 'q-ver',
        title: 'Verification Check',
        questionCount: 4,
        attemptCount: 1,
        lastScore: 4,
        bestScore: 4,
      },
    ],
  });
  assert.ok(verifyAttempted);
  assert.equal(verifyAttempted.quizId, 'q-ver');
  assert.equal(verifyAttempted.purpose, 'verification');
  assert.match(verifyAttempted.description, /4\/4/);
});

test('buildLearnScopeFromPreExamReadiness scopes to weak items when present and falls back to course when empty', () => {
  assert.deepEqual(
    buildLearnScopeFromPreExamReadiness('course-1', ['lec-2', 'lec-5', 'lec-2']),
    {
      courseIds: [],
      activityItemIds: ['lec-2', 'lec-5'],
      curriculumIds: [],
      topicIds: [],
      allowWebSearch: true,
    },
  );

  assert.deepEqual(buildLearnScopeFromPreExamReadiness('course-1', []), {
    courseIds: ['course-1'],
    activityItemIds: [],
    curriculumIds: [],
    topicIds: [],
    allowWebSearch: true,
  });
});

test('buildLearnScopeFromTarget builds scoped LearnScope for course, activity_item, curriculum, and topic', () => {
  assert.deepEqual(buildLearnScopeFromTarget({ kind: 'course', id: 'c1' }), {
    courseIds: ['c1'],
    activityItemIds: [],
    curriculumIds: [],
    topicIds: [],
    allowWebSearch: true,
  });

  assert.deepEqual(
    buildLearnScopeFromTarget({ kind: 'activity_item', id: 'i1' }),
    {
      courseIds: [],
      activityItemIds: ['i1'],
      curriculumIds: [],
      topicIds: [],
      allowWebSearch: true,
    },
  );

  assert.deepEqual(
    buildLearnScopeFromTarget({ kind: 'curriculum', id: 'cur1' }),
    {
      courseIds: [],
      activityItemIds: [],
      curriculumIds: ['cur1'],
      topicIds: [],
      allowWebSearch: true,
    },
  );

  assert.deepEqual(buildLearnScopeFromTarget({ kind: 'topic', id: 't1' }), {
    courseIds: [],
    activityItemIds: [],
    curriculumIds: [],
    topicIds: ['t1'],
    allowWebSearch: true,
  });
});

test('Task 6 integration: ChatSidebar, LearningPage Sessions sub-tab, UniversityPage Exam Prep CTA, and App wiring are in place', () => {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const readSrc = (rel) => readFileSync(resolve(__dirname, '..', 'src', rel), 'utf8');

  const chatSidebar = readSrc('features/chat/ChatSidebar.tsx');
  assert.match(chatSidebar, /onOpenLearnPicker/);

  const learningPage = readSrc('features/learning/LearningPage.tsx');
  assert.match(learningPage, /export type LearningSubTab = 'curriculums' \| 'sessions' \| 'graph' \| 'review'/);
  assert.match(learningPage, /Saved Reference Notes &amp; Quizzes remain intact/);
  assert.match(learningPage, /GraduationCapIcon/);

  const universityPage = readSrc('features/university/UniversityPage.tsx');
  assert.match(universityPage, /Study Weak Lectures in Learn Mode/);
  assert.match(universityPage, /buildLearnScopeFromPreExamReadiness/);
  assert.match(universityPage, /GraduationCapIcon/);

  const appTsx = readSrc('App.tsx');
  assert.match(appTsx, /<LearnSourcePickerModal/);
  assert.match(appTsx, /<LearnWorkspace/);
  assert.match(appTsx, /Start Learn Session/);
  assert.match(appTsx, /Learn Sessions/);
  assert.match(appTsx, /#learning\/sessions/);

  const css = readCombinedStyles(resolve(__dirname, '..', 'src', 'styles.css'));
  const guardIdx = css.indexOf('/* Final Mobile Anti-Zoom Cascade Guard');
  const sessionsCssIdx = css.indexOf('.learn-sessions-archive');
  assert.ok(guardIdx > 0);
  assert.ok(sessionsCssIdx > 0 && sessionsCssIdx < guardIdx);
});

test('Finding 1: buildLearnScopeSummary resolves canonical activity_item/topic kinds and legacy uni_item/learning_topic aliases', () => {
  const canonical = buildLearnScopeSummary(
    {
      courseIds: [],
      activityItemIds: ['i1'],
      curriculumIds: [],
      topicIds: ['t1'],
      allowWebSearch: true,
    },
    [
      { kind: 'activity_item', id: 'i1', label: 'CS201 · Dynamic Programming' },
      { kind: 'topic', id: 't1', label: 'Rust · Ownership' },
    ],
  );
  assert.deepEqual(canonical, [
    'CS201 · Dynamic Programming',
    'Rust · Ownership',
    'Web enabled',
  ]);

  const legacyAlias = buildLearnScopeSummary(
    {
      courseIds: [],
      activityItemIds: ['i1'],
      curriculumIds: [],
      topicIds: ['t1'],
      allowWebSearch: false,
    },
    [
      { kind: 'uni_item', id: 'i1', label: 'CS201 · Legacy Lecture' },
      { kind: 'learning_topic', id: 't1', label: 'Rust · Legacy Topic' },
    ],
  );
  assert.deepEqual(legacyAlias, [
    'CS201 · Legacy Lecture',
    'Rust · Legacy Topic',
    'Sources-only',
  ]);
});

test('Finding 3: quiz result submission tracking allows retries on failure and locks only after clean completion', () => {
  const sent = new Set();
  const inFlight = new Set();

  // First submission starts cleanly and prevents duplicate concurrent send
  assert.equal(beginQuizResultSubmission(sent, inFlight, 'att-1'), true);
  assert.equal(beginQuizResultSubmission(sent, inFlight, 'att-1'), false);

  // Stream error releases attempt ID so retry is possible
  finishQuizResultSubmission(sent, inFlight, 'att-1', false);
  assert.equal(sent.has('att-1'), false);
  assert.equal(beginQuizResultSubmission(sent, inFlight, 'att-1'), true);

  // Clean completion permanently records attempt ID
  finishQuizResultSubmission(sent, inFlight, 'att-1', true);
  assert.equal(sent.has('att-1'), true);
  assert.equal(beginQuizResultSubmission(sent, inFlight, 'att-1'), false);

  const __dirname = dirname(fileURLToPath(import.meta.url));
  const wsSource = readFileSync(
    resolve(__dirname, '..', 'src', 'features', 'learning', 'LearnWorkspace.tsx'),
    'utf8',
  );
  assert.match(wsSource, /Retry submitting quiz results/);
  assert.match(wsSource, /onError:/);
  assert.match(wsSource, /onDone:/);
});

test('Finding 7: createReadingMarkdownComponents routes standalone plots through custom renderImage while preserving Obsidian callouts', () => {
  const renderCalls = [];
  const components = createReadingMarkdownComponents({
    renderImage: ({ src, alt, standalone }) => {
      renderCalls.push({ src, alt, standalone });
      return createElement(
        'span',
        { className: 'chat-plot-card', 'data-standalone': String(standalone) },
        alt ?? 'Plot',
      );
    },
  });

  const md = [
    '> [!note] Intuition',
    '> Callout body remains intact.',
    '',
    '![Loss Curve](/api/attachments/11111111-2222-3333-4444-555555555555)',
  ].join('\n');

  const html = renderToStaticMarkup(
    createElement(
      ReactMarkdown,
      {
        remarkPlugins: readingRemarkPlugins,
        rehypePlugins: readingRehypePlugins,
        urlTransform: readingUrlTransform,
        components,
      },
      md,
    ),
  );

  assert.equal(renderCalls.length, 1);
  assert.deepEqual(renderCalls[0], {
    src: '/api/attachments/11111111-2222-3333-4444-555555555555',
    alt: 'Loss Curve',
    standalone: true,
  });
  assert.match(html, /class="notes-callout is-note"/);
  assert.match(html, /class="chat-plot-card"/);
  assert.match(html, /data-standalone="true"/);

  const __dirname = dirname(fileURLToPath(import.meta.url));
  const wsSource = readFileSync(
    resolve(__dirname, '..', 'src', 'features', 'learning', 'LearnWorkspace.tsx'),
    'utf8',
  );
  assert.match(wsSource, /renderImage:\s*\(\{\s*src,\s*alt\s*\}\)\s*=>\s*\(\s*<MarkdownAttachmentImage/);
});

const learnRightPaneFixture = (layout) => {
  const pane =
    layout.rightPaneOccupant === 'scratchpad'
      ? createElement(
          SplitPane,
          { title: 'Scratchpad', onClose: () => {} },
          createElement('div', { className: 'learn-scratchpad-drawer' }, 'Scratchpad body'),
        )
      : layout.rightPaneOccupant === 'chat'
        ? createElement(
            'section',
            { className: 'learn-chat-pane', 'aria-label': 'Tutor Q&A' },
            'Tutor QA body',
          )
        : null;
  return renderToStaticMarkup(
    createElement(
      SplitView,
      {
        pane,
        side: 'right',
        className: layout.isTextbookFullWidth
          ? 'learn-ws-split is-textbook-full-width'
          : 'learn-ws-split',
      },
      createElement(
        'section',
        { className: 'learn-textbook-pane' },
        'Textbook body',
      ),
    ),
  );
};

test('SSR: Learn workspace right-pane occupant keeps a single SplitView slot for Sidecar chat and Scratchpad', () => {
  const defaultSidecar = resolveLearnWorkspaceChatLayout({
    desktopChatMode: 'sidecar',
  });
  const defaultHtml = learnRightPaneFixture(defaultSidecar);
  assert.match(defaultHtml, /class="split-view is-split learn-ws-split"/);
  assert.match(defaultHtml, /data-split-side="right"/);
  assert.match(defaultHtml, /class="learn-chat-pane"/);
  assert.match(defaultHtml, />Tutor QA body</);
  assert.doesNotMatch(defaultHtml, /split-pane/);
  assert.ok(defaultHtml.indexOf('Textbook body') < defaultHtml.indexOf('Tutor QA body'));

  const withScratchpad = resolveLearnWorkspaceChatLayout({
    desktopChatMode: 'sidecar',
    isScratchpadOpen: true,
  });
  assert.equal(withScratchpad.rightPaneOccupant, 'scratchpad');
  const scratchpadHtml = learnRightPaneFixture(withScratchpad);
  assert.match(scratchpadHtml, /class="split-view is-split learn-ws-split"/);
  assert.match(scratchpadHtml, /class="split-pane"/);
  assert.match(scratchpadHtml, /class="split-pane-name"[^>]*>Scratchpad</);
  assert.match(scratchpadHtml, /split-pane-close-desktop/);
  assert.match(scratchpadHtml, />Scratchpad body</);
  assert.doesNotMatch(scratchpadHtml, /learn-chat-pane/);
  assert.ok(scratchpadHtml.indexOf('Textbook body') < scratchpadHtml.indexOf('Scratchpad body'));

  // Closing the Scratchpad restores the chat Sidecar when chat was open.
  const restored = resolveLearnWorkspaceChatLayout({
    desktopChatMode: 'sidecar',
    isSidecarOpen: true,
    isScratchpadOpen: false,
  });
  assert.equal(restored.rightPaneOccupant, 'chat');
  assert.match(learnRightPaneFixture(restored), /class="learn-chat-pane"/);

  // Both closed: textbook takes full width with no split pane.
  const bothClosed = resolveLearnWorkspaceChatLayout({
    desktopChatMode: 'sidecar',
    isSidecarOpen: false,
    isScratchpadOpen: false,
  });
  const fullWidthHtml = learnRightPaneFixture(bothClosed);
  assert.match(fullWidthHtml, /class="split-view learn-ws-split is-textbook-full-width"/);
  assert.doesNotMatch(fullWidthHtml, /is-split/);
  assert.doesNotMatch(fullWidthHtml, /learn-chat-pane/);
  assert.doesNotMatch(fullWidthHtml, /split-pane/);

  // Spotlight is a floating overlay: the right split slot is free for Scratchpad
  // and the textbook is full width when Scratchpad is closed.
  const spotlightOpen = resolveLearnWorkspaceChatLayout({
    desktopChatMode: 'spotlight',
    isSpotlightOpen: true,
  });
  assert.equal(spotlightOpen.isChatVisible, true);
  assert.equal(spotlightOpen.rightPaneOccupant, null);
  assert.equal(spotlightOpen.isTextbookFullWidth, true);

  // Mobile ignores Spotlight/scratchpad split and keeps the Sidecar Tutor Q&A pane.
  const mobile = resolveLearnWorkspaceChatLayout({
    desktopChatMode: 'spotlight',
    isMobile: true,
    isSpotlightOpen: true,
    isScratchpadOpen: true,
  });
  const mobileHtml = learnRightPaneFixture(mobile);
  assert.match(mobileHtml, /class="split-view is-split learn-ws-split"/);
  assert.match(mobileHtml, /class="learn-chat-pane"/);
  assert.doesNotMatch(mobileHtml, /is-spotlight-open/);
  assert.doesNotMatch(mobileHtml, /learn-scratchpad-drawer/);
});

test('resolveLearnChatEntryState and applyLearnTutorQaToggle keep Tutor Q&A visibility accurate at Learn session entry', () => {
  const entry = resolveLearnChatEntryState('spotlight');
  assert.equal(entry.desktopChatMode, 'sidecar');
  assert.equal(entry.isSidecarOpen, true);
  assert.equal(entry.isSpotlightOpen, false);
  assert.equal(entry.persistedDesktopChatMode, 'spotlight');

  const entryLayout = resolveLearnWorkspaceChatLayout({
    desktopChatMode: entry.desktopChatMode,
    isSidecarOpen: entry.isSidecarOpen,
    isSpotlightOpen: entry.isSpotlightOpen,
    isScratchpadOpen: false,
  });
  assert.equal(entryLayout.isChatVisible, true);
  assert.equal(entryLayout.rightPaneOccupant, 'chat');

  // Scratchpad occupying right pane hides chat; clicking Tutor Q&A reveals it
  // by closing the Scratchpad instead of toggling a hidden sidecar flag.
  const scratchpadLayout = resolveLearnWorkspaceChatLayout({
    desktopChatMode: 'sidecar',
    isSidecarOpen: true,
    isSpotlightOpen: false,
    isScratchpadOpen: true,
  });
  assert.equal(scratchpadLayout.isChatVisible, false);
  assert.equal(scratchpadLayout.rightPaneOccupant, 'scratchpad');
  assert.deepEqual(
    applyLearnTutorQaToggle({
      desktopChatMode: 'sidecar',
      isSidecarOpen: true,
      isSpotlightOpen: false,
      isScratchpadOpen: true,
    }),
    {
      desktopChatMode: 'sidecar',
      isSidecarOpen: true,
      isSpotlightOpen: false,
      isScratchpadOpen: false,
    },
  );

  // Normal sidecar toggle closes/open the docked chat when it is the occupant.
  assert.equal(
    applyLearnTutorQaToggle({
      desktopChatMode: 'sidecar',
      isSidecarOpen: true,
      isSpotlightOpen: false,
      isScratchpadOpen: false,
    }).isSidecarOpen,
    false,
  );
  assert.equal(
    applyLearnTutorQaToggle({
      desktopChatMode: 'sidecar',
      isSidecarOpen: false,
      isSpotlightOpen: false,
      isScratchpadOpen: false,
    }).isSidecarOpen,
    true,
  );

  // Spotlight mode toggles the floating overlay independently.
  assert.equal(
    applyLearnTutorQaToggle({
      desktopChatMode: 'spotlight',
      isSidecarOpen: true,
      isSpotlightOpen: false,
      isScratchpadOpen: false,
    }).isSpotlightOpen,
    true,
  );
  assert.equal(
    applyLearnTutorQaToggle({
      desktopChatMode: 'spotlight',
      isSidecarOpen: true,
      isSpotlightOpen: true,
      isScratchpadOpen: false,
    }).isSpotlightOpen,
    false,
  );
});

test('Learn workspace source guard: shared SplitView/SplitPane right pane, mode persistence, and no above-split drawer', () => {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const learnDir = resolve(__dirname, '..', 'src', 'features', 'learning');
  const learnWs = readFileSync(resolve(learnDir, 'LearnWorkspace.tsx'), 'utf8');
  const scratchpadPane = readFileSync(resolve(learnDir, 'LearnScratchpadPane.tsx'), 'utf8');
  const appTsx = readFileSync(resolve(__dirname, '..', 'src', 'App.tsx'), 'utf8');

  assert.match(
    learnWs,
    /import \{ SplitView \} from '\.\.\/\.\.\/shared\/components\/SplitView';/,
  );
  assert.match(
    scratchpadPane,
    /import \{ SplitPane \} from '\.\.\/\.\.\/shared\/components\/SplitView';/,
  );
  assert.match(learnWs, /<SplitView\b/);
  assert.match(learnWs, /<LearnScratchpadPane/);
  assert.match(scratchpadPane, /<SplitPane\b/);
  assert.match(learnWs, /pane=\{rightPaneNode\}/);
  assert.match(scratchpadPane, /className="learn-scratchpad-pane"/);
  assert.match(learnWs, /rightPaneOccupant === 'scratchpad'/);
  assert.match(learnWs, /rightPaneOccupant === 'chat'/);
  assert.match(learnWs, /applyLearnChatShortcut\(/);
  assert.match(learnWs, /onSelectDesktopChatMode\?\.\(transition\.desktopChatMode\)/);
  assert.doesNotMatch(learnWs, /<aside className="learn-scratchpad-drawer"/);
  assert.doesNotMatch(learnWs, /<SplitPane\b/);
  assert.doesNotMatch(scratchpadPane, /<aside className="learn-scratchpad-drawer"/);
  const splitViewTag = learnWs.match(/<SplitView[\s\S]*?>/)?.[0] ?? '';
  assert.ok(splitViewTag, 'LearnWorkspace must render SplitView');
  assert.doesNotMatch(splitViewTag, /data-mobile-pane|data-chat-mode/);
  assert.match(
    appTsx,
    /<LearnWorkspace[\s\S]*?onSelectDesktopChatMode=\{handleSelectDesktopChatMode\}/,
  );

  const css = readCombinedStyles(
    resolve(__dirname, '..', 'src', 'styles.css'),
  );
  assert.match(css, /\.learn-ws-body\s*\{[^}]*display:\s*flex/s);
  assert.match(css, /\.learn-ws-split\.is-textbook-full-width/);
  assert.match(css, /\.learn-ws-body\[data-chat-mode='sidecar'\]\s+\.learn-chat-pane/);
  assert.match(css, /\.learn-ws-body\[data-mobile-pane='textbook'\]\s+\.learn-chat-pane/);
  assert.match(css, /\.learn-ws-body\[data-mobile-pane='chat'\]\s+\.learn-textbook-pane/);
  assert.match(css, /\.learn-scratchpad-pane\s+\.split-pane-body\s*\{[^}]*overflow:\s*hidden/s);
  assert.doesNotMatch(css, /\.learn-ws-split\[data-chat-mode/);
  // The old fixed-height above-split drawer must be gone; the shared SplitPane owns chrome.
  assert.doesNotMatch(css, /\.learn-scratchpad-drawer\s*\{[^}]*height:\s*min\(46dvh/s);
});

test('Learn workspace Tutor Q&A and textbook hide scrollbars and sidecar chat opens with the original sidecar animation', () => {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const css = readCombinedStyles(
    resolve(__dirname, '..', 'src', 'styles.css'),
  );

  const scrollbarRule = css.slice(
    css.indexOf('.learn-textbook-scroll,\n.learn-chat-messages'),
    css.indexOf('.learn-textbook-scroll,\n.learn-chat-messages') + 160,
  );
  assert.ok(scrollbarRule.includes('scrollbar-width: none;'));
  assert.ok(
    css.includes(
      '.learn-textbook-scroll::-webkit-scrollbar,\n.learn-chat-messages::-webkit-scrollbar {',
    ),
  );
  assert.ok(css.includes("animation: chat-sidecar-in 260ms var(--ease-spring) both;"));
  assert.ok(
    css.includes(
      ".learn-ws-body[data-chat-mode='sidecar'] .learn-chat-pane {\n    animation: chat-sidecar-in 260ms var(--ease-spring) both;",
    ),
  );
  assert.ok(css.includes('@keyframes chat-sidecar-in'));
  assert.ok(css.includes('translateX(36px) scale(0.985)'));
  assert.ok(css.includes('translateX(0) scale(1)'));
  assert.ok(
    css.includes(
      '.learn-chat-pane.is-spotlight-open {\n    animation: chat-spotlight-in 240ms var(--ease-spring) both;',
    ),
  );
  assert.ok(css.includes('@keyframes chat-spotlight-in'));
  assert.ok(css.includes('translate(-50%, -47%) scale(0.96)'));
  assert.ok(css.includes('translate(-50%, -50%) scale(1)'));
  assert.ok(
    css.includes(
      '.learn-ws-body[data-chat-mode=\'sidecar\'] .learn-chat-pane.is-closing {\n    animation: chat-sidecar-out 220ms var(--ease-spring) forwards;',
    ),
  );
  assert.ok(
    css.includes(
      '.learn-chat-pane.is-spotlight-open.is-closing {\n    animation: chat-spotlight-out 200ms var(--ease-spring) forwards;',
    ),
  );
  assert.ok(
    css.includes(
      '.learn-ws-body[data-chat-open=\'false\'] .learn-chat-pane:not(.is-closing) {',
    ),
  );
  assert.ok(css.includes('@keyframes chat-sidecar-out'));
  assert.ok(css.includes('@keyframes chat-spotlight-out'));
  const closingSource = readFileSync(
    resolve(__dirname, '..', 'src', 'features', 'learning', 'LearnWorkspace.tsx'),
    'utf8',
  );
  const paneSource = readFileSync(
    resolve(__dirname, '..', 'src', 'features', 'learning', 'LearnTutorQaPane.tsx'),
    'utf8',
  );
  assert.ok(closingSource.includes('beginClosingChat'));
  assert.ok(closingSource.includes('isClosingSidecar'));
  assert.ok(paneSource.includes("isClosing ? 'is-closing' : ''"));
  assert.ok(
    css.includes(
      'transition: grid-template-columns 260ms var(--ease-spring);',
    ),
  );
  assert.ok(
    css.includes(
      ".learn-ws-body[data-chat-open='false'] .learn-ws-split {\n    transition-duration: 220ms;",
    ),
  );
  assert.ok(
    css.includes(
      '.learn-ws-split.is-textbook-full-width {\n  grid-template-columns: minmax(0, 1fr) minmax(0, 0fr);',
    ),
  );
  const textbookRule = css.slice(
    css.indexOf('.learn-textbook-pane {'),
    css.indexOf('.learn-textbook-pane {') + 180,
  );
  assert.ok(!textbookRule.includes('border-right'));
  assert.ok(
    css.includes(
      ".learn-ws-body[data-chat-mode='sidecar'] .learn-chat-pane {\n    margin: 12px 12px 12px 0;\n    min-width: 320px;",
    ),
  );
  assert.ok(
    css.includes(
      '.learn-scratchpad-pane {\n    margin: 12px 12px 12px 0;\n    min-width: 320px;\n    border: 1px solid var(--border);\n    border-radius: 22px;\n    box-shadow: var(--shadow-card);\n    overflow: hidden;\n    background-color: var(--surface);',
    ),
  );
  assert.ok(
    css.includes(
      '.learn-scratchpad-pane .split-pane-header {\n  padding: var(--space-3) var(--space-4);\n  background-color: var(--surface-subtle);',
    ),
  );
  assert.ok(css.includes('background: var(--surface);'));
  const footerOutsideSplit =
    closingSource.indexOf('</SplitView>') <
    closingSource.indexOf('<LearnTextbookFooter');
  assert.ok(footerOutsideSplit, 'Footer must span full width outside SplitView');
  assert.ok(
    css.includes(
      ".learn-ws-body[data-mobile-pane='chat'] .learn-textbook-footer {\n    display: none;",
    ),
  );
  assert.ok(
    closingSource.includes("document.body.style.overflow = 'hidden'"),
    'Learn workspace must lock the main page scrollbar while open',
  );
});

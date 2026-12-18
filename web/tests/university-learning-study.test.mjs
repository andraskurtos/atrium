import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyLearnChatShortcut,
  resolveLearnWorkspaceChatLayout,
} from '../src/features/learning/learnHelpers.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_DIR = resolve(__dirname, '..');

test('resolveLearnWorkspaceChatLayout resolves effective mode, Sidecar/Spotlight open state, and right-pane occupant', () => {
  assert.deepEqual(
    resolveLearnWorkspaceChatLayout({
      desktopChatMode: 'sidecar',
      isMobile: false,
      isSidecarOpen: true,
      isSpotlightOpen: false,
      isScratchpadOpen: false,
    }),
    {
      effectiveMode: 'sidecar',
      isMobile: false,
      isSidecarMode: true,
      isSpotlightMode: false,
      isSidecarOpen: true,
      isSpotlightOpen: false,
      isChatVisible: true,
      rightPaneOccupant: 'chat',
      isTextbookFullWidth: false,
    },
  );

  assert.deepEqual(
    resolveLearnWorkspaceChatLayout({
      desktopChatMode: 'sidecar',
      isMobile: false,
      isSidecarOpen: false,
      isSpotlightOpen: false,
      isScratchpadOpen: false,
    }),
    {
      effectiveMode: 'sidecar',
      isMobile: false,
      isSidecarMode: true,
      isSpotlightMode: false,
      isSidecarOpen: false,
      isSpotlightOpen: false,
      isChatVisible: false,
      rightPaneOccupant: null,
      isTextbookFullWidth: true,
    },
  );

  assert.deepEqual(
    resolveLearnWorkspaceChatLayout({
      desktopChatMode: 'sidecar',
      isMobile: false,
      isSidecarOpen: true,
      isSpotlightOpen: false,
      isScratchpadOpen: true,
    }),
    {
      effectiveMode: 'sidecar',
      isMobile: false,
      isSidecarMode: true,
      isSpotlightMode: false,
      isSidecarOpen: true,
      isSpotlightOpen: false,
      isChatVisible: false,
      rightPaneOccupant: 'scratchpad',
      isTextbookFullWidth: false,
    },
  );

  assert.deepEqual(
    resolveLearnWorkspaceChatLayout({
      desktopChatMode: 'sidecar',
      isMobile: false,
      isSidecarOpen: false,
      isSpotlightOpen: false,
      isScratchpadOpen: true,
    }),
    {
      effectiveMode: 'sidecar',
      isMobile: false,
      isSidecarMode: true,
      isSpotlightMode: false,
      isSidecarOpen: false,
      isSpotlightOpen: false,
      isChatVisible: false,
      rightPaneOccupant: 'scratchpad',
      isTextbookFullWidth: false,
    },
  );

  assert.deepEqual(
    resolveLearnWorkspaceChatLayout({
      desktopChatMode: 'spotlight',
      isMobile: false,
      isSidecarOpen: true,
      isSpotlightOpen: false,
      isScratchpadOpen: false,
    }),
    {
      effectiveMode: 'spotlight',
      isMobile: false,
      isSidecarMode: false,
      isSpotlightMode: true,
      isSidecarOpen: true,
      isSpotlightOpen: false,
      isChatVisible: false,
      rightPaneOccupant: null,
      isTextbookFullWidth: true,
    },
  );

  assert.deepEqual(
    resolveLearnWorkspaceChatLayout({
      desktopChatMode: 'spotlight',
      isMobile: false,
      isSidecarOpen: true,
      isSpotlightOpen: true,
      isScratchpadOpen: false,
    }),
    {
      effectiveMode: 'spotlight',
      isMobile: false,
      isSidecarMode: false,
      isSpotlightMode: true,
      isSidecarOpen: true,
      isSpotlightOpen: true,
      isChatVisible: true,
      rightPaneOccupant: null,
      isTextbookFullWidth: true,
    },
  );

  assert.deepEqual(
    resolveLearnWorkspaceChatLayout({
      desktopChatMode: 'spotlight',
      isMobile: false,
      isSidecarOpen: true,
      isSpotlightOpen: true,
      isScratchpadOpen: true,
    }),
    {
      effectiveMode: 'spotlight',
      isMobile: false,
      isSidecarMode: false,
      isSpotlightMode: true,
      isSidecarOpen: true,
      isSpotlightOpen: true,
      isChatVisible: true,
      rightPaneOccupant: 'scratchpad',
      isTextbookFullWidth: false,
    },
  );

  assert.deepEqual(
    resolveLearnWorkspaceChatLayout({
      desktopChatMode: 'studio',
      isMobile: false,
      isSidecarOpen: true,
      isSpotlightOpen: false,
      isScratchpadOpen: false,
    }),
    {
      effectiveMode: 'studio',
      isMobile: false,
      isSidecarMode: true,
      isSpotlightMode: false,
      isSidecarOpen: true,
      isSpotlightOpen: false,
      isChatVisible: true,
      rightPaneOccupant: 'chat',
      isTextbookFullWidth: false,
    },
  );
});

test('resolveLearnWorkspaceChatLayout coerces mobile to the Sidecar-only Tutor Q&A presentation', () => {
  assert.deepEqual(
    resolveLearnWorkspaceChatLayout({
      desktopChatMode: 'spotlight',
      isMobile: true,
      isSidecarOpen: false,
      isSpotlightOpen: true,
      isScratchpadOpen: true,
    }),
    {
      effectiveMode: 'sidecar',
      isMobile: true,
      isSidecarMode: true,
      isSpotlightMode: false,
      isSidecarOpen: true,
      isSpotlightOpen: false,
      isChatVisible: true,
      rightPaneOccupant: 'chat',
      isTextbookFullWidth: false,
    },
  );
});

test('applyLearnChatShortcut toggles Sidecar and Spotlight and returns to an open Sidecar while recording persisted mode switches', () => {
  assert.deepEqual(
    applyLearnChatShortcut(
      { desktopChatMode: 'sidecar', isSidecarOpen: true, isSpotlightOpen: false },
      'sidecar',
    ),
    {
      desktopChatMode: 'sidecar',
      isSidecarOpen: false,
      isSpotlightOpen: false,
      persistDesktopChatMode: false,
    },
  );

  assert.deepEqual(
    applyLearnChatShortcut(
      { desktopChatMode: 'sidecar', isSidecarOpen: false, isSpotlightOpen: false },
      'sidecar',
    ),
    {
      desktopChatMode: 'sidecar',
      isSidecarOpen: true,
      isSpotlightOpen: false,
      persistDesktopChatMode: false,
    },
  );

  assert.deepEqual(
    applyLearnChatShortcut(
      { desktopChatMode: 'sidecar', isSidecarOpen: true, isSpotlightOpen: false },
      'spotlight',
    ),
    {
      desktopChatMode: 'spotlight',
      isSidecarOpen: true,
      isSpotlightOpen: true,
      persistDesktopChatMode: true,
    },
  );

  assert.deepEqual(
    applyLearnChatShortcut(
      { desktopChatMode: 'spotlight', isSidecarOpen: true, isSpotlightOpen: true },
      'spotlight',
    ),
    {
      desktopChatMode: 'spotlight',
      isSidecarOpen: true,
      isSpotlightOpen: false,
      persistDesktopChatMode: false,
    },
  );

  assert.deepEqual(
    applyLearnChatShortcut(
      { desktopChatMode: 'spotlight', isSidecarOpen: false, isSpotlightOpen: false },
      'sidecar',
    ),
    {
      desktopChatMode: 'sidecar',
      isSidecarOpen: true,
      isSpotlightOpen: false,
      persistDesktopChatMode: true,
    },
  );

  assert.deepEqual(
    applyLearnChatShortcut(
      { desktopChatMode: 'studio', isSidecarOpen: false, isSpotlightOpen: false },
      'sidecar',
    ),
    {
      desktopChatMode: 'sidecar',
      isSidecarOpen: true,
      isSpotlightOpen: false,
      persistDesktopChatMode: true,
    },
  );
});

test('LearnWorkspace and App wire desktopChatMode, mode-change persistence, layout helper, and shared SplitView', () => {
  const learnWs = readFileSync(
    resolve(WEB_DIR, 'src/features/learning/LearnWorkspace.tsx'),
    'utf8',
  );
  assert.match(learnWs, /desktopChatMode\?:\s*DesktopChatMode/);
  assert.match(learnWs, /onSelectDesktopChatMode\?:/);
  assert.match(learnWs, /resolveLearnWorkspaceChatLayout\(/);
  assert.match(learnWs, /applyLearnChatShortcut\(/);
  assert.match(learnWs, /is-textbook-full-width/);
  assert.match(
    learnWs,
    /import \{ SplitView \} from '\.\.\/\.\.\/shared\/components\/SplitView';/,
  );
  assert.match(learnWs, /<SplitView\b/);
  assert.match(learnWs, /<LearnScratchpadPane/);
  const scratchpadPane = readFileSync(
    resolve(WEB_DIR, 'src/features/learning/LearnScratchpadPane.tsx'),
    'utf8',
  );
  assert.match(
    scratchpadPane,
    /import \{ SplitPane \} from '\.\.\/\.\.\/shared\/components\/SplitView';/,
  );
  assert.match(scratchpadPane, /<SplitPane\b/);
  assert.match(learnWs, /pane=\{rightPaneNode\}/);
  assert.match(learnWs, /rightPaneOccupant === 'scratchpad'/);
  assert.match(learnWs, /rightPaneOccupant === 'chat'/);
  assert.doesNotMatch(learnWs, /<aside className="learn-scratchpad-drawer"/);

  const appTsx = readFileSync(resolve(WEB_DIR, 'src/App.tsx'), 'utf8');
  assert.match(
    appTsx,
    /<LearnWorkspace[\s\S]*?desktopChatMode=\{effectiveDesktopChatMode\}/,
  );
  assert.match(
    appTsx,
    /<LearnWorkspace[\s\S]*?onSelectDesktopChatMode=\{handleSelectDesktopChatMode\}/,
  );
});

test('University background study jobs route through runBackgroundStudyJob instead of duplicating streamChat', () => {
  const appTsx = readFileSync(resolve(WEB_DIR, 'src/App.tsx'), 'utf8');
  const streamChatCalls = [...appTsx.matchAll(/await\s+streamChat\s*\(/g)];
  assert.equal(
    streamChatCalls.length,
    2,
    'only the chat sender and runBackgroundStudyJob should call streamChat directly',
  );

  const runnerIdx = appTsx.indexOf('const runBackgroundStudyJob = useCallback(');
  assert.ok(runnerIdx >= 0, 'runBackgroundStudyJob must exist');

  for (const handler of [
    'handleGenerateStudyGuide',
    'handleGenerateQuiz',
    'handleGenerateFlashcards',
    'handleGenerateExplainer',
  ]) {
    const idx = appTsx.indexOf(`const ${handler} = useCallback(`);
    assert.ok(idx >= 0, `${handler} must exist`);
    assert.ok(
      idx > runnerIdx,
      `${handler} must be declared after runBackgroundStudyJob so the dependency is initialized`,
    );
    const end = appTsx.indexOf('\n  const ', idx + 20);
    const body = appTsx.slice(idx, end > idx ? end : undefined);
    assert.match(
      body,
      /await runBackgroundStudyJob\(\{/,
      `${handler} must dispatch through runBackgroundStudyJob`,
    );
    assert.doesNotMatch(
      body,
      /streamChat\(/,
      `${handler} must not keep a duplicate streaming implementation`,
    );
  }
});

test('university.css, learning.css, and study.css are split by sub-surface in styles.css before mobile-guard.css', () => {
  const stylesDir = resolve(WEB_DIR, 'src/styles');
  const manifest = readFileSync(resolve(WEB_DIR, 'src/styles.css'), 'utf8');
  const imports = [...manifest.matchAll(/^@import\s+['"]([^'"]+)['"]\s*;/gm)].map(
    (m) => m[1],
  );

  const expectedSubFiles = [
    './styles/university-courses.css',
    './styles/university-modals.css',
    './styles/learning-hub.css',
    './styles/learning-workspace.css',
    './styles/study-quizzes.css',
    './styles/study-explainers.css',
  ];

  const mobileGuardIdx = imports.indexOf('./styles/mobile-guard.css');
  assert.ok(mobileGuardIdx > 0, 'mobile-guard.css must be present in styles.css');

  for (const rel of expectedSubFiles) {
    const idx = imports.indexOf(rel);
    assert.ok(idx >= 0, `styles.css must import ${rel}`);
    assert.ok(idx < mobileGuardIdx, `${rel} must be imported before mobile-guard.css`);
    const filename = rel.replace('./styles/', '');
    assert.ok(existsSync(resolve(stylesDir, filename)), `${filename} must exist`);
  }

  for (const legacy of ['university.css', 'learning.css', 'study.css']) {
    assert.ok(
      !existsSync(resolve(stylesDir, legacy)),
      `Legacy monolith ${legacy} should be removed after split`,
    );
  }
});

test('university, learning, study, and knowledge-graph stylesheets use Botanical Paper tokens and full-width textbook rule', () => {
  const stylesDir = resolve(WEB_DIR, 'src/styles');
  const uniCourses = readFileSync(resolve(stylesDir, 'university-courses.css'), 'utf8');
  const learningWs = readFileSync(resolve(stylesDir, 'learning-workspace.css'), 'utf8');
  const studyQuizzes = readFileSync(resolve(stylesDir, 'study-quizzes.css'), 'utf8');
  const kgCss = readFileSync(resolve(stylesDir, 'knowledge-graph.css'), 'utf8');

  assert.match(uniCourses, /var\(--font-display\)/, 'university-courses.css must use Outfit display font');
  assert.match(uniCourses, /var\(--radius-lg\)/, 'university-courses.css must use 18px Botanical Paper card radius');
  assert.match(learningWs, /\.learn-ws-split\.is-textbook-full-width/, 'learning-workspace.css must define full-width textbook mode');
  assert.match(learningWs, /var\(--font-display\)/, 'learning-workspace.css must use Outfit display font');
  assert.match(studyQuizzes, /var\(--radius-lg\)/, 'study-quizzes.css must use Botanical Paper card radius');
  assert.match(kgCss, /var\(--radius-lg\)/, 'knowledge-graph.css must use Botanical Paper card radius');
});

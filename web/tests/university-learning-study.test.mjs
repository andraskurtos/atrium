import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveLearnWorkspaceChatLayout } from '../src/features/learning/learnHelpers.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_DIR = resolve(__dirname, '..');

test('resolveLearnWorkspaceChatLayout respects DesktopChatMode for textbook full-width vs sidecar chat', () => {
  assert.deepEqual(resolveLearnWorkspaceChatLayout('sidecar', false), {
    isSpotlightMode: false,
    isChatVisible: true,
    isTextbookFullWidth: false,
  });

  assert.deepEqual(resolveLearnWorkspaceChatLayout('spotlight', false), {
    isSpotlightMode: true,
    isChatVisible: false,
    isTextbookFullWidth: true,
  });

  assert.deepEqual(resolveLearnWorkspaceChatLayout('spotlight', true), {
    isSpotlightMode: true,
    isChatVisible: true,
    isTextbookFullWidth: false,
  });

  assert.deepEqual(resolveLearnWorkspaceChatLayout('studio', false), {
    isSpotlightMode: false,
    isChatVisible: true,
    isTextbookFullWidth: false,
  });
});

test('LearnWorkspace and App wire desktopChatMode and Cmd/Ctrl+Shift+J toggle for spotlight mode', () => {
  const learnWs = readFileSync(
    resolve(WEB_DIR, 'src/features/learning/LearnWorkspace.tsx'),
    'utf8',
  );
  assert.match(learnWs, /desktopChatMode\?:\s*DesktopChatMode/);
  assert.match(learnWs, /resolveLearnWorkspaceChatLayout\(/);
  assert.match(learnWs, /is-textbook-full-width/);

  const appTsx = readFileSync(resolve(WEB_DIR, 'src/App.tsx'), 'utf8');
  assert.match(
    appTsx,
    /<LearnWorkspace[\s\S]*?desktopChatMode=\{effectiveDesktopChatMode\}/,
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

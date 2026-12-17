import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCombinedStyles } from './helpers/readStyles.mjs';
import { LearnMobileHeader } from '../src/features/learning/LearnMobileHeader.ts';
import { buildLearnMobileSheetActions } from '../src/features/learning/learnMobileSheet.ts';
import { resolveLearnWorkspaceChatLayout } from '../src/features/learning/learnHelpers.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = resolve(__dirname, '..');

function readWebFile(relPath) {
  return readFileSync(resolve(WEB_ROOT, relPath), 'utf8');
}

function extractMediaBlock(css, query) {
  const queryIndex = css.indexOf(query);
  assert.ok(queryIndex >= 0, `expected media query ${query}`);
  const start = css.indexOf('{', queryIndex);
  let depth = 0;
  for (let i = start; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) return css.slice(start + 1, i);
    }
  }
  return '';
}

test('SSR: LearnMobileHeader renders compact two-row mobile header without goal pill or source chips', () => {
  const html = renderToStaticMarkup(
    createElement(LearnMobileHeader, {
      title: 'Binary Search and Divide & Conquer',
      stageLabel: 'Teaching',
      sessionReady: true,
      hasPages: true,
      scratchpadOpen: false,
      planDrawerOpen: true,
      completedPages: 2,
      totalPages: 5,
      onClose: () => {},
      onToggleScratchpad: () => {},
      onTogglePlan: () => {},
      onOpenOverflow: () => {},
    }),
  );

  assert.match(html, /class="learn-ws-mobile-bar"/);
  assert.match(html, /data-learn-mobile-header="compact"/);
  assert.match(html, /class="btn btn-ghost btn-compact learn-ws-mobile-back"/);
  assert.match(html, /aria-label="Exit Learn Mode"/);
  assert.match(html, />Back</);
  assert.match(html, /class="learn-ws-title learn-ws-mobile-title"/);
  assert.match(html, /Binary Search and Divide &amp; Conquer/);
  assert.match(html, /class="learn-stage-badge learn-ws-mobile-stage-badge"/);
  assert.match(html, />Teaching</);

  assert.match(html, /class="btn btn-icon-sm btn-outline learn-ws-mobile-scratchpad"/);
  assert.match(html, /aria-label="Scratchpad"/);
  assert.match(html, /class="btn btn-icon-sm btn-primary learn-ws-mobile-plan learn-ws-mobile-plan-btn"/);
  assert.match(html, /aria-label="Study Plan \(2\/5\)"/);
  assert.match(html, /class="learn-ws-mobile-plan-count mono-num">2\/5</);
  assert.match(html, /class="btn btn-ghost btn-icon-sm learn-ws-mobile-more"/);
  assert.match(html, /aria-label="Session options"/);
  assert.match(html, /aria-haspopup="dialog"/);

  assert.doesNotMatch(html, /learn-goal-pill/);
  assert.doesNotMatch(html, /learn-source-chip/);
  assert.doesNotMatch(html, /learn-ws-source-chips/);
  assert.doesNotMatch(html, />Scratchpad</);
  assert.doesNotMatch(html, />Study Plan</);
});

test('SSR: LearnMobileHeader hides Scratchpad and Study Plan until the session and pages exist', () => {
  const loadingHtml = renderToStaticMarkup(
    createElement(LearnMobileHeader, {
      title: 'Loading Learn Session…',
      stageLabel: null,
      sessionReady: false,
      hasPages: false,
      scratchpadOpen: false,
      planDrawerOpen: false,
      completedPages: 0,
      totalPages: 0,
      onClose: () => {},
      onToggleScratchpad: () => {},
      onTogglePlan: () => {},
      onOpenOverflow: () => {},
    }),
  );

  assert.match(loadingHtml, /Loading Learn Session…/);
  assert.doesNotMatch(loadingHtml, /learn-ws-mobile-scratchpad/);
  assert.doesNotMatch(loadingHtml, /learn-ws-mobile-plan/);
  assert.doesNotMatch(loadingHtml, /learn-stage-badge/);
  assert.match(loadingHtml, /learn-ws-mobile-more/);
});

test('buildLearnMobileSheetActions agrees with the resolved mobile layout and accurate chat visibility', () => {
  const desktopScratchpadLayout = resolveLearnWorkspaceChatLayout({
    desktopChatMode: 'sidecar',
    isScratchpadOpen: true,
  });
  const desktopActions = buildLearnMobileSheetActions({
    layout: desktopScratchpadLayout,
    allowWebSearch: true,
    enableWebSearch: true,
    streaming: false,
    onToggleWebSearch: () => {},
    onToggleTutorQa: () => {},
  });
  const tutorAction = desktopActions.find((a) => a.id === 'learn-mobile-tutor-qa');
  assert.ok(tutorAction);
  assert.equal(tutorAction.badge, 'Closed');
  assert.equal(tutorAction.description, 'Show Tutor Q&A');

  const mobileLayout = resolveLearnWorkspaceChatLayout({
    desktopChatMode: 'spotlight',
    isMobile: true,
  });
  const mobileActions = buildLearnMobileSheetActions({
    layout: mobileLayout,
    allowWebSearch: true,
    enableWebSearch: false,
    streaming: false,
    onToggleWebSearch: () => {},
    onToggleTutorQa: () => {},
  });
  assert.equal(mobileActions.some((a) => a.id === 'learn-mobile-tutor-qa'), false);
  assert.equal(mobileActions.length, 1);
});

test('CSS: compact mobile header is hidden on desktop and collapses desktop header controls at <=767px', () => {
  const css = readCombinedStyles(resolve(WEB_ROOT, 'src/styles.css'));
  const workspaceCss = readWebFile('src/styles/learning-workspace.css');

  assert.match(
    workspaceCss,
    /\.learn-ws-mobile-bar\s*\{[^}]*display:\s*none/s,
    'compact mobile bar must be hidden on desktop',
  );

  const mobileBlock = extractMediaBlock(workspaceCss, '@media (max-width: 767px)');
  assert.match(mobileBlock, /\.learn-ws-header\s*\{[^}]*flex-direction:\s*column/s);
  assert.match(
    mobileBlock,
    /\.learn-ws-header-left,\s*\.learn-ws-header-center,\s*\.learn-ws-header-right\s*\{[^}]*display:\s*none/s,
  );
  assert.match(
    mobileBlock,
    /\.learn-ws-header \.learn-goal-pill,\s*\.learn-ws-header \.learn-ws-source-chips\s*\{[^}]*display:\s*none/s,
    'goal pill and source chips must be hidden from the compact header',
  );
  assert.match(mobileBlock, /\.learn-ws-mobile-bar\s*\{[^}]*display:\s*flex/s);
  assert.match(mobileBlock, /\.learn-ws-mobile-title\s*\{[^}]*text-overflow:\s*ellipsis/s);
  assert.match(mobileBlock, /\.learn-mobile-switcher\s*\{[^}]*display:\s*grid/s);
  assert.match(mobileBlock, /\.learn-mobile-switcher\s*\{[^}]*width:\s*100%/s);

  assert.doesNotMatch(workspaceCss, /100vw/);
  assert.doesNotMatch(workspaceCss, /max-width:\s*900px|min-width:\s*901px/);
  assert.match(workspaceCss, /@media \(min-width: 768px\)/);
  assert.doesNotMatch(workspaceCss, /\.learn-ws-header\s*\{[^}]*height:\s*\d+px/s);
  assert.doesNotMatch(workspaceCss, /\.learn-ws-mobile-bar\s*\{[^}]*height:\s*\d+px/s);
  assert.doesNotMatch(workspaceCss, /\.learn-mobile-switcher\s*\{[^}]*height:\s*\d+px/s);
});

test('Learn mobile breakpoints align compact header, overflow actions, layout helper, and shared hook at 767px', () => {
  const workspaceCss = readWebFile('src/styles/learning-workspace.css');
  const mobileViewport = readWebFile('src/shared/lib/mobileViewport.ts');
  const mobileHook = readWebFile('src/shared/hooks/useIsMobileViewport.ts');
  const visualViewportHook = readWebFile('src/shared/hooks/useVisualViewport.ts');
  const visualViewportCss = readWebFile('src/styles/mobile-pager.css');
  const learnWs = readWebFile('src/features/learning/LearnWorkspace.tsx');

  assert.match(mobileViewport, /MOBILE_VIEWPORT_MEDIA_QUERY = '\(max-width: 767px\)'/);
  assert.match(mobileHook, /MOBILE_VIEWPORT_MEDIA_QUERY/);
  assert.match(visualViewportHook, /MOBILE_VIEWPORT_MEDIA_QUERY/);
  assert.match(visualViewportCss, /@media \(max-width: 767px\)/);
  assert.doesNotMatch(visualViewportCss, /max-width:\s*768px/);
  assert.match(workspaceCss, /@media \(max-width: 767px\)/);
  assert.match(learnWs, /const isMobileViewport = useIsMobileViewport\(\);/);
  assert.match(learnWs, /isMobile: isMobileViewport/);
  assert.match(learnWs, /isScratchpadOpen: scratchpadOpen && !isMobileViewport/);
  assert.doesNotMatch(learnWs, /isMobileScratchpad/);
  assert.doesNotMatch(learnWs, /window\.matchMedia\('\(max-width: 767px\)'\)/);
  assert.doesNotMatch(learnWs, /window\.innerWidth < (?:767|768|900)/);
});

test('Source guard: LearnWorkspace wires compact mobile header, overflow sheet controls, and slim switcher', () => {
  const ws = readWebFile('src/features/learning/LearnWorkspace.tsx');
  const mobileHeader = readWebFile('src/features/learning/LearnMobileHeader.ts');
  const overflowSheet = readWebFile('src/features/learning/LearnMobileOverflowSheet.tsx');
  const mobileSheet = readWebFile('src/features/learning/learnMobileSheet.ts');

  assert.match(ws, /import \{ LearnMobileHeader \} from '\.\/LearnMobileHeader';/);
  assert.match(ws, /<LearnMobileHeader/);
  assert.match(ws, /<LearnMobileHeader[\s\S]{0,900}?onClose=\{onClose\}/);
  assert.match(ws, /<LearnMobileHeader[\s\S]{0,1200}?onToggleScratchpad=\{\(\) => setScratchpadOpen\(\(prev\) => !prev\)\}/);
  assert.match(ws, /<LearnMobileHeader[\s\S]{0,1400}?onTogglePlan=\{\(\) => setPlanDrawerOpen\(\(prev\) => !prev\)\}/);
  assert.match(ws, /<LearnMobileHeader[\s\S]{0,1600}?onOpenOverflow=\{\(\) => setMobileActionsOpen\(true\)\}/);
  assert.match(ws, /const \[mobileActionsOpen, setMobileActionsOpen\] = useState\(false\);/);
  assert.match(ws, /<LearnMobileOverflowSheet/);

  // Existing desktop header controls (tickets 89/93) remain intact.
  assert.match(ws, /className=\{`btn btn-compact \$\{scratchpadOpen \? 'btn-primary' : 'btn-outline'\}`\}/);
  assert.match(ws, /className=\{`btn btn-compact \$\{planDrawerOpen \? 'btn-primary' : 'btn-outline'\}`\}/);
  assert.match(ws, /className=\{`btn btn-xs \$\{enableWebSearch \? 'btn-primary' : 'btn-outline'\}`\}/);
  assert.match(ws, /className=\{`btn btn-xs \$\{chatLayout\.isChatVisible \? 'btn-primary' : 'btn-outline'\}`\}/);

  // Shared primitives are reused: action sheet + segmented switcher.
  assert.match(overflowSheet, /import \{ MobileActionSheet \} from '\.\.\/\.\.\/shared\/components\/MobileActionSheet';/);
  assert.match(overflowSheet, /<MobileActionSheet/);
  assert.match(ws, /<LearnMobileOverflowSheet[\s\S]*?isOpen=\{mobileActionsOpen\}[\s\S]*?onClose=\{\(\) => setMobileActionsOpen\(false\)\}/);
  assert.match(ws, /<SegmentedToggle[\s\S]*?className="learn-mobile-switcher"/);
  assert.match(ws, /buildLearnMobileSheetActions\(/);

  assert.match(overflowSheet, /learn-mobile-sheet-body/);
  assert.match(overflowSheet, /learn-mobile-model-select/);
  assert.match(overflowSheet, /models\.map/);
  assert.match(overflowSheet, /goalPillLabel/);
  assert.match(overflowSheet, /sourceChips\.map/);
  assert.match(overflowSheet, /learn-ws-source-chips/);
  assert.match(overflowSheet, /learn-goal-pill/);

  assert.match(mobileSheet, /export function buildLearnMobileSheetActions/);
  assert.match(mobileSheet, /input\.layout\.isMobile/);
  assert.match(mobileSheet, /allowWebSearch/);
  assert.match(mobileSheet, /Tutor Q&A Spotlight/);
  assert.match(mobileSheet, /isChatVisible/);

  // Compact header component itself never renders goal pill or source chips.
  assert.doesNotMatch(mobileHeader, /learn-goal-pill/);
  assert.doesNotMatch(mobileHeader, /learn-source-chip/);
  assert.doesNotMatch(mobileHeader, /learn-ws-source-chips/);
  // Only one page heading: compact mobile title is not a duplicate <h1>.
  assert.doesNotMatch(mobileHeader, /'h1'/);
});

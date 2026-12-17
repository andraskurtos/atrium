import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCombinedStyles } from './helpers/readStyles.mjs';
import { LearnMobileHeader } from '../src/features/learning/LearnMobileHeader.ts';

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

test('CSS: compact mobile header is hidden on desktop and collapses desktop header controls at <=900px', () => {
  const css = readCombinedStyles(resolve(WEB_ROOT, 'src/styles.css'));
  const workspaceCss = readWebFile('src/styles/learning-workspace.css');

  assert.match(
    workspaceCss,
    /\.learn-ws-mobile-bar\s*\{[^}]*display:\s*none/s,
    'compact mobile bar must be hidden on desktop',
  );

  const mobileBlock = extractMediaBlock(css, '@media (max-width: 900px)');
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
  assert.doesNotMatch(workspaceCss, /\.learn-ws-header\s*\{[^}]*height:\s*\d+px/s);
  assert.doesNotMatch(workspaceCss, /\.learn-ws-mobile-bar\s*\{[^}]*height:\s*\d+px/s);
  assert.doesNotMatch(workspaceCss, /\.learn-mobile-switcher\s*\{[^}]*height:\s*\d+px/s);
});

test('Source guard: LearnWorkspace wires compact mobile header, overflow sheet controls, and slim switcher', () => {
  const ws = readWebFile('src/features/learning/LearnWorkspace.tsx');
  const mobileHeader = readWebFile('src/features/learning/LearnMobileHeader.ts');

  assert.match(ws, /import \{ LearnMobileHeader \} from '\.\/LearnMobileHeader';/);
  assert.match(ws, /import \{ MobileActionSheet, type ActionSheetItem \} from '\.\.\/\.\.\/shared\/components\/MobileActionSheet';/);
  assert.match(ws, /<LearnMobileHeader/);
  assert.match(ws, /<LearnMobileHeader[\s\S]{0,900}?onClose=\{onClose\}/);
  assert.match(ws, /<LearnMobileHeader[\s\S]{0,1200}?onToggleScratchpad=\{\(\) => setScratchpadOpen\(\(prev\) => !prev\)\}/);
  assert.match(ws, /<LearnMobileHeader[\s\S]{0,1400}?onTogglePlan=\{\(\) => setPlanDrawerOpen\(\(prev\) => !prev\)\}/);
  assert.match(ws, /<LearnMobileHeader[\s\S]{0,1600}?onOpenOverflow=\{\(\) => setMobileActionsOpen\(true\)\}/);
  assert.match(ws, /const \[mobileActionsOpen, setMobileActionsOpen\] = useState\(false\);/);

  // Existing desktop header controls (tickets 89/93) remain intact.
  assert.match(ws, /className=\{`btn btn-compact \$\{scratchpadOpen \? 'btn-primary' : 'btn-outline'\}`\}/);
  assert.match(ws, /className=\{`btn btn-compact \$\{planDrawerOpen \? 'btn-primary' : 'btn-outline'\}`\}/);
  assert.match(ws, /className=\{`btn btn-xs \$\{enableWebSearch \? 'btn-primary' : 'btn-outline'\}`\}/);
  assert.match(ws, /className=\{`btn btn-xs \$\{chatLayout\.isChatVisible \? 'btn-primary' : 'btn-outline'\}`\}/);

  // Shared primitives are reused: action sheet + segmented switcher.
  assert.match(ws, /<MobileActionSheet[\s\S]*?isOpen=\{mobileActionsOpen\}[\s\S]*?onClose=\{\(\) => setMobileActionsOpen\(false\)\}/);
  assert.match(ws, /<SegmentedToggle[\s\S]*?className="learn-mobile-switcher"/);

  const sheetTag = ws.match(/<MobileActionSheet[\s\S]*?<\/MobileActionSheet>/)?.[0] ?? '';
  assert.ok(sheetTag, 'LearnWorkspace must render the mobile action sheet');
  assert.match(sheetTag, /learn-mobile-sheet-body/);
  assert.match(sheetTag, /learn-mobile-model-select/);
  assert.match(sheetTag, /models\.map/);
  assert.match(sheetTag, /goalPillLabel/);
  assert.match(sheetTag, /sourceChips\.map/);
  assert.match(sheetTag, /learn-ws-source-chips/);
  assert.match(sheetTag, /learn-goal-pill/);

  const sheetActions = ws.match(/const learnMobileSheetActions[\s\S]*?\n  return \(/)?.[0] ?? '';
  assert.ok(sheetActions, 'LearnWorkspace must build mobile sheet actions');
  assert.match(sheetActions, /enableWebSearch/);
  assert.match(sheetActions, /setEnableWebSearch/);
  assert.match(sheetActions, /session\.scope\.allowWebSearch/);
  assert.match(sheetActions, /chatLayout\.isSpotlightMode/);
  assert.match(sheetActions, /setSpotlightChatOpen/);
  assert.match(sheetActions, /setSidecarOpen/);
  assert.match(sheetActions, /!chatLayout\.isMobile/);

  // Compact header component itself never renders goal pill or source chips.
  assert.doesNotMatch(mobileHeader, /learn-goal-pill/);
  assert.doesNotMatch(mobileHeader, /learn-source-chip/);
  assert.doesNotMatch(mobileHeader, /learn-ws-source-chips/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SplitPane, SplitView } from '../src/shared/components/SplitView.ts';
import { readCombinedStyles } from './helpers/readStyles.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = resolve(__dirname, '..');

function readWeb(relPath) {
  return readFileSync(resolve(WEB_ROOT, relPath), 'utf8');
}

function render(node) {
  return renderToStaticMarkup(node);
}

const noop = () => {};

test('SplitView renders a single primary slot with no split chrome when no pane is given', () => {
  const html = render(
    createElement(
      SplitView,
      { pane: null },
      createElement('div', { className: 'primary-slot' }, 'Primary content'),
    ),
  );

  assert.match(html, /class="split-view"/);
  assert.doesNotMatch(html, /is-split/);
  assert.doesNotMatch(html, /data-split-side/);
  assert.doesNotMatch(html, /split-pane/);
  assert.match(html, /Primary content/);
});

test('SplitView renders two proportional slots with the pane on the requested side', () => {
  const pane = createElement(SplitPane, { title: 'Reference pane' }, 'Pane body');

  const rightHtml = render(
    createElement(
      SplitView,
      { pane, side: 'right' },
      createElement('div', null, 'Primary content'),
    ),
  );
  assert.match(rightHtml, /class="split-view is-split"/);
  assert.match(rightHtml, /data-split-side="right"/);
  assert.ok(rightHtml.indexOf('Primary content') < rightHtml.indexOf('Reference pane'));
  assert.match(rightHtml, /aria-label="Reference pane"/);
  assert.match(rightHtml, /class="split-pane"/);

  const leftHtml = render(
    createElement(
      SplitView,
      { pane, side: 'left' },
      createElement('div', null, 'Primary content'),
    ),
  );
  assert.match(leftHtml, /data-split-side="left"/);
  assert.ok(leftHtml.indexOf('Reference pane') < leftHtml.indexOf('Primary content'));
});

test('SplitPane exposes title, subtitle, actions, swap and close chrome when handlers are provided', () => {
  const html = render(
    createElement(
      SplitPane,
      {
        title: 'lecture.pdf',
        subtitle: 'PDF · Page 3',
        actions: createElement('button', { type: 'button' }, 'Download'),
        onSwap: noop,
        onClose: noop,
        backAriaLabel: 'Back to note',
      },
      'Pane body',
    ),
  );

  assert.match(html, /class="split-pane-header"/);
  assert.match(html, /class="split-pane-name"[^>]*>lecture\.pdf</);
  assert.match(html, /class="meta-text">PDF · Page 3</);
  assert.match(html, /class="split-pane-actions"/);
  assert.match(html, />Download</);
  assert.match(html, /class="btn btn-ghost btn-xs split-pane-swap-btn"/);
  assert.match(html, /aria-label="Swap sides"/);
  assert.match(html, /class="btn btn-ghost btn-xs split-pane-close-desktop"/);
  assert.match(html, /aria-label="Close split view"/);
  assert.match(html, /class="split-pane-body">Pane body</);
});

test('SplitPane renders the mobile Back button with the configured label and hides optional actions', () => {
  const html = render(
    createElement(
      SplitPane,
      {
        title: 'Note',
        onClose: noop,
        backAriaLabel: 'Back to note',
      },
      'Body',
    ),
  );

  assert.match(html, /class="btn btn-ghost btn-xs split-pane-mobile-back"/);
  assert.match(html, /aria-label="Back to note"/);
  assert.match(html, />Back</);
  assert.doesNotMatch(html, /split-pane-swap-btn/);
  assert.match(html, /split-pane-close-desktop/);

  const swapOnly = render(
    createElement(SplitPane, { title: 'Swap only', onSwap: noop }, 'Body'),
  );
  assert.match(swapOnly, /split-pane-swap-btn/);
  assert.doesNotMatch(swapOnly, /split-pane-close-desktop/);
  assert.doesNotMatch(swapOnly, /split-pane-mobile-back/);

  const readOnly = render(
    createElement(SplitPane, { title: 'Read only' }, 'Body'),
  );
  assert.doesNotMatch(readOnly, /split-pane-mobile-back/);
  assert.doesNotMatch(readOnly, /split-pane-swap-btn/);
  assert.doesNotMatch(readOnly, /split-pane-close-desktop/);
});

test('Notes usage renders the PDF and note panes through the shared SplitView and SplitPane', () => {
  const pdfPane = createElement(
    SplitPane,
    {
      title: 'lecture.pdf',
      subtitle: 'PDF · Page 12 · 1.2 MB',
      actions: createElement('button', { type: 'button', className: 'btn btn-ghost btn-xs' }, 'Download'),
      onSwap: noop,
      onClose: noop,
      backAriaLabel: 'Back to note',
    },
    createElement('iframe', { className: 'notes-split-pdf-frame', title: 'lecture.pdf' }),
  );
  const html = render(
    createElement(
      SplitView,
      { pane: pdfPane, side: 'left' },
      createElement('div', { className: 'notes-canvas-scroll' }, 'Editor'),
    ),
  );

  assert.match(html, /class="split-view is-split"/);
  assert.match(html, /data-split-side="left"/);
  assert.match(html, /class="notes-split-pdf-frame"/);
  assert.match(html, />Download</);
  assert.ok(html.indexOf('lecture.pdf') < html.indexOf('Editor'));

  const notesPage = readWeb('src/features/notes/NotesPage.tsx');
  assert.match(notesPage, /import \{ SplitView \} from '\.\.\/\.\.\/shared\/components\/SplitView';/);
  assert.match(notesPage, /<SplitView\b/);
  assert.match(notesPage, /pane=\{splitPaneNode\}/);
  assert.match(notesPage, /side=\{splitSide\}/);
  assert.doesNotMatch(notesPage, /notes-main-area/);

  const splitPanes = readWeb('src/features/notes/SplitPanes.tsx');
  assert.match(splitPanes, /import \{ SplitPane \} from '\.\.\/\.\.\/shared\/components\/SplitView';/);
  assert.match(splitPanes, /<SplitPane\b/);
  assert.doesNotMatch(splitPanes, /function PaneChrome\(/);
  assert.doesNotMatch(splitPanes, /notes-split-pane/);
  assert.doesNotMatch(splitPanes, /notes-split-mobile-back/);
  assert.doesNotMatch(splitPanes, /notes-split-swap-btn/);
  assert.doesNotMatch(splitPanes, /notes-split-close-desktop/);
});

test('SSR: shared icon glyph data is centralized for TSX and SSR-safe components', () => {
  const glyphsSrc = readWeb('src/shared/components/iconGlyphs.ts');
  const splitViewSrc = readWeb('src/shared/components/SplitView.ts');
  const mobileHeaderSrc = readWeb('src/features/learning/LearnMobileHeader.ts');
  const iconsSrc = readWeb('src/shared/components/Icons.tsx');

  assert.match(glyphsSrc, /export const ICON_GLYPHS/);
  assert.match(glyphsSrc, /export function createIconElement/);
  assert.match(splitViewSrc, /import \{ createIconElement \} from '\.\/iconGlyphs\.ts';/);
  assert.match(splitViewSrc, /createIconElement\('arrowLeft'\)/);
  assert.match(mobileHeaderSrc, /createIconElement\('chevronLeft'/);
  assert.match(mobileHeaderSrc, /createIconElement\('pencil'/);
  assert.match(mobileHeaderSrc, /createIconElement\('moreHorizontal'/);
  assert.match(mobileHeaderSrc, /createIconElement\('cards'/);
  assert.match(iconsSrc, /createIconElement\('arrowLeft'/);
  assert.match(iconsSrc, /createIconElement\('chevronLeft'/);
  assert.match(iconsSrc, /createIconElement\('pencil'/);
  assert.match(iconsSrc, /createIconElement\('moreHorizontal'/);

  const pathMarkers = [
    'M12.75 8H3.25M7 4.25L3.25 8L7 11.75',
    'M9.75 3.75L5.5 8L9.75 12.25',
    'M12 20h9',
    'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z',
  ];
  for (const marker of pathMarkers) {
    for (const [label, src] of [
      ['SplitView.ts', splitViewSrc],
      ['LearnMobileHeader.ts', mobileHeaderSrc],
      ['Icons.tsx', iconsSrc],
    ]) {
      assert.ok(
        !src.includes(marker),
        `${label} must not duplicate glyph path data owned by iconGlyphs.ts`,
      );
    }
  }
  assert.doesNotMatch(splitViewSrc, /createElement\('path'\s*,\s*\{\s*d:/);
  assert.doesNotMatch(mobileHeaderSrc, /createElement\('(?:path|circle|rect)'/);
});

test('shared split CSS owns layout and pane chrome, uses tokens only, and leaves no stale notes split CSS', () => {
  const stylesManifest = readWeb('src/styles.css');
  const imports = [...stylesManifest.matchAll(/^@import\s+['"]([^'"]+)['"]\s*;/gm)].map((m) => m[1]);
  assert.equal(imports[imports.length - 1], './styles/mobile-guard.css');
  assert.ok(imports.includes('./styles/split-view.css'));
  assert.ok(
    imports.indexOf('./styles/split-view.css') < imports.indexOf('./styles/mobile-guard.css'),
    'split-view.css must load before mobile-guard.css',
  );

  const splitCss = readWeb('src/styles/split-view.css');
  const stripped = splitCss.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(stripped, /#[0-9a-fA-F]{3,8}\b/, 'no hardcoded hex colors');
  assert.doesNotMatch(stripped, /\b(?:rgb|rgba|hsl|hsla)\(/, 'no raw color functions');
  assert.match(splitCss, /\.split-view\s*\{[^}]*display:\s*flex/s);
  assert.match(splitCss, /\.split-pane\s*\{[^}]*display:\s*flex/s);
  assert.match(splitCss, /\.split-pane-mobile-back\s*\{[^}]*display:\s*none/s);
  assert.match(
    splitCss,
    /@media\s*\(max-width:\s*767px\)[\s\S]*?\.split-view\s*\{[^}]*position:\s*relative/s,
  );
  assert.match(
    splitCss,
    /@media\s*\(max-width:\s*767px\)[\s\S]*?\.split-pane\s*\{[^}]*position:\s*absolute[^}]*inset:\s*0/s,
  );
  assert.match(
    splitCss,
    /@media\s*\(max-width:\s*767px\)[\s\S]*?\.split-pane-swap-btn,\s*\n?\s*\.split-pane-close-desktop\s*\{[^}]*display:\s*none/s,
  );
  assert.match(
    splitCss,
    /@media\s*\(max-width:\s*767px\)[\s\S]*?\.split-pane-mobile-back\s*\{[^}]*display:\s*inline-flex/s,
  );

  const notesLayout = readWeb('src/styles/notes-layout.css');
  assert.doesNotMatch(notesLayout, /\.notes-main-area\b/);
  assert.doesNotMatch(notesLayout, /\.notes-split-pane\b/);
  assert.doesNotMatch(notesLayout, /\.notes-split-mobile-back\b/);
  assert.doesNotMatch(notesLayout, /\.notes-split-swap-btn\b/);
  assert.doesNotMatch(notesLayout, /\.notes-split-close-desktop\b/);
  assert.match(notesLayout, /\.notes-split-pdf-frame\b/);

  const notesEditor = readWeb('src/styles/notes-editor.css');
  assert.doesNotMatch(notesEditor, /\.notes-split-mobile-back\b/);
  assert.doesNotMatch(notesEditor, /\.notes-split-swap-btn\b/);
  assert.doesNotMatch(notesEditor, /\.notes-split-close-desktop\b/);

  const combined = readCombinedStyles(resolve(WEB_ROOT, 'src/styles.css'));
  assert.match(combined, /\.split-pane\s*\{/);
});

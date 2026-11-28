import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeVisualViewportState,
  isEditableElement,
} from '../src/lib/mobileViewport.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = resolve(__dirname, '..');

function readWebFile(relPath) {
  return readFileSync(resolve(WEB_ROOT, relPath), 'utf8');
}

test('Task 1: isEditableElement identifies form fields and contentEditable nodes only', () => {
  assert.equal(isEditableElement({ tagName: 'INPUT' }), true);
  assert.equal(isEditableElement({ tagName: 'textarea' }), true);
  assert.equal(isEditableElement({ tagName: 'SELECT' }), true);
  assert.equal(
    isEditableElement({ tagName: 'DIV', isContentEditable: true }),
    true,
  );
  assert.equal(isEditableElement({ tagName: 'BUTTON' }), false);
  assert.equal(isEditableElement({ tagName: 'DIV', isContentEditable: false }), false);
  assert.equal(isEditableElement(null), false);
  assert.equal(isEditableElement(undefined), false);
});

test('Task 1: computeVisualViewportState handles desktop, URL bar collapse, and virtual keyboard', () => {
  assert.deepEqual(
    computeVisualViewportState({
      layoutHeight: 900,
      visualHeight: 900,
      isMobile: false,
      activeElementEditable: true,
    }),
    { appHeightPx: null, isKeyboardOpen: false },
  );

  // Normal mobile URL-bar collapse (delta <= 120, not editable)
  assert.deepEqual(
    computeVisualViewportState({
      layoutHeight: 844,
      visualHeight: 790,
      isMobile: true,
      activeElementEditable: false,
    }),
    { appHeightPx: 790, isKeyboardOpen: false },
  );

  // Virtual keyboard open (delta > 120 and editable element focused)
  assert.deepEqual(
    computeVisualViewportState({
      layoutHeight: 844,
      visualHeight: 510,
      isMobile: true,
      activeElementEditable: true,
    }),
    { appHeightPx: 510, isKeyboardOpen: true },
  );

  // Viewport shrink without focused editable element must not falsely report keyboard open
  assert.deepEqual(
    computeVisualViewportState({
      layoutHeight: 844,
      visualHeight: 600,
      isMobile: true,
      activeElementEditable: false,
    }),
    { appHeightPx: 600, isKeyboardOpen: false },
  );
});

test('Task 1: web/index.html configures non-zooming PWA viewport and standalone meta tags', () => {
  const html = readWebFile('index.html');
  assert.match(html, /maximum-scale=1\.0/);
  assert.match(html, /user-scalable=no/);
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /interactive-widget=resizes-content/);
  assert.match(html, /name="apple-mobile-web-app-capable"\s+content="yes"/);
  assert.match(html, /name="mobile-web-app-capable"\s+content="yes"/);
});

test('Task 1: styles.css enforces anti-zoom, overscroll containment, and locked mobile app-frame', () => {
  const css = readWebFile('src/styles.css');
  assert.match(css, /--app-height:\s*100dvh/);
  assert.match(css, /touch-action:\s*manipulation/);
  assert.match(css, /overscroll-behavior:\s*none/);
  assert.match(
    css,
    /dialog:modal\s*\{[^}]*overscroll-behavior:\s*contain/s,
  );
  assert.match(
    css,
    /dialog::backdrop\s*\{[^}]*overflow:\s*hidden[^}]*overscroll-behavior:\s*contain/s,
  );
  assert.match(
    css,
    /@media\s*\(max-width:\s*767px\)[\s\S]*?font-size:\s*16px/s,
  );
  assert.match(css, /\.app-view-pane/);
  assert.match(css, /data-keyboard-open='true'/);
});

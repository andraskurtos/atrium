import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  addInkPage,
  createEmptyInkDocument,
  deleteInkPage,
  eraseStrokesAtPoint,
  extractSketchIdFromPreviewUrl,
  hitTestStroke,
  isInkDocumentEmpty,
  parseInkDocument,
  renderInkPageToCanvas,
  serializeInkDocument,
  simplifyStrokePoints,
} from '../src/features/notes/inkEngine.ts';
import { sanitizeMarkdownUrl } from '../src/features/notes/markdownUtils.ts';
import { readCombinedStyles } from './helpers/readStyles.mjs';

test('createEmptyInkDocument creates landscape and portrait presets', () => {
  const landscape = createEmptyInkDocument('dots', 'landscape');
  assert.equal(landscape.version, 1);
  assert.equal(landscape.activePageIndex, 0);
  assert.equal(landscape.pages.length, 1);
  assert.equal(landscape.pages[0].width, 1200);
  assert.equal(landscape.pages[0].height, 900);
  assert.equal(landscape.pages[0].paper, 'dots');
  assert.deepEqual(landscape.pages[0].strokes, []);
  assert.equal(isInkDocumentEmpty(landscape), true);

  const portrait = createEmptyInkDocument('ruled', 'portrait');
  assert.equal(portrait.pages[0].width, 1200);
  assert.equal(portrait.pages[0].height, 1550);
  assert.equal(portrait.pages[0].paper, 'ruled');
});

test('parseInkDocument falls back gracefully on empty, corrupt, and invalid JSON', () => {
  for (const input of [null, undefined, '', '   ', '{not json', '[]', '{"version":2,"pages":[]}']) {
    const doc = parseInkDocument(input, 'grid', 'portrait');
    assert.equal(doc.version, 1);
    assert.equal(doc.activePageIndex, 0);
    assert.equal(doc.pages.length, 1);
    assert.equal(doc.pages[0].paper, 'grid');
    assert.equal(doc.pages[0].height, 1550);
  }

  const clamped = parseInkDocument(
    JSON.stringify({
      version: 1,
      activePageIndex: 99,
      pages: [
        {
          id: 'p1',
          width: -10,
          height: 999999,
          paper: 'unknown',
          strokes: [
            {
              id: 's1',
              tool: 'pen',
              color: 'ink',
              size: 4,
              opacity: 1.5,
              points: [{ x: 10, y: 20, p: 2.5 }],
            },
            { invalid: true },
          ],
        },
      ],
    }),
    'dots',
  );

  assert.equal(clamped.activePageIndex, 0);
  assert.equal(clamped.pages[0].paper, 'dots');
  assert.ok(clamped.pages[0].width >= 200);
  assert.ok(clamped.pages[0].height <= 4000);
  assert.equal(clamped.pages[0].strokes.length, 1);
  assert.equal(clamped.pages[0].strokes[0].opacity, 1);
  assert.equal(clamped.pages[0].strokes[0].points[0].p, 1);
});

test('serializeInkDocument rounds coordinates to 1 decimal and pressures to 2 decimals', () => {
  const doc = createEmptyInkDocument('blank');
  doc.pages[0].strokes.push({
    id: 's1',
    tool: 'pen',
    color: 'ink',
    size: 4,
    opacity: 1,
    points: [
      { x: 12.3456, y: 78.9876, p: 0.4567 },
      { x: 15.111, y: 80.249, p: 0.999 },
    ],
  });

  const parsed = JSON.parse(serializeInkDocument(doc));
  assert.deepEqual(parsed.pages[0].strokes[0].points, [
    { x: 12.3, y: 79, p: 0.46 },
    { x: 15.1, y: 80.2, p: 1 },
  ]);
  assert.equal(isInkDocumentEmpty(doc), false);
});

test('simplifyStrokePoints deduplicates near-identical samples while keeping endpoints', () => {
  const pts = [
    { x: 0, y: 0, p: 0.5 },
    { x: 0.5, y: 0.5, p: 0.5 },
    { x: 1.0, y: 0.8, p: 0.5 },
    { x: 10, y: 10, p: 0.7 },
    { x: 10.3, y: 10.4, p: 0.8 },
  ];
  const simplified = simplifyStrokePoints(pts, 2);
  assert.deepEqual(simplified, [
    { x: 0, y: 0, p: 0.5 },
    { x: 10, y: 10, p: 0.7 },
    { x: 10.3, y: 10.4, p: 0.8 },
  ]);
});

test('hitTestStroke and eraseStrokesAtPoint remove only intersected strokes', () => {
  const hitStroke = {
    id: 'hit',
    tool: 'pen',
    color: 'ink',
    size: 4,
    opacity: 1,
    points: [
      { x: 0, y: 0, p: 0.5 },
      { x: 100, y: 0, p: 0.5 },
    ],
  };
  const missStroke = {
    id: 'miss',
    tool: 'pen',
    color: '#2563eb',
    size: 4,
    opacity: 1,
    points: [
      { x: 0, y: 100, p: 0.5 },
      { x: 100, y: 100, p: 0.5 },
    ],
  };
  const dotStroke = {
    id: 'dot',
    tool: 'pen',
    color: 'ink',
    size: 6,
    opacity: 1,
    points: [{ x: 200, y: 200, p: 0.5 }],
  };

  assert.equal(hitTestStroke(hitStroke, 50, 8, 10), true);
  assert.equal(hitTestStroke(hitStroke, 50, 40, 10), false);
  assert.equal(hitTestStroke(dotStroke, 205, 205, 8), true);

  const erased = eraseStrokesAtPoint([hitStroke, missStroke, dotStroke], 50, 5, 10);
  assert.equal(erased.removedCount, 1);
  assert.deepEqual(
    erased.strokes.map((s) => s.id),
    ['miss', 'dot'],
  );
});

test('addInkPage and deleteInkPage maintain valid page bounds and never delete the last page', () => {
  let doc = createEmptyInkDocument('dots', 'portrait');
  doc.pages[0].strokes.push({
    id: 's1',
    tool: 'pen',
    color: 'ink',
    size: 4,
    opacity: 1,
    points: [{ x: 10, y: 10, p: 0.5 }],
  });

  doc = addInkPage(doc, 'grid');
  assert.equal(doc.pages.length, 2);
  assert.equal(doc.activePageIndex, 1);
  assert.equal(doc.pages[1].paper, 'grid');
  assert.equal(doc.pages[1].height, 1550);

  doc = deleteInkPage(doc, 1);
  assert.equal(doc.pages.length, 1);
  assert.equal(doc.activePageIndex, 0);
  assert.equal(doc.pages[0].strokes.length, 1);

  // Deleting the only remaining page clears its strokes instead of removing it
  doc = deleteInkPage(doc, 0);
  assert.equal(doc.pages.length, 1);
  assert.equal(doc.activePageIndex, 0);
  assert.equal(doc.pages[0].strokes.length, 0);
});

test('extractSketchIdFromPreviewUrl strictly matches internal sketch preview URLs', () => {
  const validId = '123e4567-e89b-12d3-a456-426614174000';
  assert.equal(
    extractSketchIdFromPreviewUrl(`/api/notes/sketches/${validId}/preview`),
    validId,
  );
  assert.equal(
    extractSketchIdFromPreviewUrl(`/api/notes/sketches/${validId}/preview?v=1734100000`),
    validId,
  );
  assert.equal(
    extractSketchIdFromPreviewUrl(`/api/notes/sketches/${validId}/preview/extra`),
    null,
  );
  assert.equal(
    extractSketchIdFromPreviewUrl('/api/notes/sketches/not-a-uuid/preview'),
    null,
  );
  assert.equal(
    extractSketchIdFromPreviewUrl(`/api/attachments/${validId}`),
    null,
  );
  assert.equal(
    extractSketchIdFromPreviewUrl(`https://evil.example/api/notes/sketches/${validId}/preview`),
    null,
  );

  // sanitizeMarkdownUrl should also allow valid sketch preview URLs for images
  assert.equal(
    sanitizeMarkdownUrl(`/api/notes/sketches/${validId}/preview?v=1`, 'image'),
    `/api/notes/sketches/${validId}/preview?v=1`,
  );
  assert.equal(
    sanitizeMarkdownUrl(`/api/notes/sketches/${validId}/preview?v=1`, 'link'),
    null,
  );
});

test('renderInkPageToCanvas with transparentBackground preserves existing canvas content (never calls clearRect)', () => {
  let clearRectCalls = 0;
  let fillRectCalls = 0;
  let strokeCalls = 0;

  const mockCtx = {
    globalAlpha: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    lineWidth: 1,
    strokeStyle: '',
    fillStyle: '',
    save() {},
    restore() {},
    clearRect() {
      clearRectCalls += 1;
    },
    fillRect() {
      fillRectCalls += 1;
    },
    beginPath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    arc() {},
    fill() {},
    stroke() {
      strokeCalls += 1;
    },
  };

  const doc = createEmptyInkDocument('blank');
  doc.pages[0].strokes.push({
    id: 'live-1',
    tool: 'pen',
    color: 'ink',
    size: 4,
    opacity: 1,
    points: [
      { x: 10, y: 10, p: 0.5 },
      { x: 40, y: 40, p: 0.6 },
    ],
  });

  renderInkPageToCanvas(mockCtx, doc.pages[0], {
    theme: 'dark',
    transparentBackground: true,
  });

  assert.equal(clearRectCalls, 0, 'transparentBackground must not clear existing offscreen strokes');
  assert.equal(fillRectCalls, 0, 'transparentBackground must not paint opaque background');
  assert.ok(strokeCalls > 0, 'stroke should still be rendered');
});

test('InkCanvas, NotesPage, LearnWorkspace, and CSS enforce Milestone 4A review invariants', () => {
  const webRoot = path.resolve(import.meta.dirname, '..');
  const inkCanvasSrc = fs.readFileSync(
    path.join(webRoot, 'src/features/notes/InkCanvas.tsx'),
    'utf8',
  );
  const notesPageSrc = fs.readFileSync(
    path.join(webRoot, 'src/features/notes/NotesPage.tsx'),
    'utf8',
  );
  const learnWsSrc = fs.readFileSync(
    path.join(webRoot, 'src/features/learning/LearnWorkspace.tsx'),
    'utf8',
  );
  const scratchpadDialogSrc = fs.readFileSync(
    path.join(webRoot, 'src/features/learning/LearnScratchpadMobileDialog.tsx'),
    'utf8',
  );
  const stylesSrc = readCombinedStyles(path.join(webRoot, 'src/styles.css'));

  // Critical #1: InkCanvas draws live stroke directly with drawInkStroke (never wipes offscreen blit)
  assert.match(inkCanvasSrc, /drawInkStroke\(\s*visCtx,\s*live/);
  // Important #7: InkCanvas resolves explicit --text-light/--text-dark and --surface-light/--surface-dark tokens
  assert.match(inkCanvasSrc, /`--text-\$\{resolvedTheme\}`/);
  assert.match(inkCanvasSrc, /`--surface-\$\{resolvedTheme\}`/);
  // Important #6: No side-effect calls to setRedoStack/setUndoStack inside setUndoStack/setRedoStack updaters
  assert.doesNotMatch(inkCanvasSrc, /setUndoStack\(\(prev\) => \{[\s\S]*?setRedoStack\(/);
  assert.doesNotMatch(inkCanvasSrc, /setRedoStack\(\(prev\) => \{[\s\S]*?setUndoStack\(/);

  // Critical #2: Handwritten load effect depends on primitive fields, not [activeNote, ...]
  assert.doesNotMatch(
    notesPageSrc,
    /getNoteSketch\(sketchId\)[\s\S]*?\}, \[activeNote,/,
  );
  // Important: Dialog onClose syncs React state on native closedby="any" dismissal
  assert.match(
    notesPageSrc,
    /useNativeDialog\(\{[\s\S]*?isOpen:\s*sketchModalOpen,[\s\S]*?onClose:\s*closeSketchModal/,
  );
  assert.match(
    notesPageSrc,
    /ref=\{sketchModalDialogRef\}[\s\S]*?\{\.\.\.sketchModalDialogProps\}/,
  );
  assert.match(
    scratchpadDialogSrc,
    /useNativeDialog\(\{\s*isOpen,\s*onClose\s*\}\)/,
  );
  assert.match(
    scratchpadDialogSrc,
    /ref=\{dialogRef\}[\s\S]*?\{\.\.\.dialogProps\}/,
  );
  assert.match(
    learnWsSrc,
    /<LearnScratchpadMobileDialog[\s\S]*?isOpen=\{scratchpadOpen && isMobileViewport\}/,
  );

  // Important #8: Mobile scratchpad dialog gates InkCanvas on isOpen && sessionId && !loading
  assert.match(
    scratchpadDialogSrc,
    /isOpen && sessionId && !loading/,
  );
  // Important #8: .learn-scratchpad-drawer clips overflow cleanly
  assert.match(
    stylesSrc,
    /\.learn-scratchpad-drawer\s*\{[^}]*overflow:\s*hidden;/,
  );
});

test('NotesPage handwritten workspace supports fullscreen mode hiding app chrome while keeping InkCanvas toolbar', () => {
  const webRoot = path.resolve(import.meta.dirname, '..');
  const notesPageSrc = fs.readFileSync(
    path.join(webRoot, 'src/features/notes/NotesPage.tsx'),
    'utf8',
  );
  const stylesSrc = readCombinedStyles(path.join(webRoot, 'src/styles.css'));

  assert.match(notesPageSrc, /handwrittenFullscreen/);
  assert.match(notesPageSrc, /notes-handwritten-workspace\$\{handwrittenFullscreen \? ' is-fullscreen' : ''\}/);
  assert.match(notesPageSrc, /Exit Fullscreen/);
  assert.match(notesPageSrc, /e\.key === 'Escape'/);
  assert.match(
    stylesSrc,
    /\.notes-handwritten-workspace\.is-fullscreen\s*\{[^}]*position:\s*fixed;[^}]*inset:\s*0;/s,
  );
  assert.match(
    stylesSrc,
    /\.notes-handwritten-workspace\.is-fullscreen\s*\{[^}]*env\(safe-area-inset-top\)/s,
  );
});

test('InkCanvas viewport and margin prevent iPad Safari palm text-selection and callout highlights', () => {
  const webRoot = path.resolve(import.meta.dirname, '..');
  const inkCanvasSrc = fs.readFileSync(
    path.join(webRoot, 'src/features/notes/InkCanvas.tsx'),
    'utf8',
  );
  const stylesSrc = readCombinedStyles(path.join(webRoot, 'src/styles.css'));

  // CSS blocks native selection, callout, and browser touch gestures on the viewport margin too
  assert.match(
    stylesSrc,
    /\.ink-viewport\s*\{[^}]*touch-action:\s*none;/s,
  );
  assert.match(
    stylesSrc,
    /\.ink-viewport\s*\{[^}]*-webkit-user-select:\s*none;/s,
  );
  assert.match(
    stylesSrc,
    /\.ink-viewport\s*\{[^}]*-webkit-touch-callout:\s*none;/s,
  );

  // Non-passive touchstart & touchmove preventDefault kill Safari Apple Pencil / palm blue highlight
  assert.match(
    inkCanvasSrc,
    /addEventListener\('touchstart',\s*preventNativeTouchSelection,\s*\{\s*passive:\s*false,?\s*\}\)/,
  );
  assert.match(
    inkCanvasSrc,
    /addEventListener\('touchmove',\s*preventNativeTouchSelection,\s*\{\s*passive:\s*false,?\s*\}\)/,
  );
  assert.match(inkCanvasSrc, /getSelection\(\)\?\.removeAllRanges\(\)/);
  assert.doesNotMatch(inkCanvasSrc, /className=\{`ink-canvas-shell[^`]*`\}\s*\n\s*tabIndex=\{0\}/);
  // Large palm contacts and touches during active pen strokes are rejected
  assert.match(inkCanvasSrc, /isLikelyPalmTouch/);
});

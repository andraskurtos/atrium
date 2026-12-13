import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addInkPage,
  createEmptyInkDocument,
  deleteInkPage,
  eraseStrokesAtPoint,
  extractSketchIdFromPreviewUrl,
  hitTestStroke,
  isInkDocumentEmpty,
  parseInkDocument,
  serializeInkDocument,
  simplifyStrokePoints,
} from '../src/lib/inkEngine.ts';
import { sanitizeMarkdownUrl } from '../src/lib/markdownUtils.ts';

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

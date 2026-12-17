import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildLearnScopeFromConcept,
  computeConceptNodeRadius,
  computeFitCamera,
  filterGraphSnapshot,
  findNodeAtCanvasPoint,
  formatAnalogyPillLabel,
  formatNoteSyncStateLabel,
  getConceptMasteryBand,
} from '../src/features/learning/knowledgeGraphHelpers.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));

function concept(overrides = {}) {
  return {
    id: 'c1',
    canonicalName: 'Fluid Pressure',
    slug: 'fluid-pressure',
    aliases: ['pressure'],
    domain: 'Physics',
    summary: 'Pressure in a fluid at depth.',
    masteryScore: 88,
    masteryOverride: null,
    effectiveMastery: 88,
    confidence: 0.9,
    exposureCount: 2,
    isManuallyEdited: false,
    isManual: false,
    isDueForReview: false,
    lastReviewedAt: null,
    nextReviewAt: null,
    degree: 2,
    updatedAt: '2026-12-11T00:00:00Z',
    ...overrides,
  };
}

test('getConceptMasteryBand: due precedence, mastered boundary, learning, unassessed', () => {
  assert.equal(getConceptMasteryBand(concept({ isDueForReview: true, effectiveMastery: 95 })), 'due');
  assert.equal(getConceptMasteryBand(concept({ effectiveMastery: 70, exposureCount: 0 })), 'mastered');
  assert.equal(getConceptMasteryBand(concept({ effectiveMastery: 69.9, exposureCount: 0, lastReviewedAt: '2026-12-01T00:00:00Z' })), 'learning');
  assert.equal(getConceptMasteryBand(concept({ effectiveMastery: 50, exposureCount: 1 })), 'learning');
  assert.equal(getConceptMasteryBand(concept({ effectiveMastery: 0, exposureCount: 0, masteryOverride: null })), 'unassessed');
});

test('computeConceptNodeRadius: clamps to 7..22', () => {
  assert.equal(computeConceptNodeRadius(0, 0), 7);
  assert.equal(computeConceptNodeRadius(2, 2), 11);
  assert.equal(computeConceptNodeRadius(100, 100), 22);
  assert.equal(computeConceptNodeRadius(-5, -100), 7);
});

test('computeFitCamera: null for empty graph or unmeasured viewport', () => {
  assert.equal(computeFitCamera([], { width: 1116, height: 320 }), null);
  assert.equal(computeFitCamera([{ x: 0, y: 0, radius: 10 }], { width: 0, height: 320 }), null);
  assert.equal(computeFitCamera([{ x: 0, y: 0, radius: 10 }], { width: 1116, height: 0 }), null);
});

test('computeFitCamera: centers a single node and clamps zoom', () => {
  const fit = computeFitCamera([{ x: 100, y: 50, radius: 20 }], { width: 1000, height: 600 });
  assert.deepEqual(fit, { x: 350, y: 225, k: 1.5 });
});

test('computeFitCamera: frames spread nodes and enforces min zoom', () => {
  const spread = computeFitCamera(
    [
      { x: -1000, y: 0, radius: 10 },
      { x: 1000, y: 0, radius: 10 },
    ],
    { width: 400, height: 300 },
  );
  assert.ok(spread);
  assert.equal(spread.k, 400 / 2084);
  assert.ok(Math.abs(spread.x - 200) < 1e-9);
  assert.ok(Math.abs(spread.y - 150) < 1e-9);

  const huge = computeFitCamera(
    [
      { x: -100000, y: 0, radius: 10 },
      { x: 100000, y: 0, radius: 10 },
    ],
    { width: 400, height: 300 },
  );
  assert.ok(huge);
  assert.equal(huge.k, 0.08);
});

test('KnowledgeMapView reattaches ResizeObserver after placeholder and guards zero-sized canvas', () => {
  const src = readFileSync(
    resolve(__dirname, '..', 'src/features/learning/KnowledgeMapView.tsx'),
    'utf8',
  );
  assert.match(
    src,
    /useEffect\(\(\) => \{\s*const container = containerRef\.current;[\s\S]*?\}, \[loading, snapshot\]\);/,
    'ResizeObserver effect must re-run when loading/snapshot changes so the canvas ref attaches',
  );
  assert.match(
    src,
    /if \(canvasSize\.width <= 0 \|\| canvasSize\.height <= 0\) return;/,
    'Simulation must skip rendering until the canvas has a measurable size',
  );
});

test('filterGraphSnapshot: domain + query + masteryBand drop dangling edges', () => {
  const snapshot = {
    nodes: [
      concept({ id: 'p1', canonicalName: 'Fluid Pressure', domain: 'Physics', effectiveMastery: 88, isDueForReview: false }),
      concept({ id: 'p2', canonicalName: 'Buoyancy', slug: 'buoyancy', domain: 'Physics', effectiveMastery: 30, exposureCount: 1 }),
      concept({ id: 'm1', canonicalName: 'Derivative', slug: 'derivative', domain: 'Calculus', effectiveMastery: 95 }),
    ],
    edges: [
      { id: 'e1', sourceConceptId: 'p1', targetConceptId: 'p2' },
      { id: 'e2', sourceConceptId: 'p1', targetConceptId: 'm1' },
      { id: 'e3', sourceConceptId: 'p2', targetConceptId: 'm1' },
    ],
    domains: ['Physics', 'Calculus'],
    settings: {},
  };

  const physics = filterGraphSnapshot(snapshot, { domain: 'Physics' });
  assert.deepEqual(physics.nodes.map((n) => n.id).sort(), ['p1', 'p2']);
  assert.deepEqual(physics.edges.map((e) => e.id), ['e1']);

  const search = filterGraphSnapshot(snapshot, { query: 'derivative' });
  assert.deepEqual(search.nodes.map((n) => n.id), ['m1']);
  assert.deepEqual(search.edges, []);

  const mastered = filterGraphSnapshot(snapshot, { masteryBand: 'mastered' });
  assert.deepEqual(mastered.nodes.map((n) => n.id).sort(), ['m1', 'p1']);
  assert.deepEqual(mastered.edges.map((e) => e.id), ['e2']);

  const combined = filterGraphSnapshot(snapshot, { domain: 'Physics', query: 'fluid' });
  assert.deepEqual(combined.nodes.map((n) => n.id), ['p1']);
  assert.deepEqual(combined.edges, []);
});

test('findNodeAtCanvasPoint: picks closest overlapping node', () => {
  const nodes = [
    { ...concept({ id: 'a', degree: 0, exposureCount: 0 }), x: 0, y: 0 },
    { ...concept({ id: 'b', degree: 0, exposureCount: 0 }), x: 5, y: 0 },
  ];
  assert.equal(findNodeAtCanvasPoint(nodes, 0, 0)?.id, 'a');
  assert.equal(findNodeAtCanvasPoint(nodes, 5, 0)?.id, 'b');
  assert.equal(findNodeAtCanvasPoint(nodes, 100, 100), null);
});

test('formatNoteSyncStateLabel: private override, explicit on/off, inherited', () => {
  assert.equal(formatNoteSyncStateLabel(null, true, true), 'Inherited (On)');
  assert.equal(formatNoteSyncStateLabel(null, false, true), 'Inherited (Off)');
  assert.equal(formatNoteSyncStateLabel(true, true, true), 'Syncing');
  assert.equal(formatNoteSyncStateLabel(false, true, true), 'Off');
  assert.equal(formatNoteSyncStateLabel(true, true, false), 'Private (off)');
  assert.equal(formatNoteSyncStateLabel(true, true, undefined), 'Private (off)');
});

test('buildLearnScopeFromConcept: prefers source links, falls back to freeform', () => {
  const detail = {
    concept: concept(),
    incomingEdges: [],
    outgoingEdges: [],
    sourceLinks: [
      { id: 's1', sourceKind: 'uni_item', sourceId: 'item-1', sourceLabel: 'Lecture 1', createdAt: '' },
      { id: 's2', sourceKind: 'learning_topic', sourceId: 'topic-1', sourceLabel: 'Topic', createdAt: '' },
      { id: 's3', sourceKind: 'uni_course', sourceId: 'course-1', sourceLabel: 'Course', createdAt: '' },
      { id: 's4', sourceKind: 'learning_curriculum', sourceId: 'cur-1', sourceLabel: 'Curriculum', createdAt: '' },
    ],
  };
  const scoped = buildLearnScopeFromConcept(detail);
  assert.deepEqual(scoped.activityItemIds, ['item-1']);
  assert.deepEqual(scoped.topicIds, ['topic-1']);
  assert.deepEqual(scoped.courseIds, ['course-1']);
  assert.deepEqual(scoped.curriculumIds, ['cur-1']);
  assert.equal(scoped.freeformTopic, null);
  assert.equal(scoped.allowWebSearch, false);

  const standalone = buildLearnScopeFromConcept({ ...detail, sourceLinks: [] });
  assert.deepEqual(standalone, {
    courseIds: [],
    activityItemIds: [],
    curriculumIds: [],
    topicIds: [],
    freeformTopic: 'Fluid Pressure',
    allowWebSearch: true,
  });
});

test('formatAnalogyPillLabel: clean mastery percentage', () => {
  assert.equal(
    formatAnalogyPillLabel({ id: 'x', canonicalName: 'Fluid Pressure', domain: 'Physics', effectiveMastery: 88, summary: '' }),
    'Fluid Pressure · Physics (88%)',
  );
  assert.equal(
    formatAnalogyPillLabel({ id: 'x', canonicalName: 'Derivative', domain: 'Calculus', effectiveMastery: 87.6, summary: '' }),
    'Derivative · Calculus (88%)',
  );
});

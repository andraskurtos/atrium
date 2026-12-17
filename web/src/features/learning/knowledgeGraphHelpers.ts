import type {
  KnowledgeConceptDetail,
  KnowledgeConceptSummary,
  KnowledgeEdge,
  KnowledgeGraphSnapshot,
  LearnPageAnalogy,
  LearnScope,
} from '../../types/atrium';

export type MasteryBand = 'due' | 'mastered' | 'learning' | 'unassessed';

export interface GraphNode extends KnowledgeConceptSummary {
  x: number;
  y: number;
}

const MASTERED_THRESHOLD = 70;

export function getConceptMasteryBand(
  concept: Pick<
    KnowledgeConceptSummary,
    | 'effectiveMastery'
    | 'isDueForReview'
    | 'exposureCount'
    | 'lastReviewedAt'
    | 'masteryOverride'
  >,
): MasteryBand {
  if (concept.isDueForReview) return 'due';
  if (concept.effectiveMastery >= MASTERED_THRESHOLD) return 'mastered';
  if (
    concept.effectiveMastery > 0 &&
    (concept.lastReviewedAt != null ||
      concept.masteryOverride != null ||
      concept.exposureCount > 0)
  ) {
    return 'learning';
  }
  return 'unassessed';
}

export function computeConceptNodeRadius(
  degree: number,
  exposureCount: number,
): number {
  const raw = 7 + degree * 1.5 + exposureCount * 0.25;
  return Math.min(22, Math.max(7, Math.round(raw)));
}

export interface FitCameraNode {
  x: number;
  y: number;
  radius: number;
}

export interface FitCameraViewport {
  width: number;
  height: number;
}

export interface FitCameraTransform {
  x: number;
  y: number;
  k: number;
}

/**
 * Computes a camera transform that frames every node inside the viewport with
 * padding. Radius is expanded by the caller for label clearance. Returns null
 * when there is nothing to fit or the viewport is not measurable yet.
 */
export function computeFitCamera(
  nodes: readonly FitCameraNode[],
  viewport: FitCameraViewport,
): FitCameraTransform | null {
  if (nodes.length === 0 || viewport.width <= 0 || viewport.height <= 0) {
    return null;
  }

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const node of nodes) {
    minX = Math.min(minX, node.x - node.radius);
    maxX = Math.max(maxX, node.x + node.radius);
    minY = Math.min(minY, node.y - node.radius);
    maxY = Math.max(maxY, node.y + node.radius);
  }

  const pad = 32;
  const width = Math.max(1, maxX - minX + pad * 2);
  const height = Math.max(1, maxY - minY + pad * 2);
  const k = Math.min(
    1.5,
    Math.max(0.08, Math.min(viewport.width / width, viewport.height / height)),
  );
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return {
    x: viewport.width / 2 - cx * k,
    y: viewport.height / 2 - cy * k,
    k,
  };
}

export function filterGraphSnapshot(
  snapshot: KnowledgeGraphSnapshot,
  options: { query?: string; domain?: string; masteryBand?: MasteryBand | string },
): { nodes: KnowledgeConceptSummary[]; edges: KnowledgeEdge[] } {
  const query = (options.query ?? '').trim().toLowerCase();
  const domain = (options.domain ?? '').trim();
  const masteryBand = options.masteryBand;

  const nodes = snapshot.nodes.filter((node) => {
    if (domain && node.domain !== domain) return false;
    if (query) {
      const haystack = [
        node.canonicalName,
        node.slug,
        ...(node.aliases ?? []),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    if (masteryBand && getConceptMasteryBand(node) !== masteryBand) return false;
    return true;
  });

  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges = snapshot.edges.filter(
    (edge) =>
      nodeIds.has(edge.sourceConceptId) && nodeIds.has(edge.targetConceptId),
  );

  return { nodes, edges };
}

export function findNodeAtCanvasPoint(
  nodes: GraphNode[],
  worldX: number,
  worldY: number,
  hitPadding = 4,
): GraphNode | null {
  let best: GraphNode | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const node of nodes) {
    const radius = computeConceptNodeRadius(node.degree, node.exposureCount) + hitPadding;
    const dx = node.x - worldX;
    const dy = node.y - worldY;
    const distance = Math.sqrt(dx * dx + dy * dy);
    if (distance <= radius && distance < bestDistance) {
      best = node;
      bestDistance = distance;
    }
  }

  return best;
}

export function formatNoteSyncStateLabel(
  syncToKnowledgeGraph: boolean | null | undefined,
  effectiveSync: boolean | undefined,
  effectiveAllowAgentRead: boolean | undefined,
): string {
  if (!effectiveAllowAgentRead) return 'Private (off)';
  if (syncToKnowledgeGraph === true) return 'Syncing';
  if (syncToKnowledgeGraph === false) return 'Off';
  if (effectiveSync) return 'Inherited (On)';
  return 'Inherited (Off)';
}

export function buildLearnScopeFromConcept(
  detail: KnowledgeConceptDetail,
): LearnScope {
  const scope: LearnScope = {
    courseIds: [],
    activityItemIds: [],
    curriculumIds: [],
    topicIds: [],
    freeformTopic: null,
    allowWebSearch: false,
  };

  for (const link of detail.sourceLinks ?? []) {
    switch (link.sourceKind) {
      case 'uni_course':
        scope.courseIds.push(link.sourceId);
        break;
      case 'uni_item':
        scope.activityItemIds.push(link.sourceId);
        break;
      case 'learning_curriculum':
        scope.curriculumIds.push(link.sourceId);
        break;
      case 'learning_topic':
        scope.topicIds.push(link.sourceId);
        break;
    }
  }

  const hasScopedSource =
    scope.courseIds.length > 0 ||
    scope.activityItemIds.length > 0 ||
    scope.curriculumIds.length > 0 ||
    scope.topicIds.length > 0;

  if (!hasScopedSource) {
    scope.freeformTopic = detail.concept.canonicalName;
    scope.allowWebSearch = true;
  }

  return scope;
}

export function formatAnalogyPillLabel(analogy: LearnPageAnalogy): string {
  const mastery = Math.round(analogy.effectiveMastery);
  return `${analogy.canonicalName} · ${analogy.domain} (${mastery}%)`;
}

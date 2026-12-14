export type KnowledgeRelationType =
  | 'prerequisite'
  | 'builds_on'
  | 'contrasts_with'
  | 'analogy_to'
  | 'part_of'
  | 'related';

export type KnowledgeSourceKind =
  | 'learn_session'
  | 'note'
  | 'uni_course'
  | 'uni_item'
  | 'learning_curriculum'
  | 'learning_topic'
  | 'quiz';

export interface LearnPageAnalogy {
  id: string;
  canonicalName: string;
  domain: string;
  effectiveMastery: number;
  summary: string;
}

export interface KnowledgeConceptSummary {
  id: string;
  canonicalName: string;
  slug: string;
  aliases: string[];
  domain: string;
  summary: string;
  masteryScore: number;
  masteryOverride: number | null;
  effectiveMastery: number;
  confidence: number;
  exposureCount: number;
  isManuallyEdited: boolean;
  isManual: boolean;
  isDueForReview: boolean;
  lastReviewedAt: string | null;
  nextReviewAt: string | null;
  degree: number;
  updatedAt: string;
}

export interface KnowledgeEdge {
  id: string;
  sourceConceptId: string;
  sourceName: string;
  targetConceptId: string;
  targetName: string;
  relationType: KnowledgeRelationType | string;
  rationale: string | null;
  weight: number;
  isManual: boolean;
  createdAt: string;
}

export interface KnowledgeSourceLink {
  id: string;
  sourceKind: KnowledgeSourceKind | string;
  sourceId: string;
  sourceLabel: string;
  createdAt: string;
}

export interface KnowledgeConceptDetail {
  concept: KnowledgeConceptSummary;
  incomingEdges: KnowledgeEdge[];
  outgoingEdges: KnowledgeEdge[];
  sourceLinks: KnowledgeSourceLink[];
}

export interface KnowledgeConceptTombstone {
  id: string;
  slug: string;
  canonicalName: string;
  deletedAt: string;
}

export interface KnowledgeGraphSettings {
  autoExtractNotesToGraph: boolean;
  pendingJobsCount: number;
  failedJobsCount: number;
  tombstoneCount: number;
}

export interface KnowledgeGraphSnapshot {
  nodes: KnowledgeConceptSummary[];
  edges: KnowledgeEdge[];
  domains: string[];
  settings: KnowledgeGraphSettings;
}

export interface KnowledgeGraphQueryHit {
  conceptId: string;
  canonicalName: string;
  domain: string;
  summary: string;
  effectiveMastery: number;
  isDueForReview: boolean;
  matchReason: string | null;
  connectedVia: string[];
}

export interface KnowledgeGraphQueryResult {
  mode: string;
  topic: string;
  currentDomain: string | null;
  hits: KnowledgeGraphQueryHit[];
}

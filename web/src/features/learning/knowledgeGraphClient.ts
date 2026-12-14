import { apiFetch } from '../account/authClient';
import type {
  KnowledgeConceptDetail,
  KnowledgeConceptTombstone,
  KnowledgeEdge,
  KnowledgeGraphSettings,
  KnowledgeGraphSnapshot,
  KnowledgeRelationType,
} from '../../types/atrium';

export async function getKnowledgeGraph(params?: {
  domain?: string;
  query?: string;
  masteryBand?: string;
}): Promise<KnowledgeGraphSnapshot> {
  const search = new URLSearchParams();
  if (params?.domain) search.set('domain', params.domain);
  if (params?.query) search.set('query', params.query);
  if (params?.masteryBand) search.set('masteryBand', params.masteryBand);
  const suffix = search.toString() ? `?${search.toString()}` : '';
  return apiFetch<KnowledgeGraphSnapshot>(`/api/learning/graph/${suffix}`);
}

export async function getKnowledgeConcept(
  id: string,
): Promise<KnowledgeConceptDetail> {
  return apiFetch<KnowledgeConceptDetail>(
    `/api/learning/graph/concepts/${encodeURIComponent(id)}`,
    { method: 'GET' },
  );
}

export async function createKnowledgeConcept(input: {
  canonicalName: string;
  domain?: string | null;
  summary?: string | null;
}): Promise<KnowledgeConceptDetail> {
  return apiFetch<KnowledgeConceptDetail>('/api/learning/graph/concepts', {
    method: 'POST',
    body: JSON.stringify({
      canonicalName: input.canonicalName,
      domain: input.domain ?? null,
      summary: input.summary ?? null,
    }),
  });
}

export async function updateKnowledgeConcept(
  id: string,
  input: {
    canonicalName?: string | null;
    domain?: string | null;
    summary?: string | null;
    masteryOverride?: number | null;
    clearMasteryOverride?: boolean;
  },
): Promise<KnowledgeConceptDetail> {
  return apiFetch<KnowledgeConceptDetail>(
    `/api/learning/graph/concepts/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  );
}

export async function mergeKnowledgeConcepts(
  sourceId: string,
  targetId: string,
): Promise<KnowledgeConceptDetail> {
  return apiFetch<KnowledgeConceptDetail>(
    `/api/learning/graph/concepts/${encodeURIComponent(sourceId)}/merge/${encodeURIComponent(targetId)}`,
    { method: 'POST' },
  );
}

export async function deleteKnowledgeConcept(id: string): Promise<void> {
  await apiFetch<void>(`/api/learning/graph/concepts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function createKnowledgeEdge(input: {
  sourceConceptId: string;
  targetConceptId: string;
  relationType: KnowledgeRelationType | string;
  rationale?: string | null;
  weight?: number;
}): Promise<KnowledgeEdge> {
  return apiFetch<KnowledgeEdge>('/api/learning/graph/edges', {
    method: 'POST',
    body: JSON.stringify({
      sourceConceptId: input.sourceConceptId,
      targetConceptId: input.targetConceptId,
      relationType: input.relationType,
      rationale: input.rationale ?? null,
      weight: input.weight ?? 1,
    }),
  });
}

export async function deleteKnowledgeEdge(id: string): Promise<void> {
  await apiFetch<void>(`/api/learning/graph/edges/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function listKnowledgeTombstones(): Promise<
  KnowledgeConceptTombstone[]
> {
  return apiFetch<KnowledgeConceptTombstone[]>('/api/learning/graph/tombstones', {
    method: 'GET',
  });
}

export async function restoreKnowledgeTombstone(id: string): Promise<void> {
  await apiFetch<void>(
    `/api/learning/graph/tombstones/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

export async function getKnowledgeGraphSettings(): Promise<KnowledgeGraphSettings> {
  return apiFetch<KnowledgeGraphSettings>('/api/learning/graph/settings', {
    method: 'GET',
  });
}

export async function updateKnowledgeGraphSettings(input: {
  autoExtractNotesToGraph?: boolean;
}): Promise<KnowledgeGraphSettings> {
  return apiFetch<KnowledgeGraphSettings>('/api/learning/graph/settings', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function syncNotesToKnowledgeGraph(input?: {
  noteIds?: string[];
  folderIds?: string[];
  allOptedIn?: boolean;
}): Promise<{ enqueued: number }> {
  return apiFetch<{ enqueued: number }>('/api/learning/graph/sync-notes', {
    method: 'POST',
    body: JSON.stringify(input ?? {}),
  });
}

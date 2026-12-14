import { apiFetch } from '../account/authClient';
import type {
  UniversityExplainerDetail,
  UniversityExplainerSummary,
} from '../../types/atrium';

export async function listCourseExplainers(
  courseId: string,
): Promise<UniversityExplainerSummary[]> {
  return apiFetch<UniversityExplainerSummary[]>(
    `/api/university/courses/${courseId}/explainers`,
    { method: 'GET' },
  );
}

export async function listCurriculumExplainers(
  curriculumId: string,
): Promise<UniversityExplainerSummary[]> {
  return apiFetch<UniversityExplainerSummary[]>(
    `/api/learning/curriculums/${encodeURIComponent(curriculumId)}/explainers`,
    { method: 'GET' },
  );
}

export async function listGeneralExplainers(): Promise<
  UniversityExplainerSummary[]
> {
  return apiFetch<UniversityExplainerSummary[]>('/api/explainers/general', {
    method: 'GET',
  });
}

export async function getUniversityExplainer(
  explainerId: string,
): Promise<UniversityExplainerDetail> {
  return apiFetch<UniversityExplainerDetail>(
    `/api/university/explainers/${explainerId}`,
    { method: 'GET' },
  );
}

export async function restoreUniversityExplainerRevision(
  explainerId: string,
  version: number,
): Promise<UniversityExplainerDetail> {
  return apiFetch<UniversityExplainerDetail>(
    `/api/university/explainers/${explainerId}/restore`,
    {
      method: 'POST',
      body: JSON.stringify({ version }),
    },
  );
}

export async function deleteUniversityExplainer(
  explainerId: string,
): Promise<void> {
  await apiFetch<void>(`/api/university/explainers/${explainerId}`, {
    method: 'DELETE',
  });
}

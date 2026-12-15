import type {
  CourseExamReadiness,
  ExamScopeConfig,
  UpdateExamScopeInput,
  LearningCurriculumDetail,
  LearningCurriculumStatus,
  LearningCurriculumSummary,
  LearningModule,
  LearningTopic,
  LearningTopicStatus,
  ReviewRecommendation,
  StudyNextResponse,
  TopicExternalLink,
} from '../../types/atrium';
import { apiFetch } from '../account/authClient';

export interface CreateCurriculumTopicInput {
  title: string;
  description?: string | null;
  sortOrder?: number | null;
  status?: LearningTopicStatus;
  prerequisiteTopicIds?: string[] | null;
  externalLinks?: TopicExternalLink[] | null;
  targetMasteryPercent?: number | null;
  tempKey?: string | null;
  prerequisiteTempKeys?: string[] | null;
}

export interface CreateCurriculumModuleInput {
  title: string;
  description?: string | null;
  sortOrder?: number | null;
  topics?: CreateCurriculumTopicInput[] | null;
}

export interface CreateCurriculumInput {
  title: string;
  description?: string | null;
  goal?: string | null;
  color?: string | null;
  status?: LearningCurriculumStatus;
  modules?: CreateCurriculumModuleInput[] | null;
}

export interface UpdateCurriculumInput {
  title?: string | null;
  description?: string | null;
  goal?: string | null;
  color?: string | null;
  status?: LearningCurriculumStatus;
}

export interface CreateLearningModuleInput {
  title: string;
  description?: string | null;
  sortOrder?: number | null;
}

export interface UpdateLearningModuleInput {
  title?: string | null;
  description?: string | null;
  sortOrder?: number | null;
}

export interface CreateLearningTopicInput {
  title: string;
  description?: string | null;
  sortOrder?: number | null;
  status?: LearningTopicStatus;
  prerequisiteTopicIds?: string[] | null;
  externalLinks?: TopicExternalLink[] | null;
  targetMasteryPercent?: number | null;
}

export interface UpdateLearningTopicInput {
  title?: string | null;
  description?: string | null;
  sortOrder?: number | null;
  status?: LearningTopicStatus;
  prerequisiteTopicIds?: string[] | null;
  externalLinks?: TopicExternalLink[] | null;
  targetMasteryPercent?: number | null;
  moduleId?: string | null;
}

export async function listCurriculums(
  status?: LearningCurriculumStatus | 'all',
): Promise<LearningCurriculumSummary[]> {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  const query = params.toString();
  return apiFetch<LearningCurriculumSummary[]>(
    `/api/learning/curriculums${query ? `?${query}` : ''}`,
    { method: 'GET' },
  );
}

export async function getCurriculum(
  curriculumId: string,
): Promise<LearningCurriculumDetail> {
  return apiFetch<LearningCurriculumDetail>(
    `/api/learning/curriculums/${encodeURIComponent(curriculumId)}`,
    { method: 'GET' },
  );
}

export async function createCurriculum(
  input: CreateCurriculumInput,
): Promise<LearningCurriculumDetail> {
  return apiFetch<LearningCurriculumDetail>('/api/learning/curriculums', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateCurriculum(
  curriculumId: string,
  input: UpdateCurriculumInput,
): Promise<LearningCurriculumDetail> {
  return apiFetch<LearningCurriculumDetail>(
    `/api/learning/curriculums/${encodeURIComponent(curriculumId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(input),
    },
  );
}

export async function deleteCurriculum(curriculumId: string): Promise<void> {
  await apiFetch<void>(
    `/api/learning/curriculums/${encodeURIComponent(curriculumId)}`,
    { method: 'DELETE' },
  );
}

export async function createLearningModule(
  curriculumId: string,
  input: CreateLearningModuleInput,
): Promise<LearningModule> {
  return apiFetch<LearningModule>(
    `/api/learning/curriculums/${encodeURIComponent(curriculumId)}/modules`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function updateLearningModule(
  moduleId: string,
  input: UpdateLearningModuleInput,
): Promise<LearningModule> {
  return apiFetch<LearningModule>(
    `/api/learning/modules/${encodeURIComponent(moduleId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(input),
    },
  );
}

export async function deleteLearningModule(moduleId: string): Promise<void> {
  await apiFetch<void>(
    `/api/learning/modules/${encodeURIComponent(moduleId)}`,
    { method: 'DELETE' },
  );
}

export async function createLearningTopic(
  moduleId: string,
  input: CreateLearningTopicInput,
): Promise<LearningTopic> {
  return apiFetch<LearningTopic>(
    `/api/learning/modules/${encodeURIComponent(moduleId)}/topics`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function updateLearningTopic(
  topicId: string,
  input: UpdateLearningTopicInput,
): Promise<LearningTopic> {
  return apiFetch<LearningTopic>(
    `/api/learning/topics/${encodeURIComponent(topicId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(input),
    },
  );
}

export async function deleteLearningTopic(topicId: string): Promise<void> {
  await apiFetch<void>(
    `/api/learning/topics/${encodeURIComponent(topicId)}`,
    { method: 'DELETE' },
  );
}

export async function getReviewRecommendations(
  limit?: number,
): Promise<ReviewRecommendation[]> {
  const params = new URLSearchParams();
  if (typeof limit === 'number' && Number.isFinite(limit)) {
    params.set('limit', String(Math.trunc(limit)));
  }
  const query = params.toString();
  return apiFetch<ReviewRecommendation[]>(
    `/api/learning/recommendations${query ? `?${query}` : ''}`,
    { method: 'GET' },
  );
}

export async function getCourseExamReadiness(
  courseId: string,
): Promise<CourseExamReadiness> {
  return apiFetch<CourseExamReadiness>(
    `/api/university/courses/${encodeURIComponent(courseId)}/exam-readiness`,
    { method: 'GET' },
  );
}

export async function getStudyNext(limit = 5): Promise<StudyNextResponse> {
  const qs = new URLSearchParams();
  if (limit > 0) qs.set('limit', String(limit));
  return apiFetch<StudyNextResponse>(
    `/api/learning/study-next?${qs.toString()}`,
    { method: 'GET' },
  );
}

export async function getExamScopeConfig(
  examItemId: string,
): Promise<ExamScopeConfig> {
  return apiFetch<ExamScopeConfig>(
    `/api/university/items/${encodeURIComponent(examItemId)}/exam-scope`,
    { method: 'GET' },
  );
}

export async function updateExamScopeConfig(
  examItemId: string,
  input: UpdateExamScopeInput,
): Promise<ExamScopeConfig> {
  return apiFetch<ExamScopeConfig>(
    `/api/university/items/${encodeURIComponent(examItemId)}/exam-scope`,
    {
      method: 'PUT',
      body: JSON.stringify(input),
    },
  );
}

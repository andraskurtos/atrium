import { apiFetch } from '../account/authClient';
import type {
  QuizAttemptDetail,
  RecordQuizAttemptOptions,
  UniversityFlashcardDeckDetail,
  UniversityQuizDetail,
  UniversityQuizSummary,
} from '../../types/atrium';

export interface QuizFilter {
  courseId?: string;
  activityItemId?: string;
  curriculumId?: string;
  topicId?: string;
  learnSessionId?: string;
}

export async function listQuizzes(
  filter: QuizFilter = {},
): Promise<UniversityQuizSummary[]> {
  const params = new URLSearchParams();
  if (filter.courseId) params.set('courseId', filter.courseId);
  if (filter.activityItemId) params.set('activityItemId', filter.activityItemId);
  if (filter.curriculumId) params.set('curriculumId', filter.curriculumId);
  if (filter.topicId) params.set('topicId', filter.topicId);
  if (filter.learnSessionId) params.set('learnSessionId', filter.learnSessionId);
  const query = params.toString();
  return apiFetch<UniversityQuizSummary[]>(
    `/api/quizzes${query ? `?${query}` : ''}`,
    { method: 'GET' },
  );
}

export async function getQuiz(quizId: string): Promise<UniversityQuizDetail> {
  return apiFetch<UniversityQuizDetail>(
    `/api/quizzes/${encodeURIComponent(quizId)}`,
    { method: 'GET' },
  );
}

export async function listQuizAttempts(
  quizId: string,
): Promise<QuizAttemptDetail[]> {
  return apiFetch<QuizAttemptDetail[]>(
    `/api/quizzes/${encodeURIComponent(quizId)}/attempts`,
    { method: 'GET' },
  );
}

export async function listCourseQuizzes(
  courseId: string,
): Promise<UniversityQuizSummary[]> {
  return apiFetch<UniversityQuizSummary[]>(
    `/api/university/courses/${encodeURIComponent(courseId)}/quizzes`,
    { method: 'GET' },
  );
}

export async function getUniversityQuiz(
  quizId: string,
): Promise<UniversityQuizDetail> {
  return getQuiz(quizId);
}

export async function recordQuizAttempt(
  quizId: string,
  score: number,
  options?: RecordQuizAttemptOptions,
): Promise<QuizAttemptDetail> {
  return apiFetch<QuizAttemptDetail>(
    `/api/quizzes/${encodeURIComponent(quizId)}/attempt`,
    {
      method: 'POST',
      body: JSON.stringify({
        score,
        mode: options?.mode,
        durationSeconds: options?.durationSeconds,
        answers: options?.answers,
        learnSessionId: options?.learnSessionId,
      }),
    },
  );
}

export async function createFlashcardsFromMissedAttempt(
  quizId: string,
  attemptId: string,
): Promise<UniversityFlashcardDeckDetail> {
  return apiFetch<UniversityFlashcardDeckDetail>(
    `/api/quizzes/${encodeURIComponent(quizId)}/attempts/${encodeURIComponent(attemptId)}/flashcards-from-misses`,
    { method: 'POST' },
  );
}

export async function deleteQuiz(quizId: string): Promise<void> {
  await apiFetch<void>(`/api/quizzes/${encodeURIComponent(quizId)}`, {
    method: 'DELETE',
  });
}

export async function deleteUniversityQuiz(quizId: string): Promise<void> {
  return deleteQuiz(quizId);
}

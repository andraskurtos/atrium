import { apiFetch } from '../account/authClient';
import type {
  UniversityFlashcardDeckDetail,
  UniversityFlashcardDeckSummary,
} from '../../types/atrium';

export interface FlashcardFilter {
  courseId?: string;
  activityItemId?: string;
  curriculumId?: string;
  topicId?: string;
  learnSessionId?: string;
}

export async function listFlashcards(
  filter: FlashcardFilter = {},
): Promise<UniversityFlashcardDeckSummary[]> {
  const params = new URLSearchParams();
  if (filter.courseId) params.set('courseId', filter.courseId);
  if (filter.activityItemId) params.set('activityItemId', filter.activityItemId);
  if (filter.curriculumId) params.set('curriculumId', filter.curriculumId);
  if (filter.topicId) params.set('topicId', filter.topicId);
  if (filter.learnSessionId) params.set('learnSessionId', filter.learnSessionId);
  const query = params.toString();
  return apiFetch<UniversityFlashcardDeckSummary[]>(
    `/api/flashcards${query ? `?${query}` : ''}`,
    { method: 'GET' },
  );
}

export async function getFlashcardDeck(
  deckId: string,
): Promise<UniversityFlashcardDeckDetail> {
  return apiFetch<UniversityFlashcardDeckDetail>(
    `/api/flashcards/${encodeURIComponent(deckId)}`,
    { method: 'GET' },
  );
}

export async function listCourseFlashcards(
  courseId: string,
): Promise<UniversityFlashcardDeckSummary[]> {
  return apiFetch<UniversityFlashcardDeckSummary[]>(
    `/api/university/courses/${encodeURIComponent(courseId)}/flashcards`,
    { method: 'GET' },
  );
}

export async function getUniversityFlashcardDeck(
  deckId: string,
): Promise<UniversityFlashcardDeckDetail> {
  return getFlashcardDeck(deckId);
}

export async function recordFlashcardAttempt(
  deckId: string,
  masteredCount: number,
): Promise<UniversityFlashcardDeckSummary> {
  return apiFetch<UniversityFlashcardDeckSummary>(
    `/api/flashcards/${encodeURIComponent(deckId)}/attempt`,
    {
      method: 'POST',
      body: JSON.stringify({ masteredCount }),
    },
  );
}

export async function deleteFlashcardDeck(deckId: string): Promise<void> {
  await apiFetch<void>(`/api/flashcards/${encodeURIComponent(deckId)}`, {
    method: 'DELETE',
  });
}

export async function deleteUniversityFlashcardDeck(
  deckId: string,
): Promise<void> {
  return deleteFlashcardDeck(deckId);
}

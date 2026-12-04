import { apiFetch } from './authClient';
import type {
  UniversityFlashcardDeckDetail,
  UniversityFlashcardDeckSummary,
} from '../types/atrium';

export async function listCourseFlashcards(
  courseId: string,
): Promise<UniversityFlashcardDeckSummary[]> {
  return apiFetch<UniversityFlashcardDeckSummary[]>(
    `/api/university/courses/${courseId}/flashcards`,
    { method: 'GET' },
  );
}

export async function getUniversityFlashcardDeck(
  deckId: string,
): Promise<UniversityFlashcardDeckDetail> {
  return apiFetch<UniversityFlashcardDeckDetail>(
    `/api/university/flashcards/${deckId}`,
    { method: 'GET' },
  );
}

export async function recordFlashcardAttempt(
  deckId: string,
  masteredCount: number,
): Promise<UniversityFlashcardDeckSummary> {
  return apiFetch<UniversityFlashcardDeckSummary>(
    `/api/university/flashcards/${deckId}/attempt`,
    {
      method: 'POST',
      body: JSON.stringify({ masteredCount }),
    },
  );
}

export async function deleteUniversityFlashcardDeck(
  deckId: string,
): Promise<void> {
  await apiFetch<void>(`/api/university/flashcards/${deckId}`, {
    method: 'DELETE',
  });
}

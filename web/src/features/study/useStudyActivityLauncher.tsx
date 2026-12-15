import { useCallback, useState } from 'react';
import type {
  QuizAttemptDetail,
  RecordQuizAttemptOptions,
  UniversityFlashcardDeckDetail,
  UniversityQuizDetail,
  UniversityQuizSummary,
} from '../../types/atrium';
import {
  createFlashcardsFromMissedAttempt,
  deleteQuiz,
  getQuiz,
  recordQuizAttempt,
} from './quizClient';
import {
  deleteFlashcardDeck,
  getFlashcardDeck,
  recordFlashcardAttempt,
} from './flashcardClient';
import { QuizPlayerModal } from './QuizPlayerModal';
import { FlashcardPlayerModal } from './FlashcardPlayerModal';

export interface LaunchQuizOptions {
  learnSessionId?: string | null;
  onAttemptCompleted?: (quizId: string, attempt: QuizAttemptDetail) => void;
  onMutated?: () => void;
}

export interface LaunchFlashcardDeckOptions {
  onMutated?: () => void;
}

export interface UseStudyActivityLauncherOptions {
  onQuizChanged: () => void;
  onFlashcardChanged: () => void;
  onAnnounce?: (message: string) => void;
}

function applyQuizAttempt<T extends UniversityQuizSummary>(
  q: T,
  attempt: QuizAttemptDetail,
): T {
  return {
    ...q,
    attemptCount: q.attemptCount + 1,
    lastScore: attempt.score,
    bestScore:
      q.bestScore !== null ? Math.max(q.bestScore, attempt.score) : attempt.score,
    lastPlayedAt: attempt.completedAt,
  };
}

export function useStudyActivityLauncher({
  onQuizChanged,
  onFlashcardChanged,
  onAnnounce,
}: UseStudyActivityLauncherOptions) {
  const [activeQuiz, setActiveQuiz] = useState<UniversityQuizDetail | null>(null);
  const [loadingQuiz, setLoadingQuiz] = useState(false);
  const [quizOptions, setQuizOptions] = useState<LaunchQuizOptions | null>(null);

  const [activeDeck, setActiveDeck] =
    useState<UniversityFlashcardDeckDetail | null>(null);
  const [loadingDeck, setLoadingDeck] = useState(false);
  const [deckOptions, setDeckOptions] =
    useState<LaunchFlashcardDeckOptions | null>(null);

  const launchQuiz = useCallback(
    async (quizId: string, options?: LaunchQuizOptions) => {
      setQuizOptions(options ?? null);
      setLoadingQuiz(true);
      try {
        const detail = await getQuiz(quizId);
        setActiveQuiz(detail);
      } catch (err) {
        onAnnounce?.(
          err instanceof Error ? err.message : 'Could not load quiz',
        );
      } finally {
        setLoadingQuiz(false);
      }
    },
    [onAnnounce],
  );

  const launchFlashcardDeck = useCallback(
    async (deckId: string, options?: LaunchFlashcardDeckOptions) => {
      setDeckOptions(options ?? null);
      setLoadingDeck(true);
      try {
        const detail = await getFlashcardDeck(deckId);
        setActiveDeck(detail);
      } catch (err) {
        onAnnounce?.(
          err instanceof Error ? err.message : 'Could not load flashcard deck',
        );
      } finally {
        setLoadingDeck(false);
      }
    },
    [onAnnounce],
  );

  const handleRecordQuizAttempt = useCallback(
    async (
      quizId: string,
      score: number,
      options?: RecordQuizAttemptOptions,
    ): Promise<QuizAttemptDetail> => {
      const mergedOptions: RecordQuizAttemptOptions | undefined =
        quizOptions?.learnSessionId !== undefined
          ? { ...options, learnSessionId: quizOptions.learnSessionId }
          : options;
      const attempt = await recordQuizAttempt(quizId, score, mergedOptions);
      setActiveQuiz((prev) =>
        prev && prev.id === quizId ? applyQuizAttempt(prev, attempt) : prev,
      );
      onQuizChanged();
      return attempt;
    },
    [onQuizChanged, quizOptions],
  );

  const handleQuizAttemptCompleted = useCallback(
    (attempt: QuizAttemptDetail) => {
      if (activeQuiz) {
        quizOptions?.onAttemptCompleted?.(activeQuiz.id, attempt);
      }
    },
    [activeQuiz, quizOptions],
  );

  const handleCreateFlashcardsFromMisses = useCallback(
    async (quizId: string, attemptId: string) => {
      const deck = await createFlashcardsFromMissedAttempt(quizId, attemptId);
      const onMutated = quizOptions?.onMutated;
      setActiveQuiz(null);
      setQuizOptions(null);
      setDeckOptions(onMutated ? { onMutated } : null);
      setActiveDeck(deck);
      onFlashcardChanged();
      onMutated?.();
      onAnnounce?.(
        `Created flashcard deck "${deck.title}" from missed questions`,
      );
    },
    [onAnnounce, onFlashcardChanged, quizOptions],
  );

  const handleDeleteQuiz = useCallback(
    async (quizId: string) => {
      await deleteQuiz(quizId);
      const onMutated = quizOptions?.onMutated;
      setActiveQuiz(null);
      setQuizOptions(null);
      onQuizChanged();
      onMutated?.();
      onAnnounce?.('Quiz deleted');
    },
    [onAnnounce, onQuizChanged, quizOptions],
  );

  const handleRecordFlashcardAttempt = useCallback(
    async (deckId: string, masteredCount: number) => {
      try {
        const updated = await recordFlashcardAttempt(deckId, masteredCount);
        setActiveDeck((prev) =>
          prev && prev.id === updated.id ? { ...prev, ...updated } : prev,
        );
        onFlashcardChanged();
        deckOptions?.onMutated?.();
        return updated;
      } catch (err) {
        onAnnounce?.(
          err instanceof Error
            ? `Could not save flashcard attempt: ${err.message}`
            : 'Could not save flashcard attempt',
        );
      }
    },
    [deckOptions, onAnnounce, onFlashcardChanged],
  );

  const handleDeleteFlashcardDeck = useCallback(
    async (deckId: string) => {
      try {
        await deleteFlashcardDeck(deckId);
        const onMutated = deckOptions?.onMutated;
        setActiveDeck(null);
        setDeckOptions(null);
        onFlashcardChanged();
        onMutated?.();
        onAnnounce?.('Flashcard deck deleted');
      } catch (err) {
        onAnnounce?.(
          err instanceof Error
            ? `Could not delete flashcard deck: ${err.message}`
            : 'Could not delete flashcard deck',
        );
      }
    },
    [deckOptions, onAnnounce, onFlashcardChanged],
  );

  const studyModals = (
    <>
      <QuizPlayerModal
        quiz={activeQuiz}
        loading={loadingQuiz}
        onClose={() => {
          setActiveQuiz(null);
          setQuizOptions(null);
        }}
        onRecordAttempt={handleRecordQuizAttempt}
        onAttemptCompleted={handleQuizAttemptCompleted}
        onCreateFlashcardsFromMisses={handleCreateFlashcardsFromMisses}
        onDelete={handleDeleteQuiz}
      />

      <FlashcardPlayerModal
        deck={activeDeck}
        loading={loadingDeck}
        onClose={() => {
          setActiveDeck(null);
          setDeckOptions(null);
        }}
        onRecordAttempt={handleRecordFlashcardAttempt}
        onDelete={handleDeleteFlashcardDeck}
      />
    </>
  );

  return {
    launchQuiz,
    launchFlashcardDeck,
    studyModals,
  };
}

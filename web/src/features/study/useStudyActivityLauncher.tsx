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
import { errorMessage } from '../../shared/lib/errorMessage';
import { useOfflineStatus } from '../offline/OfflineStatus';
import { OfflineFeatureGate } from '../offline/OfflineFeatureGate';
import { needsConnectionMessage } from '../offline/offlineScope';

export interface LaunchQuizOptions {
  learnSessionId?: string | null;
  onAttemptCompleted?: (quizId: string, attempt: QuizAttemptDetail) => void;
  onMutated?: () => void;
}

export interface LaunchFlashcardDeckOptions {
  onMutated?: () => void;
}

export interface UseStudyActivityLauncherOptions {
  onActivityChanged?: () => void;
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
  onActivityChanged,
  onAnnounce,
}: UseStudyActivityLauncherOptions) {
  const { isOffline } = useOfflineStatus();
  const [quizRefreshKey, setQuizRefreshKey] = useState(0);
  const [flashcardRefreshKey, setFlashcardRefreshKey] = useState(0);

  const bumpQuizRefresh = useCallback(() => {
    setQuizRefreshKey((k) => k + 1);
  }, []);

  const bumpFlashcardRefresh = useCallback(() => {
    setFlashcardRefreshKey((k) => k + 1);
  }, []);

  const notifyQuizChanged = useCallback(() => {
    setQuizRefreshKey((k) => k + 1);
    onActivityChanged?.();
  }, [onActivityChanged]);

  const notifyFlashcardChanged = useCallback(() => {
    setFlashcardRefreshKey((k) => k + 1);
    onActivityChanged?.();
  }, [onActivityChanged]);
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
      if (isOffline) {
        onAnnounce?.(needsConnectionMessage('quizzes'));
        return;
      }
      setQuizOptions(options ?? null);
      setLoadingQuiz(true);
      try {
        const detail = await getQuiz(quizId);
        setActiveQuiz(detail);
      } catch (err) {
        onAnnounce?.(
          errorMessage(err, 'Could not load quiz'),
        );
      } finally {
        setLoadingQuiz(false);
      }
    },
    [isOffline, onAnnounce],
  );

  const launchFlashcardDeck = useCallback(
    async (deckId: string, options?: LaunchFlashcardDeckOptions) => {
      if (isOffline) {
        onAnnounce?.(needsConnectionMessage('fsrs'));
        return;
      }
      setDeckOptions(options ?? null);
      setLoadingDeck(true);
      try {
        const detail = await getFlashcardDeck(deckId);
        setActiveDeck(detail);
      } catch (err) {
        onAnnounce?.(
          errorMessage(err, 'Could not load flashcard deck'),
        );
      } finally {
        setLoadingDeck(false);
      }
    },
    [isOffline, onAnnounce],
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
      notifyQuizChanged();
      return attempt;
    },
    [notifyQuizChanged, quizOptions],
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
      notifyFlashcardChanged();
      onMutated?.();
      onAnnounce?.(
        `Created flashcard deck "${deck.title}" from missed questions`,
      );
    },
    [onAnnounce, notifyFlashcardChanged, quizOptions],
  );

  const handleDeleteQuiz = useCallback(
    async (quizId: string) => {
      await deleteQuiz(quizId);
      const onMutated = quizOptions?.onMutated;
      setActiveQuiz(null);
      setQuizOptions(null);
      notifyQuizChanged();
      onMutated?.();
      onAnnounce?.('Quiz deleted');
    },
    [onAnnounce, notifyQuizChanged, quizOptions],
  );

  const handleRecordFlashcardAttempt = useCallback(
    async (deckId: string, masteredCount: number) => {
      try {
        const updated = await recordFlashcardAttempt(deckId, masteredCount);
        setActiveDeck((prev) =>
          prev && prev.id === updated.id ? { ...prev, ...updated } : prev,
        );
        notifyFlashcardChanged();
        deckOptions?.onMutated?.();
        return updated;
      } catch (err) {
        const detail = errorMessage(err, '');
        onAnnounce?.(
          detail
            ? `Could not save flashcard attempt: ${detail}`
            : 'Could not save flashcard attempt',
        );
      }
    },
    [deckOptions, onAnnounce, notifyFlashcardChanged],
  );

  const handleDeleteFlashcardDeck = useCallback(
    async (deckId: string) => {
      try {
        await deleteFlashcardDeck(deckId);
        const onMutated = deckOptions?.onMutated;
        setActiveDeck(null);
        setDeckOptions(null);
        notifyFlashcardChanged();
        onMutated?.();
        onAnnounce?.('Flashcard deck deleted');
      } catch (err) {
        const detail = errorMessage(err, '');
        onAnnounce?.(
          detail
            ? `Could not delete flashcard deck: ${detail}`
            : 'Could not delete flashcard deck',
        );
      }
    },
    [deckOptions, onAnnounce, notifyFlashcardChanged],
  );

  const studyModals = (
    <>
      {isOffline && (activeQuiz || activeDeck || loadingQuiz || loadingDeck) ? (
        <OfflineFeatureGate feature="quizzes" />
      ) : (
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
      )}
    </>
  );

  return {
    launchQuiz,
    launchFlashcardDeck,
    quizRefreshKey,
    flashcardRefreshKey,
    bumpQuizRefresh,
    bumpFlashcardRefresh,
    studyModals,
  };
}

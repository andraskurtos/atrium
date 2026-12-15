import { useCallback, useEffect, useState } from 'react';
import type {
  LearnScope,
  RecordQuizAttemptOptions,
  ReviewRecommendation,
  StudyNextResponse,
  UniversityFlashcardDeckDetail,
  UniversityQuizDetail,
} from '../../types/atrium';
import { getStudyNext } from '../learning/learningClient';
import { updateUniversityItemCompletion } from '../university/universityClient';
import { deleteQuiz, getQuiz, recordQuizAttempt } from '../study/quizClient';
import {
  deleteFlashcardDeck,
  getFlashcardDeck,
  recordFlashcardAttempt,
} from '../study/flashcardClient';
import { QuizPlayerModal } from '../study/QuizPlayerModal';
import { FlashcardPlayerModal } from '../study/FlashcardPlayerModal';
import {
  formatDeadlineCountdown,
  formatExamCountdown,
  getStudyNextActionLabel,
  resolveStudyNextAction,
} from './studyNextHelpers';

interface StudyNextCardProps {
  refreshKey?: number;
  onOpenUniversityItem: (courseId: string, itemId?: string) => void;
  onOpenLearningTopic: (curriculumId: string, topicId?: string) => void;
  onOpenReviewQueue: () => void;
  onStartLearn: (scope: LearnScope, title?: string, autoPrompt?: string) => void;
  onAnnounce?: (message: string) => void;
}

export function StudyNextCard({
  refreshKey = 0,
  onOpenUniversityItem,
  onOpenLearningTopic,
  onOpenReviewQueue,
  onStartLearn,
  onAnnounce,
}: StudyNextCardProps) {
  const [data, setData] = useState<StudyNextResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [completingDeadlineIds, setCompletingDeadlineIds] = useState<Set<string>>(
    () => new Set(),
  );

  // Direct 1-click Quiz & Flashcard modals
  const [activeQuiz, setActiveQuiz] = useState<UniversityQuizDetail | null>(null);
  const [loadingQuiz, setLoadingQuiz] = useState(false);
  const [activeDeck, setActiveDeck] =
    useState<UniversityFlashcardDeckDetail | null>(null);
  const [loadingDeck, setLoadingDeck] = useState(false);

  const loadStudyNext = useCallback(async () => {
    try {
      const res = await getStudyNext(5);
      setData(res);
    } catch {
      // Silently keep previous state on transient network errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStudyNext();
  }, [loadStudyNext, refreshKey]);

  const handleToggleDeadline = async (itemId: string, title: string) => {
    setCompletingDeadlineIds((prev) => new Set(prev).add(itemId));
    try {
      await updateUniversityItemCompletion(itemId, true);
      setData((prev) =>
        prev
          ? {
              ...prev,
              upcomingDeadlines: prev.upcomingDeadlines.filter(
                (d) => d.itemId !== itemId,
              ),
            }
          : prev,
      );
      onAnnounce?.(`Marked "${title}" as completed.`);
    } catch {
      onAnnounce?.(`Failed to complete "${title}".`);
    } finally {
      setCompletingDeadlineIds((prev) => {
        const next = new Set(prev);
        next.delete(itemId);
        return next;
      });
    }
  };

  const handleRecommendationClick = async (rec: ReviewRecommendation) => {
    const route = resolveStudyNextAction(rec);
    switch (route.kind) {
      case 'quiz': {
        setLoadingQuiz(true);
        try {
          const quiz = await getQuiz(route.quizId);
          setActiveQuiz(quiz);
        } catch {
          onAnnounce?.('Could not open quiz.');
        } finally {
          setLoadingQuiz(false);
        }
        return;
      }
      case 'flashcard': {
        setLoadingDeck(true);
        try {
          const deck = await getFlashcardDeck(route.deckId);
          setActiveDeck(deck);
        } catch {
          onAnnounce?.('Could not open flashcard deck.');
        } finally {
          setLoadingDeck(false);
        }
        return;
      }
      case 'learn': {
        onStartLearn(route.scope, route.title, route.autoPrompt);
        return;
      }
      case 'university_item': {
        if (route.courseId) {
          onOpenUniversityItem(route.courseId, route.itemId);
        }
        return;
      }
      case 'learning_topic': {
        onOpenLearningTopic(route.curriculumId, route.topicId);
        return;
      }
    }
  };

  const handleRecordQuizAttempt = async (
    quizId: string,
    score: number,
    options?: RecordQuizAttemptOptions,
  ) => {
    const attempt = await recordQuizAttempt(quizId, score, options);
    void loadStudyNext();
    return attempt;
  };

  const handleDeleteQuiz = async (quizId: string) => {
    await deleteQuiz(quizId);
    setActiveQuiz(null);
    void loadStudyNext();
  };

  const handleRecordDeckAttempt = async (
    deckId: string,
    masteredCount: number,
  ) => {
    const summary = await recordFlashcardAttempt(deckId, masteredCount);
    void loadStudyNext();
    return summary;
  };

  const handleDeleteDeck = async (deckId: string) => {
    await deleteFlashcardDeck(deckId);
    setActiveDeck(null);
    void loadStudyNext();
  };

  const hasExams = (data?.upcomingExams.length ?? 0) > 0;
  const hasDeadlines = (data?.upcomingDeadlines.length ?? 0) > 0;
  const hasRecs = (data?.recommendations.length ?? 0) > 0;

  if (!loading && !hasExams && !hasDeadlines && !hasRecs) {
    return null;
  }

  return (
    <>
      <section className="card study-next-card" aria-labelledby="study-next-heading">
        <div className="card-header study-next-header">
          <div>
            <h2 id="study-next-heading" className="card-title">
              Study Next
            </h2>
            <p className="meta-text">
              FSRS review priorities, upcoming exams, and deadlines
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-compact"
            onClick={onOpenReviewQueue}
          >
            Full queue
          </button>
        </div>

        {loading ? (
          <p className="empty-state meta-text" role="status">
            Loading study priorities…
          </p>
        ) : (
          <div className="study-next-body">
            {(hasExams || hasDeadlines) && (
              <div className="study-next-reminders">
                {hasExams && (
                  <div className="study-next-strip" aria-label="Upcoming exams">
                    <span className="kicker">Exams</span>
                    <div className="study-next-exam-chips">
                      {data!.upcomingExams.slice(0, 3).map((exam) => {
                        const projected = Math.round(
                          exam.projectedAverageMasteryPercent,
                        );
                        const onTrack = projected >= exam.targetMasteryPercent;
                        return (
                          <button
                            key={exam.examItemId}
                            type="button"
                            className={`study-next-exam-chip${onTrack ? ' is-on-track' : ' is-at-risk'}`}
                            onClick={() =>
                              onOpenUniversityItem(exam.courseId, exam.examItemId)
                            }
                            title={`${exam.courseName} · Projected ${projected}% vs target ${exam.targetMasteryPercent}%`}
                          >
                            <span className="study-next-exam-title">
                              {exam.courseCode ? `${exam.courseCode} · ` : ''}
                              {exam.title}
                            </span>
                            <span className="study-next-exam-meta mono-num">
                              <span>{formatExamCountdown(exam.daysRemaining)}</span>
                              <span>
                                {projected}% / {exam.targetMasteryPercent}%
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {hasDeadlines && (
                  <div
                    className="study-next-strip"
                    aria-label="Upcoming deadlines"
                  >
                    <span className="kicker">Deadlines</span>
                    <ul className="hairline-list study-next-deadline-list">
                      {data!.upcomingDeadlines.slice(0, 4).map((dl) => {
                        const countdown = formatDeadlineCountdown(dl.dueAt);
                        const busy = completingDeadlineIds.has(dl.itemId);
                        return (
                          <li key={dl.itemId} className="study-next-deadline-row">
                            <label className="study-next-deadline-check">
                              <input
                                type="checkbox"
                                className="native-checkbox"
                                checked={false}
                                disabled={busy}
                                aria-label={`Mark ${dl.title} as completed`}
                                onChange={() =>
                                  void handleToggleDeadline(dl.itemId, dl.title)
                                }
                              />
                              <span className="row-title study-next-deadline-title">
                                {dl.courseCode ? `${dl.courseCode} · ` : ''}
                                {dl.title}
                              </span>
                            </label>
                            <span
                              className={`study-next-deadline-due mono-num${countdown.isOverdue ? ' is-overdue' : countdown.isUrgent ? ' is-urgent' : ''}`}
                            >
                              {countdown.label}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {hasRecs && (
              <ul
                className="study-next-rec-list"
                aria-label="Recommended study actions"
              >
                {data!.recommendations.slice(0, 5).map((rec) => {
                  const route = resolveStudyNextAction(rec);
                  const actionLabel = getStudyNextActionLabel(route);
                  const masteryRounded = Math.round(rec.effectiveMasteryPercent);
                  const isPrimaryAction =
                    route.kind === 'quiz' ||
                    route.kind === 'flashcard' ||
                    route.kind === 'learn';
                  return (
                    <li
                      key={`${rec.targetKind}:${rec.targetId}:${rec.isWholeExamPractice ? 'exam' : 'item'}`}
                      className="study-next-rec-row"
                    >
                      <div className="study-next-rec-info">
                        <div className="study-next-rec-title-line">
                          <span className="row-title">{rec.title}</span>
                          {rec.isWholeExamPractice && (
                            <span className="pill-accent">Whole Exam</span>
                          )}
                          {rec.isNew && !rec.isWholeExamPractice && (
                            <span className="pill-neutral">New</span>
                          )}
                        </div>
                        <div className="study-next-rec-meta meta-text">
                          {rec.parentTitle && <span>{rec.parentTitle}</span>}
                          <span className="mono-num">
                            {rec.isNew
                              ? 'Unassessed'
                              : `${masteryRounded}% / ${rec.targetMasteryPercent}%`}
                          </span>
                          {rec.reason && <span>{rec.reason}</span>}
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`btn ${isPrimaryAction ? 'btn-primary' : 'btn-secondary'} btn-compact study-next-action-btn`}
                        onClick={() => void handleRecommendationClick(rec)}
                      >
                        {actionLabel}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </section>

      {(activeQuiz || loadingQuiz) && (
        <QuizPlayerModal
          quiz={activeQuiz}
          loading={loadingQuiz}
          onClose={() => setActiveQuiz(null)}
          onRecordAttempt={handleRecordQuizAttempt}
          onDelete={handleDeleteQuiz}
        />
      )}

      {(activeDeck || loadingDeck) && (
        <FlashcardPlayerModal
          deck={activeDeck}
          loading={loadingDeck}
          onClose={() => setActiveDeck(null)}
          onRecordAttempt={handleRecordDeckAttempt}
          onDelete={handleDeleteDeck}
        />
      )}
    </>
  );
}

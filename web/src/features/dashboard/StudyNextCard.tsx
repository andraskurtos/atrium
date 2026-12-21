import { useCallback, useEffect, useState } from 'react';
import type {
  LearnScope,
  ReviewRecommendation,
  StudyNextResponse,
} from '../../types/atrium';
import { getStudyNext } from '../learning/learningClient';
import { updateUniversityItemCompletion } from '../university/universityClient';
import {
  buildStudyNextItem,
  dispatchStudyNextAction,
  formatDeadlineCountdown,
  formatExamCountdown,
} from './studyNextHelpers';
import { useOfflineStatus } from '../offline/OfflineStatus';
import { useI18n } from '../../shared/i18n';
import { NeedsConnectionNotice } from '../offline/OfflineFeatureGate';
import { needsConnectionMessage } from '../offline/offlineScope';

interface StudyNextCardProps {
  refreshKey?: number;
  onOpenUniversityItem: (courseId: string, itemId?: string) => void;
  onOpenLearningTopic: (curriculumId: string, topicId?: string) => void;
  onOpenReviewQueue: () => void;
  onStartLearn: (scope: LearnScope, title?: string, autoPrompt?: string) => void;
  onLaunchQuiz: (quizId: string) => void;
  onLaunchFlashcardDeck: (deckId: string) => void;
  onAnnounce?: (message: string) => void;
}

export function StudyNextCard({
  refreshKey = 0,
  onOpenUniversityItem,
  onOpenLearningTopic,
  onOpenReviewQueue,
  onStartLearn,
  onLaunchQuiz,
  onLaunchFlashcardDeck,
  onAnnounce,
}: StudyNextCardProps) {
  const { isOffline } = useOfflineStatus();
  const [data, setData] = useState<StudyNextResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [completingDeadlineIds, setCompletingDeadlineIds] = useState<Set<string>>(
    () => new Set(),
  );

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
    if (isOffline) {
      onAnnounce?.(needsConnectionMessage('university'));
      return;
    }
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

  const handleRecommendationClick = (rec: ReviewRecommendation) => {
    if (isOffline) {
      onAnnounce?.(needsConnectionMessage('learn'));
      return;
    }
    dispatchStudyNextAction(rec, {
      onLaunchQuiz,
      onLaunchFlashcardDeck,
      onStartLearn,
      onOpenUniversityItem,
      onOpenLearningTopic,
    });
  };

  const hasExams = (data?.upcomingExams.length ?? 0) > 0;
  const hasDeadlines = (data?.upcomingDeadlines.length ?? 0) > 0;
  const hasRecs = (data?.recommendations.length ?? 0) > 0;
  const { t } = useI18n();

  if (isOffline) {
    return (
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
        </div>
        <NeedsConnectionNotice feature="learn" compact />
      </section>
    );
  }

  if (!loading && !hasExams && !hasDeadlines && !hasRecs) {
    return null;
  }

  return (
    <section className="card study-next-card" aria-labelledby="study-next-heading">
        <div className="card-header study-next-header">
          <div>
            <h2 id="study-next-heading" className="card-title">
              {t('today.studyNextTitle')}
            </h2>
            <p className="meta-text">
              {t('today.studyNextSubtitle')}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-compact"
            onClick={onOpenReviewQueue}
          >
            {t('today.studyNextFullQueue')}
          </button>
        </div>

        {loading ? (
          <p className="empty-state meta-text" role="status">
            {t('today.studyNextLoading')}
          </p>
        ) : (
          <div className="study-next-body">
            {(hasExams || hasDeadlines) && (
              <div className="study-next-reminders">
                {hasExams && (
                  <div className="study-next-strip" aria-label={t('today.studyNextExams')}>
                    <span className="kicker">{t('today.studyNextExams')}</span>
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
                            <span className="study-next-exam-top">
                              <span className="study-next-exam-title">
                                {exam.courseCode ? `${exam.courseCode} · ` : ''}
                                {exam.title}
                              </span>
                              <span className="study-next-exam-countdown mono-num">
                                {formatExamCountdown(exam.daysRemaining)}
                              </span>
                            </span>
                            <span className="study-next-exam-bar" aria-hidden="true">
                              <span
                                className="study-next-exam-bar-fill"
                                style={{ width: `${Math.max(2, Math.min(100, projected))}%` }}
                              />
                              <span
                                className="study-next-exam-bar-target"
                                style={{ left: `${Math.min(100, exam.targetMasteryPercent)}%` }}
                              />
                            </span>
                            <span className="study-next-exam-meta mono-num">
                              <span>{t('today.studyNextMastery', { pct: projected })}</span>
                              <span>{t('today.studyNextTarget', { pct: exam.targetMasteryPercent })}</span>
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
                  const item = buildStudyNextItem(rec);
                  return (
                    <li
                      key={`${rec.targetKind}:${rec.targetId}:${rec.isWholeExamPractice ? 'exam' : 'item'}`}
                      className={`study-next-rec-row${item.isPrimaryAction ? ' is-primary' : ''}`}
                    >
                      <div className="study-next-rec-info">
                        <div className="study-next-rec-title-line">
                          <span className="row-title">{rec.title}</span>
                          {item.badgeLabel && item.badgeTone && (
                            <span className={`pill-${item.badgeTone}`}>
                              {item.badgeLabel}
                            </span>
                          )}
                        </div>
                        <div className="study-next-rec-meta meta-text">
                          {rec.parentTitle && <span>{rec.parentTitle}</span>}
                          <span className="mono-num">{item.masteryLabel}</span>
                          {rec.reason && <span>{rec.reason}</span>}
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`btn ${item.isPrimaryAction ? 'btn-primary' : 'btn-secondary'} btn-compact study-next-action-btn`}
                        onClick={() => handleRecommendationClick(rec)}
                      >
                        {item.actionLabel}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </section>
  );
}

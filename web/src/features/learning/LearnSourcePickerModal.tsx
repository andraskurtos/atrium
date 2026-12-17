import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../account/authClient';
import { attachClosedByFallback } from '../../shared/lib/dialogDismiss';
import { createLearnSession } from './learnClient';
import { getCurriculum, listCurriculums } from './learningClient';
import { getUniversityWorkspace } from '../university/universityClient';
import type {
  LearnScope,
  LearnSessionDetail,
  LearningCurriculumDetail,
  LearningCurriculumSummary,
  UniversityCourse,
} from '../../types/atrium';
import { CloseIcon, GraduationCapIcon } from '../../shared/components/Icons';

interface LearnSourcePickerModalProps {
  isOpen: boolean;
  initialScope?: Partial<LearnScope> | null;
  initialTitle?: string | null;
  onClose: () => void;
  onCreated: (session: LearnSessionDetail) => void;
}

export function LearnSourcePickerModal({
  isOpen,
  initialScope,
  initialTitle,
  onClose,
  onCreated,
}: LearnSourcePickerModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [courses, setCourses] = useState<UniversityCourse[]>([]);
  const [curriculums, setCurriculums] = useState<LearningCurriculumSummary[]>(
    [],
  );
  const [curriculumDetails, setCurriculumDetails] = useState<
    Record<string, LearningCurriculumDetail>
  >({});
  const [loadingCurriculums, setLoadingCurriculums] = useState<
    Record<string, boolean>
  >({});

  const [expandedCourses, setExpandedCourses] = useState<Set<string>>(
    () => new Set(),
  );
  const [expandedCurriculums, setExpandedCurriculums] = useState<Set<string>>(
    () => new Set(),
  );

  const [selectedCourseIds, setSelectedCourseIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [selectedCurriculumIds, setSelectedCurriculumIds] = useState<
    Set<string>
  >(() => new Set());
  const [selectedTopicIds, setSelectedTopicIds] = useState<Set<string>>(
    () => new Set(),
  );

  const [titleInput, setTitleInput] = useState('');
  const [freeformTopic, setFreeformTopic] = useState('');
  const [allowWebSearch, setAllowWebSearch] = useState(true);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !isOpen) return;
    return attachClosedByFallback(dialog, () => onCloseRef.current());
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    setSelectedCourseIds(new Set(initialScope?.courseIds ?? []));
    setSelectedItemIds(new Set(initialScope?.activityItemIds ?? []));
    setSelectedCurriculumIds(new Set(initialScope?.curriculumIds ?? []));
    setSelectedTopicIds(new Set(initialScope?.topicIds ?? []));
    setFreeformTopic(initialScope?.freeformTopic ?? '');
    setAllowWebSearch(initialScope?.allowWebSearch ?? true);
    setTitleInput(initialTitle ?? '');
    setError(null);

    let active = true;
    setLoading(true);
    void Promise.all([
      getUniversityWorkspace({ status: 'active' }).catch(() => null),
      listCurriculums('active').catch(() => []),
    ])
      .then(([uni, curs]) => {
        if (!active) return;
        const courseList = uni?.courses ?? [];
        setCourses(courseList);
        setCurriculums(curs);

        // Automatically expand courses that contain preselected items
        const initialItems = new Set(initialScope?.activityItemIds ?? []);
        if (initialItems.size > 0) {
          const toExpand = new Set<string>();
          for (const course of courseList) {
            if (
              course.activities.some((act) =>
                act.items.some((it) => initialItems.has(it.id)),
              )
            ) {
              toExpand.add(course.id);
            }
          }
          setExpandedCourses(toExpand);
        } else {
          setExpandedCourses(new Set());
        }
        setExpandedCurriculums(new Set());
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, initialScope, initialTitle]);

  async function toggleExpandCurriculum(curriculumId: string) {
    const next = new Set(expandedCurriculums);
    if (next.has(curriculumId)) {
      next.delete(curriculumId);
      setExpandedCurriculums(next);
      return;
    }

    next.add(curriculumId);
    setExpandedCurriculums(next);

    if (!curriculumDetails[curriculumId] && !loadingCurriculums[curriculumId]) {
      setLoadingCurriculums((prev) => ({ ...prev, [curriculumId]: true }));
      try {
        const detail = await getCurriculum(curriculumId);
        setCurriculumDetails((prev) => ({ ...prev, [curriculumId]: detail }));
      } catch {
        // Ignore expansion fetch error cleanly
      } finally {
        setLoadingCurriculums((prev) => ({ ...prev, [curriculumId]: false }));
      }
    }
  }

  function toggleSet(
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    id: string,
  ) {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;

    const trimmedTopic = freeformTopic.trim();
    const hasAnySource =
      selectedCourseIds.size > 0 ||
      selectedItemIds.size > 0 ||
      selectedCurriculumIds.size > 0 ||
      selectedTopicIds.size > 0 ||
      trimmedTopic.length > 0;

    if (!hasAnySource) {
      setError(
        'Select at least one course, lecture, curriculum, topic, or enter a custom topic.',
      );
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const detail = await createLearnSession({
        title: titleInput.trim() || null,
        scope: {
          courseIds: [...selectedCourseIds],
          activityItemIds: [...selectedItemIds],
          curriculumIds: [...selectedCurriculumIds],
          topicIds: [...selectedTopicIds],
          freeformTopic: trimmedTopic || null,
          allowWebSearch,
        },
      });
      onCreated(detail);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Could not start Learn session.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  const selectionCount =
    selectedCourseIds.size +
    selectedItemIds.size +
    selectedCurriculumIds.size +
    selectedTopicIds.size;

  return (
    <dialog
      ref={dialogRef}
      className="atrium-dialog learn-source-picker-modal"
      aria-labelledby={titleId}
      onClose={onClose}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="learn-picker-shell">
        <div className="learn-picker-header">
          <div>
            <span className="kicker">Learn Mode · Split-View Tutor</span>
            <h1 id={titleId} className="learn-picker-title">
              Choose Study Sources
            </h1>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onClose}
            aria-label="Close source picker"
          >
            <CloseIcon />
          </button>
        </div>

        <form className="learn-picker-form" onSubmit={handleSubmit}>
          <div className="learn-picker-body">
            {error && <div className="alert alert-danger">{error}</div>}

            <div className="learn-picker-inputs-grid">
              <label className="field-label">
                <span>Topic / Goal (optional if sources selected)</span>
                <input
                  type="text"
                  className="input"
                  value={freeformTopic}
                  onChange={(e) => setFreeformTopic(e.target.value)}
                  placeholder="e.g., Dijkstra vs Bellman-Ford, Fourier Transform…"
                  maxLength={500}
                  autoFocus
                />
              </label>
              <label className="field-label">
                <span>Session Title (optional)</span>
                <input
                  type="text"
                  className="input"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder="Auto-generated from sources"
                  maxLength={200}
                />
              </label>
            </div>

            <label className="learn-picker-toggle">
              <input
                type="checkbox"
                checked={allowWebSearch}
                onChange={(e) => setAllowWebSearch(e.target.checked)}
              />
              <span>
                Allow web search &amp; external references during Learn session
              </span>
            </label>

            {loading ? (
              <div className="learn-picker-loading muted">
                Loading your courses and learning roadmaps…
              </div>
            ) : (
              <div className="learn-picker-sections">
                <section className="learn-picker-section">
                  <h2 className="kicker">University Courses &amp; Lectures</h2>
                  {courses.length === 0 ? (
                    <p className="muted learn-picker-empty">
                      No active university courses found.
                    </p>
                  ) : (
                    <ul className="learn-picker-tree">
                      {courses.map((course) => {
                        const isCourseSelected = selectedCourseIds.has(
                          course.id,
                        );
                        const isExpanded = expandedCourses.has(course.id);
                        const totalItems = course.activities.reduce(
                          (acc, a) => acc + a.items.length,
                          0,
                        );
                        return (
                          <li key={course.id} className="learn-picker-node">
                            <div className="learn-picker-node-row">
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs learn-picker-expand-btn"
                                onClick={() =>
                                  toggleSet(setExpandedCourses, course.id)
                                }
                                disabled={totalItems === 0}
                                aria-expanded={isExpanded}
                                aria-label={`Expand lectures for ${course.name}`}
                              >
                                {totalItems > 0 ? (isExpanded ? '▾' : '▸') : '·'}
                              </button>
                              <label className="learn-picker-check">
                                <input
                                  type="checkbox"
                                  checked={isCourseSelected}
                                  onChange={() =>
                                    toggleSet(setSelectedCourseIds, course.id)
                                  }
                                />
                                <span
                                  className="learn-picker-dot"
                                  style={{ backgroundColor: course.color }}
                                />
                                <span className="learn-picker-label">
                                  {course.code
                                    ? `${course.code} · ${course.name}`
                                    : course.name}
                                </span>
                                {totalItems > 0 && (
                                  <span className="learn-picker-meta muted mono-num">
                                    ({totalItems} items)
                                  </span>
                                )}
                              </label>
                            </div>

                            {isExpanded && totalItems > 0 && (
                              <div className="learn-picker-children">
                                {course.activities
                                  .filter((act) => act.items.length > 0)
                                  .map((act) => (
                                    <div
                                      key={act.id}
                                      className="learn-picker-subgroup"
                                    >
                                      <div className="learn-picker-sublabel">
                                        {act.title || act.activityType}
                                      </div>
                                      {act.items.map((item) => (
                                        <label
                                          key={item.id}
                                          className="learn-picker-check is-child"
                                        >
                                          <input
                                            type="checkbox"
                                            checked={selectedItemIds.has(
                                              item.id,
                                            )}
                                            onChange={() =>
                                              toggleSet(
                                                setSelectedItemIds,
                                                item.id,
                                              )
                                            }
                                          />
                                          <span className="learn-picker-label">
                                            {item.title}
                                            {item.theme ? ` — ${item.theme}` : ''}
                                          </span>
                                        </label>
                                      ))}
                                    </div>
                                  ))}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>

                <section className="learn-picker-section">
                  <h2 className="kicker">Structured Learning Roadmaps</h2>
                  {curriculums.length === 0 ? (
                    <p className="muted learn-picker-empty">
                      No active learning curriculums found.
                    </p>
                  ) : (
                    <ul className="learn-picker-tree">
                      {curriculums.map((cur) => {
                        const isCurrSelected = selectedCurriculumIds.has(
                          cur.id,
                        );
                        const isExpanded = expandedCurriculums.has(cur.id);
                        const detail = curriculumDetails[cur.id];
                        const isLoadingDetail = Boolean(
                          loadingCurriculums[cur.id],
                        );
                        return (
                          <li key={cur.id} className="learn-picker-node">
                            <div className="learn-picker-node-row">
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs learn-picker-expand-btn"
                                onClick={() =>
                                  void toggleExpandCurriculum(cur.id)
                                }
                                aria-expanded={isExpanded}
                                aria-label={`Expand topics for ${cur.title}`}
                              >
                                {isExpanded ? '▾' : '▸'}
                              </button>
                              <label className="learn-picker-check">
                                <input
                                  type="checkbox"
                                  checked={isCurrSelected}
                                  onChange={() =>
                                    toggleSet(setSelectedCurriculumIds, cur.id)
                                  }
                                />
                                <span
                                  className="learn-picker-dot"
                                  style={{ backgroundColor: cur.color }}
                                />
                                <span className="learn-picker-label">
                                  {cur.title}
                                </span>
                                <span className="learn-picker-meta muted mono-num">
                                  ({cur.topicCount} topics)
                                </span>
                              </label>
                            </div>

                            {isExpanded && (
                              <div className="learn-picker-children">
                                {isLoadingDetail ? (
                                  <span className="muted learn-picker-empty">
                                    Loading topics…
                                  </span>
                                ) : detail && detail.modules.length > 0 ? (
                                  detail.modules.map((mod) => (
                                    <div
                                      key={mod.id}
                                      className="learn-picker-subgroup"
                                    >
                                      <div className="learn-picker-sublabel">
                                        {mod.title}
                                      </div>
                                      {mod.topics.map((topic) => (
                                        <label
                                          key={topic.id}
                                          className="learn-picker-check is-child"
                                        >
                                          <input
                                            type="checkbox"
                                            checked={selectedTopicIds.has(
                                              topic.id,
                                            )}
                                            onChange={() =>
                                              toggleSet(
                                                setSelectedTopicIds,
                                                topic.id,
                                              )
                                            }
                                          />
                                          <span className="learn-picker-label">
                                            {topic.title}
                                          </span>
                                        </label>
                                      ))}
                                    </div>
                                  ))
                                ) : (
                                  <span className="muted learn-picker-empty">
                                    No topics in this curriculum yet.
                                  </span>
                                )}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </div>
            )}
          </div>

          <div className="learn-picker-footer">
            <span className="muted learn-picker-count">
              {selectionCount > 0
                ? `${selectionCount} source${selectionCount === 1 ? '' : 's'} selected`
                : freeformTopic.trim()
                  ? 'Freeform topic'
                  : 'Select sources or enter a topic'}
            </span>
            <div className="learn-picker-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={onClose}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting}
              >
                {submitting ? (
                  'Starting…'
                ) : (
                  <>
                    <GraduationCapIcon width={13} height={13} />
                    Start Learn Session
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </dialog>
  );
}

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { formatShortDate, parseDateKey, toDateKey } from '../../data/mockData';
import {
  deleteAttachment,
  downloadAttachment,
  formatFileSize,
  uploadAttachment,
} from '../notes/attachmentsClient';
import {
  allDayDatesToIsoRange,
  CALENDAR_COLOR_PALETTE,
  dateToKey,
  localDateTimeToIso,
} from '../calendar/calendarClient';
import { attachClosedByFallback } from '../../shared/lib/dialogDismiss';
import { listLearnSessions } from '../learning/learnClient';
import {
  buildLearnScopeFromPreExamReadiness,
  buildLearnScopeFromTarget,
  formatLearnStageLabel,
} from '../learning/learnHelpers';
import { getNotesTree } from '../notes/notesClient';
import {
  getCourseExamReadiness,
} from '../learning/learningClient';
import { ExamScopeModal } from './ExamScopeModal';
import {
  buildPreExamReviewPrompt,
  formatExamReadinessSummary,
} from '../learning/learningHelpers';
import {
  defaultRequiredForSignature,
  formatAttendanceCompact,
  formatGradeNumber,
  formatItemGradeLabel,
  formatScheduledTimeLabel,
  getActivityDescriptor,
  getActivityDisplayTitle,
  getAttendanceStatusLabel,
  UNIVERSITY_ACTIVITY_TYPES,
  type CreateActivityInput,
  type CreateActivityItemInput,
  type CreateCourseInput,
  type GenerateSeriesInput,
  type UpdateActivityInput,
  type UpdateActivityItemInput,
  type UpdateCourseGradingInput,
  type UpdateCourseInput,
  type UpdateItemGradeInput,
} from './universityClient';
import {
  deleteUniversityExplainer,
  getUniversityExplainer,
  listCourseExplainers,
  restoreUniversityExplainerRevision,
} from '../study/explainerClient';
import {
  deleteUniversityFlashcardDeck,
  getUniversityFlashcardDeck,
  listCourseFlashcards,
  recordFlashcardAttempt,
} from '../study/flashcardClient';
import {
  createFlashcardsFromMissedAttempt,
  deleteUniversityQuiz,
  getUniversityQuiz,
  listCourseQuizzes,
  recordQuizAttempt,
} from '../study/quizClient';
import type {
  AttachmentSummary,
  AttendanceSummary,
  CourseExamReadiness,
  ExplainerGenerateOptions,
  FlashcardGenerateOptions,
  LearnScope,
  LearnSessionSummary,
  NoteSummary,
  PendingNoteTarget,
  QuizGenerateOptions,
  RecordQuizAttemptOptions,
  StudyGuideJob,
  ThemePreference,
  UniversityActivityItem,
  UniversityActivityType,
  UniversityAttendanceStatus,
  UniversityCourse,
  UniversityCourseActivity,
  UniversityCourseStatus,
  UniversityExplainerDetail,
  UniversityExplainerSummary,
  UniversityFlashcardDeckDetail,
  UniversityFlashcardDeckSummary,
  UniversityQuizDetail,
  UniversityQuizSummary,
  UserCalendar,
} from '../../types/atrium';
import {
  ArrowLeftIcon,
  ChatIcon,
  ChevronRightIcon,
  CloseIcon,
  GraduationCapIcon,
  MoreHorizontalIcon,
  PlusIcon,
} from '../../shared/components/Icons';
import { CourseGradingCard } from './CourseGradingCard';
import { CourseGradingModal } from './CourseGradingModal';
import { ExplainerGeneratorModal } from '../study/ExplainerGeneratorModal';
import { ExplainerViewerModal } from '../study/ExplainerViewerModal';
import { FlashcardGeneratorModal } from '../study/FlashcardGeneratorModal';
import { FlashcardPlayerModal } from '../study/FlashcardPlayerModal';
import { ItemGradeModal } from './ItemGradeModal';
import { MobileActionSheet, type ActionSheetItem } from '../../shared/components/MobileActionSheet';
import { QuizGeneratorModal } from '../study/QuizGeneratorModal';
import { QuizPlayerModal } from '../study/QuizPlayerModal';
import { TimeInput } from '../../shared/components/TimeInput';
import { UniversityCalendarCard } from './UniversityCalendarCard';

interface UniversityPageProps {
  todayKey: string;
  selectedDateKey: string;
  calendar: UserCalendar | null;
  semesters: string[];
  courses: UniversityCourse[];
  loading: boolean;
  initialCourseId: string | null;
  initialFocusItemId?: string | null;
  weekStartsOn?: 'monday' | 'sunday';
  timeFormat?: '24h' | '12h';
  onBackToDashboard: () => void;
  onSelectDate: (dateKey: string) => void;
  onCreateCourse: (input: CreateCourseInput) => Promise<UniversityCourse>;
  onUpdateCourse: (
    courseId: string,
    input: UpdateCourseInput,
  ) => Promise<UniversityCourse>;
  onUpdateCourseGrading: (
    courseId: string,
    input: UpdateCourseGradingInput,
  ) => Promise<void>;
  onDeleteCourse: (courseId: string) => Promise<void>;
  onCreateActivity: (
    courseId: string,
    input: CreateActivityInput,
  ) => Promise<void>;
  onUpdateActivity: (
    activityId: string,
    input: UpdateActivityInput,
  ) => Promise<void>;
  onDeleteActivity: (activityId: string) => Promise<void>;
  onCreateItem: (
    activityId: string,
    input: CreateActivityItemInput,
  ) => Promise<void>;
  onUpdateItem: (
    itemId: string,
    input: UpdateActivityItemInput,
  ) => Promise<void>;
  onUpdateItemGrade: (
    itemId: string,
    input: UpdateItemGradeInput,
  ) => Promise<void>;
  onUpdateItemAttendance: (
    itemId: string,
    status: UniversityAttendanceStatus,
  ) => Promise<void>;
  onUpdateItemCompletion?: (
    itemId: string,
    isCompleted: boolean,
  ) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onGenerateSeries: (
    activityId: string,
    input: GenerateSeriesInput,
  ) => Promise<void>;
  onToggleCalendarVisibility: (calendar: UserCalendar) => Promise<void>;
  onExportIcs: (calendar: UserCalendar) => Promise<void>;
  onOpenLinkedNote?: (target: PendingNoteTarget) => void;
  onAskAboutCourse?: (course: UniversityCourse, prefillPrompt?: string) => void;
  notesRefreshKey?: number;
  isAiConfigured?: boolean;
  studyGuideJobs?: Record<string, StudyGuideJob>;
  onGenerateStudyGuide?: (
    course: UniversityCourse,
    activity: UniversityCourseActivity,
    item: UniversityActivityItem,
  ) => void;
  onOpenStudyGuideThread?: (itemId: string) => void;
  quizRefreshKey?: number;
  quizJobs?: Record<string, StudyGuideJob>;
  onGenerateQuiz?: (
    course: UniversityCourse,
    activity: UniversityCourseActivity | null,
    item: UniversityActivityItem | null,
    options: QuizGenerateOptions,
  ) => void;
  onOpenQuizThread?: (jobKey: string) => void;
  flashcardRefreshKey?: number;
  flashcardJobs?: Record<string, StudyGuideJob>;
  onGenerateFlashcards?: (
    course: UniversityCourse,
    activity: UniversityCourseActivity | null,
    item: UniversityActivityItem | null,
    options: FlashcardGenerateOptions,
  ) => void;
  onOpenFlashcardThread?: (jobKey: string) => void;
  theme?: ThemePreference;
  explainerRefreshKey?: number;
  explainerJobs?: Record<string, StudyGuideJob>;
  onGenerateExplainer?: (
    course: UniversityCourse,
    activity: UniversityCourseActivity | null,
    item: UniversityActivityItem | null,
    options: ExplainerGenerateOptions,
  ) => void;
  onOpenExplainerThread?: (jobKey: string) => void;
  onIterateExplainerInChat?: (
    explainer: UniversityExplainerDetail,
    errorContext?: string,
  ) => void;
  learnSessionsRefreshKey?: number;
  onStartLearn?: (scope: LearnScope, title?: string, autoPrompt?: string) => void;
  onOpenLearnSession?: (sessionId: string) => void;
  onAnnounce?: (message: string) => void;
}

const ATTENDANCE_STATUSES: readonly UniversityAttendanceStatus[] = [
  'pending',
  'attended',
  'missed',
  'excused',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function addMinutesToTime(timeHHMM: string, minutesToAdd: number): string {
  const [h, m] = timeHHMM.split(':').map(Number);
  const total = ((h || 0) * 60 + (m || 0) + minutesToAdd) % (24 * 60);
  const nextH = Math.floor(total / 60);
  const nextM = total % 60;
  return `${pad2(nextH)}:${pad2(nextM)}`;
}

function itemScheduleToForm(
  item: UniversityActivityItem,
  fallbackDateKey: string,
): {
  hasSchedule: boolean;
  isAllDay: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  location: string;
} {
  if (!item.startAt) {
    return {
      hasSchedule: false,
      isAllDay: false,
      startDate: fallbackDateKey,
      startTime: '10:00',
      endDate: fallbackDateKey,
      endTime: '11:30',
      location: item.location ?? '',
    };
  }
  const start = new Date(item.startAt);
  const end = new Date(item.endAt ?? item.startAt);
  if (item.isAllDay) {
    const startDate = item.startAt.slice(0, 10);
    const incEnd = new Date(
      Math.max(start.getTime(), end.getTime() - 86_400_000),
    );
    const endDate = `${incEnd.getUTCFullYear()}-${pad2(incEnd.getUTCMonth() + 1)}-${pad2(incEnd.getUTCDate())}`;
    return {
      hasSchedule: true,
      isAllDay: true,
      startDate,
      startTime: '10:00',
      endDate,
      endTime: '11:30',
      location: item.location ?? '',
    };
  }
  return {
    hasSchedule: true,
    isAllDay: false,
    startDate: dateToKey(start),
    startTime: `${pad2(start.getHours())}:${pad2(start.getMinutes())}`,
    endDate: dateToKey(end),
    endTime: `${pad2(end.getHours())}:${pad2(end.getMinutes())}`,
    location: item.location ?? '',
  };
}

function renderAttendanceProgress(
  activity: UniversityCourseActivity,
  onConfigure: () => void,
) {
  const summary: AttendanceSummary = activity.attendance;
  if (!summary.supportsAttendance) {
    return null;
  }

  if (!summary.hasRequirement) {
    return (
      <div className="uni-attendance-box is-unconfigured">
        <span className="meta-text">
          Attendance requirement not configured
          {summary.totalItemsCount > 0 && (
            <>
              {' '}
              ·{' '}
              <span className="mono-num">
                {summary.attendedCount}/{summary.effectiveTotalCount}
              </span>{' '}
              {getActivityDescriptor(activity.activityType).attendedVerb.toLowerCase()}
            </>
          )}
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-compact"
          onClick={onConfigure}
        >
          Set minimum
        </button>
      </div>
    );
  }

  if (summary.status === 'no_data' || summary.requiredCount === null) {
    return (
      <div className="uni-attendance-box is-unconfigured">
        <span className="meta-text">
          Minimum{' '}
          <strong className="mono-num">{summary.minAttendancePercent}%</strong>{' '}
          required — add sessions or set a planned total to calculate how many
          you need.
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-compact"
          onClick={onConfigure}
        >
          Set total
        </button>
      </div>
    );
  }

  const required = summary.requiredCount;
  const attended = summary.attendedCount;
  const remaining = summary.remainingRequired ?? 0;
  const progressPct =
    required === 0 ? 100 : Math.min(100, Math.round((attended / required) * 100));

  const toneClass =
    summary.status === 'met'
      ? 'is-ok'
      : summary.status === 'impossible'
        ? 'is-danger'
        : summary.status === 'at_risk'
          ? 'is-warn'
          : 'is-accent';

  const ruleParts: string[] = [];
  if (summary.minAttendanceCount !== null) {
    ruleParts.push(`min ${summary.minAttendanceCount}`);
  }
  if (summary.minAttendancePercent !== null) {
    ruleParts.push(`min ${summary.minAttendancePercent}%`);
  }
  if (summary.plannedTotalCount !== null) {
    ruleParts.push(`${summary.plannedTotalCount} planned`);
  }

  return (
    <div className={`uni-attendance-box ${toneClass}`}>
      <div className="uni-attendance-top">
        <div className="uni-attendance-headline">
          <span className="mono-num uni-attendance-fraction">
            {attended} / {required}
          </span>
          {remaining === 0 ? (
            <span className="uni-status-pill is-ok">Requirement met</span>
          ) : summary.status === 'impossible' ? (
            <span className="uni-status-pill is-danger">
              <span className="mono-num">{remaining}</span>
              <span>more needed · cannot reach with current plan</span>
            </span>
          ) : summary.status === 'at_risk' ? (
            <span className="uni-status-pill is-warn">
              <span className="mono-num">{remaining}</span>
              <span>
                more needed
                {summary.maxAllowedMissesLeft === 0
                  ? ' · no misses left'
                  : ' · add sessions or check plan'}
              </span>
            </span>
          ) : (
            <span className="pill-accent uni-pill-spaced">
              <span className="mono-num">{remaining}</span>
              <span>more needed</span>
            </span>
          )}
        </div>
        <span className="meta-text mono-num">
          {ruleParts.join(' · ')}
          {summary.maxAllowedMissesLeft !== null && remaining > 0
            ? ` · ${summary.maxAllowedMissesLeft} ${summary.maxAllowedMissesLeft === 1 ? 'miss' : 'misses'} left`
            : ''}
        </span>
      </div>

      <div
        className="uni-progress-track"
        role="progressbar"
        aria-valuenow={progressPct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`Attendance progress: ${attended} of ${required} required`}
      >
        <div
          className={`uni-progress-fill ${toneClass}`}
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <div className="uni-attendance-meta">
        <span className="meta-text mono-num">
          {summary.attendedCount} done · {summary.missedCount} missed ·{' '}
          {summary.pendingCount} pending
          {summary.excusedCount > 0 ? ` · ${summary.excusedCount} excused` : ''}
        </span>
        {summary.currentRatePercent !== null && (
          <span className="meta-text mono-num">
            {summary.currentRatePercent}% of {summary.effectiveTotalCount}
          </span>
        )}
      </div>
    </div>
  );
}

export function UniversityPage({
  todayKey,
  selectedDateKey,
  calendar,
  semesters,
  courses,
  loading,
  initialCourseId,
  initialFocusItemId = null,
  weekStartsOn = 'monday',
  timeFormat = '24h',
  onBackToDashboard,
  onSelectDate,
  onCreateCourse,
  onUpdateCourse,
  onUpdateCourseGrading,
  onDeleteCourse,
  onCreateActivity,
  onUpdateActivity,
  onDeleteActivity,
  onCreateItem,
  onUpdateItem,
  onUpdateItemGrade,
  onUpdateItemAttendance,
  onUpdateItemCompletion,
  onDeleteItem,
  onGenerateSeries,
  onToggleCalendarVisibility,
  onExportIcs,
  onOpenLinkedNote,
  onAskAboutCourse,
  notesRefreshKey = 0,
  isAiConfigured = false,
  studyGuideJobs = {},
  onGenerateStudyGuide,
  onOpenStudyGuideThread,
  quizRefreshKey = 0,
  quizJobs = {},
  onGenerateQuiz,
  onOpenQuizThread,
  flashcardRefreshKey = 0,
  flashcardJobs = {},
  onGenerateFlashcards,
  onOpenFlashcardThread,
  theme = 'system',
  explainerRefreshKey = 0,
  explainerJobs = {},
  onGenerateExplainer,
  onOpenExplainerThread,
  onIterateExplainerInChat,
  learnSessionsRefreshKey = 0,
  onStartLearn,
  onOpenLearnSession,
  onAnnounce,
}: UniversityPageProps) {
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(
    initialCourseId,
  );
  const [courseNotes, setCourseNotes] = useState<NoteSummary[]>([]);
  const [courseArtifacts, setCourseArtifacts] = useState<AttachmentSummary[]>(
    [],
  );
  const [courseLearnSessions, setCourseLearnSessions] = useState<
    LearnSessionSummary[]
  >([]);
  const [itemNotesMap, setItemNotesMap] = useState<
    Record<string, NoteSummary[]>
  >({});
  const [itemArtifactsMap, setItemArtifactsMap] = useState<
    Record<string, AttachmentSummary[]>
  >({});
  const [uploadingTargetId, setUploadingTargetId] = useState<string | null>(
    null,
  );
  const courseArtifactInputRef = useRef<HTMLInputElement | null>(null);
  const itemArtifactInputRef = useRef<HTMLInputElement | null>(null);
  const pendingItemUploadIdRef = useRef<string | null>(null);
  const itemRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  useEffect(() => {
    if (!selectedCourseId) {
      setCourseNotes([]);
      setCourseArtifacts([]);
      setItemNotesMap({});
      setItemArtifactsMap({});
      return;
    }
    let cancelled = false;
    void getNotesTree()
      .then((tree) => {
        if (cancelled) return;
        for (const sem of tree.university ?? []) {
          const found = sem.courses.find((c) => c.id === selectedCourseId);
          if (found) {
            setCourseNotes(found.notes);
            setCourseArtifacts(found.artifacts);
            const notesMap: Record<string, NoteSummary[]> = {};
            const map: Record<string, AttachmentSummary[]> = {};
            for (const act of found.activities) {
              for (const item of act.items) {
                notesMap[item.id] =
                  item.notes && item.notes.length > 0
                    ? item.notes
                    : item.note
                      ? [item.note]
                      : [];
                map[item.id] = item.artifacts;
              }
            }
            setItemNotesMap(notesMap);
            setItemArtifactsMap(map);
            return;
          }
        }
        setCourseNotes([]);
        setCourseArtifacts([]);
        setItemNotesMap({});
        setItemArtifactsMap({});
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [courses, selectedCourseId, notesRefreshKey]);

  useEffect(() => {
    if (!selectedCourseId) {
      setCourseLearnSessions([]);
      return;
    }
    let cancelled = false;
    void listLearnSessions({ courseId: selectedCourseId })
      .then((list) => {
        if (!cancelled) {
          setCourseLearnSessions(list);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCourseLearnSessions([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCourseId, learnSessionsRefreshKey]);

  const handleUploadCourseArtifact = async (
    e: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedCourseId) return;
    setUploadingTargetId(selectedCourseId);
    try {
      const created = await uploadAttachment(file, {
        kind: 'artifact',
        universityCourseId: selectedCourseId,
      });
      setCourseArtifacts((prev) => [...prev, created]);
      onAnnounce?.(`Uploaded "${file.name}"`);
    } catch (err) {
      onAnnounce?.(
        err instanceof Error ? err.message : 'Could not upload course file',
      );
    } finally {
      setUploadingTargetId(null);
    }
  };

  const handleDeleteCourseArtifact = async (art: AttachmentSummary) => {
    try {
      await deleteAttachment(art.id);
      setCourseArtifacts((prev) => prev.filter((a) => a.id !== art.id));
      onAnnounce?.(`Removed "${art.fileName}"`);
    } catch (err) {
      onAnnounce?.(
        err instanceof Error ? err.message : 'Could not delete artifact',
      );
    }
  };

  const handleUploadItemArtifact = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const itemId = pendingItemUploadIdRef.current;
    pendingItemUploadIdRef.current = null;
    if (!file || !itemId) return;
    setUploadingTargetId(itemId);
    try {
      const created = await uploadAttachment(file, {
        kind: 'artifact',
        universityActivityItemId: itemId,
      });
      setItemArtifactsMap((prev) => ({
        ...prev,
        [itemId]: [...(prev[itemId] ?? []), created],
      }));
      onAnnounce?.(`Uploaded "${file.name}"`);
    } catch (err) {
      onAnnounce?.(
        err instanceof Error ? err.message : 'Could not upload file',
      );
    } finally {
      setUploadingTargetId(null);
    }
  };

  const handleDeleteItemArtifact = async (
    itemId: string,
    art: AttachmentSummary,
  ) => {
    try {
      await deleteAttachment(art.id);
      setItemArtifactsMap((prev) => ({
        ...prev,
        [itemId]: (prev[itemId] ?? []).filter((a) => a.id !== art.id),
      }));
      onAnnounce?.(`Removed "${art.fileName}"`);
    } catch (err) {
      onAnnounce?.(
        err instanceof Error ? err.message : 'Could not delete artifact',
      );
    }
  };
  const [semesterFilter, setSemesterFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('active');
  const [mobileSubTab, setMobileSubTab] = useState<'courses' | 'schedule'>(
    'courses',
  );
  const [mobileSheet, setMobileSheet] = useState<
    | { kind: 'course'; course: UniversityCourse }
    | { kind: 'activity'; course: UniversityCourse; activity: UniversityCourseActivity }
    | {
        kind: 'item';
        course: UniversityCourse;
        activity: UniversityCourseActivity;
        item: UniversityActivityItem;
      }
    | null
  >(null);
  const [pendingDeleteCourseId, setPendingDeleteCourseId] = useState<
    string | null
  >(null);
  const [pendingDeleteActivityId, setPendingDeleteActivityId] = useState<
    string | null
  >(null);
  const [pendingDeleteItemId, setPendingDeleteItemId] = useState<string | null>(
    null,
  );
  const [courseQuizzes, setCourseQuizzes] = useState<UniversityQuizSummary[]>(
    [],
  );
  const [quizGenTarget, setQuizGenTarget] = useState<{
    course: UniversityCourse;
    activity: UniversityCourseActivity | null;
    item: UniversityActivityItem | null;
    label: string;
    scopeKind: 'lecture' | 'course';
  } | null>(null);
  const [activeQuiz, setActiveQuiz] = useState<UniversityQuizDetail | null>(
    null,
  );
  const [loadingQuiz, setLoadingQuiz] = useState(false);
  const [courseExplainers, setCourseExplainers] = useState<
    UniversityExplainerSummary[]
  >([]);
  const [explainerGenTarget, setExplainerGenTarget] = useState<{
    course: UniversityCourse;
    activity: UniversityCourseActivity | null;
    item: UniversityActivityItem | null;
    label: string;
    scopeKind: 'lecture' | 'course';
  } | null>(null);
  const [activeExplainer, setActiveExplainer] =
    useState<UniversityExplainerDetail | null>(null);
  const [loadingExplainer, setLoadingExplainer] = useState(false);
  const explainerRequestIdRef = useRef(0);
  const activeExplainerIdRef = useRef<string | null>(null);
  activeExplainerIdRef.current = activeExplainer?.id ?? null;
  const [busyActionIds, setBusyActionIds] = useState<Record<string, boolean>>(
    {},
  );

  // Course modal state
  const [courseModalOpen, setCourseModalOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState<UniversityCourse | null>(
    null,
  );
  const [courseName, setCourseName] = useState('');
  const [courseCode, setCourseCode] = useState('');
  const [courseSemester, setCourseSemester] = useState('');
  const [courseInstructor, setCourseInstructor] = useState('');
  const [courseCredits, setCourseCredits] = useState('');
  const [courseTargetMastery, setCourseTargetMastery] = useState('');
  const [courseColor, setCourseColor] = useState<string>(
    CALENDAR_COLOR_PALETTE[2],
  );
  const [courseStatus, setCourseStatus] =
    useState<UniversityCourseStatus>('active');
  const [courseDescription, setCourseDescription] = useState('');
  const [courseError, setCourseError] = useState<string | null>(null);
  const [courseSaving, setCourseSaving] = useState(false);

  // Pre-exam readiness state
  const [examReadiness, setExamReadiness] = useState<CourseExamReadiness | null>(
    null,
  );
  const [readinessNonce, setReadinessNonce] = useState(0);
  const [examScopeModalItemId, setExamScopeModalItemId] = useState<
    string | null
  >(null);

  // Grading modals state
  const [gradingModalOpen, setGradingModalOpen] = useState(false);
  const [gradingItemTarget, setGradingItemTarget] = useState<{
    item: UniversityActivityItem;
    activity: UniversityCourseActivity;
  } | null>(null);

  // Activity modal state
  const [activityModalOpen, setActivityModalOpen] = useState(false);
  const [editingActivity, setEditingActivity] =
    useState<UniversityCourseActivity | null>(null);
  const [actType, setActType] = useState<UniversityActivityType>('lecture');
  const [actTitle, setActTitle] = useState('');
  const [actLocation, setActLocation] = useState('');
  const [actDescription, setActDescription] = useState('');
  const [actMinCount, setActMinCount] = useState('');
  const [actMinPercent, setActMinPercent] = useState('');
  const [actPlannedTotal, setActPlannedTotal] = useState('');
  const [actRequiredForSignature, setActRequiredForSignature] = useState(true);
  const [actDefaultPassingGrade, setActDefaultPassingGrade] = useState('');
  const [actError, setActError] = useState<string | null>(null);
  const [actSaving, setActSaving] = useState(false);

  // Item modal state
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [itemTargetActivity, setItemTargetActivity] =
    useState<UniversityCourseActivity | null>(null);
  const [editingItem, setEditingItem] = useState<UniversityActivityItem | null>(
    null,
  );
  const [itemTitle, setItemTitle] = useState('');
  const [itemTheme, setItemTheme] = useState('');
  const [itemNotes, setItemNotes] = useState('');
  const [itemSequence, setItemSequence] = useState('');
  const [itemStatus, setItemStatus] =
    useState<UniversityAttendanceStatus>('pending');
  const [itemGradeMode, setItemGradeMode] = useState<'percent' | 'score'>('percent');
  const [itemGradePercent, setItemGradePercent] = useState('');
  const [itemGradeScore, setItemGradeScore] = useState('');
  const [itemGradeMaxScore, setItemGradeMaxScore] = useState('');
  const [itemPassingGrade, setItemPassingGrade] = useState('');
  const [itemSignatureOverride, setItemSignatureOverride] = useState<'inherit' | 'yes' | 'no'>('inherit');
  const [itemHasSchedule, setItemHasSchedule] = useState(false);
  const [itemIsAllDay, setItemIsAllDay] = useState(false);
  const [itemStartDate, setItemStartDate] = useState(selectedDateKey);
  const [itemStartTime, setItemStartTime] = useState('10:00');
  const [itemEndDate, setItemEndDate] = useState(selectedDateKey);
  const [itemEndTime, setItemEndTime] = useState('11:30');
  const [itemLocation, setItemLocation] = useState('');
  const [itemError, setItemError] = useState<string | null>(null);
  const [itemSaving, setItemSaving] = useState(false);

  // Series modal state
  const [seriesModalOpen, setSeriesModalOpen] = useState(false);
  const [seriesTargetActivity, setSeriesTargetActivity] =
    useState<UniversityCourseActivity | null>(null);
  const [seriesPrefix, setSeriesPrefix] = useState('');
  const [seriesStartNum, setSeriesStartNum] = useState('1');
  const [seriesCount, setSeriesCount] = useState('12');
  const [seriesIntervalWeeks, setSeriesIntervalWeeks] = useState('1');
  const [seriesIsAllDay, setSeriesIsAllDay] = useState(false);
  const [seriesStartDate, setSeriesStartDate] = useState(selectedDateKey);
  const [seriesStartTime, setSeriesStartTime] = useState('10:00');
  const [seriesEndTime, setSeriesEndTime] = useState('11:30');
  const [seriesLocation, setSeriesLocation] = useState('');
  const [seriesDefaultTheme, setSeriesDefaultTheme] = useState('');
  const [seriesError, setSeriesError] = useState<string | null>(null);
  const [seriesSaving, setSeriesSaving] = useState(false);

  const courseDialogRef = useRef<HTMLDialogElement | null>(null);
  const activityDialogRef = useRef<HTMLDialogElement | null>(null);
  const itemDialogRef = useRef<HTMLDialogElement | null>(null);
  const seriesDialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    if (initialCourseId) {
      setSelectedCourseId(initialCourseId);
    }
  }, [initialCourseId]);

  useEffect(() => {
    if (!initialFocusItemId) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      const row = itemRowRefs.current.get(initialFocusItemId);
      if (row) {
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [initialFocusItemId, selectedCourseId, courses]);

  useEffect(() => {
    if (!selectedCourseId) {
      setCourseQuizzes([]);
      return;
    }
    let active = true;
    void listCourseQuizzes(selectedCourseId)
      .then((list) => {
        if (active) setCourseQuizzes(list);
      })
      .catch(() => {
        if (active) setCourseQuizzes([]);
      });
    return () => {
      active = false;
    };
  }, [selectedCourseId, quizRefreshKey]);

  const courseWideQuizzes = useMemo(
    () => courseQuizzes.filter((q) => !q.universityActivityItemId),
    [courseQuizzes],
  );

  const itemQuizzesMap = useMemo(() => {
    const map: Record<string, UniversityQuizSummary[]> = {};
    for (const q of courseQuizzes) {
      if (!q.universityActivityItemId) continue;
      if (!map[q.universityActivityItemId]) map[q.universityActivityItemId] = [];
      map[q.universityActivityItemId].push(q);
    }
    return map;
  }, [courseQuizzes]);

  const handleOpenQuiz = async (quizId: string) => {
    setLoadingQuiz(true);
    try {
      const detail = await getUniversityQuiz(quizId);
      setActiveQuiz(detail);
    } catch (err) {
      onAnnounce?.(
        err instanceof Error ? err.message : 'Could not load quiz',
      );
    } finally {
      setLoadingQuiz(false);
    }
  };

  const handleRecordQuizAttempt = async (
    quizId: string,
    score: number,
    options?: RecordQuizAttemptOptions,
  ) => {
    const attempt = await recordQuizAttempt(quizId, score, options);
    const applyAttempt = <T extends UniversityQuizSummary>(q: T): T => ({
      ...q,
      attemptCount: q.attemptCount + 1,
      lastScore: attempt.score,
      bestScore:
        q.bestScore !== null
          ? Math.max(q.bestScore, attempt.score)
          : attempt.score,
      lastPlayedAt: attempt.completedAt,
    });
    setCourseQuizzes((prev) =>
      prev.map((q) => (q.id === quizId ? applyAttempt(q) : q)),
    );
    setActiveQuiz((prev) =>
      prev && prev.id === quizId ? applyAttempt(prev) : prev,
    );
    return attempt;
  };

  const handleDeleteQuiz = async (quizId: string) => {
    await deleteUniversityQuiz(quizId);
    setCourseQuizzes((prev) => prev.filter((q) => q.id !== quizId));
    setActiveQuiz(null);
    onAnnounce?.('Quiz deleted');
  };

  const handleCreateFlashcardsFromMisses = async (
    quizId: string,
    attemptId: string,
  ) => {
    const deck = await createFlashcardsFromMissedAttempt(quizId, attemptId);
    setCourseFlashcards((prev) => [deck, ...prev]);
    setActiveQuiz(null);
    setActiveFlashcardDeck(deck);
    onAnnounce?.(
      `Created flashcard deck "${deck.title}" from missed questions`,
    );
  };

  // Flashcards state & handlers
  const [courseFlashcards, setCourseFlashcards] = useState<
    UniversityFlashcardDeckSummary[]
  >([]);
  const [activeFlashcardDeck, setActiveFlashcardDeck] =
    useState<UniversityFlashcardDeckDetail | null>(null);
  const [loadingFlashcardDeck, setLoadingFlashcardDeck] = useState(false);
  const [flashcardGenTarget, setFlashcardGenTarget] = useState<{
    course: UniversityCourse;
    activity: UniversityCourseActivity | null;
    item: UniversityActivityItem | null;
    label: string;
    scopeKind: 'lecture' | 'course';
  } | null>(null);

  useEffect(() => {
    if (!selectedCourseId) {
      setCourseFlashcards([]);
      return;
    }
    let active = true;
    void listCourseFlashcards(selectedCourseId)
      .then((list) => {
        if (active) setCourseFlashcards(list);
      })
      .catch(() => {
        if (active) setCourseFlashcards([]);
      });
    return () => {
      active = false;
    };
  }, [selectedCourseId, flashcardRefreshKey]);

  const courseWideFlashcards = useMemo(
    () => courseFlashcards.filter((d) => !d.universityActivityItemId),
    [courseFlashcards],
  );

  const itemFlashcardsMap = useMemo(() => {
    const map: Record<string, UniversityFlashcardDeckSummary[]> = {};
    for (const d of courseFlashcards) {
      if (!d.universityActivityItemId) continue;
      if (!map[d.universityActivityItemId]) map[d.universityActivityItemId] = [];
      map[d.universityActivityItemId].push(d);
    }
    return map;
  }, [courseFlashcards]);

  const handleOpenFlashcardDeck = async (deckId: string) => {
    setLoadingFlashcardDeck(true);
    try {
      const detail = await getUniversityFlashcardDeck(deckId);
      setActiveFlashcardDeck(detail);
    } catch (err) {
      onAnnounce?.(
        err instanceof Error ? err.message : 'Could not load flashcard deck',
      );
    } finally {
      setLoadingFlashcardDeck(false);
    }
  };

  const handleRecordFlashcardAttempt = async (
    deckId: string,
    masteredCount: number,
  ) => {
    try {
      const updated = await recordFlashcardAttempt(deckId, masteredCount);
      setCourseFlashcards((prev) =>
        prev.map((d) => (d.id === updated.id ? updated : d)),
      );
      setActiveFlashcardDeck((prev) =>
        prev && prev.id === updated.id ? { ...prev, ...updated } : prev,
      );
      return updated;
    } catch (err) {
      onAnnounce?.(
        err instanceof Error
          ? `Could not save flashcard attempt: ${err.message}`
          : 'Could not save flashcard attempt',
      );
    }
  };

  const handleDeleteFlashcardDeck = async (deckId: string) => {
    try {
      await deleteUniversityFlashcardDeck(deckId);
      setCourseFlashcards((prev) => prev.filter((d) => d.id !== deckId));
      setActiveFlashcardDeck(null);
      onAnnounce?.('Flashcard deck deleted');
    } catch (err) {
      onAnnounce?.(
        err instanceof Error
          ? `Could not delete flashcard deck: ${err.message}`
          : 'Could not delete flashcard deck',
      );
    }
  };

  useEffect(() => {
    if (!selectedCourseId) {
      setCourseExplainers([]);
      return;
    }
    let active = true;
    void listCourseExplainers(selectedCourseId)
      .then((list) => {
        if (active) setCourseExplainers(list);
      })
      .catch(() => {
        if (active) setCourseExplainers([]);
      });
    return () => {
      active = false;
    };
  }, [selectedCourseId, explainerRefreshKey]);

  // If the currently viewed explainer was updated in chat, reload it live
  useEffect(() => {
    const currentId = activeExplainerIdRef.current;
    if (!currentId || explainerRefreshKey === 0) return;
    let active = true;
    void getUniversityExplainer(currentId)
      .then((detail) => {
        if (active && activeExplainerIdRef.current === currentId) {
          setActiveExplainer(detail);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [explainerRefreshKey]);

  const courseWideExplainers = useMemo(
    () => courseExplainers.filter((e) => !e.universityActivityItemId),
    [courseExplainers],
  );

  const itemExplainersMap = useMemo(() => {
    const map: Record<string, UniversityExplainerSummary[]> = {};
    for (const e of courseExplainers) {
      if (!e.universityActivityItemId) continue;
      if (!map[e.universityActivityItemId]) map[e.universityActivityItemId] = [];
      map[e.universityActivityItemId].push(e);
    }
    return map;
  }, [courseExplainers]);

  const handleCloseExplainer = () => {
    explainerRequestIdRef.current += 1;
    setLoadingExplainer(false);
    setActiveExplainer(null);
  };

  const handleOpenExplainer = async (explainerId: string) => {
    const reqId = ++explainerRequestIdRef.current;
    setLoadingExplainer(true);
    try {
      const detail = await getUniversityExplainer(explainerId);
      if (explainerRequestIdRef.current !== reqId) return;
      setActiveExplainer(detail);
    } catch (err) {
      if (explainerRequestIdRef.current !== reqId) return;
      onAnnounce?.(
        err instanceof Error ? err.message : 'Could not load explainer',
      );
    } finally {
      if (explainerRequestIdRef.current === reqId) {
        setLoadingExplainer(false);
      }
    }
  };

  const handleRestoreExplainerRevision = async (
    explainerId: string,
    version: number,
  ) => {
    try {
      const updated = await restoreUniversityExplainerRevision(
        explainerId,
        version,
      );
      if (activeExplainerIdRef.current === updated.id) {
        setActiveExplainer(updated);
      }
      setCourseExplainers((prev) =>
        prev.map((e) =>
          e.id === updated.id
            ? {
                ...e,
                title: updated.title,
                description: updated.description,
                version: updated.version,
                updatedAt: updated.updatedAt,
              }
            : e,
        ),
      );
      onAnnounce?.(`Restored v${version} as v${updated.version}`);
    } catch (err) {
      onAnnounce?.(
        err instanceof Error ? err.message : 'Could not restore revision',
      );
    }
  };

  const handleDeleteExplainer = async (explainerId: string) => {
    try {
      await deleteUniversityExplainer(explainerId);
      setCourseExplainers((prev) => prev.filter((e) => e.id !== explainerId));
      handleCloseExplainer();
      onAnnounce?.('Explainer deleted');
    } catch (err) {
      onAnnounce?.(
        err instanceof Error ? err.message : 'Could not delete explainer',
      );
    }
  };

  useEffect(() => {
    const syncDialog = (
      dialog: HTMLDialogElement | null,
      open: boolean,
    ) => {
      if (!dialog) return;
      if (open && !dialog.open) dialog.showModal();
      else if (!open && dialog.open) dialog.close();
    };
    syncDialog(courseDialogRef.current, courseModalOpen);
    syncDialog(activityDialogRef.current, activityModalOpen);
    syncDialog(itemDialogRef.current, itemModalOpen);
    syncDialog(seriesDialogRef.current, seriesModalOpen);
  }, [courseModalOpen, activityModalOpen, itemModalOpen, seriesModalOpen]);

  const hasUnassignedSemester = useMemo(
    () => courses.some((c) => !c.semester || !c.semester.trim()),
    [courses],
  );

  const filteredCourses = useMemo(() => {
    return courses.filter((course) => {
      if (statusFilter !== 'all' && course.status !== statusFilter) {
        return false;
      }
      if (semesterFilter === '__unassigned__') {
        return !course.semester || !course.semester.trim();
      }
      if (semesterFilter !== 'all') {
        return (
          (course.semester ?? '').toLowerCase() === semesterFilter.toLowerCase()
        );
      }
      return true;
    });
  }, [courses, semesterFilter, statusFilter]);

  const selectedCourse = useMemo(
    () => courses.find((c) => c.id === selectedCourseId) ?? null,
    [courses, selectedCourseId],
  );

  useEffect(() => {
    if (!selectedCourseId) {
      setExamReadiness(null);
      return;
    }
    let active = true;
    void getCourseExamReadiness(selectedCourseId)
      .then((summary) => {
        if (active) setExamReadiness(summary);
      })
      .catch(() => {
        if (active) setExamReadiness(null);
      });
    return () => {
      active = false;
    };
  }, [
    selectedCourseId,
    selectedCourse?.targetMasteryPercent,
    selectedCourse?.activities,
    quizRefreshKey,
    readinessNonce,
  ]);

  useEffect(() => {
    const dialog = courseDialogRef.current;
    if (!dialog || !courseModalOpen) return;
    return attachClosedByFallback(dialog, () => setCourseModalOpen(false));
  }, [courseModalOpen]);

  useEffect(() => {
    if (selectedCourseId && !selectedCourse) {
      setSelectedCourseId(null);
    }
  }, [selectedCourseId, selectedCourse]);

  const summaryCounts = useMemo(() => {
    const active = courses.filter((c) => c.status === 'active');
    let activitiesCount = 0;
    let metCount = 0;
    let trackedReqCount = 0;
    for (const c of active) {
      activitiesCount += c.activities.length;
      for (const a of c.activities) {
        if (a.attendance.supportsAttendance && a.attendance.hasRequirement) {
          trackedReqCount += 1;
          if (a.attendance.status === 'met') metCount += 1;
        }
      }
    }
    return {
      activeCourses: active.length,
      activitiesCount,
      metCount,
      trackedReqCount,
    };
  }, [courses]);

  // Open Course Modal
  const openCreateCourse = () => {
    setEditingCourse(null);
    setCourseName('');
    setCourseCode('');
    setCourseSemester(
      semesterFilter !== 'all' && semesterFilter !== '__unassigned__'
        ? semesterFilter
        : '',
    );
    setCourseInstructor('');
    setCourseCredits('');
    setCourseTargetMastery('');
    setCourseColor(
      CALENDAR_COLOR_PALETTE[courses.length % CALENDAR_COLOR_PALETTE.length],
    );
    setCourseStatus('active');
    setCourseDescription('');
    setCourseError(null);
    setCourseModalOpen(true);
  };

  const openEditCourse = (course: UniversityCourse) => {
    setEditingCourse(course);
    setCourseName(course.name);
    setCourseCode(course.code ?? '');
    setCourseSemester(course.semester ?? '');
    setCourseInstructor(course.instructor ?? '');
    setCourseCredits(course.credits !== null ? String(course.credits) : '');
    setCourseTargetMastery(
      course.targetMasteryPercent !== undefined &&
        course.targetMasteryPercent !== null
        ? String(course.targetMasteryPercent)
        : '',
    );
    setCourseColor(course.color);
    setCourseStatus(course.status);
    setCourseDescription(course.description ?? '');
    setCourseError(null);
    setCourseModalOpen(true);
  };

  const handleSubmitCourse = async (e: FormEvent) => {
    e.preventDefault();
    setCourseError(null);
    const trimmedName = courseName.trim();
    if (!trimmedName) {
      setCourseError('Course name is required.');
      return;
    }

    let parsedCredits: number | null = null;
    if (courseCredits.trim()) {
      const val = Number(courseCredits.trim());
      if (!Number.isFinite(val) || val < 0 || val > 100) {
        setCourseError('Credits must be a number between 0 and 100.');
        return;
      }
      parsedCredits = val;
    }

    let parsedTargetMastery: number | null = null;
    if (courseTargetMastery.trim()) {
      const parsed = Number.parseInt(courseTargetMastery.trim(), 10);
      if (
        !Number.isFinite(parsed) ||
        String(parsed) !== courseTargetMastery.trim() ||
        parsed < 0 ||
        parsed > 100
      ) {
        setCourseError(
          'Target mastery must be a whole percentage from 0 to 100.',
        );
        return;
      }
      parsedTargetMastery = parsed;
    }

    const basePayload = {
      name: trimmedName,
      code: courseCode.trim() || null,
      semester: courseSemester.trim() || null,
      instructor: courseInstructor.trim() || null,
      credits: parsedCredits,
      color: courseColor,
      status: courseStatus,
      description: courseDescription.trim() || null,
      targetMasteryPercent: parsedTargetMastery,
    };

    setCourseSaving(true);
    try {
      if (editingCourse) {
        await onUpdateCourse(editingCourse.id, {
          ...basePayload,
          clearTargetMasteryPercent:
            parsedTargetMastery === null &&
            editingCourse.targetMasteryPercent !== null &&
            editingCourse.targetMasteryPercent !== undefined,
        });
      } else {
        const created = await onCreateCourse(basePayload);
        setSelectedCourseId(created.id);
      }
      setCourseModalOpen(false);
    } catch (err) {
      setCourseError(
        err instanceof Error ? err.message : 'Could not save course.',
      );
    } finally {
      setCourseSaving(false);
    }
  };

  // Open Activity Modal
  const openCreateActivity = () => {
    setEditingActivity(null);
    setActType('lecture');
    setActTitle('');
    setActLocation('');
    setActDescription('');
    setActMinCount('');
    setActMinPercent('');
    setActPlannedTotal('');
    setActRequiredForSignature(defaultRequiredForSignature('lecture'));
    setActDefaultPassingGrade('');
    setActError(null);
    setActivityModalOpen(true);
  };

  const openEditActivity = (activity: UniversityCourseActivity) => {
    setEditingActivity(activity);
    setActType(activity.activityType);
    setActTitle(activity.title ?? '');
    setActLocation(activity.defaultLocation ?? '');
    setActDescription(activity.description ?? '');
    setActMinCount(
      activity.minAttendanceCount !== null
        ? String(activity.minAttendanceCount)
        : '',
    );
    setActMinPercent(
      activity.minAttendancePercent !== null
        ? String(activity.minAttendancePercent)
        : '',
    );
    setActPlannedTotal(
      activity.plannedTotalCount !== null
        ? String(activity.plannedTotalCount)
        : '',
    );
    setActRequiredForSignature(
      activity.requiredForSignature ??
        defaultRequiredForSignature(activity.activityType),
    );
    setActDefaultPassingGrade(
      activity.defaultPassingGradePercent !== undefined &&
        activity.defaultPassingGradePercent !== null
        ? String(activity.defaultPassingGradePercent)
        : '',
    );
    setActError(null);
    setActivityModalOpen(true);
  };

  const handleSubmitActivity = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedCourse) return;
    setActError(null);

    const descriptor = getActivityDescriptor(actType);
    let minCount: number | null = null;
    let minPercent: number | null = null;
    let plannedTotal: number | null = null;
    let defaultPassing: number | null = null;

    if (descriptor.supportsAttendance) {
      if (actMinCount.trim()) {
        const parsed = Number.parseInt(actMinCount.trim(), 10);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1000) {
          setActError('Minimum attendance count must be 0–1000.');
          return;
        }
        minCount = parsed;
      }
      if (actMinPercent.trim()) {
        const parsed = Number(actMinPercent.trim());
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
          setActError('Minimum attendance percentage must be 0–100.');
          return;
        }
        minPercent = parsed;
      }
      if (actPlannedTotal.trim()) {
        const parsed = Number.parseInt(actPlannedTotal.trim(), 10);
        if (!Number.isFinite(parsed) || parsed < 1 || parsed > 1000) {
          setActError('Planned total must be 1–1000.');
          return;
        }
        plannedTotal = parsed;
      }
    }

    if (actDefaultPassingGrade.trim()) {
      const parsed = Number(actDefaultPassingGrade.trim());
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
        setActError('Default passing grade must be 0–100%.');
        return;
      }
      defaultPassing = parsed;
    }

    setActSaving(true);
    try {
      if (editingActivity) {
        await onUpdateActivity(editingActivity.id, {
          title: actTitle.trim() || null,
          description: actDescription.trim() || null,
          defaultLocation: actLocation.trim() || null,
          minAttendanceCount: minCount,
          minAttendancePercent: minPercent,
          plannedTotalCount: plannedTotal,
          requiredForSignature: actRequiredForSignature,
          defaultPassingGradePercent: defaultPassing,
        });
      } else {
        await onCreateActivity(selectedCourse.id, {
          activityType: actType,
          title: actTitle.trim() || null,
          description: actDescription.trim() || null,
          defaultLocation: actLocation.trim() || null,
          minAttendanceCount: minCount,
          minAttendancePercent: minPercent,
          plannedTotalCount: plannedTotal,
          requiredForSignature: actRequiredForSignature,
          defaultPassingGradePercent: defaultPassing,
        });
      }
      setActivityModalOpen(false);
    } catch (err) {
      setActError(
        err instanceof Error ? err.message : 'Could not save activity.',
      );
    } finally {
      setActSaving(false);
    }
  };

  // Open Item Modal
  const openCreateItem = (activity: UniversityCourseActivity) => {
    const descriptor = getActivityDescriptor(activity.activityType);
    const nextSeq =
      activity.items.reduce(
        (max, item) => Math.max(max, item.sequenceNumber ?? 0),
        activity.items.length,
      ) + 1;
    setItemTargetActivity(activity);
    setEditingItem(null);
    setItemTitle(`${getActivityDisplayTitle(activity)} ${nextSeq}`);
    setItemTheme('');
    setItemNotes('');
    setItemSequence(String(nextSeq));
    setItemStatus('pending');
    setItemGradeMode('percent');
    setItemGradePercent('');
    setItemGradeScore('');
    setItemGradeMaxScore('');
    setItemPassingGrade('');
    setItemSignatureOverride('inherit');
    setItemHasSchedule(false);
    setItemIsAllDay(false);
    setItemStartDate(selectedDateKey);
    setItemStartTime('10:00');
    setItemEndDate(selectedDateKey);
    setItemEndTime(addMinutesToTime('10:00', descriptor.defaultDurationMinutes));
    setItemLocation(activity.defaultLocation ?? '');
    setItemError(null);
    setItemModalOpen(true);
  };

  const openEditItem = (
    activity: UniversityCourseActivity,
    item: UniversityActivityItem,
  ) => {
    const form = itemScheduleToForm(item, selectedDateKey);
    setItemTargetActivity(activity);
    setEditingItem(item);
    setItemTitle(item.title);
    setItemTheme(item.theme ?? '');
    setItemNotes(item.notes ?? '');
    setItemSequence(
      item.sequenceNumber !== null ? String(item.sequenceNumber) : '',
    );
    setItemStatus(item.attendanceStatus);
    if (
      item.gradeScore !== undefined &&
      item.gradeScore !== null &&
      item.gradeMaxScore !== undefined &&
      item.gradeMaxScore !== null
    ) {
      setItemGradeMode('score');
      setItemGradeScore(String(item.gradeScore));
      setItemGradeMaxScore(String(item.gradeMaxScore));
      setItemGradePercent('');
    } else {
      setItemGradeMode('percent');
      setItemGradePercent(
        item.gradePercent !== undefined && item.gradePercent !== null
          ? String(item.gradePercent)
          : '',
      );
      setItemGradeScore('');
      setItemGradeMaxScore('');
    }
    setItemPassingGrade(
      item.passingGradePercent !== undefined && item.passingGradePercent !== null
        ? String(item.passingGradePercent)
        : '',
    );
    setItemSignatureOverride(
      item.requiredForSignature === true
        ? 'yes'
        : item.requiredForSignature === false
          ? 'no'
          : 'inherit',
    );
    setItemHasSchedule(form.hasSchedule);
    setItemIsAllDay(form.isAllDay);
    setItemStartDate(form.startDate);
    setItemStartTime(form.startTime);
    setItemEndDate(form.endDate);
    setItemEndTime(form.endTime);
    setItemLocation(form.hasSchedule ? form.location : (activity.defaultLocation ?? ''));
    setItemError(null);
    setItemModalOpen(true);
  };

  const handleSubmitItem = async (e: FormEvent) => {
    e.preventDefault();
    if (!itemTargetActivity) return;
    setItemError(null);

    const trimmedTitle = itemTitle.trim();
    if (!trimmedTitle) {
      setItemError('Title is required.');
      return;
    }

    let seqNum: number | null = null;
    if (itemSequence.trim()) {
      const parsed = Number.parseInt(itemSequence.trim(), 10);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10_000) {
        setItemError('Number must be 0–10000.');
        return;
      }
      seqNum = parsed;
    }

    let gradePercentVal: number | null = null;
    let gradeScoreVal: number | null = null;
    let gradeMaxScoreVal: number | null = null;
    if (itemGradeMode === 'percent') {
      if (itemGradePercent.trim()) {
        const parsed = Number(itemGradePercent.trim());
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1000) {
          setItemError('Grade percentage must be 0–1000.');
          return;
        }
        gradePercentVal = parsed;
      }
    } else if (itemGradeScore.trim() || itemGradeMaxScore.trim()) {
      const s = Number(itemGradeScore.trim());
      const m = Number(itemGradeMaxScore.trim());
      if (
        !itemGradeScore.trim() ||
        !itemGradeMaxScore.trim() ||
        !Number.isFinite(s) ||
        !Number.isFinite(m) ||
        s < 0 ||
        s > 999999.99 ||
        m <= 0 ||
        m > 999999.99
      ) {
        setItemError('Enter valid score (0–999999.99) and max score (> 0, ≤ 999999.99).');
        return;
      }
      gradeScoreVal = s;
      gradeMaxScoreVal = m;
    }

    let passingGradeVal: number | null = null;
    if (itemPassingGrade.trim()) {
      const parsed = Number(itemPassingGrade.trim());
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
        setItemError('Passing grade must be 0–100%.');
        return;
      }
      passingGradeVal = parsed;
    }

    const requiredForSigVal =
      itemSignatureOverride === 'inherit'
        ? null
        : itemSignatureOverride === 'yes';

    let schedule: CreateActivityItemInput['schedule'] = null;
    if (itemHasSchedule) {
      if (itemIsAllDay) {
        const { startAt, endAt } = allDayDatesToIsoRange(
          itemStartDate,
          itemEndDate || itemStartDate,
        );
        schedule = {
          startAt,
          endAt,
          isAllDay: true,
          location: itemLocation.trim() || null,
        };
      } else {
        const startIso = localDateTimeToIso(itemStartDate, itemStartTime);
        const endIso = localDateTimeToIso(
          itemEndDate || itemStartDate,
          itemEndTime,
        );
        if (new Date(endIso).getTime() < new Date(startIso).getTime()) {
          setItemError('End time must be on or after start time.');
          return;
        }
        schedule = {
          startAt: startIso,
          endAt: endIso,
          isAllDay: false,
          location: itemLocation.trim() || null,
        };
      }
    }

    setItemSaving(true);
    try {
      if (editingItem) {
        await onUpdateItem(editingItem.id, {
          title: trimmedTitle,
          theme: itemTheme.trim() || null,
          notes: itemNotes.trim() || null,
          sequenceNumber: seqNum,
          attendanceStatus: itemStatus,
          schedule,
          removeCalendarEvent: !itemHasSchedule && !!editingItem.calendarEventId,
          gradePercent: gradePercentVal,
          gradeScore: gradeScoreVal,
          gradeMaxScore: gradeMaxScoreVal,
          passingGradePercent: passingGradeVal,
          requiredForSignature: requiredForSigVal,
        });
      } else {
        await onCreateItem(itemTargetActivity.id, {
          title: trimmedTitle,
          theme: itemTheme.trim() || null,
          notes: itemNotes.trim() || null,
          sequenceNumber: seqNum,
          attendanceStatus: itemStatus,
          schedule,
          gradePercent: gradePercentVal,
          gradeScore: gradeScoreVal,
          gradeMaxScore: gradeMaxScoreVal,
          passingGradePercent: passingGradeVal,
          requiredForSignature: requiredForSigVal,
        });
      }
      setItemModalOpen(false);
    } catch (err) {
      setItemError(err instanceof Error ? err.message : 'Could not save item.');
    } finally {
      setItemSaving(false);
    }
  };

  // Open Series Modal
  const openGenerateSeries = (activity: UniversityCourseActivity) => {
    const descriptor = getActivityDescriptor(activity.activityType);
    const nextSeq =
      activity.items.reduce(
        (max, item) => Math.max(max, item.sequenceNumber ?? 0),
        activity.items.length,
      ) + 1;
    setSeriesTargetActivity(activity);
    setSeriesPrefix(getActivityDisplayTitle(activity));
    setSeriesStartNum(String(nextSeq));
    setSeriesCount(
      activity.plannedTotalCount
        ? String(Math.max(1, activity.plannedTotalCount - activity.items.length))
        : '12',
    );
    setSeriesIntervalWeeks('1');
    setSeriesIsAllDay(false);
    setSeriesStartDate(selectedDateKey);
    setSeriesStartTime('10:00');
    setSeriesEndTime(
      addMinutesToTime('10:00', descriptor.defaultDurationMinutes),
    );
    setSeriesLocation(activity.defaultLocation ?? '');
    setSeriesDefaultTheme('');
    setSeriesError(null);
    setSeriesModalOpen(true);
  };

  const handleSubmitSeries = async (e: FormEvent) => {
    e.preventDefault();
    if (!seriesTargetActivity) return;
    setSeriesError(null);

    const count = Number.parseInt(seriesCount, 10);
    const intervalWeeks = Number.parseInt(seriesIntervalWeeks, 10);
    const startNumber = Number.parseInt(seriesStartNum, 10);
    if (!Number.isFinite(count) || count < 1 || count > 52) {
      setSeriesError('Session count must be between 1 and 52.');
      return;
    }
    if (!Number.isFinite(intervalWeeks) || intervalWeeks < 1 || intervalWeeks > 8) {
      setSeriesError('Repeat interval must be between 1 and 8 weeks.');
      return;
    }

    let startAt: string;
    let endAt: string;
    if (seriesIsAllDay) {
      const range = allDayDatesToIsoRange(seriesStartDate, seriesStartDate);
      startAt = range.startAt;
      endAt = range.endAt;
    } else {
      startAt = localDateTimeToIso(seriesStartDate, seriesStartTime);
      endAt = localDateTimeToIso(seriesStartDate, seriesEndTime);
      if (new Date(endAt).getTime() < new Date(startAt).getTime()) {
        setSeriesError('End time must be on or after start time.');
        return;
      }
    }

    setSeriesSaving(true);
    try {
      await onGenerateSeries(seriesTargetActivity.id, {
        startAt,
        endAt,
        count,
        intervalWeeks,
        titlePrefix: seriesPrefix.trim() || null,
        startNumber: Number.isFinite(startNumber) ? startNumber : 1,
        isAllDay: seriesIsAllDay,
        location: seriesLocation.trim() || null,
        defaultTheme: seriesDefaultTheme.trim() || null,
      });
      setSeriesModalOpen(false);
    } catch (err) {
      setSeriesError(
        err instanceof Error ? err.message : 'Could not generate series.',
      );
    } finally {
      setSeriesSaving(false);
    }
  };

  const actSupportsAttendance =
    getActivityDescriptor(actType).supportsAttendance;

  const mobileSheetSpec: {
    title: string;
    subtitle?: string;
    actions: ActionSheetItem[];
  } | null = (() => {
    if (!mobileSheet) return null;

    if (mobileSheet.kind === 'course') {
      const course = mobileSheet.course;
      const cJobKey = `course:${course.id}`;
      const cJob = quizJobs[cJobKey];
      const actions: ActionSheetItem[] = [];

      if (onStartLearn) {
        actions.push({
          id: 'course-learn',
          label: '🎓 Study in Learn Mode',
          description: isAiConfigured
            ? 'Split-view textbook & diagnostic check for this course'
            : 'Configure AI Assistant in Account first',
          tone: 'primary',
          disabled: !isAiConfigured,
          onSelect: () =>
            onStartLearn(
              buildLearnScopeFromTarget({
                kind: 'course',
                id: course.id,
              }),
              course.code ? `${course.code} · ${course.name}` : course.name,
            ),
        });
      }

      if (onGenerateQuiz) {
        if (cJob?.status === 'generating') {
          actions.push({
            id: 'course-quiz-progress',
            label: 'View quiz progress',
            description: cJob.statusText ?? 'Generating quiz in background',
            tone: 'primary',
            onSelect: () => onOpenQuizThread?.(cJobKey),
          });
        } else {
          actions.push({
            id: 'course-quiz',
            label: 'Generate course quiz',
            description: isAiConfigured
              ? 'Comprehensive quiz across this course'
              : 'Configure AI Assistant in Account first',
            tone: 'primary',
            disabled: !isAiConfigured,
            onSelect: () =>
              setQuizGenTarget({
                course,
                activity: null,
                item: null,
                label: course.code
                  ? `${course.code} · ${course.name}`
                  : course.name,
                scopeKind: 'course',
              }),
          });
        }
      }

      if (onGenerateFlashcards) {
        const fcJob = flashcardJobs[cJobKey];
        if (fcJob?.status === 'generating') {
          actions.push({
            id: 'course-flashcards-progress',
            label: 'View flashcards progress',
            description:
              fcJob.statusText ?? 'Generating flashcards in background',
            tone: 'primary',
            onSelect: () => onOpenFlashcardThread?.(cJobKey),
          });
        } else {
          actions.push({
            id: 'course-flashcards',
            label: 'Generate course flashcards',
            description: isAiConfigured
              ? 'Key concepts & glossary deck for this course'
              : 'Configure AI Assistant in Account first',
            tone: 'primary',
            disabled: !isAiConfigured,
            onSelect: () =>
              setFlashcardGenTarget({
                course,
                activity: null,
                item: null,
                label: course.code
                  ? `${course.code} · ${course.name}`
                  : course.name,
                scopeKind: 'course',
              }),
          });
        }
      }

      if (onGenerateExplainer) {
        const eJob = explainerJobs[cJobKey];
        if (eJob?.status === 'generating') {
          actions.push({
            id: 'course-explainer-progress',
            label: 'View explainer progress',
            description: eJob.statusText ?? 'Generating explainer in background',
            tone: 'primary',
            onSelect: () => onOpenExplainerThread?.(cJobKey),
          });
        } else {
          actions.push({
            id: 'course-explainer',
            label: 'Generate course explainer',
            description: isAiConfigured
              ? 'Interactive visual explainer for this course'
              : 'Configure AI Assistant in Account first',
            tone: 'primary',
            disabled: !isAiConfigured,
            onSelect: () =>
              setExplainerGenTarget({
                course,
                activity: null,
                item: null,
                label: course.code
                  ? `${course.code} · ${course.name}`
                  : course.name,
                scopeKind: 'course',
              }),
          });
        }
      }

      if (onOpenLinkedNote) {
        actions.push({
          id: 'course-note',
          label: 'New course note',
          onSelect: () =>
            onOpenLinkedNote({
              kind: 'new_course_note',
              universityCourseId: course.id,
            }),
        });
      }

      actions.push(
        {
          id: 'course-upload',
          label:
            uploadingTargetId === course.id ? 'Uploading…' : 'Upload file',
          disabled: uploadingTargetId === course.id,
          onSelect: () => courseArtifactInputRef.current?.click(),
        },
        {
          id: 'course-edit',
          label: 'Edit course',
          onSelect: () => openEditCourse(course),
        },
        {
          id: 'course-delete',
          label: 'Delete course',
          tone: 'danger',
          confirmLabel: 'Confirm delete course',
          disabled: Boolean(busyActionIds[course.id]),
          onSelect: () => {
            if (busyActionIds[course.id]) return;
            setBusyActionIds((prev) => ({ ...prev, [course.id]: true }));
            void onDeleteCourse(course.id)
              .then(() => setSelectedCourseId(null))
              .catch(() => undefined)
              .finally(() => {
                setBusyActionIds((prev) => {
                  const next = { ...prev };
                  delete next[course.id];
                  return next;
                });
              });
          },
        },
      );

      return {
        title: course.name,
        subtitle: [course.code, course.semester].filter(Boolean).join(' · ') || undefined,
        actions,
      };
    }

    if (mobileSheet.kind === 'activity') {
      const { activity } = mobileSheet;
      const descriptor = getActivityDescriptor(activity.activityType);
      const displayTitle = getActivityDisplayTitle(activity);
      const actions: ActionSheetItem[] = [];

      if (descriptor.supportsAttendance) {
        actions.push({
          id: 'act-series',
          label: 'Generate weekly series',
          description: 'Create recurring scheduled sessions',
          tone: 'primary',
          onSelect: () => openGenerateSeries(activity),
        });
      }

      actions.push(
        {
          id: 'act-edit',
          label: 'Edit activity',
          onSelect: () => openEditActivity(activity),
        },
        {
          id: 'act-delete',
          label: 'Remove activity',
          tone: 'danger',
          confirmLabel: 'Confirm remove activity',
          disabled: Boolean(busyActionIds[activity.id]),
          onSelect: () => {
            if (busyActionIds[activity.id]) return;
            setBusyActionIds((prev) => ({ ...prev, [activity.id]: true }));
            void onDeleteActivity(activity.id)
              .catch(() => undefined)
              .finally(() => {
                setBusyActionIds((prev) => {
                  const next = { ...prev };
                  delete next[activity.id];
                  return next;
                });
              });
          },
        },
      );

      return {
        title: displayTitle,
        subtitle: activity.defaultLocation ?? descriptor.label,
        actions,
      };
    }

    const { course, activity, item } = mobileSheet;
    const qJob = quizJobs[item.id];
    const fcJob = flashcardJobs[item.id];
    const sgJob = studyGuideJobs[item.id];
    const actions: ActionSheetItem[] = [];

    if (onStartLearn) {
      actions.push({
        id: 'item-learn',
        label: '🎓 Study in Learn Mode',
        description: isAiConfigured
          ? 'Split-view textbook & diagnostic check for this lecture'
          : 'Configure AI Assistant in Account first',
        tone: 'primary',
        disabled: !isAiConfigured,
        onSelect: () =>
          onStartLearn(
            buildLearnScopeFromTarget({
              kind: 'activity_item',
              id: item.id,
            }),
            `${course.code || course.name} · ${item.title}`,
          ),
      });
    }

    if (onGenerateQuiz) {
      if (qJob?.status === 'generating') {
        actions.push({
          id: 'item-quiz-progress',
          label: 'View quiz progress',
          description: qJob.statusText ?? 'Generating quiz in background',
          tone: 'primary',
          onSelect: () => onOpenQuizThread?.(item.id),
        });
      } else {
        actions.push({
          id: 'item-quiz',
          label: 'Generate quiz',
          description: isAiConfigured
            ? 'Create a playable quiz for this session'
            : 'Configure AI Assistant in Account first',
          tone: 'primary',
          disabled: !isAiConfigured,
          onSelect: () =>
            setQuizGenTarget({
              course,
              activity,
              item,
              label: `${course.code || course.name} · ${item.title}`,
              scopeKind: 'lecture',
            }),
        });
      }
    }

    if (onGenerateFlashcards) {
      if (fcJob?.status === 'generating') {
        actions.push({
          id: 'item-flashcards-progress',
          label: 'View flashcards progress',
          description:
            fcJob.statusText ?? 'Generating flashcards in background',
          tone: 'primary',
          onSelect: () => onOpenFlashcardThread?.(item.id),
        });
      } else {
        actions.push({
          id: 'item-flashcards',
          label: 'Generate flashcards',
          description: isAiConfigured
            ? 'Create a key concepts & glossary flashcard deck'
            : 'Configure AI Assistant in Account first',
          tone: 'primary',
          disabled: !isAiConfigured,
          onSelect: () =>
            setFlashcardGenTarget({
              course,
              activity,
              item,
              label: `${course.code || course.name} · ${item.title}`,
              scopeKind: 'lecture',
            }),
        });
      }
    }

    if (onGenerateExplainer) {
      const eJob = explainerJobs[item.id];
      if (eJob?.status === 'generating') {
        actions.push({
          id: 'item-explainer-progress',
          label: 'View explainer progress',
          description: eJob.statusText ?? 'Generating explainer in background',
          tone: 'primary',
          onSelect: () => onOpenExplainerThread?.(item.id),
        });
      } else {
        actions.push({
          id: 'item-explainer',
          label: 'Generate explainer',
          description: isAiConfigured
            ? 'Create an interactive visual explainer for this session'
            : 'Configure AI Assistant in Account first',
          tone: 'primary',
          disabled: !isAiConfigured,
          onSelect: () =>
            setExplainerGenTarget({
              course,
              activity,
              item,
              label: `${course.code || course.name} · ${item.title}`,
              scopeKind: 'lecture',
            }),
        });
      }
    }

    if (onGenerateStudyGuide) {
      if (sgJob?.status === 'generating') {
        actions.push({
          id: 'item-sg-progress',
          label: 'View study guide progress',
          description: sgJob.statusText ?? 'Generating study guide in background',
          tone: 'primary',
          onSelect: () => onOpenStudyGuideThread?.(item.id),
        });
      } else {
        if (sgJob?.status === 'done' && sgJob.threadId) {
          actions.push({
            id: 'item-sg-followup',
            label: 'Follow up on study guide',
            tone: 'primary',
            onSelect: () => onOpenStudyGuideThread?.(item.id),
          });
        }
        actions.push({
          id: 'item-sg',
          label: 'Generate study guide',
          description: isAiConfigured
            ? 'Draft a structured Markdown study guide'
            : 'Configure AI Assistant in Account first',
          disabled: !isAiConfigured,
          onSelect: () => onGenerateStudyGuide(course, activity, item),
        });
      }
    }

    actions.push(
      {
        id: 'item-upload',
        label: uploadingTargetId === item.id ? 'Uploading…' : 'Upload file',
        disabled: uploadingTargetId === item.id,
        onSelect: () => {
          pendingItemUploadIdRef.current = item.id;
          itemArtifactInputRef.current?.click();
        },
      },
      {
        id: 'item-edit',
        label: 'Edit session',
        disabled: Boolean(busyActionIds[item.id]),
        onSelect: () => openEditItem(activity, item),
      },
      {
        id: 'item-delete',
        label: 'Delete session',
        tone: 'danger',
        confirmLabel: 'Confirm delete session',
        disabled: Boolean(busyActionIds[item.id]),
        onSelect: () => {
          if (busyActionIds[item.id]) return;
          setBusyActionIds((prev) => ({ ...prev, [item.id]: true }));
          void onDeleteItem(item.id)
            .catch(() => undefined)
            .finally(() => {
              setBusyActionIds((prev) => {
                const next = { ...prev };
                delete next[item.id];
                return next;
              });
            });
        },
      },
    );

    return {
      title: item.title,
      subtitle: `${course.code || course.name} · ${getActivityDisplayTitle(activity)}`,
      actions,
    };
  })();

  return (
    <div
      className="dashboard-container university-page-container"
      data-uni-mobile-tab={mobileSubTab}
    >
      <div
        className="segmented-group uni-mobile-subtabs uni-mobile-only"
        role="tablist"
        aria-label="University sections"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mobileSubTab === 'courses'}
          className={`segmented-btn ${mobileSubTab === 'courses' ? 'is-active' : ''}`}
          onClick={() => setMobileSubTab('courses')}
        >
          Courses
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileSubTab === 'schedule'}
          className={`segmented-btn ${mobileSubTab === 'schedule' ? 'is-active' : ''}`}
          onClick={() => setMobileSubTab('schedule')}
        >
          Schedule
        </button>
      </div>

      <main className="focus-stream university-main">
        <header className="stream-header uni-page-header">
          <div className="uni-header-top">
            <button
              type="button"
              className={`btn btn-ghost btn-compact ${
                selectedCourse ? '' : 'uni-desktop-only'
              }`}
              onClick={
                selectedCourse
                  ? () => setSelectedCourseId(null)
                  : onBackToDashboard
              }
            >
              <ArrowLeftIcon />
              <span>{selectedCourse ? 'All courses' : 'Today'}</span>
            </button>

            <button
              id="uni-new-course-btn"
              type="button"
              className="btn btn-primary btn-compact"
              onClick={openCreateCourse}
            >
              <PlusIcon />
              <span>New course</span>
            </button>
          </div>

          {!selectedCourse && (
            <>
              <div className="uni-title-row">
                <GraduationCapIcon className="uni-page-icon" />
                <h1 className="page-title">University</h1>
              </div>
              <p className="stream-summary">
                <span className="mono-num">{summaryCounts.activeCourses}</span>{' '}
                active {summaryCounts.activeCourses === 1 ? 'course' : 'courses'}{' '}
                · <span className="mono-num">{summaryCounts.activitiesCount}</span>{' '}
                {summaryCounts.activitiesCount === 1
                  ? 'activity'
                  : 'activities'}
                {summaryCounts.trackedReqCount > 0 && (
                  <>
                    {' '}
                    ·{' '}
                    <span className="mono-num">
                      {summaryCounts.metCount}/{summaryCounts.trackedReqCount}
                    </span>{' '}
                    attendance requirements met
                  </>
                )}
              </p>

              <div className="uni-filter-bar" aria-label="Course filters">
                <div className="uni-semester-pills" role="group" aria-label="Semester filter">
                  <button
                    type="button"
                    className={`uni-filter-pill ${semesterFilter === 'all' ? 'is-active' : ''}`}
                    onClick={() => setSemesterFilter('all')}
                  >
                    All semesters
                  </button>
                  {semesters.map((sem) => (
                    <button
                      key={sem}
                      type="button"
                      className={`uni-filter-pill ${semesterFilter === sem ? 'is-active' : ''}`}
                      onClick={() => setSemesterFilter(sem)}
                    >
                      {sem}
                    </button>
                  ))}
                  {hasUnassignedSemester && (
                    <button
                      type="button"
                      className={`uni-filter-pill ${semesterFilter === '__unassigned__' ? 'is-active' : ''}`}
                      onClick={() => setSemesterFilter('__unassigned__')}
                    >
                      Unassigned
                    </button>
                  )}
                </div>

                <select
                  aria-label="Filter courses by status"
                  className="input-control uni-status-select"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="active">Active</option>
                  <option value="completed">Completed</option>
                  <option value="archived">Archived</option>
                  <option value="all">All statuses</option>
                </select>
              </div>
            </>
          )}
        </header>

        {loading && courses.length === 0 ? (
          <section className="card">
            <p className="meta-text">Loading university courses…</p>
          </section>
        ) : !selectedCourse ? (
          filteredCourses.length === 0 ? (
            <section className="card uni-empty-card">
              <h2 className="card-title">
                {courses.length === 0
                  ? 'No university courses yet'
                  : 'No courses match this filter'}
              </h2>
              <p className="meta-text">
                {courses.length === 0
                  ? 'Create a course to organize lectures, practices, labs, homeworks, semester assignments, midterms, and exams. Everything except the course name is optional.'
                  : 'Try switching semesters or status filters, or add a new course.'}
              </p>
              <div className="uni-empty-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-compact"
                  onClick={openCreateCourse}
                >
                  <PlusIcon />
                  <span>Add your first course</span>
                </button>
                {courses.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-compact"
                    onClick={() => {
                      setSemesterFilter('all');
                      setStatusFilter('all');
                    }}
                  >
                    Reset filters
                  </button>
                )}
              </div>
            </section>
          ) : (
            <div className="uni-course-list">
              {filteredCourses.map((course) => (
                <article
                  key={course.id}
                  className="card uni-course-card"
                  onClick={() => setSelectedCourseId(course.id)}
                >
                  <div className="uni-course-card-head">
                    <div className="uni-course-title-block">
                      <span
                        className="uni-color-dot uni-color-dot-lg"
                        style={{ backgroundColor: course.color }}
                        aria-hidden="true"
                      />
                      <div>
                        <div className="uni-course-badges">
                          {course.code && (
                            <span className="pill-neutral mono-num">
                              {course.code}
                            </span>
                          )}
                          {course.semester && (
                            <span className="pill-neutral">
                              {course.semester}
                            </span>
                          )}
                          {course.credits !== null && (
                            <span className="pill-neutral mono-num">
                              {course.credits} cr
                            </span>
                          )}
                          {course.status !== 'active' && (
                            <span className="pill-neutral">
                              {course.status}
                            </span>
                          )}
                          {course.gradeSummary?.currentGrade && (
                            <span
                              className={`uni-status-pill mono-num ${
                                course.gradeSummary.currentGrade.isPassing
                                  ? 'is-ok'
                                  : 'is-danger'
                              }`}
                            >
                              Grade {course.gradeSummary.currentGrade.label}
                              {course.gradeSummary.currentPercent !== null
                                ? ` · ${formatGradeNumber(course.gradeSummary.currentPercent)}%`
                                : ''}
                            </span>
                          )}
                          {course.gradeSummary?.signature &&
                            course.gradeSummary.signature.status !==
                              'not_configured' && (
                              <span
                                className={`uni-status-pill ${
                                  course.gradeSummary.signature.status ===
                                  'earned'
                                    ? 'is-ok'
                                    : course.gradeSummary.signature.status ===
                                        'failed'
                                      ? 'is-danger'
                                      : course.gradeSummary.signature.status ===
                                          'at_risk'
                                        ? 'is-warn'
                                        : ''
                                }`}
                              >
                                Sig:{' '}
                                {course.gradeSummary.signature.status ===
                                'earned'
                                  ? 'Earned'
                                  : course.gradeSummary.signature.status ===
                                      'failed'
                                    ? 'Failed'
                                    : course.gradeSummary.signature.status ===
                                        'at_risk'
                                      ? 'At risk'
                                      : `${course.gradeSummary.signature.passedCount}/${course.gradeSummary.signature.totalCount}`}
                              </span>
                            )}
                        </div>
                        <h2 className="card-title uni-course-name">
                          {course.name}
                        </h2>
                        {course.instructor && (
                          <p className="meta-text">{course.instructor}</p>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      className="btn btn-secondary btn-compact uni-desktop-only"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedCourseId(course.id);
                      }}
                    >
                      Open
                    </button>
                    <ChevronRightIcon className="uni-mobile-only uni-course-chevron" />
                  </div>

                  {course.description && (
                    <p className="meta-text uni-course-desc">
                      {course.description}
                    </p>
                  )}

                  {course.activities.length > 0 ? (
                    <div className="uni-activity-chips">
                      {course.activities.map((act) => {
                        const label = getActivityDisplayTitle(act);
                        const compact = formatAttendanceCompact(act.attendance);
                        const statusClass =
                          act.attendance.status === 'met'
                            ? 'is-ok'
                            : act.attendance.status === 'impossible'
                              ? 'is-danger'
                              : act.attendance.status === 'at_risk'
                                ? 'is-warn'
                                : '';
                        return (
                          <span
                            key={act.id}
                            className={`uni-activity-chip ${statusClass}`}
                          >
                            <strong>{label}</strong>
                            <span className="mono-num">{compact}</span>
                          </span>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="meta-text text-faint">
                      No activities added yet — open to add lectures, labs,
                      homeworks, or exams.
                    </p>
                  )}
                </article>
              ))}
            </div>
          )
        ) : (
          /* Course Detail Workspace */
          <div className="stack-md">
            <section className="card uni-detail-header-card">
              <div className="uni-course-card-head">
                <div className="uni-course-title-block">
                  <span
                    className="uni-color-dot uni-color-dot-lg"
                    style={{ backgroundColor: selectedCourse.color }}
                    aria-hidden="true"
                  />
                  <div>
                    <div className="uni-course-badges">
                      {selectedCourse.code && (
                        <span className="pill-neutral mono-num">
                          {selectedCourse.code}
                        </span>
                      )}
                      {selectedCourse.semester && (
                        <span className="pill-neutral">
                          {selectedCourse.semester}
                        </span>
                      )}
                      {selectedCourse.credits !== null && (
                        <span className="pill-neutral mono-num">
                          {selectedCourse.credits} credits
                        </span>
                      )}
                      <span className="pill-neutral">
                        {selectedCourse.status}
                      </span>
                    </div>
                    <h1 className="page-title">{selectedCourse.name}</h1>
                    {selectedCourse.instructor && (
                      <p className="meta-text">
                        Instructor: {selectedCourse.instructor}
                      </p>
                    )}
                  </div>
                </div>

                <div className="uni-detail-actions">
                  {onStartLearn && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-compact"
                      disabled={!isAiConfigured}
                      onClick={() =>
                        onStartLearn(
                          buildLearnScopeFromTarget({
                            kind: 'course',
                            id: selectedCourse.id,
                          }),
                          selectedCourse.code
                            ? `${selectedCourse.code} · ${selectedCourse.name}`
                            : selectedCourse.name,
                        )
                      }
                      title={
                        isAiConfigured
                          ? 'Open Split-View Learn Mode scoped to this course'
                          : 'Configure AI Assistant in Account settings first'
                      }
                    >
                      <span>🎓 Learn</span>
                    </button>
                  )}
                  {onAskAboutCourse && (
                    <button
                      type="button"
                      className="btn btn-primary btn-compact"
                      onClick={() => onAskAboutCourse(selectedCourse)}
                    >
                      <ChatIcon />
                      <span className="uni-label-desktop">Ask about this course</span>
                      <span className="uni-label-mobile">Ask AI</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-icon uni-mobile-only"
                    aria-label="More course actions"
                    title="More course actions"
                    onClick={() =>
                      setMobileSheet({ kind: 'course', course: selectedCourse })
                    }
                  >
                    <MoreHorizontalIcon />
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-compact uni-desktop-only"
                    onClick={() => openEditCourse(selectedCourse)}
                  >
                    Edit course
                  </button>
                  {pendingDeleteCourseId === selectedCourse.id ? (
                    <div className="uni-inline-confirm uni-desktop-only">
                      <button
                        type="button"
                        className="btn btn-danger btn-compact"
                        disabled={Boolean(busyActionIds[selectedCourse.id])}
                        onClick={async () => {
                          if (busyActionIds[selectedCourse.id]) return;
                          setBusyActionIds((prev) => ({
                            ...prev,
                            [selectedCourse.id]: true,
                          }));
                          try {
                            await onDeleteCourse(selectedCourse.id);
                            setPendingDeleteCourseId(null);
                            setSelectedCourseId(null);
                          } catch {
                            // Error announced by App handler
                          } finally {
                            setBusyActionIds((prev) => {
                              const next = { ...prev };
                              delete next[selectedCourse.id];
                              return next;
                            });
                          }
                        }}
                      >
                        {busyActionIds[selectedCourse.id]
                          ? 'Deleting…'
                          : 'Confirm delete'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-compact"
                        disabled={Boolean(busyActionIds[selectedCourse.id])}
                        onClick={() => setPendingDeleteCourseId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost btn-compact uni-danger-text uni-desktop-only"
                      onClick={() =>
                        setPendingDeleteCourseId(selectedCourse.id)
                      }
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>

              {selectedCourse.description && (
                <p className="uni-detail-description">
                  {selectedCourse.description}
                </p>
              )}

              {(() => {
                const courseWideLearnSessions = courseLearnSessions.filter(
                  (s) =>
                    s.scope.courseIds.includes(selectedCourse.id) ||
                    s.scope.activityItemIds.length > 1,
                );
                return (
                  <div
                    className={`uni-course-notes-panel ${
                      courseNotes.length === 0 &&
                      courseArtifacts.length === 0 &&
                      courseWideQuizzes.length === 0 &&
                      courseWideFlashcards.length === 0 &&
                      courseWideExplainers.length === 0 &&
                      courseWideLearnSessions.length === 0
                        ? 'is-empty-mobile'
                        : ''
                    }`}
                  >
                <input
                  ref={courseArtifactInputRef}
                  type="file"
                  hidden
                  onChange={(e) => void handleUploadCourseArtifact(e)}
                />
                <input
                  ref={itemArtifactInputRef}
                  type="file"
                  hidden
                  onChange={(e) => void handleUploadItemArtifact(e)}
                />
                <div className="uni-course-notes-header">
                  <span className="meta-text">
                    <strong>Course Notes &amp; Artifacts</strong>
                  </span>
                  <div className="uni-detail-actions uni-desktop-only">
                    {onGenerateQuiz && (() => {
                      const cJobKey = `course:${selectedCourse.id}`;
                      const cJob = quizJobs[cJobKey];
                      if (cJob?.status === 'generating') {
                        return (
                          <button
                            type="button"
                            className="btn btn-secondary btn-xs"
                            onClick={() => onOpenQuizThread?.(cJobKey)}
                          >
                            <span
                              className="status-dot"
                              data-state="checking"
                              aria-hidden="true"
                            />
                            <span>Quiz progress</span>
                          </button>
                        );
                      }
                      return (
                        <button
                          type="button"
                          className="btn btn-secondary btn-xs"
                          disabled={!isAiConfigured}
                          onClick={() =>
                            setQuizGenTarget({
                              course: selectedCourse,
                              activity: null,
                              item: null,
                              label: selectedCourse.code
                                ? `${selectedCourse.code} · ${selectedCourse.name}`
                                : selectedCourse.name,
                              scopeKind: 'course',
                            })
                          }
                          title={
                            isAiConfigured
                              ? 'Generate a comprehensive quiz across this entire course'
                              : 'Configure AI Assistant in Account settings first'
                          }
                        >
                          ✦ Course quiz
                        </button>
                      );
                    })()}
                    {onGenerateFlashcards && (() => {
                      const cJobKey = `course:${selectedCourse.id}`;
                      const fcJob = flashcardJobs[cJobKey];
                      if (fcJob?.status === 'generating') {
                        return (
                          <button
                            type="button"
                            className="btn btn-secondary btn-xs"
                            onClick={() => onOpenFlashcardThread?.(cJobKey)}
                          >
                            <span
                              className="status-dot"
                              data-state="checking"
                              aria-hidden="true"
                            />
                            <span>Flashcards progress</span>
                          </button>
                        );
                      }
                      return (
                        <button
                          type="button"
                          className="btn btn-secondary btn-xs"
                          disabled={!isAiConfigured}
                          onClick={() =>
                            setFlashcardGenTarget({
                              course: selectedCourse,
                              activity: null,
                              item: null,
                              label: selectedCourse.code
                                ? `${selectedCourse.code} · ${selectedCourse.name}`
                                : selectedCourse.name,
                              scopeKind: 'course',
                            })
                          }
                          title={
                            isAiConfigured
                              ? 'Generate a flashcard deck of key concepts and glossary terms for this course'
                              : 'Configure AI Assistant in Account settings first'
                          }
                        >
                          🃏 Course flashcards
                        </button>
                      );
                    })()}
                    {onGenerateExplainer && (() => {
                      const cJobKey = `course:${selectedCourse.id}`;
                      const eJob = explainerJobs[cJobKey];
                      if (eJob?.status === 'generating') {
                        return (
                          <button
                            type="button"
                            className="btn btn-secondary btn-xs"
                            onClick={() => onOpenExplainerThread?.(cJobKey)}
                            title={
                              eJob.statusText ||
                              'Generating course explainer in background'
                            }
                          >
                            <span
                              className="status-dot"
                              data-state="checking"
                              aria-hidden="true"
                            />
                            <span>Explainer progress</span>
                          </button>
                        );
                      }
                      return (
                        <button
                          type="button"
                          className="btn btn-secondary btn-xs"
                          disabled={!isAiConfigured}
                          onClick={() =>
                            setExplainerGenTarget({
                              course: selectedCourse,
                              activity: null,
                              item: null,
                              label: selectedCourse.code
                                ? `${selectedCourse.code} · ${selectedCourse.name}`
                                : selectedCourse.name,
                              scopeKind: 'course',
                            })
                          }
                          title={
                            isAiConfigured
                              ? 'Generate an interactive visual explainer across this course'
                              : 'Configure AI Assistant in Account settings first'
                          }
                        >
                          ✨ Course explainer
                        </button>
                      );
                    })()}
                    {onOpenLinkedNote && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() =>
                          onOpenLinkedNote({
                            kind: 'new_course_note',
                            universityCourseId: selectedCourse.id,
                          })
                        }
                      >
                        + Course note
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      disabled={uploadingTargetId === selectedCourse.id}
                      onClick={() => courseArtifactInputRef.current?.click()}
                    >
                      {uploadingTargetId === selectedCourse.id
                        ? 'Uploading…'
                        : '+ Upload file'}
                    </button>
                  </div>
                </div>

                {(courseNotes.length > 0 ||
                  courseArtifacts.length > 0 ||
                  courseWideQuizzes.length > 0 ||
                  courseWideFlashcards.length > 0 ||
                  courseWideExplainers.length > 0 ||
                  courseWideLearnSessions.length > 0) && (
                  <div className="uni-course-notes-list">
                    {courseWideLearnSessions.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        className="btn btn-ghost btn-xs learn-linked-session-chip"
                        onClick={() => onOpenLearnSession?.(s.id)}
                        title={`Open Learn session (${formatLearnStageLabel(s.stage)})`}
                      >
                        <span>🎓 {s.title}</span>
                        <span className="meta-text">
                          {formatLearnStageLabel(s.stage)}
                        </span>
                      </button>
                    ))}
                    {courseWideExplainers.map((explainer) => (
                      <button
                        key={explainer.id}
                        type="button"
                        className="btn btn-ghost btn-xs explainer-chip"
                        onClick={() => void handleOpenExplainer(explainer.id)}
                        title={
                          explainer.description ??
                          `Open interactive explainer (v${explainer.version})`
                        }
                      >
                        <span>✨ {explainer.title}</span>
                        <span className="meta-text mono-num">
                          v{explainer.version}
                        </span>
                      </button>
                    ))}
                    {courseWideFlashcards.map((deck) => (
                      <button
                        key={deck.id}
                        type="button"
                        className="btn btn-ghost btn-xs flashcard-chip"
                        onClick={() => void handleOpenFlashcardDeck(deck.id)}
                        title={
                          deck.description ??
                          `Study flashcards (${deck.cardCount} cards)`
                        }
                      >
                        <span>🃏 {deck.title}</span>
                        <span className="meta-text mono-num">
                          {deck.bestMasteredCount !== null
                            ? `${deck.bestMasteredCount}/${deck.cardCount}`
                            : `${deck.cardCount}C`}
                        </span>
                      </button>
                    ))}
                    {courseWideQuizzes.map((quiz) => (
                      <button
                        key={quiz.id}
                        type="button"
                        className="btn btn-ghost btn-xs quiz-chip"
                        onClick={() => void handleOpenQuiz(quiz.id)}
                        title={
                          quiz.description ??
                          `Play quiz (${quiz.questionCount} questions)`
                        }
                      >
                        <span>📝 {quiz.title}</span>
                        <span className="meta-text mono-num">
                          {quiz.bestScore !== null
                            ? `${quiz.bestScore}/${quiz.questionCount}`
                            : `${quiz.questionCount}Q`}
                        </span>
                      </button>
                    ))}
                    {courseNotes.map((note) => (
                      <button
                        key={note.id}
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() =>
                          onOpenLinkedNote?.({
                            kind: 'note_id',
                            noteId: note.id,
                          })
                        }
                      >
                        📝 {note.title}
                      </button>
                    ))}
                    {courseArtifacts.map((art) => (
                      <span key={art.id} className="notes-artifact-chip">
                        <button
                          type="button"
                          className="notes-artifact-download"
                          onClick={() =>
                            void downloadAttachment(art.id, art.fileName)
                          }
                          title={`Download ${art.fileName} (${formatFileSize(art.sizeBytes)})`}
                        >
                          <span>📎</span>
                          <span className="notes-artifact-name">
                            {art.fileName}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="notes-artifact-remove"
                          aria-label={`Delete ${art.fileName}`}
                          onClick={() => void handleDeleteCourseArtifact(art)}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
                );
              })()}
            </section>

            {examReadiness && examReadiness.hasUpcomingExam && (
                <section
                  className="card uni-exam-readiness-banner"
                  aria-label="Pre-exam readiness"
                >
                  <div className="uni-exam-readiness-head">
                    <div className="uni-exam-readiness-title-group">
                      <div className="uni-course-badges">
                        <span className="pill-accent">Pre-Exam Readiness</span>
                        {examReadiness.nextExamTitle && (
                          <span className="pill-neutral">
                            {examReadiness.nextExamTitle}
                          </span>
                        )}
                        {examReadiness.hasCustomExamScope && (
                          <span className="pill-neutral">Custom Scope</span>
                        )}
                        {examReadiness.currentAverageMasteryPercent !== null &&
                          examReadiness.currentAverageMasteryPercent !==
                            undefined && (
                            <span className="pill-neutral mono-num">
                              Current{' '}
                              {Math.round(
                                examReadiness.currentAverageMasteryPercent,
                              )}
                              %
                            </span>
                          )}
                        {examReadiness.projectedAverageMasteryPercent !==
                          null &&
                          examReadiness.projectedAverageMasteryPercent !==
                            undefined && (
                            <span className="pill-neutral mono-num">
                              Projected{' '}
                              {Math.round(
                                examReadiness.projectedAverageMasteryPercent,
                              )}
                              % / {examReadiness.targetMasteryPercent}%
                            </span>
                          )}
                      </div>
                      <h2 className="card-title">
                        {examReadiness.belowTargetCount > 0
                          ? formatExamReadinessSummary(examReadiness)
                          : `On track for ${examReadiness.nextExamTitle ?? 'upcoming exam'} (${examReadiness.totalWindowItemCount} covered)`}
                      </h2>
                    </div>

                    <div className="uni-detail-actions">
                      {examReadiness.nextExamItemId && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-compact"
                          onClick={() =>
                            setExamScopeModalItemId(
                              examReadiness.nextExamItemId,
                            )
                          }
                        >
                          Edit Scope &amp; Target
                        </button>
                      )}
                      {examReadiness.belowTargetCount > 0 &&
                        (onStartLearn ? (
                          <>
                            <button
                              id="uni-exam-readiness-cta"
                              type="button"
                              className="btn btn-primary btn-compact"
                              disabled={!isAiConfigured}
                              onClick={() => {
                                const label = selectedCourse.code
                                  ? `${selectedCourse.code} · ${selectedCourse.name}`
                                  : selectedCourse.name;
                                const examName =
                                  examReadiness.nextExamTitle?.trim() ||
                                  'the upcoming exam';
                                const days = examReadiness.daysUntilExam;
                                const timing =
                                  days === null || days === undefined
                                    ? 'soon'
                                    : days <= 0
                                      ? 'today'
                                      : days === 1
                                        ? 'in 1 day'
                                        : `in ${days} days`;
                                const weakTitles = examReadiness.weakItems
                                  .slice(0, 8)
                                  .map((w) => w.title)
                                  .join(', ');
                                const learnPrompt = [
                                  `Help me prepare for "${examName}" (${timing}) in ${label}.`,
                                  `My target mastery is ${examReadiness.targetMasteryPercent}%.`,
                                  weakTitles
                                    ? `Focus on these weak or unassessed lectures: ${weakTitles}.`
                                    : 'Focus on these scoped weak or unassessed lectures.',
                                  'Let us begin with a quick diagnostic check before planning textbook chapters.',
                                ].join(' ');
                                onStartLearn(
                                  buildLearnScopeFromPreExamReadiness(
                                    selectedCourse.id,
                                    examReadiness.weakItems.map(
                                      (w) => w.itemId,
                                    ),
                                  ),
                                  `${label} · Exam Prep`,
                                  learnPrompt,
                                );
                              }}
                              title={
                                isAiConfigured
                                  ? 'Launch Split-View Learn Mode pre-scoped to these weak lectures'
                                  : 'Configure AI Assistant in Account settings first'
                              }
                            >
                              <span>🎓 Study Weak Lectures in Learn Mode</span>
                            </button>
                            {onAskAboutCourse && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-compact"
                                onClick={() => {
                                  const label = selectedCourse.code
                                    ? `${selectedCourse.code} · ${selectedCourse.name}`
                                    : selectedCourse.name;
                                  onAskAboutCourse(
                                    selectedCourse,
                                    buildPreExamReviewPrompt(
                                      examReadiness,
                                      label,
                                    ),
                                  );
                                }}
                              >
                                <ChatIcon />
                                <span>Ask AI</span>
                              </button>
                            )}
                          </>
                        ) : (
                          onAskAboutCourse && (
                            <button
                              id="uni-exam-readiness-cta"
                              type="button"
                              className="btn btn-primary btn-compact"
                              onClick={() => {
                                const label = selectedCourse.code
                                  ? `${selectedCourse.code} · ${selectedCourse.name}`
                                  : selectedCourse.name;
                                onAskAboutCourse(
                                  selectedCourse,
                                  buildPreExamReviewPrompt(
                                    examReadiness,
                                    label,
                                  ),
                                );
                              }}
                            >
                              <ChatIcon />
                              <span>Prepare weak items with AI</span>
                            </button>
                          )
                        ))}
                    </div>
                  </div>

                  {examReadiness.weakItems.length > 0 && (
                    <div className="uni-exam-weak-list">
                      {examReadiness.weakItems.slice(0, 5).map((weak) => (
                        <span key={weak.itemId} className="uni-exam-weak-chip">
                          <span>{weak.title}</span>
                          <span className="meta-text mono-num">
                            {weak.isAssessed &&
                            weak.effectiveMasteryPercent !== null
                              ? `${Math.round(weak.effectiveMasteryPercent)}% → ${Math.round(weak.projectedMasteryPercent ?? 0)}%`
                              : 'Unassessed (0%)'}
                          </span>
                        </span>
                      ))}
                      {examReadiness.weakItems.length > 5 && (
                        <span className="meta-text">
                          +{examReadiness.weakItems.length - 5} more
                        </span>
                      )}
                    </div>
                  )}
                </section>
              )}

            <ExamScopeModal
              examItemId={examScopeModalItemId}
              onClose={() => setExamScopeModalItemId(null)}
              onSaved={() => setReadinessNonce((n) => n + 1)}
            />

            <CourseGradingCard
              course={selectedCourse}
              onConfigureGrading={() => setGradingModalOpen(true)}
              onQuickUpdateTarget={onUpdateCourseGrading}
            />

            <section className="uni-activities-section">
              <div className="uni-section-toolbar">
                <div>
                  <h2 className="card-title">Course Activities</h2>
                  <p className="meta-text">
                    Add only the activities this course uses. Attendance tracking
                    and calendar dates are completely optional.
                  </p>
                </div>
                <button
                  id="uni-add-activity-btn"
                  type="button"
                  className="btn btn-primary btn-compact"
                  onClick={openCreateActivity}
                >
                  <PlusIcon />
                  <span>Add activity</span>
                </button>
              </div>

              {selectedCourse.activities.length === 0 ? (
                <div className="card uni-empty-card">
                  <p className="meta-text">
                    No activities configured for {selectedCourse.name} yet. Add
                    a lecture, practice, laboratory, homework assignment,
                    semester assignment, midterm, or exam.
                  </p>
                  <button
                    type="button"
                    className="btn btn-secondary btn-compact"
                    onClick={openCreateActivity}
                  >
                    <PlusIcon />
                    <span>Add first activity</span>
                  </button>
                </div>
              ) : (
                <div className="stack-md">
                  {selectedCourse.activities.map((activity) => {
                    const descriptor = getActivityDescriptor(
                      activity.activityType,
                    );
                    const displayTitle = getActivityDisplayTitle(activity);

                    return (
                      <article
                        key={activity.id}
                        className="card uni-activity-card"
                      >
                        <div className="uni-activity-header">
                          <div>
                            <div className="uni-course-badges">
                              <span className="pill-accent">
                                {descriptor.label}
                              </span>
                              {activity.defaultLocation && (
                                <span className="pill-neutral">
                                  {activity.defaultLocation}
                                </span>
                              )}
                            </div>
                            {activity.title &&
                              activity.title.toLowerCase() !==
                                descriptor.label.toLowerCase() && (
                                <h3 className="card-title uni-activity-custom-title">
                                  {displayTitle}
                                </h3>
                              )}
                            {activity.description && (
                              <p className="meta-text">
                                {activity.description}
                              </p>
                            )}
                          </div>

                          <div className="uni-activity-actions">
                            <button
                              type="button"
                              className="btn btn-secondary btn-compact"
                              onClick={() => openCreateItem(activity)}
                            >
                              <PlusIcon />
                              <span>Add item</span>
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-icon uni-mobile-only"
                              aria-label={`More actions for ${displayTitle}`}
                              title="More activity actions"
                              onClick={() =>
                                setMobileSheet({
                                  kind: 'activity',
                                  course: selectedCourse,
                                  activity,
                                })
                              }
                            >
                              <MoreHorizontalIcon />
                            </button>
                            {descriptor.supportsAttendance && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-compact uni-desktop-only"
                                onClick={() => openGenerateSeries(activity)}
                              >
                                Weekly series
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-ghost btn-compact uni-desktop-only"
                              onClick={() => openEditActivity(activity)}
                            >
                              Edit
                            </button>
                            {pendingDeleteActivityId === activity.id ? (
                              <div className="uni-inline-confirm uni-desktop-only">
                                <button
                                  type="button"
                                  className="btn btn-danger btn-compact"
                                  disabled={Boolean(busyActionIds[activity.id])}
                                  onClick={async () => {
                                    if (busyActionIds[activity.id]) return;
                                    setBusyActionIds((prev) => ({
                                      ...prev,
                                      [activity.id]: true,
                                    }));
                                    try {
                                      await onDeleteActivity(activity.id);
                                      setPendingDeleteActivityId(null);
                                    } catch {
                                      // Error announced by App handler
                                    } finally {
                                      setBusyActionIds((prev) => {
                                        const next = { ...prev };
                                        delete next[activity.id];
                                        return next;
                                      });
                                    }
                                  }}
                                >
                                  {busyActionIds[activity.id]
                                    ? 'Deleting…'
                                    : 'Delete'}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-compact"
                                  disabled={Boolean(busyActionIds[activity.id])}
                                  onClick={() =>
                                    setPendingDeleteActivityId(null)
                                  }
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-ghost btn-compact uni-danger-text uni-desktop-only"
                                onClick={() =>
                                  setPendingDeleteActivityId(activity.id)
                                }
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </div>

                        {renderAttendanceProgress(activity, () =>
                          openEditActivity(activity),
                        )}

                        {activity.items.length === 0 ? (
                          <p className="meta-text text-faint uni-no-items">
                            No {descriptor.label.toLowerCase()} items yet. Add
                            an individual item or generate a weekly schedule.
                          </p>
                        ) : (
                          <div className="uni-items-list">
                            {activity.items.map((item) => {
                              const dateLabel = item.startAt
                                ? (() => {
                                    const dk = item.isAllDay
                                      ? item.startAt.slice(0, 10)
                                      : toDateKey(new Date(item.startAt));
                                    const formattedDate =
                                      dk === todayKey
                                        ? 'Today'
                                        : formatShortDate(parseDateKey(dk));
                                    const timeStr = formatScheduledTimeLabel(
                                      item.startAt,
                                      item.endAt,
                                      item.isAllDay,
                                      timeFormat,
                                    );
                                    return `${formattedDate} · ${timeStr}`;
                                  })()
                                : null;

                              return (
                                <div
                                  key={item.id}
                                  ref={(el) => {
                                    if (el) {
                                      itemRowRefs.current.set(item.id, el);
                                    } else {
                                      itemRowRefs.current.delete(item.id);
                                    }
                                  }}
                                  className="uni-item-row"
                                >
                                  <div className="uni-item-main">
                                    <div className="uni-item-top">
                                      <span className="row-title">
                                        {item.title}
                                      </span>
                                      {dateLabel ? (
                                        <span className="pill-neutral mono-num">
                                          {dateLabel}
                                        </span>
                                      ) : (
                                        <span className="pill-neutral text-faint">
                                          Unscheduled
                                        </span>
                                      )}
                                      {item.location && (
                                        <span className="meta-text">
                                          {item.location}
                                        </span>
                                      )}
                                      {(() => {
                                        const gradeLabel = formatItemGradeLabel(item);
                                        if (!gradeLabel) return null;
                                        const passing =
                                          item.effectivePassingGradePercent ?? 40;
                                        return (
                                          <button
                                            type="button"
                                            className={`uni-status-pill mono-num uni-item-grade-pill ${
                                              item.gradePassed === false
                                                ? 'is-danger'
                                                : 'is-ok'
                                            }`}
                                            title={`Passing grade: ${formatGradeNumber(passing)}% — click to edit grade`}
                                            onClick={() =>
                                              setGradingItemTarget({
                                                item,
                                                activity,
                                              })
                                            }
                                          >
                                            {gradeLabel}
                                          </button>
                                        );
                                      })()}
                                    </div>

                                    {item.theme && (
                                      <p className="uni-item-theme">
                                        <span className="uni-theme-label">
                                          Theme:
                                        </span>{' '}
                                        {item.theme}
                                      </p>
                                    )}

                                    {item.notes && (
                                      <p className="meta-text">{item.notes}</p>
                                    )}

                                    {((itemNotesMap[item.id]?.length ?? 0) > 0 ||
                                      (itemArtifactsMap[item.id]?.length ?? 0) > 0 ||
                                      (itemQuizzesMap[item.id]?.length ?? 0) > 0 ||
                                      (itemFlashcardsMap[item.id]?.length ?? 0) > 0 ||
                                      (itemExplainersMap[item.id]?.length ?? 0) > 0 ||
                                      courseLearnSessions.some((s) =>
                                        s.scope.activityItemIds.includes(item.id),
                                      )) && (
                                      <div className="uni-course-notes-list">
                                        {courseLearnSessions
                                          .filter((s) =>
                                            s.scope.activityItemIds.includes(
                                              item.id,
                                            ),
                                          )
                                          .map((s) => (
                                            <button
                                              key={s.id}
                                              type="button"
                                              className="btn btn-ghost btn-xs learn-linked-session-chip"
                                              onClick={() =>
                                                onOpenLearnSession?.(s.id)
                                              }
                                              title={`Open Learn session (${formatLearnStageLabel(s.stage)})`}
                                            >
                                              <span>🎓 {s.title}</span>
                                              <span className="meta-text">
                                                {formatLearnStageLabel(s.stage)}
                                              </span>
                                            </button>
                                          ))}
                                        {(itemExplainersMap[item.id] ?? []).map(
                                          (explainer) => (
                                            <button
                                              key={explainer.id}
                                              type="button"
                                              className="btn btn-ghost btn-xs explainer-chip"
                                              onClick={() =>
                                                void handleOpenExplainer(
                                                  explainer.id,
                                                )
                                              }
                                              title={
                                                explainer.description ??
                                                `Open interactive explainer (v${explainer.version})`
                                              }
                                            >
                                              <span>✨ {explainer.title}</span>
                                              <span className="meta-text mono-num">
                                                v{explainer.version}
                                              </span>
                                            </button>
                                          ),
                                        )}
                                        {(itemFlashcardsMap[item.id] ?? []).map(
                                          (deck) => (
                                            <button
                                              key={deck.id}
                                              type="button"
                                              className="btn btn-ghost btn-xs flashcard-chip"
                                              onClick={() =>
                                                void handleOpenFlashcardDeck(
                                                  deck.id,
                                                )
                                              }
                                              title={
                                                deck.description ??
                                                `Study flashcards (${deck.cardCount} cards)`
                                              }
                                            >
                                              <span>🃏 {deck.title}</span>
                                              <span className="meta-text mono-num">
                                                {deck.bestMasteredCount !== null
                                                  ? `${deck.bestMasteredCount}/${deck.cardCount}`
                                                  : `${deck.cardCount}C`}
                                              </span>
                                            </button>
                                          ),
                                        )}
                                        {(itemQuizzesMap[item.id] ?? []).map(
                                          (quiz) => (
                                            <button
                                              key={quiz.id}
                                              type="button"
                                              className="btn btn-ghost btn-xs quiz-chip"
                                              onClick={() =>
                                                void handleOpenQuiz(quiz.id)
                                              }
                                              title={
                                                quiz.description ??
                                                `Play quiz (${quiz.questionCount} questions)`
                                              }
                                            >
                                              <span>📝 {quiz.title}</span>
                                              <span className="meta-text mono-num">
                                                {quiz.bestScore !== null
                                                  ? `${quiz.bestScore}/${quiz.questionCount}`
                                                  : `${quiz.questionCount}Q`}
                                              </span>
                                            </button>
                                          ),
                                        )}
                                        {(itemNotesMap[item.id] ?? []).map(
                                          (note) => (
                                            <button
                                              key={note.id}
                                              type="button"
                                              className="btn btn-ghost btn-xs"
                                              onClick={() =>
                                                onOpenLinkedNote?.({
                                                  kind: 'note_id',
                                                  noteId: note.id,
                                                })
                                              }
                                              title={`Open note: ${note.title}`}
                                            >
                                              📄 {note.title}
                                            </button>
                                          ),
                                        )}
                                        {(itemArtifactsMap[item.id] ?? []).map((art) => (
                                          <span
                                            key={art.id}
                                            className="notes-artifact-chip"
                                          >
                                            <button
                                              type="button"
                                              className="notes-artifact-download"
                                              onClick={() =>
                                                void downloadAttachment(
                                                  art.id,
                                                  art.fileName,
                                                )
                                              }
                                              title={`Download ${art.fileName} (${formatFileSize(art.sizeBytes)})`}
                                            >
                                              <span>📎</span>
                                              <span className="notes-artifact-name">
                                                {art.fileName}
                                              </span>
                                            </button>
                                            <button
                                              type="button"
                                              className="notes-artifact-remove"
                                              aria-label={`Delete ${art.fileName}`}
                                              onClick={() =>
                                                void handleDeleteItemArtifact(
                                                  item.id,
                                                  art,
                                                )
                                              }
                                            >
                                              ×
                                            </button>
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                  </div>

                                  <div className="uni-item-controls">
                                    {(activity.activityType ===
                                      'homework_assignment' ||
                                      activity.activityType ===
                                        'semester_assignment') &&
                                      onUpdateItemCompletion && (() => {
                                        const isGraded =
                                          item.effectiveGradePercent !== null &&
                                          item.effectiveGradePercent !==
                                            undefined;
                                        const isDone = Boolean(
                                          item.effectiveIsCompleted ??
                                            item.isCompleted ??
                                            isGraded,
                                        );
                                        return (
                                          <label
                                            className={`uni-deadline-check ${
                                              isDone ? 'is-completed' : ''
                                            }`}
                                            title={
                                              isGraded
                                                ? 'Automatically completed because a grade is recorded'
                                                : isDone
                                                  ? 'Mark deadline as incomplete'
                                                  : 'Mark deadline as completed'
                                            }
                                          >
                                            <input
                                              type="checkbox"
                                              checked={isDone}
                                              disabled={
                                                isGraded ||
                                                Boolean(busyActionIds[item.id])
                                              }
                                              onChange={(e) => {
                                                if (
                                                  isGraded ||
                                                  busyActionIds[item.id]
                                                ) {
                                                  return;
                                                }
                                                const nextCompleted =
                                                  e.target.checked;
                                                setBusyActionIds((prev) => ({
                                                  ...prev,
                                                  [item.id]: true,
                                                }));
                                                void onUpdateItemCompletion(
                                                  item.id,
                                                  nextCompleted,
                                                )
                                                  .catch(() => undefined)
                                                  .finally(() => {
                                                    setBusyActionIds((prev) => {
                                                      const next = { ...prev };
                                                      delete next[item.id];
                                                      return next;
                                                    });
                                                  });
                                              }}
                                            />
                                            <span>
                                              {isGraded
                                                ? 'Completed (graded)'
                                                : 'Completed'}
                                            </span>
                                          </label>
                                        );
                                      })()}

                                    <div
                                      className="uni-attendance-segment"
                                      role="group"
                                      aria-label={`Attendance for ${item.title}`}
                                    >
                                      {ATTENDANCE_STATUSES.map((st) => (
                                        <button
                                          key={st}
                                          type="button"
                                          className={`uni-seg-btn is-${st} ${
                                            item.attendanceStatus === st
                                              ? 'is-active'
                                              : ''
                                          }`}
                                          aria-pressed={
                                            item.attendanceStatus === st
                                          }
                                          disabled={Boolean(busyActionIds[item.id])}
                                          onClick={() => {
                                            if (busyActionIds[item.id]) return;
                                            setBusyActionIds((prev) => ({
                                              ...prev,
                                              [item.id]: true,
                                            }));
                                            void onUpdateItemAttendance(
                                              item.id,
                                              st,
                                            )
                                              .catch(() => undefined)
                                              .finally(() => {
                                                setBusyActionIds((prev) => {
                                                  const next = { ...prev };
                                                  delete next[item.id];
                                                  return next;
                                                });
                                              });
                                          }}
                                        >
                                          {getAttendanceStatusLabel(
                                            st,
                                            activity.activityType,
                                          )}
                                        </button>
                                      ))}
                                    </div>

                                    <div className="uni-item-mobile-bar uni-mobile-only">
                                      <div className="uni-item-mobile-primary">
                                        <button
                                          type="button"
                                          className={`btn btn-compact ${
                                            item.effectiveGradePercent !== null &&
                                            item.effectiveGradePercent !== undefined
                                              ? 'btn-secondary'
                                              : 'btn-ghost'
                                          }`}
                                          onClick={() =>
                                            setGradingItemTarget({
                                              item,
                                              activity,
                                            })
                                          }
                                        >
                                          {item.effectiveGradePercent !== null &&
                                          item.effectiveGradePercent !== undefined
                                            ? `${formatGradeNumber(item.effectiveGradePercent)}%`
                                            : 'Grade'}
                                        </button>
                                        {onOpenLinkedNote && (
                                          <button
                                            type="button"
                                            className={`btn btn-compact ${
                                              item.linkedNoteId
                                                ? 'btn-secondary'
                                                : 'btn-ghost'
                                            }`}
                                            onClick={() =>
                                              onOpenLinkedNote({
                                                kind: 'university_item',
                                                universityActivityItemId: item.id,
                                              })
                                            }
                                          >
                                            {item.linkedNoteId ? 'Note' : '+ Note'}
                                          </button>
                                        )}
                                        {quizJobs[item.id]?.status === 'generating' && (
                                          <button
                                            type="button"
                                            className="btn btn-secondary btn-compact"
                                            onClick={() =>
                                              onOpenQuizThread?.(item.id)
                                            }
                                          >
                                            <span
                                              className="status-dot"
                                              data-state="checking"
                                              aria-hidden="true"
                                            />
                                            <span>Quiz…</span>
                                          </button>
                                        )}
                                        {explainerJobs[item.id]?.status === 'generating' && (
                                          <button
                                            type="button"
                                            className="btn btn-secondary btn-compact"
                                            onClick={() =>
                                              onOpenExplainerThread?.(item.id)
                                            }
                                          >
                                            <span
                                              className="status-dot"
                                              data-state="checking"
                                              aria-hidden="true"
                                            />
                                            <span>Explainer…</span>
                                          </button>
                                        )}
                                        {studyGuideJobs[item.id]?.status === 'generating' && (
                                          <button
                                            type="button"
                                            className="btn btn-secondary btn-compact"
                                            onClick={() =>
                                              onOpenStudyGuideThread?.(item.id)
                                            }
                                          >
                                            <span
                                              className="status-dot"
                                              data-state="checking"
                                              aria-hidden="true"
                                            />
                                            <span>Guide…</span>
                                          </button>
                                        )}
                                      </div>
                                      <button
                                        type="button"
                                        className="btn btn-ghost btn-icon"
                                        aria-label={`More actions for ${item.title}`}
                                        title="More actions"
                                        onClick={() =>
                                          setMobileSheet({
                                            kind: 'item',
                                            course: selectedCourse,
                                            activity,
                                            item,
                                          })
                                        }
                                      >
                                        <MoreHorizontalIcon />
                                      </button>
                                    </div>

                                    <div className="uni-item-row-actions uni-desktop-only">
                                      {onStartLearn && (
                                        <button
                                          type="button"
                                          className="btn btn-ghost btn-compact"
                                          disabled={!isAiConfigured}
                                          onClick={() =>
                                            onStartLearn(
                                              buildLearnScopeFromTarget({
                                                kind: 'activity_item',
                                                id: item.id,
                                              }),
                                              `${selectedCourse.code || selectedCourse.name} · ${item.title}`,
                                            )
                                          }
                                          title={
                                            isAiConfigured
                                              ? 'Open Split-View Learn Mode scoped to this lecture'
                                              : 'Configure AI Assistant in Account settings first'
                                          }
                                        >
                                          🎓 Learn
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        className={`btn btn-compact ${
                                          item.effectiveGradePercent !== null &&
                                          item.effectiveGradePercent !== undefined
                                            ? 'btn-secondary'
                                            : 'btn-ghost'
                                        }`}
                                        onClick={() =>
                                          setGradingItemTarget({
                                            item,
                                            activity,
                                          })
                                        }
                                      >
                                        {item.effectiveGradePercent !== null &&
                                        item.effectiveGradePercent !== undefined
                                          ? 'Edit grade'
                                          : 'Grade'}
                                      </button>
                                      {onGenerateQuiz && (() => {
                                        const qJob = quizJobs[item.id];
                                        if (qJob?.status === 'generating') {
                                          return (
                                            <button
                                              type="button"
                                              className="btn btn-secondary btn-compact"
                                              onClick={() =>
                                                onOpenQuizThread?.(item.id)
                                              }
                                              title={
                                                qJob.statusText ||
                                                'Generating quiz in background'
                                              }
                                            >
                                              <span
                                                className="status-dot"
                                                data-state="checking"
                                                aria-hidden="true"
                                              />
                                              <span>Quiz progress</span>
                                            </button>
                                          );
                                        }
                                        return (
                                          <button
                                            type="button"
                                            className="btn btn-ghost btn-compact"
                                            disabled={!isAiConfigured}
                                            onClick={() =>
                                              setQuizGenTarget({
                                                course: selectedCourse,
                                                activity,
                                                item,
                                                label: `${selectedCourse.code || selectedCourse.name} · ${item.title}`,
                                                scopeKind: 'lecture',
                                              })
                                            }
                                            title={
                                              isAiConfigured
                                                ? 'Customize and generate a playable quiz for this lecture'
                                                : 'Configure AI Assistant in Account settings first'
                                            }
                                          >
                                            📝 Quiz
                                          </button>
                                        );
                                      })()}
                                      {onGenerateFlashcards && (() => {
                                        const fcJob = flashcardJobs[item.id];
                                        if (fcJob?.status === 'generating') {
                                          return (
                                            <button
                                              type="button"
                                              className="btn btn-secondary btn-compact"
                                              onClick={() =>
                                                onOpenFlashcardThread?.(item.id)
                                              }
                                              title={
                                                fcJob.statusText ||
                                                'Generating flashcards in background'
                                              }
                                            >
                                              <span
                                                className="status-dot"
                                                data-state="checking"
                                                aria-hidden="true"
                                              />
                                              <span>Flashcards progress</span>
                                            </button>
                                          );
                                        }
                                        return (
                                          <button
                                            type="button"
                                            className="btn btn-ghost btn-compact"
                                            disabled={!isAiConfigured}
                                            onClick={() =>
                                              setFlashcardGenTarget({
                                                course: selectedCourse,
                                                activity,
                                                item,
                                                label: `${selectedCourse.code || selectedCourse.name} · ${item.title}`,
                                                scopeKind: 'lecture',
                                              })
                                            }
                                            title={
                                              isAiConfigured
                                                ? 'Customize and generate a flashcard deck of key concepts and glossary terms'
                                                : 'Configure AI Assistant in Account settings first'
                                            }
                                          >
                                            🃏 Flashcards
                                          </button>
                                        );
                                      })()}
                                      {onGenerateExplainer && (() => {
                                        const eJob = explainerJobs[item.id];
                                        if (eJob?.status === 'generating') {
                                          return (
                                            <button
                                              type="button"
                                              className="btn btn-secondary btn-compact"
                                              onClick={() =>
                                                onOpenExplainerThread?.(item.id)
                                              }
                                              title={
                                                eJob.statusText ||
                                                'Generating interactive explainer in background'
                                              }
                                            >
                                              <span
                                                className="status-dot"
                                                data-state="checking"
                                                aria-hidden="true"
                                              />
                                              <span>Explainer progress</span>
                                            </button>
                                          );
                                        }
                                        return (
                                          <button
                                            type="button"
                                            className="btn btn-ghost btn-compact"
                                            disabled={!isAiConfigured}
                                            onClick={() =>
                                              setExplainerGenTarget({
                                                course: selectedCourse,
                                                activity,
                                                item,
                                                label: `${selectedCourse.code || selectedCourse.name} · ${item.title}`,
                                                scopeKind: 'lecture',
                                              })
                                            }
                                            title={
                                              isAiConfigured
                                                ? 'Customize and generate an interactive visual explainer for this session'
                                                : 'Configure AI Assistant in Account settings first'
                                            }
                                          >
                                            ✨ Explainer
                                          </button>
                                        );
                                      })()}
                                      {onGenerateStudyGuide && (() => {
                                        const job = studyGuideJobs[item.id];
                                        if (job?.status === 'generating') {
                                          return (
                                            <button
                                              type="button"
                                              className="btn btn-secondary btn-compact"
                                              onClick={() =>
                                                onOpenStudyGuideThread?.(item.id)
                                              }
                                              title={
                                                job.statusText ||
                                                'Generating study guide in background'
                                              }
                                            >
                                              <span
                                                className="status-dot"
                                                data-state="checking"
                                                aria-hidden="true"
                                              />
                                              <span>View progress</span>
                                            </button>
                                          );
                                        }
                                        return (
                                          <>
                                            {job?.status === 'done' &&
                                              job.threadId && (
                                                <button
                                                  type="button"
                                                  className="btn btn-secondary btn-compact"
                                                  onClick={() =>
                                                    onOpenStudyGuideThread?.(
                                                      item.id,
                                                    )
                                                  }
                                                  title="Open the study guide chat thread to refine or ask follow-up questions"
                                                >
                                                  <ChatIcon />
                                                  <span>Follow up</span>
                                                </button>
                                              )}
                                            <button
                                              type="button"
                                              className="btn btn-ghost btn-compact"
                                              disabled={!isAiConfigured}
                                              onClick={() =>
                                                onGenerateStudyGuide(
                                                  selectedCourse,
                                                  activity,
                                                  item,
                                                )
                                              }
                                              title={
                                                isAiConfigured
                                                  ? `Generate a rich Markdown study guide for ${item.title}`
                                                  : 'Configure AI Assistant in Account settings first'
                                              }
                                            >
                                              <span>Study Guide</span>
                                            </button>
                                          </>
                                        );
                                      })()}
                                      {onOpenLinkedNote && (
                                        <button
                                          type="button"
                                          className={`btn btn-compact ${
                                            item.linkedNoteId
                                              ? 'btn-secondary'
                                              : 'btn-ghost'
                                          }`}
                                          onClick={() =>
                                            onOpenLinkedNote({
                                              kind: 'university_item',
                                              universityActivityItemId: item.id,
                                            })
                                          }
                                        >
                                          {item.linkedNoteId ? 'Note' : '+ Note'}
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        className="btn btn-ghost btn-compact"
                                        disabled={uploadingTargetId === item.id}
                                        onClick={() => {
                                          pendingItemUploadIdRef.current =
                                            item.id;
                                          itemArtifactInputRef.current?.click();
                                        }}
                                      >
                                        {uploadingTargetId === item.id
                                          ? 'Uploading…'
                                          : '+ File'}
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-ghost btn-compact"
                                        disabled={Boolean(busyActionIds[item.id])}
                                        onClick={() =>
                                          openEditItem(activity, item)
                                        }
                                      >
                                        Edit
                                      </button>
                                      {pendingDeleteItemId === item.id ? (
                                        <div className="uni-inline-confirm">
                                          <button
                                            type="button"
                                            className="btn btn-danger btn-compact"
                                            disabled={Boolean(busyActionIds[item.id])}
                                            onClick={async () => {
                                              if (busyActionIds[item.id]) return;
                                              setBusyActionIds((prev) => ({
                                                ...prev,
                                                [item.id]: true,
                                              }));
                                              try {
                                                await onDeleteItem(item.id);
                                                setPendingDeleteItemId(null);
                                              } catch {
                                                // Error announced by App handler
                                              } finally {
                                                setBusyActionIds((prev) => {
                                                  const next = { ...prev };
                                                  delete next[item.id];
                                                  return next;
                                                });
                                              }
                                            }}
                                          >
                                            {busyActionIds[item.id]
                                              ? 'Deleting…'
                                              : 'Confirm'}
                                          </button>
                                          <button
                                            type="button"
                                            className="btn btn-ghost btn-compact"
                                            disabled={Boolean(busyActionIds[item.id])}
                                            onClick={() =>
                                              setPendingDeleteItemId(null)
                                            }
                                          >
                                            Cancel
                                          </button>
                                        </div>
                                      ) : (
                                        <button
                                          type="button"
                                          className="btn btn-ghost btn-compact uni-danger-text"
                                          disabled={Boolean(busyActionIds[item.id])}
                                          onClick={() =>
                                            setPendingDeleteItemId(item.id)
                                          }
                                        >
                                          Delete
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      <aside className="context-rail" aria-label="University calendar rail">
        <UniversityCalendarCard
          todayKey={todayKey}
          selectedDateKey={selectedDateKey}
          calendar={calendar}
          courses={courses}
          weekStartsOn={weekStartsOn}
          timeFormat={timeFormat}
          onSelectDate={onSelectDate}
          onSelectCourse={(courseId) => {
            setSelectedCourseId(courseId);
            setMobileSubTab('courses');
          }}
          onToggleDashboardVisibility={onToggleCalendarVisibility}
          onExportIcs={onExportIcs}
          onQuickAttendance={onUpdateItemAttendance}
        />
      </aside>

      {/* Course Create / Edit Modal */}
      <dialog
        ref={courseDialogRef}
        className="atrium-dialog"
        {...({ closedby: 'any' } as Record<string, string>)}
        onCancel={(e) => {
          e.preventDefault();
          setCourseModalOpen(false);
        }}
        onClose={() => setCourseModalOpen(false)}
        aria-labelledby="uni-course-dialog-title"
      >
        <div className="dialog-header">
          <div>
            <p className="kicker">University Course</p>
            <h2 id="uni-course-dialog-title" className="dialog-title">
              {editingCourse ? 'Edit course' : 'New course'}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="Close dialog"
            onClick={() => setCourseModalOpen(false)}
          >
            <CloseIcon />
          </button>
        </div>

        <form className="uni-form" onSubmit={handleSubmitCourse}>
          <label className="field-group">
            <span className="field-label">Course name *</span>
            <input
              type="text"
              className="input-control"
              value={courseName}
              onChange={(e) => setCourseName(e.target.value)}
              placeholder="e.g. Algorithms & Data Structures"
              maxLength={140}
              required
            />
          </label>

          <div className="uni-form-grid-2">
            <label className="field-group">
              <span className="field-label">Course code (optional)</span>
              <input
                type="text"
                className="input-control"
                value={courseCode}
                onChange={(e) => setCourseCode(e.target.value)}
                placeholder="e.g. CS-201"
                maxLength={32}
              />
            </label>

            <label className="field-group">
              <span className="field-label">Semester / Term (optional)</span>
              <input
                type="text"
                list="uni-semester-suggestions"
                className="input-control"
                value={courseSemester}
                onChange={(e) => setCourseSemester(e.target.value)}
                placeholder="e.g. 2026/27 Fall"
                maxLength={64}
              />
              <datalist id="uni-semester-suggestions">
                {semesters.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </label>
          </div>

          <div className="uni-form-grid-3">
            <label className="field-group">
              <span className="field-label">Instructor (optional)</span>
              <input
                type="text"
                className="input-control"
                value={courseInstructor}
                onChange={(e) => setCourseInstructor(e.target.value)}
                placeholder="Prof. Name"
                maxLength={120}
              />
            </label>

            <label className="field-group">
              <span className="field-label">Credits (optional)</span>
              <input
                type="number"
                step="0.5"
                min="0"
                max="100"
                className="input-control mono-num"
                value={courseCredits}
                onChange={(e) => setCourseCredits(e.target.value)}
                placeholder="5"
              />
            </label>

            <label className="field-group">
              <span className="field-label">Status</span>
              <select
                className="input-control"
                value={courseStatus}
                onChange={(e) =>
                  setCourseStatus(e.target.value as UniversityCourseStatus)
                }
              >
                <option value="active">Active</option>
                <option value="completed">Completed</option>
                <option value="archived">Archived</option>
              </select>
            </label>
          </div>

          <label className="field-group">
            <span className="field-label">
              Target mastery % (optional, defaults to 80%)
            </span>
            <input
              type="number"
              min="0"
              max="100"
              step="1"
              className="input-control mono-num"
              value={courseTargetMastery}
              onChange={(e) => setCourseTargetMastery(e.target.value)}
              placeholder="80"
            />
          </label>

          <div className="field-group">
            <span className="field-label">Color</span>
            <div className="uni-color-swatches">
              {CALENDAR_COLOR_PALETTE.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  className={`uni-color-swatch ${
                    courseColor.toLowerCase() === hex ? 'is-selected' : ''
                  }`}
                  style={{ backgroundColor: hex }}
                  aria-label={`Select color ${hex}`}
                  aria-pressed={courseColor.toLowerCase() === hex}
                  onClick={() => setCourseColor(hex)}
                />
              ))}
            </div>
          </div>

          <label className="field-group">
            <span className="field-label">Description (optional)</span>
            <textarea
              className="input-control uni-textarea"
              rows={3}
              value={courseDescription}
              onChange={(e) => setCourseDescription(e.target.value)}
              placeholder="Course notes, grading policy, syllabus overview, links…"
            />
          </label>

          {courseError && (
            <p className="form-error" role="alert">
              {courseError}
            </p>
          )}

          <div className="uni-dialog-footer">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setCourseModalOpen(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={courseSaving}
            >
              {courseSaving
                ? 'Saving…'
                : editingCourse
                  ? 'Save changes'
                  : 'Create course'}
            </button>
          </div>
        </form>
      </dialog>

      {/* Activity Create / Edit Modal */}
      <dialog
        ref={activityDialogRef}
        className="atrium-dialog"
        onClose={() => setActivityModalOpen(false)}
        aria-labelledby="uni-activity-dialog-title"
      >
        <div className="dialog-header">
          <div>
            <p className="kicker">Course Activity</p>
            <h2 id="uni-activity-dialog-title" className="dialog-title">
              {editingActivity ? 'Edit activity' : 'Add activity'}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="Close dialog"
            onClick={() => setActivityModalOpen(false)}
          >
            <CloseIcon />
          </button>
        </div>

        <form className="uni-form" onSubmit={handleSubmitActivity}>
          <label className="field-group">
            <span className="field-label">Activity type</span>
            <select
              className="input-control"
              value={actType}
              disabled={editingActivity !== null}
              onChange={(e) => {
                const nextType = e.target.value as UniversityActivityType;
                setActType(nextType);
                if (!editingActivity) {
                  setActRequiredForSignature(defaultRequiredForSignature(nextType));
                }
              }}
            >
              {UNIVERSITY_ACTIVITY_TYPES.map((t) => (
                <option key={t.type} value={t.type}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>

          <div className="uni-form-grid-2">
            <label className="field-group">
              <span className="field-label">Custom title (optional)</span>
              <input
                type="text"
                className="input-control"
                value={actTitle}
                onChange={(e) => setActTitle(e.target.value)}
                placeholder={getActivityDescriptor(actType).label}
                maxLength={120}
              />
            </label>

            <label className="field-group">
              <span className="field-label">Default location (optional)</span>
              <input
                type="text"
                className="input-control"
                value={actLocation}
                onChange={(e) => setActLocation(e.target.value)}
                placeholder="e.g. Building Q, Room 102"
                maxLength={280}
              />
            </label>
          </div>

          <label className="field-group">
            <span className="field-label">Description (optional)</span>
            <textarea
              className="input-control uni-textarea"
              rows={2}
              value={actDescription}
              onChange={(e) => setActDescription(e.target.value)}
              placeholder="Requirements, submission rules, materials…"
            />
          </label>

          {actSupportsAttendance && (
            <fieldset className="uni-fieldset">
              <legend className="kicker">
                Attendance / Completion Minimum (Optional)
              </legend>
              <p className="meta-text">
                Leave blank if this activity has no attendance requirement yet.
              </p>
              <div className="uni-form-grid-3">
                <label className="field-group">
                  <span className="field-label">Min count</span>
                  <input
                    type="number"
                    min="0"
                    max="1000"
                    className="input-control mono-num"
                    value={actMinCount}
                    onChange={(e) => setActMinCount(e.target.value)}
                    placeholder="e.g. 10"
                  />
                </label>

                <label className="field-group">
                  <span className="field-label">Min rate (%)</span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    className="input-control mono-num"
                    value={actMinPercent}
                    onChange={(e) => setActMinPercent(e.target.value)}
                    placeholder="e.g. 70"
                  />
                </label>

                <label className="field-group">
                  <span className="field-label">Planned total</span>
                  <input
                    type="number"
                    min="1"
                    max="1000"
                    className="input-control mono-num"
                    value={actPlannedTotal}
                    onChange={(e) => setActPlannedTotal(e.target.value)}
                    placeholder="e.g. 14"
                  />
                </label>
              </div>
            </fieldset>
          )}

          <fieldset className="uni-fieldset">
            <legend className="kicker">Signature &amp; Passing Grade</legend>
            <label className="uni-checkbox-label">
              <input
                type="checkbox"
                checked={actRequiredForSignature}
                onChange={(e) => setActRequiredForSignature(e.target.checked)}
              />
              <span>Required for signature (all except Exam by default)</span>
            </label>
            <label className="field-group">
              <span className="field-label">
                Default passing grade % (optional, defaults to 40%)
              </span>
              <input
                type="number"
                min="0"
                max="100"
                step="any"
                className="input-control mono-num"
                value={actDefaultPassingGrade}
                onChange={(e) => setActDefaultPassingGrade(e.target.value)}
                placeholder="40"
              />
            </label>
          </fieldset>

          {actError && (
            <p className="form-error" role="alert">
              {actError}
            </p>
          )}

          <div className="uni-dialog-footer">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setActivityModalOpen(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={actSaving}
            >
              {actSaving
                ? 'Saving…'
                : editingActivity
                  ? 'Save activity'
                  : 'Add activity'}
            </button>
          </div>
        </form>
      </dialog>

      {/* Item Create / Edit Modal */}
      <dialog
        ref={itemDialogRef}
        className="atrium-dialog"
        onClose={() => setItemModalOpen(false)}
        aria-labelledby="uni-item-dialog-title"
      >
        <div className="dialog-header">
          <div>
            <p className="kicker">
              {itemTargetActivity
                ? getActivityDisplayTitle(itemTargetActivity)
                : 'Activity Item'}
            </p>
            <h2 id="uni-item-dialog-title" className="dialog-title">
              {editingItem ? 'Edit item' : 'Add item'}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="Close dialog"
            onClick={() => setItemModalOpen(false)}
          >
            <CloseIcon />
          </button>
        </div>

        <form className="uni-form" onSubmit={handleSubmitItem}>
          <div className="uni-form-grid-title-seq">
            <label className="field-group">
              <span className="field-label">Title *</span>
              <input
                type="text"
                className="input-control"
                value={itemTitle}
                onChange={(e) => setItemTitle(e.target.value)}
                placeholder="e.g. Lecture 3 or Homework 1"
                maxLength={200}
                required
              />
            </label>

            <label className="field-group">
              <span className="field-label"># (optional)</span>
              <input
                type="number"
                min="0"
                max="10000"
                className="input-control mono-num"
                value={itemSequence}
                onChange={(e) => setItemSequence(e.target.value)}
                placeholder="1"
              />
            </label>
          </div>

          <label className="field-group">
            <span className="field-label">
              Theme / Topic description (optional)
            </span>
            <textarea
              className="input-control uni-textarea"
              rows={2}
              value={itemTheme}
              onChange={(e) => setItemTheme(e.target.value)}
              placeholder="Topic covered in this lecture, homework brief, exam chapters…"
            />
          </label>

          <div className="uni-form-grid-2">
            <label className="field-group">
              <span className="field-label">Attendance / Status</span>
              <select
                className="input-control"
                value={itemStatus}
                onChange={(e) =>
                  setItemStatus(e.target.value as UniversityAttendanceStatus)
                }
              >
                {ATTENDANCE_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {getAttendanceStatusLabel(
                      st,
                      itemTargetActivity?.activityType ?? 'lecture',
                    )}
                  </option>
                ))}
              </select>
            </label>

            <label className="field-group">
              <span className="field-label">Notes (optional)</span>
              <input
                type="text"
                className="input-control"
                value={itemNotes}
                onChange={(e) => setItemNotes(e.target.value)}
                placeholder="Prep checklist, reminders…"
              />
            </label>
          </div>

          <fieldset className="uni-fieldset">
            <legend className="kicker">Grade &amp; Signature (Optional)</legend>
            <div
              className="uni-grade-mode-toggle"
              role="group"
              aria-label="Item grade input mode"
            >
              <button
                type="button"
                className={`uni-seg-btn ${itemGradeMode === 'percent' ? 'is-active' : ''}`}
                aria-pressed={itemGradeMode === 'percent'}
                onClick={() => setItemGradeMode('percent')}
              >
                Percentage (%)
              </button>
              <button
                type="button"
                className={`uni-seg-btn ${itemGradeMode === 'score' ? 'is-active' : ''}`}
                aria-pressed={itemGradeMode === 'score'}
                onClick={() => setItemGradeMode('score')}
              >
                Score / Max
              </button>
            </div>

            {itemGradeMode === 'percent' ? (
              <label className="field-group">
                <span className="field-label">Grade (%)</span>
                <input
                  type="number"
                  min="0"
                  max="1000"
                  step="any"
                  className="input-control mono-num"
                  value={itemGradePercent}
                  onChange={(e) => setItemGradePercent(e.target.value)}
                  placeholder="e.g. 75"
                />
              </label>
            ) : (
              <div className="uni-form-grid-2">
                <label className="field-group">
                  <span className="field-label">Score</span>
                  <input
                    type="number"
                    min="0"
                    max="999999.99"
                    step="any"
                    className="input-control mono-num"
                    value={itemGradeScore}
                    onChange={(e) => setItemGradeScore(e.target.value)}
                    placeholder="e.g. 18"
                  />
                </label>
                <label className="field-group">
                  <span className="field-label">Max score</span>
                  <input
                    type="number"
                    min="0.01"
                    max="999999.99"
                    step="any"
                    className="input-control mono-num"
                    value={itemGradeMaxScore}
                    onChange={(e) => setItemGradeMaxScore(e.target.value)}
                    placeholder="e.g. 25"
                  />
                </label>
              </div>
            )}

            <div className="uni-form-grid-2">
              <label className="field-group">
                <span className="field-label">
                  Passing grade % (default{' '}
                  {itemTargetActivity?.defaultPassingGradePercent ?? 40}%)
                </span>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  className="input-control mono-num"
                  value={itemPassingGrade}
                  onChange={(e) => setItemPassingGrade(e.target.value)}
                  placeholder={String(
                    itemTargetActivity?.defaultPassingGradePercent ?? 40,
                  )}
                />
              </label>

              <label className="field-group">
                <span className="field-label">Required for signature</span>
                <select
                  className="input-control"
                  value={itemSignatureOverride}
                  onChange={(e) =>
                    setItemSignatureOverride(
                      e.target.value as 'inherit' | 'yes' | 'no',
                    )
                  }
                >
                  <option value="inherit">
                    Default (
                    {(itemTargetActivity?.requiredForSignature ??
                      itemTargetActivity?.activityType !== 'exam')
                      ? 'Required'
                      : 'Not required'}
                    )
                  </option>
                  <option value="yes">Required</option>
                  <option value="no">Not required</option>
                </select>
              </label>
            </div>
          </fieldset>

          <fieldset className="uni-fieldset">
            <label className="uni-checkbox-label">
              <input
                type="checkbox"
                checked={itemHasSchedule}
                onChange={(e) => setItemHasSchedule(e.target.checked)}
              />
              <span>Tie to University Calendar event</span>
            </label>

            {itemHasSchedule && (
              <div className="uni-schedule-fields">
                <label className="uni-checkbox-label">
                  <input
                    type="checkbox"
                    checked={itemIsAllDay}
                    onChange={(e) => setItemIsAllDay(e.target.checked)}
                  />
                  <span>All-day event / deadline</span>
                </label>

                <div className="uni-form-grid-2">
                  <label className="field-group">
                    <span className="field-label">Start date</span>
                    <input
                      type="date"
                      className="input-control mono-num"
                      value={itemStartDate}
                      onChange={(e) => {
                        setItemStartDate(e.target.value);
                        if (itemEndDate < e.target.value) {
                          setItemEndDate(e.target.value);
                        }
                      }}
                      required
                    />
                  </label>

                  {!itemIsAllDay && (
                    <label className="field-group">
                      <span className="field-label">Start time</span>
                      <TimeInput
                        className="input-control mono-num"
                        timeFormat={timeFormat}
                        value={itemStartTime}
                        onChange={setItemStartTime}
                        required
                      />
                    </label>
                  )}
                </div>

                <div className="uni-form-grid-2">
                  <label className="field-group">
                    <span className="field-label">End date</span>
                    <input
                      type="date"
                      className="input-control mono-num"
                      value={itemEndDate}
                      onChange={(e) => setItemEndDate(e.target.value)}
                      required
                    />
                  </label>

                  {!itemIsAllDay && (
                    <label className="field-group">
                      <span className="field-label">End time</span>
                      <TimeInput
                        className="input-control mono-num"
                        timeFormat={timeFormat}
                        value={itemEndTime}
                        onChange={setItemEndTime}
                        required
                      />
                    </label>
                  )}
                </div>

                <label className="field-group">
                  <span className="field-label">Location (optional)</span>
                  <input
                    type="text"
                    className="input-control"
                    value={itemLocation}
                    onChange={(e) => setItemLocation(e.target.value)}
                    placeholder="Room / building / link"
                    maxLength={280}
                  />
                </label>
              </div>
            )}
          </fieldset>

          {itemError && (
            <p className="form-error" role="alert">
              {itemError}
            </p>
          )}

          <div className="uni-dialog-footer">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setItemModalOpen(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={itemSaving}
            >
              {itemSaving
                ? 'Saving…'
                : editingItem
                  ? 'Save changes'
                  : 'Add item'}
            </button>
          </div>
        </form>
      </dialog>

      {/* Generate Weekly Series Modal */}
      <dialog
        ref={seriesDialogRef}
        className="atrium-dialog"
        onClose={() => setSeriesModalOpen(false)}
        aria-labelledby="uni-series-dialog-title"
      >
        <div className="dialog-header">
          <div>
            <p className="kicker">Bulk Schedule Generator</p>
            <h2 id="uni-series-dialog-title" className="dialog-title">
              Generate weekly series
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="Close dialog"
            onClick={() => setSeriesModalOpen(false)}
          >
            <CloseIcon />
          </button>
        </div>

        <form className="uni-form" onSubmit={handleSubmitSeries}>
          <p className="meta-text">
            Creates individual linked sessions in the University calendar so
            each week can have its own topic/theme and attendance status.
          </p>

          <div className="uni-form-grid-title-seq">
            <label className="field-group">
              <span className="field-label">Title prefix</span>
              <input
                type="text"
                className="input-control"
                value={seriesPrefix}
                onChange={(e) => setSeriesPrefix(e.target.value)}
                placeholder="Lecture"
                maxLength={140}
              />
            </label>

            <label className="field-group">
              <span className="field-label">Start #</span>
              <input
                type="number"
                min="0"
                max="10000"
                className="input-control mono-num"
                value={seriesStartNum}
                onChange={(e) => setSeriesStartNum(e.target.value)}
              />
            </label>
          </div>

          <div className="uni-form-grid-2">
            <label className="field-group">
              <span className="field-label">Number of sessions (1–52)</span>
              <input
                type="number"
                min="1"
                max="52"
                className="input-control mono-num"
                value={seriesCount}
                onChange={(e) => setSeriesCount(e.target.value)}
                required
              />
            </label>

            <label className="field-group">
              <span className="field-label">Every N weeks</span>
              <input
                type="number"
                min="1"
                max="8"
                className="input-control mono-num"
                value={seriesIntervalWeeks}
                onChange={(e) => setSeriesIntervalWeeks(e.target.value)}
                required
              />
            </label>
          </div>

          <label className="uni-checkbox-label">
            <input
              type="checkbox"
              checked={seriesIsAllDay}
              onChange={(e) => setSeriesIsAllDay(e.target.checked)}
            />
            <span>All-day deadlines</span>
          </label>

          <div className="uni-form-grid-3">
            <label className="field-group">
              <span className="field-label">First date</span>
              <input
                type="date"
                className="input-control mono-num"
                value={seriesStartDate}
                onChange={(e) => setSeriesStartDate(e.target.value)}
                required
              />
            </label>

            {!seriesIsAllDay && (
              <>
                <label className="field-group">
                  <span className="field-label">Start time</span>
                  <TimeInput
                    className="input-control mono-num"
                    timeFormat={timeFormat}
                    value={seriesStartTime}
                    onChange={setSeriesStartTime}
                    required
                  />
                </label>

                <label className="field-group">
                  <span className="field-label">End time</span>
                  <TimeInput
                    className="input-control mono-num"
                    timeFormat={timeFormat}
                    value={seriesEndTime}
                    onChange={setSeriesEndTime}
                    required
                  />
                </label>
              </>
            )}
          </div>

          <label className="field-group">
            <span className="field-label">Location (optional)</span>
            <input
              type="text"
              className="input-control"
              value={seriesLocation}
              onChange={(e) => setSeriesLocation(e.target.value)}
              placeholder="Room / building"
              maxLength={280}
            />
          </label>

          <label className="field-group">
            <span className="field-label">Default theme (optional)</span>
            <input
              type="text"
              className="input-control"
              value={seriesDefaultTheme}
              onChange={(e) => setSeriesDefaultTheme(e.target.value)}
              placeholder="You can customize each week's theme individually afterward"
            />
          </label>

          {seriesError && (
            <p className="form-error" role="alert">
              {seriesError}
            </p>
          )}

          <div className="uni-dialog-footer">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setSeriesModalOpen(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={seriesSaving}
            >
              {seriesSaving ? 'Generating…' : 'Generate sessions'}
            </button>
          </div>
        </form>
      </dialog>

      <QuizGeneratorModal
        isOpen={Boolean(quizGenTarget)}
        targetLabel={quizGenTarget?.label ?? ''}
        scopeKind={quizGenTarget?.scopeKind ?? 'lecture'}
        onClose={() => setQuizGenTarget(null)}
        onSubmit={(opts) => {
          if (!quizGenTarget || !onGenerateQuiz) return;
          onGenerateQuiz(
            quizGenTarget.course,
            quizGenTarget.activity,
            quizGenTarget.item,
            opts,
          );
        }}
      />

      <QuizPlayerModal
        quiz={activeQuiz}
        loading={loadingQuiz}
        onClose={() => setActiveQuiz(null)}
        onRecordAttempt={handleRecordQuizAttempt}
        onAttemptCompleted={() => setReadinessNonce((n) => n + 1)}
        onCreateFlashcardsFromMisses={handleCreateFlashcardsFromMisses}
        onDelete={handleDeleteQuiz}
      />

      <FlashcardGeneratorModal
        isOpen={Boolean(flashcardGenTarget)}
        targetLabel={flashcardGenTarget?.label ?? ''}
        scopeKind={flashcardGenTarget?.scopeKind ?? 'lecture'}
        onClose={() => setFlashcardGenTarget(null)}
        onSubmit={(opts) => {
          if (!flashcardGenTarget || !onGenerateFlashcards) return;
          onGenerateFlashcards(
            flashcardGenTarget.course,
            flashcardGenTarget.activity,
            flashcardGenTarget.item,
            opts,
          );
        }}
      />

      <FlashcardPlayerModal
        deck={activeFlashcardDeck}
        loading={loadingFlashcardDeck}
        onClose={() => setActiveFlashcardDeck(null)}
        onRecordAttempt={handleRecordFlashcardAttempt}
        onDelete={handleDeleteFlashcardDeck}
      />

      <ExplainerGeneratorModal
        isOpen={Boolean(explainerGenTarget)}
        targetLabel={explainerGenTarget?.label ?? ''}
        scopeKind={explainerGenTarget?.scopeKind ?? 'lecture'}
        onClose={() => setExplainerGenTarget(null)}
        onSubmit={(opts) => {
          if (!explainerGenTarget || !onGenerateExplainer) return;
          onGenerateExplainer(
            explainerGenTarget.course,
            explainerGenTarget.activity,
            explainerGenTarget.item,
            opts,
          );
        }}
      />

      <ExplainerViewerModal
        explainer={activeExplainer}
        loading={loadingExplainer}
        theme={theme}
        onClose={handleCloseExplainer}
        onIterateInChat={(explainer, errorContext) => {
          handleCloseExplainer();
          onIterateExplainerInChat?.(explainer, errorContext);
        }}
        onRestoreRevision={handleRestoreExplainerRevision}
        onDelete={handleDeleteExplainer}
      />

      <CourseGradingModal
        open={gradingModalOpen}
        course={selectedCourse}
        onClose={() => setGradingModalOpen(false)}
        onSave={onUpdateCourseGrading}
      />

      <ItemGradeModal
        open={Boolean(gradingItemTarget)}
        item={gradingItemTarget?.item ?? null}
        activity={gradingItemTarget?.activity ?? null}
        onClose={() => setGradingItemTarget(null)}
        onSave={onUpdateItemGrade}
      />

      <MobileActionSheet
        isOpen={Boolean(mobileSheetSpec)}
        title={mobileSheetSpec?.title ?? ''}
        subtitle={mobileSheetSpec?.subtitle}
        actions={mobileSheetSpec?.actions ?? []}
        onClose={() => setMobileSheet(null)}
      />
    </div>
  );
}

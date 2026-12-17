import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  deleteAttachment,
  downloadAttachment,
  formatFileSize,
  uploadAttachment,
} from '../notes/attachmentsClient';
import { CALENDAR_COLOR_PALETTE } from '../calendar/calendarClient';
import { attachClosedByFallback } from '../../shared/lib/dialogDismiss';
import {
  MobileActionSheet,
  type ActionSheetItem,
} from '../../shared/components/MobileActionSheet';
import {
  deleteUniversityExplainer,
  getUniversityExplainer,
  listCurriculumExplainers,
  restoreUniversityExplainerRevision,
} from '../study/explainerClient';
import { listFlashcards } from '../study/flashcardClient';
import {
  deleteLearnSession,
  listLearnSessions,
} from './learnClient';
import {
  buildLearnScopeFromTarget,
  buildLearnScopeSummary,
  formatLearnStageLabel,
} from './learnHelpers';
import {
  createCurriculum,
  createLearningModule,
  createLearningTopic,
  deleteCurriculum,
  deleteLearningModule,
  deleteLearningTopic,
  getCurriculum,
  getReviewRecommendations,
  updateCurriculum,
  updateLearningModule,
  updateLearningTopic,
} from './learningClient';
import { groupTopicsByModule } from './learningHelpers';
import { getNotesTree } from '../notes/notesClient';
import { listQuizzes } from '../study/quizClient';
import type {
  AttachmentSummary,
  ExplainerGenerateOptions,
  FlashcardGenerateOptions,
  LearnScope,
  LearnSessionSummary,
  LearningCurriculumDetail,
  LearningCurriculumStatus,
  LearningCurriculumSummary,
  LearningModule,
  LearningTopic,
  LearningTopicStatus,
  NoteSummary,
  LearningCurriculumNotesTree,
  PendingNoteTarget,
  QuizGenerateOptions,
  ReviewRecommendation,
  StudyGuideJob,
  ThemePreference,
  TopicExternalLink,
  UniversityExplainerDetail,
  UniversityExplainerSummary,
  UniversityFlashcardDeckSummary,
  UniversityQuizSummary,
} from '../../types/atrium';
import { ExplainerGeneratorModal } from '../study/ExplainerGeneratorModal';
import { ExplainerViewerModal } from '../study/ExplainerViewerModal';
import { FlashcardGeneratorModal } from '../study/FlashcardGeneratorModal';
import {
  AgentIcon,
  ArrowLeftIcon,
  CalendarIcon,
  CardsIcon,
  CloseIcon,
  GraduationCapIcon,
  LearningIcon,
  NoteIcon,
  PaperclipIcon,
  PlusIcon,
  QuizIcon,
  SparklesIcon,
} from '../../shared/components/Icons';
import { SegmentedToggle } from '../../shared/components/SegmentedToggle';
import { QuizGeneratorModal } from '../study/QuizGeneratorModal';
import { KnowledgeMapView } from './KnowledgeMapView';

export type LearningSubTab = 'curriculums' | 'sessions' | 'graph' | 'review';

interface LearningPageProps {
  curriculums: LearningCurriculumSummary[];
  loading: boolean;
  initialCurriculumId?: string | null;
  initialConceptId?: string | null;
  initialTab?: LearningSubTab;
  refreshKey?: number;
  learnSessionsRefreshKey?: number;
  notesRefreshKey?: number;
  quizRefreshKey?: number;
  flashcardRefreshKey?: number;
  explainerRefreshKey?: number;
  isAiConfigured: boolean;
  theme?: ThemePreference;
  quizJobs?: Record<string, StudyGuideJob>;
  flashcardJobs?: Record<string, StudyGuideJob>;
  explainerJobs?: Record<string, StudyGuideJob>;
  onRefreshCurriculums: () => Promise<void>;
  onConsumeInitialCurriculumId?: () => void;
  onConsumeInitialConceptId?: () => void;
  onTabChange?: (tab: LearningSubTab) => void;
  onBackToDashboard: () => void;
  onGenerateWithAi: (topicHint?: string) => void;
  onAskAboutCurriculum?: (curriculum: LearningCurriculumDetail) => void;
  onGenerateExplainer?: (
    curriculum: LearningCurriculumDetail,
    topic: LearningTopic | null,
    options: ExplainerGenerateOptions,
  ) => void;
  onOpenExplainerThread?: (jobKey: string) => void;
  onIterateExplainerInChat?: (
    explainer: UniversityExplainerDetail,
    errorContext?: string,
  ) => void;
  onGenerateQuiz?: (
    curriculum: LearningCurriculumDetail,
    topic: LearningTopic | null,
    options: QuizGenerateOptions,
  ) => void;
  onGenerateFlashcards?: (
    curriculum: LearningCurriculumDetail,
    topic: LearningTopic | null,
    options: FlashcardGenerateOptions,
  ) => void;
  onOpenQuizThread?: (jobKey: string) => void;
  onOpenFlashcardThread?: (jobKey: string) => void;
  onOpenLinkedNote: (target: PendingNoteTarget) => void;
  onOpenUniversityCourse?: (courseId: string) => void;
  onOpenNote?: (noteId: string) => void;
  onOpenCurriculum?: (curriculumId: string) => void;
  onAddToTodayChecklist: (title: string) => Promise<void>;
  onScheduleReview: (recommendation: ReviewRecommendation) => Promise<string>;
  onStartLearn?: (scope: LearnScope, title?: string, autoPrompt?: string) => void;
  onOpenLearnSession?: (sessionId: string) => void;
  onOpenLearnPicker?: (initialScope?: Partial<LearnScope>) => void;
  onLaunchQuiz: (quizId: string) => void;
  onLaunchFlashcardDeck: (deckId: string) => void;
  onAnnounce?: (message: string) => void;
}

const TOPIC_STATUS_LABELS: Record<LearningTopicStatus, string> = {
  not_started: 'Not Started',
  learning: 'Learning',
  mastered: 'Mastered',
};

const CURRICULUM_STATUS_LABELS: Record<LearningCurriculumStatus, string> = {
  active: 'Active',
  completed: 'Completed',
  archived: 'Archived',
};

function sanitizeExternalUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function getMasteryToneClass(
  effective: number | null,
  target: number,
): string {
  if (effective === null) return 'pill-neutral';
  if (effective >= target) return 'learn-pill-ok';
  if (effective >= Math.max(40, target - 20)) return 'learn-pill-warn';
  return 'learn-pill-danger';
}

function isTopicReviewOverdue(topic: LearningTopic): boolean {
  if (!topic.nextReviewAt) return false;
  const ts = Date.parse(topic.nextReviewAt);
  return Number.isFinite(ts) && ts <= Date.now();
}

function formatShortTimestamp(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function buildChecklistReviewTitle(rec: ReviewRecommendation): string {
  return rec.parentTitle
    ? `Review: ${rec.title} (${rec.parentTitle})`
    : `Review: ${rec.title}`;
}

export function LearningPage({
  curriculums,
  loading,
  initialCurriculumId = null,
  initialConceptId = null,
  initialTab = 'curriculums',
  refreshKey = 0,
  learnSessionsRefreshKey = 0,
  notesRefreshKey = 0,
  quizRefreshKey = 0,
  flashcardRefreshKey = 0,
  explainerRefreshKey = 0,
  isAiConfigured,
  theme = 'system',
  quizJobs = {},
  flashcardJobs = {},
  explainerJobs = {},
  onRefreshCurriculums,
  onConsumeInitialCurriculumId,
  onConsumeInitialConceptId,
  onTabChange,
  onBackToDashboard,
  onGenerateWithAi,
  onAskAboutCurriculum,
  onGenerateExplainer,
  onOpenExplainerThread,
  onIterateExplainerInChat,
  onGenerateQuiz,
  onGenerateFlashcards,
  onOpenQuizThread,
  onOpenFlashcardThread,
  onOpenLinkedNote,
  onOpenUniversityCourse,
  onOpenNote,
  onOpenCurriculum,
  onAddToTodayChecklist,
  onScheduleReview,
  onStartLearn,
  onOpenLearnSession,
  onOpenLearnPicker,
  onLaunchQuiz,
  onLaunchFlashcardDeck,
  onAnnounce,
}: LearningPageProps) {
  const [activeTab, setActiveTab] = useState<LearningSubTab>(initialTab);
  const [statusFilter, setStatusFilter] = useState<
    LearningCurriculumStatus | 'all'
  >('active');
  const [selectedCurriculumId, setSelectedCurriculumId] = useState<
    string | null
  >(initialCurriculumId);
  const [curriculumDetail, setCurriculumDetail] =
    useState<LearningCurriculumDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Linked study materials for selected curriculum
  const [curriculumQuizzes, setCurriculumQuizzes] = useState<
    UniversityQuizSummary[]
  >([]);
  const [curriculumFlashcards, setCurriculumFlashcards] = useState<
    UniversityFlashcardDeckSummary[]
  >([]);
  const [curriculumExplainers, setCurriculumExplainers] = useState<
    UniversityExplainerSummary[]
  >([]);
  const [curriculumTreeNode, setCurriculumTreeNode] =
    useState<LearningCurriculumNotesTree | null>(null);

  // Study modals state
  const [quizGenTarget, setQuizGenTarget] = useState<{
    curriculum: LearningCurriculumDetail;
    topic: LearningTopic | null;
    label: string;
    scopeKind: 'topic' | 'curriculum';
  } | null>(null);

  const [flashcardGenTarget, setFlashcardGenTarget] = useState<{
    curriculum: LearningCurriculumDetail;
    topic: LearningTopic | null;
    label: string;
    scopeKind: 'topic' | 'curriculum';
  } | null>(null);

  const [activeExplainer, setActiveExplainer] =
    useState<UniversityExplainerDetail | null>(null);
  const [loadingExplainer, setLoadingExplainer] = useState(false);
  const [explainerGenTarget, setExplainerGenTarget] = useState<{
    curriculum: LearningCurriculumDetail;
    topic: LearningTopic | null;
    label: string;
    scopeKind: 'topic' | 'curriculum';
  } | null>(null);
  const activeExplainerIdRef = useRef<string | null>(null);
  activeExplainerIdRef.current = activeExplainer?.id ?? null;
  const onConsumeInitialCurriculumIdRef = useRef(onConsumeInitialCurriculumId);
  onConsumeInitialCurriculumIdRef.current = onConsumeInitialCurriculumId;

  // Review Queue state
  const [recommendations, setRecommendations] = useState<
    ReviewRecommendation[]
  >([]);
  const [recommendationsLoading, setRecommendationsLoading] = useState(false);
  const [recommendationsError, setRecommendationsError] = useState<
    string | null
  >(null);
  const [addedChecklistKeys, setAddedChecklistKeys] = useState<
    Record<string, boolean>
  >({});
  const [scheduledSlotLabels, setScheduledSlotLabels] = useState<
    Record<string, string>
  >({});
  const [busyQueueKey, setBusyQueueKey] = useState<string | null>(null);

  // Learn Sessions archive state
  const [learnSessions, setLearnSessions] = useState<LearnSessionSummary[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [sessionStageFilter, setSessionStageFilter] = useState<
    'all' | 'active' | 'completed'
  >('all');
  const [confirmDeleteSessionId, setConfirmDeleteSessionId] = useState<
    string | null
  >(null);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(
    null,
  );
  const [removeGraphLinksOnDelete, setRemoveGraphLinksOnDelete] =
    useState(false);

  // Upload refs & state
  const curriculumArtifactInputRef = useRef<HTMLInputElement | null>(null);
  const topicArtifactInputRef = useRef<HTMLInputElement | null>(null);
  const pendingTopicUploadIdRef = useRef<string | null>(null);
  const [uploadingTargetId, setUploadingTargetId] = useState<string | null>(
    null,
  );

  // Inline delete confirmations & busy state
  const [confirmDeleteCurriculumId, setConfirmDeleteCurriculumId] = useState<
    string | null
  >(null);
  const [confirmDeleteModuleId, setConfirmDeleteModuleId] = useState<
    string | null
  >(null);
  const [confirmDeleteTopicId, setConfirmDeleteTopicId] = useState<
    string | null
  >(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [mobileSheet, setMobileSheet] = useState<{
    title: string;
    subtitle?: string;
    actions: ActionSheetItem[];
  } | null>(null);

  // Curriculum modal state
  const [curriculumModalOpen, setCurriculumModalOpen] = useState(false);
  const [editingCurriculum, setEditingCurriculum] =
    useState<LearningCurriculumSummary | null>(null);
  const [currTitle, setCurrTitle] = useState('');
  const [currGoal, setCurrGoal] = useState('');
  const [currDescription, setCurrDescription] = useState('');
  const [currColor, setCurrColor] = useState<string>(CALENDAR_COLOR_PALETTE[2]);
  const [currStatus, setCurrStatus] =
    useState<LearningCurriculumStatus>('active');
  const [currError, setCurrError] = useState<string | null>(null);
  const [currSaving, setCurrSaving] = useState(false);

  // Module modal state
  const [moduleModalOpen, setModuleModalOpen] = useState(false);
  const [editingModule, setEditingModule] = useState<LearningModule | null>(
    null,
  );
  const [modTitle, setModTitle] = useState('');
  const [modDescription, setModDescription] = useState('');
  const [modSortOrder, setModSortOrder] = useState('');
  const [modError, setModError] = useState<string | null>(null);
  const [modSaving, setModSaving] = useState(false);

  // Topic modal state
  const [topicModalOpen, setTopicModalOpen] = useState(false);
  const [topicTargetModuleId, setTopicTargetModuleId] = useState<string>('');
  const [editingTopic, setEditingTopic] = useState<LearningTopic | null>(null);
  const [topicTitle, setTopicTitle] = useState('');
  const [topicDescription, setTopicDescription] = useState('');
  const [topicSortOrder, setTopicSortOrder] = useState('');
  const [topicStatus, setTopicStatus] =
    useState<LearningTopicStatus>('not_started');
  const [topicTargetMastery, setTopicTargetMastery] = useState('80');
  const [topicPrerequisiteIds, setTopicPrerequisiteIds] = useState<string[]>(
    [],
  );
  const [topicLinks, setTopicLinks] = useState<TopicExternalLink[]>([]);
  const [topicError, setTopicError] = useState<string | null>(null);
  const [topicSaving, setTopicSaving] = useState(false);

  const curriculumDialogRef = useRef<HTMLDialogElement | null>(null);
  const moduleDialogRef = useRef<HTMLDialogElement | null>(null);
  const topicDialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    if (initialCurriculumId) {
      setSelectedCurriculumId(initialCurriculumId);
      setActiveTab('curriculums');
      onConsumeInitialCurriculumIdRef.current?.();
    }
  }, [initialCurriculumId]);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Keep native dialogs synced & light-dismissible
  useEffect(() => {
    const sync = (dialog: HTMLDialogElement | null, open: boolean) => {
      if (!dialog) return;
      if (open && !dialog.open) dialog.showModal();
      else if (!open && dialog.open) dialog.close();
    };
    sync(curriculumDialogRef.current, curriculumModalOpen);
    sync(moduleDialogRef.current, moduleModalOpen);
    sync(topicDialogRef.current, topicModalOpen);
  }, [curriculumModalOpen, moduleModalOpen, topicModalOpen]);

  useEffect(() => {
    const dialog = curriculumDialogRef.current;
    if (!dialog || !curriculumModalOpen) return;
    return attachClosedByFallback(dialog, () => setCurriculumModalOpen(false));
  }, [curriculumModalOpen]);

  useEffect(() => {
    const dialog = moduleDialogRef.current;
    if (!dialog || !moduleModalOpen) return;
    return attachClosedByFallback(dialog, () => setModuleModalOpen(false));
  }, [moduleModalOpen]);

  useEffect(() => {
    const dialog = topicDialogRef.current;
    if (!dialog || !topicModalOpen) return;
    return attachClosedByFallback(dialog, () => setTopicModalOpen(false));
  }, [topicModalOpen]);

  const loadCurriculumDetail = useCallback(async (curriculumId: string) => {
    setDetailLoading(true);
    setDetailError(null);
    try {
      const detail = await getCurriculum(curriculumId);
      setCurriculumDetail(detail);
    } catch (err) {
      setDetailError(
        err instanceof Error ? err.message : 'Could not load curriculum.',
      );
      setCurriculumDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const loadCurriculumResources = useCallback(async (curriculumId: string) => {
    const [quizzes, decks, explainers, tree] = await Promise.all([
      listQuizzes({ curriculumId }).catch(() => [] as UniversityQuizSummary[]),
      listFlashcards({ curriculumId }).catch(
        () => [] as UniversityFlashcardDeckSummary[],
      ),
      listCurriculumExplainers(curriculumId).catch(
        () => [] as UniversityExplainerSummary[],
      ),
      getNotesTree().catch(() => null),
    ]);
    setCurriculumQuizzes(quizzes);
    setCurriculumFlashcards(decks);
    setCurriculumExplainers(explainers);
    const matchingNode =
      tree?.learningCurriculums?.find((c) => c.id === curriculumId) ?? null;
    setCurriculumTreeNode(matchingNode);
  }, []);

  useEffect(() => {
    if (!selectedCurriculumId) {
      setCurriculumDetail(null);
      setCurriculumQuizzes([]);
      setCurriculumFlashcards([]);
      setCurriculumExplainers([]);
      setCurriculumTreeNode(null);
      return;
    }
    void loadCurriculumDetail(selectedCurriculumId);
  }, [loadCurriculumDetail, refreshKey, selectedCurriculumId]);

  useEffect(() => {
    if (!selectedCurriculumId) return;
    void loadCurriculumResources(selectedCurriculumId);
  }, [
    explainerRefreshKey,
    flashcardRefreshKey,
    loadCurriculumResources,
    notesRefreshKey,
    quizRefreshKey,
    refreshKey,
    selectedCurriculumId,
  ]);

  const loadRecommendations = useCallback(async () => {
    setRecommendationsLoading(true);
    setRecommendationsError(null);
    try {
      const list = await getReviewRecommendations(50);
      setRecommendations(list);
    } catch (err) {
      setRecommendationsError(
        err instanceof Error
          ? err.message
          : 'Could not load review recommendations.',
      );
    } finally {
      setRecommendationsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRecommendations();
  }, [loadRecommendations, quizRefreshKey, refreshKey]);

  const loadLearnSessionsList = useCallback(async () => {
    setSessionsLoading(true);
    setSessionsError(null);
    try {
      const list = await listLearnSessions();
      setLearnSessions(list);
    } catch (err) {
      setSessionsError(
        err instanceof Error ? err.message : 'Could not load Learn sessions.',
      );
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLearnSessionsList();
  }, [loadLearnSessionsList, learnSessionsRefreshKey, refreshKey]);

  // Clear selected curriculum if it was deleted elsewhere
  useEffect(() => {
    if (
      selectedCurriculumId &&
      !loading &&
      (curriculumDetail !== null || detailError !== null || curriculums.length > 0) &&
      !curriculums.some((c) => c.id === selectedCurriculumId)
    ) {
      setSelectedCurriculumId(null);
      setCurriculumDetail(null);
    }
  }, [curriculumDetail, curriculums, detailError, loading, selectedCurriculumId]);

  // Keep open explainer live when iterated in AI chat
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

  const filteredCurriculums = useMemo(() => {
    if (statusFilter === 'all') return curriculums;
    return curriculums.filter((c) => c.status === statusFilter);
  }, [curriculums, statusFilter]);

  const groupedModules = useMemo(() => {
    if (!curriculumDetail) return [];
    const flatTopics = curriculumDetail.modules.flatMap((m) => m.topics);
    return groupTopicsByModule(curriculumDetail.modules, flatTopics);
  }, [curriculumDetail]);

  const allCurriculumTopics = useMemo(
    () => curriculumDetail?.modules.flatMap((m) => m.topics) ?? [],
    [curriculumDetail],
  );

  const curriculumWideQuizzes = useMemo(
    () => curriculumQuizzes.filter((q) => !q.learningTopicId),
    [curriculumQuizzes],
  );

  const topicQuizzesMap = useMemo(() => {
    const map: Record<string, UniversityQuizSummary[]> = {};
    for (const q of curriculumQuizzes) {
      if (!q.learningTopicId) continue;
      if (!map[q.learningTopicId]) map[q.learningTopicId] = [];
      map[q.learningTopicId].push(q);
    }
    return map;
  }, [curriculumQuizzes]);

  const curriculumWideFlashcards = useMemo(
    () => curriculumFlashcards.filter((d) => !d.learningTopicId),
    [curriculumFlashcards],
  );

  const topicFlashcardsMap = useMemo(() => {
    const map: Record<string, UniversityFlashcardDeckSummary[]> = {};
    for (const d of curriculumFlashcards) {
      if (!d.learningTopicId) continue;
      if (!map[d.learningTopicId]) map[d.learningTopicId] = [];
      map[d.learningTopicId].push(d);
    }
    return map;
  }, [curriculumFlashcards]);

  const curriculumWideExplainers = useMemo(
    () => curriculumExplainers.filter((e) => !e.learningTopicId),
    [curriculumExplainers],
  );

  const topicExplainersMap = useMemo(() => {
    const map: Record<string, UniversityExplainerSummary[]> = {};
    for (const e of curriculumExplainers) {
      if (!e.learningTopicId) continue;
      if (!map[e.learningTopicId]) map[e.learningTopicId] = [];
      map[e.learningTopicId].push(e);
    }
    return map;
  }, [curriculumExplainers]);

  const topicResourcesMap = useMemo(() => {
    const notesMap: Record<string, NoteSummary[]> = {};
    const artifactsMap: Record<string, AttachmentSummary[]> = {};
    for (const mod of curriculumTreeNode?.modules ?? []) {
      for (const t of mod.topics) {
        notesMap[t.id] = t.notes ?? [];
        artifactsMap[t.id] = t.artifacts ?? [];
      }
    }
    return { notesMap, artifactsMap };
  }, [curriculumTreeNode]);

  const dueCount = useMemo(
    () =>
      recommendations.filter(
        (r) => r.isDue || r.effectiveMasteryPercent < r.targetMasteryPercent,
      ).length,
    [recommendations],
  );

  const switchSubTab = (tab: LearningSubTab) => {
    setActiveTab(tab);
    onTabChange?.(tab);
    if (tab === 'review') {
      void loadRecommendations();
    } else if (tab === 'sessions') {
      void loadLearnSessionsList();
    }
  };

  async function handleConfirmDeleteSession(sessionId: string) {
    if (deletingSessionId) return;
    setDeletingSessionId(sessionId);
    try {
      await deleteLearnSession(sessionId, { removeGraphLinks: removeGraphLinksOnDelete });
      setLearnSessions((prev) => prev.filter((s) => s.id !== sessionId));
      setConfirmDeleteSessionId(null);
      setRemoveGraphLinksOnDelete(false);
      onAnnounce?.('Deleted Learn session (saved Reference Notes preserved)');
    } catch (err) {
      onAnnounce?.(
        err instanceof Error ? err.message : 'Could not delete Learn session.',
      );
    } finally {
      setDeletingSessionId(null);
    }
  }

  // ── Study Player Handlers ──

  const handleOpenExplainer = async (explainerId: string) => {
    setLoadingExplainer(true);
    try {
      const detail = await getUniversityExplainer(explainerId);
      setActiveExplainer(detail);
    } catch (err) {
      onAnnounce?.(
        err instanceof Error ? err.message : 'Could not load explainer',
      );
    } finally {
      setLoadingExplainer(false);
    }
  };

  const handleRestoreExplainerRevision = async (
    explainerId: string,
    version: number,
  ) => {
    const updated = await restoreUniversityExplainerRevision(
      explainerId,
      version,
    );
    setActiveExplainer(updated);
    setCurriculumExplainers((prev) =>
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
  };

  const handleDeleteExplainer = async (explainerId: string) => {
    await deleteUniversityExplainer(explainerId);
    setCurriculumExplainers((prev) => prev.filter((e) => e.id !== explainerId));
    setActiveExplainer(null);
    if (selectedCurriculumId) {
      await Promise.all([
        loadCurriculumDetail(selectedCurriculumId),
        onRefreshCurriculums(),
      ]);
    } else {
      await onRefreshCurriculums();
    }
    onAnnounce?.('Explainer deleted');
  };

  // ── Attachment Upload / Delete Handlers ──

  const handleUploadCurriculumArtifact = async (
    e: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedCurriculumId) return;
    setUploadingTargetId(selectedCurriculumId);
    try {
      await uploadAttachment(file, {
        kind: 'artifact',
        learningCurriculumId: selectedCurriculumId,
      });
      await Promise.all([
        loadCurriculumResources(selectedCurriculumId),
        loadCurriculumDetail(selectedCurriculumId),
        onRefreshCurriculums(),
      ]);
      onAnnounce?.(`Uploaded "${file.name}"`);
    } catch (err) {
      onAnnounce?.(
        err instanceof Error ? err.message : 'Could not upload file',
      );
    } finally {
      setUploadingTargetId(null);
    }
  };

  const handleUploadTopicArtifact = async (
    e: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const topicId = pendingTopicUploadIdRef.current;
    pendingTopicUploadIdRef.current = null;
    if (!file || !topicId || !selectedCurriculumId) return;
    setUploadingTargetId(topicId);
    try {
      await uploadAttachment(file, {
        kind: 'artifact',
        learningTopicId: topicId,
      });
      await Promise.all([
        loadCurriculumResources(selectedCurriculumId),
        loadCurriculumDetail(selectedCurriculumId),
        onRefreshCurriculums(),
      ]);
      onAnnounce?.(`Uploaded "${file.name}"`);
    } catch (err) {
      onAnnounce?.(
        err instanceof Error ? err.message : 'Could not upload file',
      );
    } finally {
      setUploadingTargetId(null);
    }
  };

  const handleDeleteArtifact = async (art: AttachmentSummary) => {
    try {
      await deleteAttachment(art.id);
      if (selectedCurriculumId) {
        await Promise.all([
          loadCurriculumResources(selectedCurriculumId),
          loadCurriculumDetail(selectedCurriculumId),
          onRefreshCurriculums(),
        ]);
      } else {
        await onRefreshCurriculums();
      }
      onAnnounce?.(`Removed "${art.fileName}"`);
    } catch (err) {
      onAnnounce?.(
        err instanceof Error ? err.message : 'Could not remove file',
      );
    }
  };

  // ── Curriculum CRUD Handlers ──

  const openCreateCurriculum = () => {
    setEditingCurriculum(null);
    setCurrTitle('');
    setCurrGoal('');
    setCurrDescription('');
    setCurrColor(
      CALENDAR_COLOR_PALETTE[curriculums.length % CALENDAR_COLOR_PALETTE.length],
    );
    setCurrStatus('active');
    setCurrError(null);
    setCurriculumModalOpen(true);
  };

  const openEditCurriculum = (curriculum: LearningCurriculumSummary) => {
    setEditingCurriculum(curriculum);
    setCurrTitle(curriculum.title);
    setCurrGoal(curriculum.goal ?? '');
    setCurrDescription(curriculum.description ?? '');
    setCurrColor(curriculum.color);
    setCurrStatus(curriculum.status);
    setCurrError(null);
    setCurriculumModalOpen(true);
  };

  const handleSubmitCurriculum = async (e: FormEvent) => {
    e.preventDefault();
    setCurrError(null);
    const trimmed = currTitle.trim();
    if (!trimmed) {
      setCurrError('Curriculum title is required.');
      return;
    }

    setCurrSaving(true);
    try {
      if (editingCurriculum) {
        const updated = await updateCurriculum(editingCurriculum.id, {
          title: trimmed,
          goal: currGoal.trim() || null,
          description: currDescription.trim() || null,
          color: currColor,
          status: currStatus,
        });
        if (selectedCurriculumId === updated.id) {
          setCurriculumDetail(updated);
        }
        onAnnounce?.(`Updated "${updated.title}"`);
      } else {
        const created = await createCurriculum({
          title: trimmed,
          goal: currGoal.trim() || null,
          description: currDescription.trim() || null,
          color: currColor,
          status: currStatus,
        });
        setSelectedCurriculumId(created.id);
        setCurriculumDetail(created);
        onAnnounce?.(`Created curriculum "${created.title}"`);
      }
      await onRefreshCurriculums();
      setCurriculumModalOpen(false);
    } catch (err) {
      setCurrError(
        err instanceof Error ? err.message : 'Could not save curriculum.',
      );
    } finally {
      setCurrSaving(false);
    }
  };

  const handleQuickCurriculumStatus = async (
    curriculum: LearningCurriculumDetail,
    nextStatus: LearningCurriculumStatus,
  ) => {
    setBusyId(curriculum.id);
    try {
      const updated = await updateCurriculum(curriculum.id, {
        status: nextStatus,
      });
      setCurriculumDetail(updated);
      await onRefreshCurriculums();
      onAnnounce?.(`Marked "${updated.title}" as ${nextStatus}`);
    } catch (err) {
      onAnnounce?.(
        err instanceof Error ? err.message : 'Could not update status',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDeleteCurriculum = async (curriculumId: string) => {
    setBusyId(curriculumId);
    try {
      await deleteCurriculum(curriculumId);
      setConfirmDeleteCurriculumId(null);
      setSelectedCurriculumId(null);
      setCurriculumDetail(null);
      await onRefreshCurriculums();
      void loadRecommendations();
      onAnnounce?.('Deleted curriculum');
    } catch (err) {
      onAnnounce?.(
        err instanceof Error ? err.message : 'Could not delete curriculum',
      );
    } finally {
      setBusyId(null);
    }
  };

  // ── Module CRUD Handlers ──

  const openCreateModule = () => {
    setEditingModule(null);
    setModTitle('');
    setModDescription('');
    setModSortOrder(
      curriculumDetail ? String(curriculumDetail.modules.length + 1) : '1',
    );
    setModError(null);
    setModuleModalOpen(true);
  };

  const openEditModule = (mod: LearningModule) => {
    setEditingModule(mod);
    setModTitle(mod.title);
    setModDescription(mod.description ?? '');
    setModSortOrder(String(mod.sortOrder));
    setModError(null);
    setModuleModalOpen(true);
  };

  const handleSubmitModule = async (e: FormEvent) => {
    e.preventDefault();
    if (!curriculumDetail) return;
    setModError(null);
    const trimmed = modTitle.trim();
    if (!trimmed) {
      setModError('Module title is required.');
      return;
    }

    let parsedOrder: number | null = null;
    if (modSortOrder.trim()) {
      const n = Number.parseInt(modSortOrder.trim(), 10);
      if (!Number.isFinite(n) || n < 0 || n > 10_000) {
        setModError('Order must be an integer between 0 and 10000.');
        return;
      }
      parsedOrder = n;
    }

    setModSaving(true);
    try {
      if (editingModule) {
        await updateLearningModule(editingModule.id, {
          title: trimmed,
          description: modDescription.trim() || null,
          sortOrder: parsedOrder,
        });
        onAnnounce?.(`Updated module "${trimmed}"`);
      } else {
        await createLearningModule(curriculumDetail.id, {
          title: trimmed,
          description: modDescription.trim() || null,
          sortOrder: parsedOrder,
        });
        onAnnounce?.(`Added module "${trimmed}"`);
      }
      await loadCurriculumDetail(curriculumDetail.id);
      await onRefreshCurriculums();
      setModuleModalOpen(false);
    } catch (err) {
      setModError(
        err instanceof Error ? err.message : 'Could not save module.',
      );
    } finally {
      setModSaving(false);
    }
  };

  const handleDeleteModule = async (moduleId: string) => {
    if (!curriculumDetail) return;
    setBusyId(moduleId);
    try {
      await deleteLearningModule(moduleId);
      setConfirmDeleteModuleId(null);
      await loadCurriculumDetail(curriculumDetail.id);
      await onRefreshCurriculums();
      onAnnounce?.('Deleted module');
    } catch (err) {
      onAnnounce?.(
        err instanceof Error ? err.message : 'Could not delete module',
      );
    } finally {
      setBusyId(null);
    }
  };

  // ── Topic CRUD Handlers ──

  const openCreateTopic = (mod: LearningModule) => {
    setEditingTopic(null);
    setTopicTargetModuleId(mod.id);
    setTopicTitle('');
    setTopicDescription('');
    setTopicSortOrder(String(mod.topics.length + 1));
    setTopicStatus('not_started');
    setTopicTargetMastery('80');
    setTopicPrerequisiteIds([]);
    setTopicLinks([]);
    setTopicError(null);
    setTopicModalOpen(true);
  };

  const openEditTopic = (topic: LearningTopic) => {
    setEditingTopic(topic);
    setTopicTargetModuleId(topic.moduleId);
    setTopicTitle(topic.title);
    setTopicDescription(topic.description ?? '');
    setTopicSortOrder(String(topic.sortOrder));
    setTopicStatus(topic.status);
    setTopicTargetMastery(String(topic.targetMasteryPercent));
    setTopicPrerequisiteIds(topic.prerequisiteTopicIds ?? []);
    setTopicLinks(
      (topic.externalLinks ?? []).map((link) => ({
        title: link.title,
        url: link.url,
      })),
    );
    setTopicError(null);
    setTopicModalOpen(true);
  };

  const handleTogglePrerequisite = (topicId: string) => {
    setTopicPrerequisiteIds((prev) =>
      prev.includes(topicId)
        ? prev.filter((id) => id !== topicId)
        : [...prev, topicId],
    );
  };

  const handleSubmitTopic = async (e: FormEvent) => {
    e.preventDefault();
    if (!curriculumDetail) return;
    setTopicError(null);

    const trimmedTitle = topicTitle.trim();
    if (!trimmedTitle) {
      setTopicError('Topic title is required.');
      return;
    }

    let parsedOrder: number | null = null;
    if (topicSortOrder.trim()) {
      const n = Number.parseInt(topicSortOrder.trim(), 10);
      if (!Number.isFinite(n) || n < 0 || n > 10_000) {
        setTopicError('Order must be an integer between 0 and 10000.');
        return;
      }
      parsedOrder = n;
    }

    const parsedTarget = Number.parseInt(topicTargetMastery.trim() || '80', 10);
    if (!Number.isFinite(parsedTarget) || parsedTarget < 0 || parsedTarget > 100) {
      setTopicError('Target mastery must be between 0 and 100%.');
      return;
    }

    const cleanedLinks: TopicExternalLink[] = [];
    for (const row of topicLinks) {
      const rawUrl = row.url.trim();
      const rawTitle = row.title.trim();
      if (!rawUrl && !rawTitle) continue;
      const safeUrl = sanitizeExternalUrl(rawUrl);
      if (!safeUrl) {
        setTopicError('External links must use a valid http:// or https:// URL.');
        return;
      }
      cleanedLinks.push({
        title: rawTitle || new URL(safeUrl).hostname,
        url: safeUrl,
      });
    }

    setTopicSaving(true);
    try {
      if (editingTopic) {
        await updateLearningTopic(editingTopic.id, {
          title: trimmedTitle,
          description: topicDescription.trim() || null,
          sortOrder: parsedOrder,
          status: topicStatus,
          targetMasteryPercent: parsedTarget,
          prerequisiteTopicIds: topicPrerequisiteIds,
          externalLinks: cleanedLinks,
          moduleId:
            topicTargetModuleId !== editingTopic.moduleId
              ? topicTargetModuleId
              : undefined,
        });
        onAnnounce?.(`Updated topic "${trimmedTitle}"`);
      } else {
        await createLearningTopic(topicTargetModuleId, {
          title: trimmedTitle,
          description: topicDescription.trim() || null,
          sortOrder: parsedOrder,
          status: topicStatus,
          targetMasteryPercent: parsedTarget,
          prerequisiteTopicIds: topicPrerequisiteIds,
          externalLinks: cleanedLinks,
        });
        onAnnounce?.(`Added topic "${trimmedTitle}"`);
      }
      await loadCurriculumDetail(curriculumDetail.id);
      await onRefreshCurriculums();
      setTopicModalOpen(false);
    } catch (err) {
      setTopicError(
        err instanceof Error ? err.message : 'Could not save topic.',
      );
    } finally {
      setTopicSaving(false);
    }
  };

  const handleQuickTopicStatus = async (
    topic: LearningTopic,
    nextStatus: LearningTopicStatus,
  ) => {
    if (!curriculumDetail) return;
    setBusyId(topic.id);
    try {
      await updateLearningTopic(topic.id, { status: nextStatus });
      await loadCurriculumDetail(curriculumDetail.id);
      await onRefreshCurriculums();
      onAnnounce?.(
        `"${topic.title}" marked ${TOPIC_STATUS_LABELS[nextStatus]}`,
      );
    } catch (err) {
      onAnnounce?.(
        err instanceof Error ? err.message : 'Could not update topic status',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteTopic = async (topicId: string) => {
    if (!curriculumDetail) return;
    setBusyId(topicId);
    try {
      await deleteLearningTopic(topicId);
      setConfirmDeleteTopicId(null);
      await loadCurriculumDetail(curriculumDetail.id);
      await onRefreshCurriculums();
      void loadRecommendations();
      onAnnounce?.('Deleted topic');
    } catch (err) {
      onAnnounce?.(
        err instanceof Error ? err.message : 'Could not delete topic',
      );
    } finally {
      setBusyId(null);
    }
  };

  // ── Review Queue Actions ──

  const handleAddRecommendationToChecklist = async (rec: ReviewRecommendation) => {
    const key = `${rec.targetKind}:${rec.targetId}`;
    setBusyQueueKey(key);
    try {
      await onAddToTodayChecklist(buildChecklistReviewTitle(rec));
      setAddedChecklistKeys((prev) => ({ ...prev, [key]: true }));
    } catch {
      // App handler announces errors
    } finally {
      setBusyQueueKey(null);
    }
  };

  const handleScheduleRecommendation = async (rec: ReviewRecommendation) => {
    const key = `${rec.targetKind}:${rec.targetId}`;
    setBusyQueueKey(key);
    try {
      const slotLabel = await onScheduleReview(rec);
      setScheduledSlotLabels((prev) => ({ ...prev, [key]: slotLabel }));
    } catch {
      // App handler announces errors
    } finally {
      setBusyQueueKey(null);
    }
  };

  // ── Render Subviews ──

  const renderCurriculumDetail = (detail: LearningCurriculumDetail) => {
    const currNotes = curriculumTreeNode?.notes ?? [];
    const currArtifacts = curriculumTreeNode?.artifacts ?? [];
    const currQuizJob = quizJobs[`curriculum:${detail.id}`];
    const currCardJob = flashcardJobs[`curriculum:${detail.id}`];
    const currExplainerJob = explainerJobs[`curriculum:${detail.id}`];

    return (
      <div className="learn-detail-stack">
        <div className="study-header-top">
          <button
            type="button"
            className="btn btn-ghost btn-compact"
            onClick={() => {
              onConsumeInitialCurriculumIdRef.current?.();
              setSelectedCurriculumId(null);
              setCurriculumDetail(null);
              setConfirmDeleteCurriculumId(null);
            }}
          >
            <ArrowLeftIcon />
            <span>All Curriculums</span>
          </button>
          <div className="study-detail-actions">
            {onStartLearn && (
              <button
                type="button"
                className="btn btn-primary btn-compact"
                disabled={!isAiConfigured}
                onClick={() =>
                  onStartLearn(
                    buildLearnScopeFromTarget({
                      kind: 'curriculum',
                      id: detail.id,
                    }),
                    detail.title,
                  )
                }
                title={
                  isAiConfigured
                    ? 'Open a guided Split-View Learn session for this curriculum'
                    : 'Configure AI Assistant in Account settings first'
                }
              >
                <GraduationCapIcon width={13} height={13} />
                Learn
              </button>
            )}
            {onAskAboutCurriculum && (
              <button
                type="button"
                className="btn btn-secondary btn-compact study-desktop-only"
                onClick={() => onAskAboutCurriculum(detail)}
              >
                <AgentIcon />
                <span>Study with AI</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-compact study-desktop-only"
              disabled={busyId === detail.id}
              onClick={() =>
                void handleQuickCurriculumStatus(
                  detail,
                  detail.status === 'active' ? 'completed' : 'active',
                )
              }
            >
              {detail.status === 'active' ? 'Mark completed' : 'Reopen'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-compact study-desktop-only"
              onClick={() => openEditCurriculum(detail)}
            >
              Edit
            </button>
            {confirmDeleteCurriculumId === detail.id ? (
              <div className="study-inline-confirm study-desktop-only">
                <button
                  type="button"
                  className="btn btn-danger btn-compact"
                  disabled={busyId === detail.id}
                  onClick={() => void handleConfirmDeleteCurriculum(detail.id)}
                >
                  {busyId === detail.id ? 'Deleting…' : 'Confirm delete'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-compact"
                  onClick={() => setConfirmDeleteCurriculumId(null)}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-ghost btn-compact study-danger-text study-desktop-only"
                onClick={() => setConfirmDeleteCurriculumId(detail.id)}
              >
                Delete
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-compact study-mobile-only"
              aria-label={`More actions for ${detail.title}`}
              onClick={() => {
                const actions: ActionSheetItem[] = [];
                if (onAskAboutCurriculum) {
                  actions.push({
                    id: 'ask-ai',
                    label: 'Study with AI',
                    onSelect: () => onAskAboutCurriculum(detail),
                  });
                }
                actions.push(
                  {
                    id: 'toggle-status',
                    label:
                      detail.status === 'active' ? 'Mark completed' : 'Reopen',
                    disabled: busyId === detail.id,
                    onSelect: () =>
                      void handleQuickCurriculumStatus(
                        detail,
                        detail.status === 'active' ? 'completed' : 'active',
                      ),
                  },
                  {
                    id: 'edit',
                    label: 'Edit curriculum',
                    onSelect: () => openEditCurriculum(detail),
                  },
                  {
                    id: 'delete',
                    label: 'Delete curriculum',
                    tone: 'danger',
                    confirmLabel: 'Confirm delete',
                    disabled: busyId === detail.id,
                    onSelect: () =>
                      void handleConfirmDeleteCurriculum(detail.id),
                  },
                );
                setMobileSheet({ title: detail.title, actions });
              }}
            >
              ⋯
            </button>
          </div>
        </div>

        <section className="card uni-detail-header-card">
          <div className="uni-course-card-head">
            <div className="uni-course-title-block">
              <span
                className="cal-color-dot cal-dot-lg"
                style={{ backgroundColor: detail.color }}
                aria-hidden="true"
              />
              <div>
                <div className="uni-course-badges">
                  <span className="pill-neutral">
                    {CURRICULUM_STATUS_LABELS[detail.status]}
                  </span>
                  <span className="pill-neutral mono-num">
                    {detail.masteredTopicCount}/{detail.topicCount} mastered
                  </span>
                  {detail.masteryPercent !== null && (
                    <span
                      className={getMasteryToneClass(detail.masteryPercent, 80)}
                    >
                      {Math.round(detail.masteryPercent)}% mastery
                    </span>
                  )}
                </div>
                <h1 className="page-title">{detail.title}</h1>
                {detail.goal && (
                  <p className="meta-text learn-goal-line">
                    Goal: {detail.goal}
                  </p>
                )}
              </div>
            </div>
          </div>

          {detail.description && (
            <p className="uni-detail-description">{detail.description}</p>
          )}
        </section>

        {/* Curriculum Resources */}
        <section className="card learn-resources-card">
          <div className="learn-resources-head">
            <div>
              <h2 className="card-title">Curriculum Study Material</h2>
              <p className="meta-text">
                Overview notes, uploaded references, whole-curriculum quizzes,
                flashcards, and interactive explainers.
              </p>
            </div>
            <div className="learn-resource-actions">
              <input
                ref={curriculumArtifactInputRef}
                type="file"
                className="sr-only"
                onChange={(e) => void handleUploadCurriculumArtifact(e)}
              />
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() => {
                  if (currQuizJob?.status === 'generating') {
                    onOpenQuizThread?.(`curriculum:${detail.id}`);
                    return;
                  }
                  setQuizGenTarget({
                    curriculum: detail,
                    topic: null,
                    label: detail.title,
                    scopeKind: 'curriculum',
                  });
                }}
                disabled={!isAiConfigured}
                title={
                  currQuizJob?.status === 'generating'
                    ? 'View background quiz generation in AI Assistant'
                    : isAiConfigured
                      ? 'Generate a curriculum-wide quiz'
                      : 'Configure AI Assistant in Account first'
                }
              >
                {currQuizJob?.status === 'generating' ? (
                  'Generating Quiz…'
                ) : (
                  <>
                    <SparklesIcon width={13} height={13} />
                    AI Quiz
                  </>
                )}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() => {
                  if (currCardJob?.status === 'generating') {
                    onOpenFlashcardThread?.(`curriculum:${detail.id}`);
                    return;
                  }
                  setFlashcardGenTarget({
                    curriculum: detail,
                    topic: null,
                    label: detail.title,
                    scopeKind: 'curriculum',
                  });
                }}
                disabled={!isAiConfigured}
                title={
                  currCardJob?.status === 'generating'
                    ? 'View background flashcard generation in AI Assistant'
                    : isAiConfigured
                      ? 'Generate curriculum flashcards'
                      : 'Configure AI Assistant in Account first'
                }
              >
                {currCardJob?.status === 'generating' ? (
                  'Generating Cards…'
                ) : (
                  <>
                    <SparklesIcon width={13} height={13} />
                    AI Flashcards
                  </>
                )}
              </button>
              {onGenerateExplainer && (
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => {
                    if (currExplainerJob?.status === 'generating') {
                      onOpenExplainerThread?.(`curriculum:${detail.id}`);
                      return;
                    }
                    setExplainerGenTarget({
                      curriculum: detail,
                      topic: null,
                      label: detail.title,
                      scopeKind: 'curriculum',
                    });
                  }}
                  disabled={!isAiConfigured}
                  title={
                    currExplainerJob?.status === 'generating'
                      ? 'View interactive explainer progress in AI Assistant'
                      : isAiConfigured
                        ? 'Generate a curriculum-wide interactive explainer'
                        : 'Configure AI Assistant in Account first'
                  }
                >
                  {currExplainerJob?.status === 'generating' ? (
                    'Generating Explainer…'
                  ) : (
                    <>
                      <SparklesIcon width={13} height={13} />
                      AI Explainer
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() =>
                  onOpenLinkedNote({
                    kind: 'new_learning_curriculum_note',
                    learningCurriculumId: detail.id,
                  })
                }
              >
                + Curriculum note
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                disabled={uploadingTargetId === detail.id}
                onClick={() => curriculumArtifactInputRef.current?.click()}
              >
                {uploadingTargetId === detail.id ? 'Uploading…' : '+ Upload file'}
              </button>
            </div>
          </div>

          {(currQuizJob?.status === 'generating' ||
            currCardJob?.status === 'generating' ||
            currExplainerJob?.status === 'generating') && (
            <div className="learn-job-banner">
              {currQuizJob?.status === 'generating' && (
                <button
                  type="button"
                  className="btn btn-ghost btn-xs quiz-chip is-loading"
                  onClick={() =>
                    onOpenQuizThread?.(`curriculum:${detail.id}`)
                  }
                >
                  <span>⏳ {currQuizJob.statusText ?? 'Generating quiz…'}</span>
                </button>
              )}
              {currCardJob?.status === 'generating' && (
                <button
                  type="button"
                  className="btn btn-ghost btn-xs flashcard-chip is-loading"
                  onClick={() =>
                    onOpenFlashcardThread?.(`curriculum:${detail.id}`)
                  }
                >
                  <span>
                    ⏳ {currCardJob.statusText ?? 'Generating flashcards…'}
                  </span>
                </button>
              )}
              {currExplainerJob?.status === 'generating' && (
                <button
                  type="button"
                  className="btn btn-ghost btn-xs explainer-chip is-loading"
                  onClick={() =>
                    onOpenExplainerThread?.(`curriculum:${detail.id}`)
                  }
                >
                  <span>
                    ⏳ {currExplainerJob.statusText ?? 'Building interactive explainer…'}
                  </span>
                </button>
              )}
            </div>
          )}

          {(curriculumWideQuizzes.length > 0 ||
            curriculumWideFlashcards.length > 0 ||
            curriculumWideExplainers.length > 0 ||
            currNotes.length > 0 ||
            currArtifacts.length > 0 ||
            learnSessions.some((s) =>
              s.scope.curriculumIds.includes(detail.id),
            )) && (
            <div className="uni-course-notes-list">
              {learnSessions
                .filter((s) => s.scope.curriculumIds.includes(detail.id))
                .map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="btn btn-ghost btn-xs learn-linked-session-chip"
                    onClick={() => onOpenLearnSession?.(s.id)}
                    title={`Open Learn session (${formatLearnStageLabel(s.stage)})`}
                  >
                    <span>
                      <GraduationCapIcon width={13} height={13} className="uni-chip-icon" />
                      {s.title}
                    </span>
                    <span className="meta-text">
                      {formatLearnStageLabel(s.stage)}
                    </span>
                  </button>
                ))}
              {curriculumWideQuizzes.map((quiz) => (
                <button
                  key={quiz.id}
                  type="button"
                  className="btn btn-ghost btn-xs quiz-chip"
                  onClick={() => onLaunchQuiz(quiz.id)}
                >
                  <span>
                    <QuizIcon width={13} height={13} className="uni-chip-icon" />
                    {quiz.title}
                  </span>
                  <span className="meta-text mono-num">
                    {quiz.bestScore !== null
                      ? `${quiz.bestScore}/${quiz.questionCount}`
                      : `${quiz.questionCount}Q`}
                  </span>
                </button>
              ))}
              {curriculumWideFlashcards.map((deck) => (
                <button
                  key={deck.id}
                  type="button"
                  className="btn btn-ghost btn-xs flashcard-chip"
                  onClick={() => onLaunchFlashcardDeck(deck.id)}
                >
                  <span>
                    <CardsIcon width={13} height={13} className="uni-chip-icon" />
                    {deck.title}
                  </span>
                  <span className="meta-text mono-num">
                    {deck.bestMasteredCount !== null
                      ? `${deck.bestMasteredCount}/${deck.cardCount}`
                      : `${deck.cardCount}C`}
                  </span>
                </button>
              ))}
              {curriculumWideExplainers.map((exp) => (
                <button
                  key={exp.id}
                  type="button"
                  className="btn btn-ghost btn-xs explainer-chip"
                  onClick={() => void handleOpenExplainer(exp.id)}
                >
                  <span>
                    <SparklesIcon width={13} height={13} className="uni-chip-icon" />
                    {exp.title}
                  </span>
                  <span className="meta-text mono-num">v{exp.version}</span>
                </button>
              ))}
              {currNotes.map((note) => (
                <button
                  key={note.id}
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() =>
                    onOpenLinkedNote({ kind: 'note_id', noteId: note.id })
                  }
                >
                  <NoteIcon />
                  <span>{note.title}</span>
                </button>
              ))}
              {currArtifacts.map((art) => (
                <span key={art.id} className="notes-artifact-chip">
                  <button
                    type="button"
                    className="notes-artifact-download"
                    onClick={() =>
                      void downloadAttachment(art.id, art.fileName)
                    }
                    title={`Download ${art.fileName} (${formatFileSize(art.sizeBytes)})`}
                  >
                    <span>
                      <PaperclipIcon width={13} height={13} />
                    </span>
                    <span className="notes-artifact-name">{art.fileName}</span>
                  </button>
                  <button
                    type="button"
                    className="notes-artifact-remove"
                    aria-label={`Delete ${art.fileName}`}
                    onClick={() => void handleDeleteArtifact(art)}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </section>

        {/* Modules & Topics Roadmap */}
        <section className="learn-modules-section">
          <input
            ref={topicArtifactInputRef}
            type="file"
            className="sr-only"
            onChange={(e) => void handleUploadTopicArtifact(e)}
          />

          <div className="uni-section-toolbar">
            <div>
              <h2 className="card-title">Modules &amp; Topics Roadmap</h2>
              <p className="meta-text">
                Ordered progression with prerequisites, resources, and mastery
                tracking.
              </p>
            </div>
            <button
              id="learn-add-module-btn"
              type="button"
              className="btn btn-primary btn-compact"
              onClick={openCreateModule}
            >
              <PlusIcon />
              <span>Add module</span>
            </button>
          </div>

          {groupedModules.length === 0 ? (
            <div className="card uni-empty-card">
              <p className="meta-text">
                No modules yet in &ldquo;{detail.title}&rdquo;. Add your first
                module or ask AI to expand the roadmap.
              </p>
              <div className="learn-empty-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-compact"
                  onClick={openCreateModule}
                >
                  <PlusIcon />
                  <span>Add first module</span>
                </button>
                {onAskAboutCurriculum && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-compact"
                    onClick={() => onAskAboutCurriculum(detail)}
                  >
                    <AgentIcon />
                    <span>Ask AI to structure modules</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="stack-md">
              {groupedModules.map((mod, modIndex) => (
                <article key={mod.id} className="card learn-module-card">
                  <div className="learn-module-header">
                    <div className="learn-module-title-block">
                      <span className="pill-neutral mono-num">
                        Module {modIndex + 1}
                      </span>
                      <div>
                        <h3 className="card-title">{mod.title}</h3>
                        {mod.description && (
                          <p className="meta-text">{mod.description}</p>
                        )}
                      </div>
                    </div>
                    <div className="learn-module-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() => openCreateTopic(mod)}
                      >
                        <PlusIcon />
                        <span>Add topic</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs study-desktop-only"
                        onClick={() => openEditModule(mod)}
                      >
                        Edit
                      </button>
                      {confirmDeleteModuleId === mod.id ? (
                        <span className="study-inline-confirm study-desktop-only">
                          <button
                            type="button"
                            className="btn btn-danger btn-xs"
                            disabled={busyId === mod.id}
                            onClick={() => void handleDeleteModule(mod.id)}
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs"
                            onClick={() => setConfirmDeleteModuleId(null)}
                          >
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs study-danger-text study-desktop-only"
                          onClick={() => setConfirmDeleteModuleId(mod.id)}
                        >
                          Delete
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs study-mobile-only"
                        aria-label={`More actions for ${mod.title}`}
                        onClick={() =>
                          setMobileSheet({
                            title: mod.title,
                            actions: [
                              {
                                id: 'edit',
                                label: 'Edit module',
                                onSelect: () => openEditModule(mod),
                              },
                              {
                                id: 'delete',
                                label: 'Delete module',
                                tone: 'danger',
                                confirmLabel: 'Confirm delete',
                                disabled: busyId === mod.id,
                                onSelect: () => void handleDeleteModule(mod.id),
                              },
                            ],
                          })
                        }
                      >
                        ⋯
                      </button>
                    </div>
                  </div>

                  {mod.topics.length === 0 ? (
                    <p className="meta-text learn-module-empty">
                      No topics in this module yet.
                    </p>
                  ) : (
                    <div className="learn-topic-list">
                      {mod.topics.map((topic, topicIdx) => {
                        const topicQuizzes = topicQuizzesMap[topic.id] ?? [];
                        const topicCards = topicFlashcardsMap[topic.id] ?? [];
                        const topicExplainers =
                          topicExplainersMap[topic.id] ?? [];
                        const topicNotes =
                          topicResourcesMap.notesMap[topic.id] ?? [];
                        const topicArtifacts =
                          topicResourcesMap.artifactsMap[topic.id] ?? [];
                        const topicQuizJob = quizJobs[`topic:${topic.id}`];
                        const topicCardJob = flashcardJobs[`topic:${topic.id}`];
                        const topicExplainerJob =
                          explainerJobs[`topic:${topic.id}`];
                        const overdue = isTopicReviewOverdue(topic);

                        return (
                          <div key={topic.id} className="learn-topic-card">
                            <div className="learn-topic-top">
                              <div className="learn-topic-title-col">
                                <div className="learn-topic-badges">
                                  <span className="pill-neutral mono-num">
                                    {modIndex + 1}.{topicIdx + 1}
                                  </span>
                                  <span
                                    className={`learn-status-pill is-${topic.status}`}
                                  >
                                    {TOPIC_STATUS_LABELS[topic.status]}
                                  </span>
                                  {topic.effectiveMasteryPercent !== null ? (
                                    <span
                                      className={getMasteryToneClass(
                                        topic.effectiveMasteryPercent,
                                        topic.targetMasteryPercent,
                                      )}
                                      title={`Raw: ${Math.round(topic.masteryPercent ?? topic.effectiveMasteryPercent)}%, Target: ${topic.targetMasteryPercent}%`}
                                    >
                                      {Math.round(topic.effectiveMasteryPercent)}%
                                      mastery
                                    </span>
                                  ) : (
                                    <span className="pill-neutral mono-num">
                                      Target {topic.targetMasteryPercent}%
                                    </span>
                                  )}
                                  {overdue && (
                                    <span className="learn-pill-danger">
                                      Review due
                                    </span>
                                  )}
                                  {topic.explainerCount >
                                    topicExplainers.length && (
                                    <span className="pill-accent mono-num">
                                      <SparklesIcon width={12} height={12} className="uni-chip-icon" />
                                      {topic.explainerCount} explainer
                                      {topic.explainerCount === 1 ? '' : 's'}
                                    </span>
                                  )}
                                </div>

                                <h4 className="learn-topic-title">
                                  {topic.title}
                                </h4>
                                {topic.description && (
                                  <p className="meta-text learn-topic-desc">
                                    {topic.description}
                                  </p>
                                )}

                                {topic.prerequisiteTitles.length > 0 && (
                                  <div className="learn-prereq-row">
                                    <span className="meta-text">Prereqs:</span>
                                    {topic.prerequisiteTitles.map((prereq) => (
                                      <span
                                        key={prereq}
                                        className="pill-neutral"
                                      >
                                        {prereq}
                                      </span>
                                    ))}
                                  </div>
                                )}

                                {topic.weakConcepts.length > 0 && (
                                  <div className="learn-prereq-row">
                                    <span className="meta-text">
                                      Focus areas:
                                    </span>
                                    {topic.weakConcepts.map((concept) => (
                                      <span
                                        key={concept}
                                        className="learn-pill-warn"
                                      >
                                        {concept}
                                      </span>
                                    ))}
                                  </div>
                                )}

                                {topic.externalLinks.length > 0 && (
                                  <div className="learn-links-row">
                                    {topic.externalLinks.map((link, idx) => {
                                      const safe = sanitizeExternalUrl(
                                        link.url,
                                      );
                                      if (!safe) return null;
                                      return (
                                        <a
                                          key={`${safe}-${idx}`}
                                          href={safe}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="learn-external-link"
                                        >
                                          ↗ {link.title}
                                        </a>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>

                              <div className="learn-topic-controls">
                                <select
                                  aria-label={`Status for ${topic.title}`}
                                  className="input-control learn-status-select"
                                  value={topic.status}
                                  disabled={busyId === topic.id}
                                  onChange={(e) =>
                                    void handleQuickTopicStatus(
                                      topic,
                                      e.target.value as LearningTopicStatus,
                                    )
                                  }
                                >
                                  <option value="not_started">
                                    Not Started
                                  </option>
                                  <option value="learning">Learning</option>
                                  <option value="mastered">Mastered</option>
                                </select>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-xs study-desktop-only"
                                  onClick={() => openEditTopic(topic)}
                                >
                                  Edit
                                </button>
                                {confirmDeleteTopicId === topic.id ? (
                                  <span className="study-inline-confirm study-desktop-only">
                                    <button
                                      type="button"
                                      className="btn btn-danger btn-xs"
                                      disabled={busyId === topic.id}
                                      onClick={() =>
                                        void handleDeleteTopic(topic.id)
                                      }
                                    >
                                      Confirm
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-xs"
                                      onClick={() =>
                                        setConfirmDeleteTopicId(null)
                                      }
                                    >
                                      Cancel
                                    </button>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-xs study-danger-text study-desktop-only"
                                    onClick={() =>
                                      setConfirmDeleteTopicId(topic.id)
                                    }
                                  >
                                    Delete
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-xs study-mobile-only"
                                  aria-label={`More actions for ${topic.title}`}
                                  onClick={() =>
                                    setMobileSheet({
                                      title: topic.title,
                                      actions: [
                                        {
                                          id: 'edit',
                                          label: 'Edit topic',
                                          onSelect: () => openEditTopic(topic),
                                        },
                                        {
                                          id: 'delete',
                                          label: 'Delete topic',
                                          tone: 'danger',
                                          confirmLabel: 'Confirm delete',
                                          disabled: busyId === topic.id,
                                          onSelect: () =>
                                            void handleDeleteTopic(topic.id),
                                        },
                                      ],
                                    })
                                  }
                                >
                                  ⋯
                                </button>
                              </div>
                            </div>

                            {/* Topic resource strip */}
                            <div className="learn-topic-resources">
                              <div className="uni-course-notes-list">
                                {learnSessions
                                  .filter((s) =>
                                    s.scope.topicIds.includes(topic.id),
                                  )
                                  .map((s) => (
                                    <button
                                      key={s.id}
                                      type="button"
                                      className="btn btn-ghost btn-xs learn-linked-session-chip"
                                      onClick={() => onOpenLearnSession?.(s.id)}
                                      title={`Open Learn session (${formatLearnStageLabel(s.stage)})`}
                                    >
                                      <span>
                                        <GraduationCapIcon width={13} height={13} className="uni-chip-icon" />
                                        {s.title}
                                      </span>
                                      <span className="meta-text">
                                        {formatLearnStageLabel(s.stage)}
                                      </span>
                                    </button>
                                  ))}
                                {topicQuizzes.map((quiz) => (
                                  <button
                                    key={quiz.id}
                                    type="button"
                                    className="btn btn-ghost btn-xs quiz-chip"
                                    onClick={() => onLaunchQuiz(quiz.id)}
                                  >
                                    <span>
                                      <QuizIcon width={13} height={13} className="uni-chip-icon" />
                                      {quiz.title}
                                    </span>
                                    <span className="meta-text mono-num">
                                      {quiz.bestScore !== null
                                        ? `${quiz.bestScore}/${quiz.questionCount}`
                                        : `${quiz.questionCount}Q`}
                                    </span>
                                  </button>
                                ))}
                                {topicCards.map((deck) => (
                                  <button
                                    key={deck.id}
                                    type="button"
                                    className="btn btn-ghost btn-xs flashcard-chip"
                                    onClick={() =>
                                      onLaunchFlashcardDeck(deck.id)
                                    }
                                  >
                                    <span>
                                      <CardsIcon width={13} height={13} className="uni-chip-icon" />
                                      {deck.title}
                                    </span>
                                    <span className="meta-text mono-num">
                                      {deck.bestMasteredCount !== null
                                        ? `${deck.bestMasteredCount}/${deck.cardCount}`
                                        : `${deck.cardCount}C`}
                                    </span>
                                  </button>
                                ))}
                                {topicExplainers.map((exp) => (
                                  <button
                                    key={exp.id}
                                    type="button"
                                    className="btn btn-ghost btn-xs explainer-chip"
                                    onClick={() =>
                                      void handleOpenExplainer(exp.id)
                                    }
                                  >
                                    <span>
                                      <SparklesIcon width={13} height={13} className="uni-chip-icon" />
                                      {exp.title}
                                    </span>
                                    <span className="meta-text mono-num">
                                      v{exp.version}
                                    </span>
                                  </button>
                                ))}
                                {topicNotes.map((note) => (
                                  <button
                                    key={note.id}
                                    type="button"
                                    className="btn btn-ghost btn-xs"
                                    onClick={() =>
                                      onOpenLinkedNote({
                                        kind: 'note_id',
                                        noteId: note.id,
                                      })
                                    }
                                  >
                                    <NoteIcon />
                                    <span>{note.title}</span>
                                  </button>
                                ))}
                                {topicArtifacts.map((art) => (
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
                                    >
                                      <span>
                                        <PaperclipIcon width={13} height={13} />
                                      </span>
                                      <span className="notes-artifact-name">
                                        {art.fileName}
                                      </span>
                                    </button>
                                    <button
                                      type="button"
                                      className="notes-artifact-remove"
                                      aria-label={`Delete ${art.fileName}`}
                                      onClick={() =>
                                        void handleDeleteArtifact(art)
                                      }
                                    >
                                      ×
                                    </button>
                                  </span>
                                ))}
                              </div>

                              <div className="learn-topic-quick-actions">
                                {onStartLearn && (
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-xs"
                                    disabled={!isAiConfigured}
                                    onClick={() =>
                                      onStartLearn(
                                        buildLearnScopeFromTarget({
                                          kind: 'topic',
                                          id: topic.id,
                                        }),
                                        topic.title,
                                      )
                                    }
                                    title={
                                      isAiConfigured
                                        ? 'Open Split-View Learn session for this topic'
                                        : 'Configure AI Assistant in Account settings first'
                                    }
                                  >
                                    <GraduationCapIcon width={13} height={13} />
                                    Learn
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-xs"
                                  disabled={!isAiConfigured}
                                  onClick={() => {
                                    if (topicQuizJob?.status === 'generating') {
                                      onOpenQuizThread?.(`topic:${topic.id}`);
                                      return;
                                    }
                                    setQuizGenTarget({
                                      curriculum: detail,
                                      topic,
                                      label: `${detail.title} · ${topic.title}`,
                                      scopeKind: 'topic',
                                    });
                                  }}
                                >
                                  {topicQuizJob?.status === 'generating' ? (
                                    'Quiz…'
                                  ) : (
                                    <>
                                      <SparklesIcon width={13} height={13} />
                                      AI Quiz
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-xs"
                                  disabled={!isAiConfigured}
                                  onClick={() => {
                                    if (topicCardJob?.status === 'generating') {
                                      onOpenFlashcardThread?.(
                                        `topic:${topic.id}`,
                                      );
                                      return;
                                    }
                                    setFlashcardGenTarget({
                                      curriculum: detail,
                                      topic,
                                      label: `${detail.title} · ${topic.title}`,
                                      scopeKind: 'topic',
                                    });
                                  }}
                                >
                                  {topicCardJob?.status === 'generating' ? (
                                    'Cards…'
                                  ) : (
                                    <>
                                      <SparklesIcon width={13} height={13} />
                                      AI Cards
                                    </>
                                  )}
                                </button>
                                {onGenerateExplainer && (
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-xs"
                                    disabled={!isAiConfigured}
                                    onClick={() => {
                                      if (
                                        topicExplainerJob?.status ===
                                        'generating'
                                      ) {
                                        onOpenExplainerThread?.(
                                          `topic:${topic.id}`,
                                        );
                                        return;
                                      }
                                      setExplainerGenTarget({
                                        curriculum: detail,
                                        topic,
                                        label: `${detail.title} · ${topic.title}`,
                                        scopeKind: 'topic',
                                      });
                                    }}
                                  >
                                    {topicExplainerJob?.status === 'generating' ? (
                                      'Explainer…'
                                    ) : (
                                      <>
                                        <SparklesIcon width={13} height={13} />
                                        Explainer
                                      </>
                                    )}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-xs"
                                  onClick={() =>
                                    onOpenLinkedNote({
                                      kind: 'new_learning_topic_note',
                                      learningCurriculumId: detail.id,
                                      learningTopicId: topic.id,
                                    })
                                  }
                                >
                                  + Note
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-xs"
                                  disabled={uploadingTargetId === topic.id}
                                  onClick={() => {
                                    pendingTopicUploadIdRef.current = topic.id;
                                    topicArtifactInputRef.current?.click();
                                  }}
                                >
                                  {uploadingTargetId === topic.id
                                    ? 'Uploading…'
                                    : '+ File'}
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  };

  const renderCurriculumsView = () => {
    if (selectedCurriculumId) {
      if (detailLoading && !curriculumDetail) {
        return (
          <div className="card uni-empty-card" role="status" aria-live="polite">
            <p className="meta-text">Loading curriculum roadmap…</p>
          </div>
        );
      }
      if (detailError && !curriculumDetail) {
        return (
          <div className="card uni-empty-card">
            <p className="form-error">{detailError}</p>
            <button
              type="button"
              className="btn btn-secondary btn-compact"
              onClick={() => setSelectedCurriculumId(null)}
            >
              Back to Curriculums
            </button>
          </div>
        );
      }
      if (curriculumDetail) {
        return renderCurriculumDetail(curriculumDetail);
      }
    }

    return (
      <div className="learn-curriculums-overview">
        <div className="learn-toolbar-row">
          <div className="learn-filter-group">
            <label className="sr-only" htmlFor="learn-status-filter">
              Filter curriculums by status
            </label>
            <select
              id="learn-status-filter"
              className="input-control learn-filter-select"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(
                  e.target.value as LearningCurriculumStatus | 'all',
                )
              }
            >
              <option value="active">Active</option>
              <option value="completed">Completed</option>
              <option value="archived">Archived</option>
              <option value="all">All Statuses</option>
            </select>
          </div>

          <div className="learn-overview-actions">
            <button
              id="learn-generate-ai-btn"
              type="button"
              className="btn btn-secondary btn-compact"
              onClick={() => onGenerateWithAi()}
            >
              <AgentIcon />
              <span>Generate with AI</span>
            </button>
            <button
              id="learn-new-curriculum-btn"
              type="button"
              className="btn btn-primary btn-compact"
              onClick={openCreateCurriculum}
            >
              <PlusIcon />
              <span>New Curriculum</span>
            </button>
          </div>
        </div>

        {loading && curriculums.length === 0 ? (
          <div className="card uni-empty-card" role="status" aria-live="polite">
            <p className="meta-text">Loading curriculums…</p>
          </div>
        ) : filteredCurriculums.length === 0 ? (
          <div className="card uni-empty-card">
            <h2 className="card-title">Start a Structured Learning Curriculum</h2>
            <p className="meta-text">
              Organize self-paced study tracks into ordered modules, prerequisite
              topics, curated resources, notes, quizzes, and spaced repetition.
            </p>
            <div className="learn-empty-actions">
              <button
                type="button"
                className="btn btn-primary btn-compact"
                onClick={openCreateCurriculum}
              >
                <PlusIcon />
                <span>Create curriculum</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-compact"
                onClick={() => onGenerateWithAi()}
              >
                <AgentIcon />
                <span>Generate with AI</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="learn-curriculum-grid">
            {filteredCurriculums.map((curr) => (
              <article
                key={curr.id}
                className="card uni-course-card learn-curriculum-card"
                tabIndex={0}
                onClick={() => setSelectedCurriculumId(curr.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedCurriculumId(curr.id);
                  }
                }}
              >
                <div className="uni-course-card-head">
                  <div className="uni-course-title-block">
                    <span
                      className="cal-color-dot"
                      style={{ backgroundColor: curr.color }}
                      aria-hidden="true"
                    />
                    <div>
                      <div className="uni-course-badges">
                        <span className="pill-neutral">
                          {CURRICULUM_STATUS_LABELS[curr.status]}
                        </span>
                        {curr.masteryPercent !== null && (
                          <span
                            className={getMasteryToneClass(
                              curr.masteryPercent,
                              80,
                            )}
                          >
                            {Math.round(curr.masteryPercent)}% mastery
                          </span>
                        )}
                      </div>
                      <h2 className="card-title uni-course-name">
                        {curr.title}
                      </h2>
                      {curr.goal && (
                        <p className="meta-text learn-goal-line">
                          {curr.goal}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {curr.description && (
                  <p className="meta-text uni-course-desc">
                    {curr.description}
                  </p>
                )}

                <div className="learn-card-footer">
                  <span className="meta-text mono-num">
                    {curr.moduleCount} module{curr.moduleCount === 1 ? '' : 's'}{' '}
                    · {curr.masteredTopicCount}/{curr.topicCount} mastered
                  </span>
                  <span className="meta-text mono-num">
                    {curr.noteCount} note{curr.noteCount === 1 ? '' : 's'} ·{' '}
                    {curr.artifactCount} file
                    {curr.artifactCount === 1 ? '' : 's'}
                  </span>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderReviewQueueView = () => (
    <div className="learn-review-queue">
      <div className="learn-toolbar-row">
        <p className="meta-text">
          Assessed University lectures and Curriculum topics ranked by memory
          decay, mastery gap, and upcoming exam urgency.
        </p>
        <button
          type="button"
          className="btn btn-secondary btn-compact"
          disabled={recommendationsLoading}
          onClick={() => void loadRecommendations()}
        >
          {recommendationsLoading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {recommendationsError && (
        <div className="card uni-empty-card">
          <p className="form-error">{recommendationsError}</p>
        </div>
      )}

      {recommendationsLoading && recommendations.length === 0 ? (
        <div className="card uni-empty-card" role="status" aria-live="polite">
          <p className="meta-text">Calculating mastery &amp; review queue…</p>
        </div>
      ) : recommendations.length === 0 ? (
        <div className="card uni-empty-card">
          <h2 className="card-title">Review Queue is Clear</h2>
          <p className="meta-text">
            Once you complete quizzes in University courses or Structured
            Learning curriculums, due or weak topics will appear here with
            forgetting-curve scheduling.
          </p>
          <button
            type="button"
            className="btn btn-secondary btn-compact"
            onClick={() => switchSubTab('curriculums')}
          >
            Browse Curriculums
          </button>
        </div>
      ) : (
        <div className="stack-md">
          {recommendations.map((rec) => {
            const key = `${rec.targetKind}:${rec.targetId}:${rec.isWholeExamPractice ? 'exam' : 'item'}`;
            const isAdded = Boolean(addedChecklistKeys[key]);
            const scheduledLabel = scheduledSlotLabels[key];
            const isBusy = busyQueueKey === key;

            return (
              <article key={key} className="card learn-review-card">
                <div className="learn-review-main">
                  <div className="learn-review-badges">
                    <span className="pill-neutral">
                      {rec.isWholeExamPractice
                        ? 'Whole-Exam Practice'
                        : rec.targetKind === 'uni_item'
                          ? 'University'
                          : 'Learning'}
                    </span>
                    {rec.parentTitle && (
                      <span className="meta-text">{rec.parentTitle}</span>
                    )}
                    {rec.isNew && (
                      <span className="learn-pill-warn">
                        New · Needs First Review
                      </span>
                    )}
                    {rec.isExamPullForward && !rec.isWholeExamPractice && (
                      <span className="pill-accent mono-num">
                        {rec.projectedMasteryPercent !== null &&
                        rec.projectedMasteryPercent !== undefined
                          ? `Projected ${Math.round(rec.projectedMasteryPercent)}%`
                          : 'Exam pull-forward'}
                      </span>
                    )}
                    {rec.isDue && !rec.isNew && !rec.isWholeExamPractice && (
                      <span className="learn-pill-danger mono-num">
                        {rec.daysOverdue >= 1
                          ? `${Math.round(rec.daysOverdue)}d overdue`
                          : 'Due now'}
                      </span>
                    )}
                    {rec.hasUpcomingExam && (
                      <span className="pill-accent mono-num">
                        {rec.upcomingExamDaysRemaining !== null
                          ? `Exam in ${rec.upcomingExamDaysRemaining}d`
                          : 'Upcoming exam'}
                        {rec.upcomingExamTitle
                          ? ` · ${rec.upcomingExamTitle}`
                          : ''}
                      </span>
                    )}
                  </div>

                  <h3 className="card-title">{rec.title}</h3>

                  {rec.reason && (
                    <p className="meta-text">{rec.reason}</p>
                  )}

                  <div className="learn-review-metrics">
                    <span
                      className={getMasteryToneClass(
                        rec.effectiveMasteryPercent,
                        rec.targetMasteryPercent,
                      )}
                    >
                      {Math.round(rec.effectiveMasteryPercent)}% mastery
                    </span>
                    <span className="meta-text mono-num">
                      Target {rec.targetMasteryPercent}% ·{' '}
                      {rec.isWholeExamPractice
                        ? `${rec.attemptCount} covered`
                        : `${rec.attemptCount} attempt${rec.attemptCount === 1 ? '' : 's'}`}
                    </span>
                    {rec.nextReviewAt && (
                      <span className="meta-text">
                        Next review: {formatShortTimestamp(rec.nextReviewAt)}
                      </span>
                    )}
                  </div>

                  {rec.weakConcepts.length > 0 && (
                    <div className="learn-prereq-row">
                      <span className="meta-text">Missed concepts:</span>
                      {rec.weakConcepts.map((concept) => (
                        <span key={concept} className="learn-pill-warn">
                          {concept}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="learn-review-actions">
                  {onStartLearn && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-compact"
                      disabled={!isAiConfigured}
                      onClick={() =>
                        onStartLearn(
                          buildLearnScopeFromTarget({
                            kind:
                              rec.targetKind === 'uni_item'
                                ? 'activity_item'
                                : 'topic',
                            id: rec.targetId,
                          }),
                          rec.title,
                        )
                      }
                      title={
                        isAiConfigured
                          ? 'Study this weak item in Split-View Learn Mode'
                          : 'Configure AI Assistant in Account settings first'
                      }
                    >
                      <GraduationCapIcon width={13} height={13} />
                      Learn
                    </button>
                  )}
                  {rec.quizId && (
                    <button
                      type="button"
                      className="btn btn-primary btn-compact"
                      onClick={() => onLaunchQuiz(rec.quizId!)}
                    >
                      Take Quiz
                    </button>
                  )}
                  {!rec.quizId &&
                    rec.curriculumId && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-compact"
                        onClick={() => {
                          setSelectedCurriculumId(rec.curriculumId);
                          switchSubTab('curriculums');
                        }}
                      >
                        Open Curriculum
                      </button>
                    )}
                  {!rec.quizId &&
                    rec.courseId &&
                    onOpenUniversityCourse && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-compact"
                        onClick={() => onOpenUniversityCourse(rec.courseId!)}
                      >
                        Open Course
                      </button>
                    )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-compact"
                    disabled={isBusy || isAdded}
                    onClick={() => void handleAddRecommendationToChecklist(rec)}
                  >
                    <PlusIcon />
                    <span>
                      {isAdded ? 'Added ✓' : "Add to Today's Checklist"}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-compact"
                    disabled={isBusy || Boolean(scheduledLabel)}
                    onClick={() => void handleScheduleRecommendation(rec)}
                  >
                    <CalendarIcon />
                    <span>
                      {scheduledLabel
                        ? `Scheduled · ${scheduledLabel}`
                        : 'Schedule Review'}
                    </span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );

  const filteredSessions = useMemo(() => {
    if (sessionStageFilter === 'active') {
      return learnSessions.filter((s) => s.stage !== 'completed');
    }
    if (sessionStageFilter === 'completed') {
      return learnSessions.filter((s) => s.stage === 'completed');
    }
    return learnSessions;
  }, [learnSessions, sessionStageFilter]);

  const renderKnowledgeMapView = () => (
    <KnowledgeMapView
      theme={theme}
      initialConceptId={initialConceptId}
      onConsumeInitialConceptId={onConsumeInitialConceptId}
      onStartLearn={onStartLearn}
      onOpenNote={(noteId) => onOpenNote?.(noteId)}
      onOpenCourse={(courseId) => onOpenUniversityCourse?.(courseId)}
      onOpenCurriculum={(curriculumId) => onOpenCurriculum?.(curriculumId)}
      onOpenLearnSession={(sessionId) => onOpenLearnSession?.(sessionId)}
    />
  );

  const renderSessionsView = () => (
    <div className="learn-sessions-archive">
      <div className="learn-overview-toolbar">
        <div>
          <h2 className="card-title">Learn Mode Sessions</h2>
          <p className="meta-text">
            Resume active split-view textbooks or revisit completed sessions &amp;
            exported Reference Notes.
          </p>
        </div>

        <div className="learn-overview-actions">
          <SegmentedToggle
            value={sessionStageFilter}
            onChange={setSessionStageFilter}
            ariaLabel="Filter sessions"
            options={[
              { id: 'all', label: `All (${learnSessions.length})` },
              { id: 'active', label: 'Active' },
              { id: 'completed', label: 'Completed' },
            ]}
          />
          {onOpenLearnPicker && (
            <button
              type="button"
              className="btn btn-primary btn-compact"
              disabled={!isAiConfigured}
              onClick={() => onOpenLearnPicker()}
            >
              <PlusIcon />
              <span>New Learn Session</span>
            </button>
          )}
        </div>
      </div>

      {sessionsError && (
        <div className="card uni-empty-card">
          <p className="form-error">{sessionsError}</p>
        </div>
      )}

      {sessionsLoading && learnSessions.length === 0 ? (
        <div className="card uni-empty-card" role="status" aria-live="polite">
          <p className="meta-text">Loading Learn sessions…</p>
        </div>
      ) : filteredSessions.length === 0 ? (
        <div className="card uni-empty-card">
          <p className="meta-text">
            No Learn sessions yet. Start a session from here, AI Chat, a
            University lecture, or any Structured Learning topic.
          </p>
          {onOpenLearnPicker && (
            <button
              type="button"
              className="btn btn-primary btn-compact"
              disabled={!isAiConfigured}
              onClick={() => onOpenLearnPicker()}
            >
              <GraduationCapIcon width={13} height={13} />
              Start Learn Session
            </button>
          )}
        </div>
      ) : (
        <div className="learn-sessions-grid">
          {filteredSessions.map((sessionItem) => {
            const sourceChips = buildLearnScopeSummary(
              sessionItem.scope,
              sessionItem.sourceLabels,
            );
            return (
              <article key={sessionItem.id} className="card learn-session-card">
                <div className="learn-session-card-head">
                  <div className="learn-session-badges">
                    <span className="learn-stage-badge">
                      {formatLearnStageLabel(sessionItem.stage)}
                    </span>
                    {sessionItem.goalKind && (
                      <span className="pill-neutral">
                        {sessionItem.goalKind === 'recall'
                          ? `Recall${sessionItem.examFormat === 'detailed_answer' ? ' · Detailed' : ' · MCQ'}`
                          : sessionItem.goalKind === 'deepen'
                            ? 'Deepen'
                            : 'Custom'}
                      </span>
                    )}
                    {sessionItem.pageCount > 0 && (
                      <span className="pill-neutral mono-num">
                        {sessionItem.completedPageCount}/{sessionItem.pageCount}{' '}
                        pages
                      </span>
                    )}
                  </div>
                  <span className="meta-text">
                    {formatShortTimestamp(sessionItem.updatedAt)}
                  </span>
                </div>

                <h3 className="card-title learn-session-card-title">
                  {sessionItem.title}
                </h3>

                {sourceChips.length > 0 && (
                  <div className="learn-ws-source-chips">
                    {sourceChips.map((chip) => (
                      <span key={chip} className="learn-source-chip">
                        {chip}
                      </span>
                    ))}
                  </div>
                )}

                <div className="learn-session-card-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-compact"
                    onClick={() => onOpenLearnSession?.(sessionItem.id)}
                  >
                    {sessionItem.stage === 'completed' ? 'Review Textbook' : 'Resume'}
                  </button>

                  {sessionItem.savedReferenceNoteId && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-compact"
                      onClick={() =>
                        onOpenLinkedNote({
                          kind: 'note_id',
                          noteId: sessionItem.savedReferenceNoteId!,
                        })
                      }
                    >
                      Reference Note →
                    </button>
                  )}

                  {confirmDeleteSessionId === sessionItem.id ? (
                    <div className="learn-session-delete-confirm">
                      <span className="meta-text">
                        Saved Reference Notes &amp; Quizzes remain intact.
                      </span>
                      <label className="kg-toggle-label">
                        <input
                          type="checkbox"
                          checked={removeGraphLinksOnDelete}
                          onChange={(e) => setRemoveGraphLinksOnDelete(e.target.checked)}
                        />
                        <span>Also remove Knowledge Map links from this session</span>
                      </label>
                      <div className="uni-inline-confirm">
                        <button
                          type="button"
                          className="btn btn-danger btn-compact"
                          disabled={deletingSessionId === sessionItem.id}
                          onClick={() =>
                            void handleConfirmDeleteSession(sessionItem.id)
                          }
                        >
                          {deletingSessionId === sessionItem.id
                            ? 'Deleting…'
                            : 'Confirm delete'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-compact"
                          onClick={() => setConfirmDeleteSessionId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost btn-compact uni-danger-text"
                      onClick={() => setConfirmDeleteSessionId(sessionItem.id)}
                    >
                      Delete
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <main className="page-container learn-page-container">
      <div className="learn-page-header bento-page-header">
        <div className="learn-header-title-row">
          <div className="learn-header-left">
            <button
              type="button"
              className="btn btn-ghost btn-compact uni-desktop-only"
              onClick={onBackToDashboard}
            >
              <ArrowLeftIcon />
              <span>Today</span>
            </button>
            <div>
              <p className="kicker">Structured Learning</p>
              <h1 className="page-title learn-main-title">
                <LearningIcon />
                <span>Self-Paced Mastery</span>
              </h1>
            </div>
          </div>

          <SegmentedToggle
            value={activeTab}
            onChange={switchSubTab}
            ariaLabel="Structured Learning sections"
            columns={2}
            options={[
              {
                id: 'curriculums',
                domId: 'learn-tab-curriculums',
                label: `Curriculums (${curriculums.length})`,
              },
              {
                id: 'sessions',
                domId: 'learn-tab-sessions',
                label: `Sessions (${learnSessions.length})`,
              },
              {
                id: 'review',
                domId: 'learn-tab-review',
                label: `Review Queue${dueCount > 0 ? ` (${dueCount})` : ''}`,
              },
              {
                id: 'graph',
                domId: 'learn-tab-graph',
                label: 'Knowledge Map',
              },
            ]}
          />
        </div>
      </div>

      {activeTab === 'curriculums'
        ? renderCurriculumsView()
        : activeTab === 'sessions'
          ? renderSessionsView()
          : activeTab === 'graph'
            ? renderKnowledgeMapView()
            : renderReviewQueueView()}

      {/* Curriculum Create / Edit Modal */}
      <dialog
        ref={curriculumDialogRef}
        className="atrium-dialog"
        aria-labelledby="learn-curriculum-dialog-title"
        {...({ closedby: 'any' } as Record<string, string>)}
        onCancel={(e) => {
          e.preventDefault();
          setCurriculumModalOpen(false);
        }}
        onClose={() => setCurriculumModalOpen(false)}
      >
        <div className="dialog-header">
          <div>
            <p className="kicker">Curriculum</p>
            <h2 id="learn-curriculum-dialog-title" className="dialog-title">
              {editingCurriculum ? 'Edit curriculum' : 'New curriculum'}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon-sm"
            onClick={() => setCurriculumModalOpen(false)}
            aria-label="Close dialog"
          >
            <CloseIcon />
          </button>
        </div>

        <form className="uni-form" onSubmit={(e) => void handleSubmitCurriculum(e)}>
          <label className="field-group">
            <span className="field-label">Title *</span>
            <input
              type="text"
              className="input-control"
              value={currTitle}
              onChange={(e) => setCurrTitle(e.target.value)}
              placeholder="e.g. Distributed Systems Foundations"
              required
            />
          </label>

          <label className="field-group">
            <span className="field-label">Goal (optional)</span>
            <input
              type="text"
              className="input-control"
              value={currGoal}
              onChange={(e) => setCurrGoal(e.target.value)}
              placeholder="e.g. Implement Raft & pass systems interviews"
            />
          </label>

          <label className="field-group">
            <span className="field-label">Status</span>
            <select
              className="input-control"
              value={currStatus}
              onChange={(e) =>
                setCurrStatus(e.target.value as LearningCurriculumStatus)
              }
            >
              <option value="active">Active</option>
              <option value="completed">Completed</option>
              <option value="archived">Archived</option>
            </select>
          </label>

          <div className="field-group">
            <span className="field-label">Accent Color</span>
            <div className="uni-color-swatches">
              {CALENDAR_COLOR_PALETTE.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  className={`uni-color-swatch ${
                    currColor.toLowerCase() === hex.toLowerCase()
                      ? 'is-selected'
                      : ''
                  }`}
                  style={{ backgroundColor: hex }}
                  aria-label={`Select color ${hex}`}
                  aria-pressed={currColor.toLowerCase() === hex.toLowerCase()}
                  onClick={() => setCurrColor(hex)}
                />
              ))}
            </div>
          </div>

          <label className="field-group">
            <span className="field-label">Description (optional)</span>
            <textarea
              className="input-control uni-textarea"
              rows={3}
              value={currDescription}
              onChange={(e) => setCurrDescription(e.target.value)}
              placeholder="Scope, key textbooks, or milestones…"
            />
          </label>

          {currError && (
            <p className="form-error" role="alert">
              {currError}
            </p>
          )}

          <div className="uni-dialog-footer">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setCurriculumModalOpen(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={currSaving}
            >
              {currSaving
                ? 'Saving…'
                : editingCurriculum
                  ? 'Save changes'
                  : 'Create curriculum'}
            </button>
          </div>
        </form>
      </dialog>

      {/* Module Create / Edit Modal */}
      <dialog
        ref={moduleDialogRef}
        className="atrium-dialog"
        aria-labelledby="learn-module-dialog-title"
        {...({ closedby: 'any' } as Record<string, string>)}
        onCancel={(e) => {
          e.preventDefault();
          setModuleModalOpen(false);
        }}
        onClose={() => setModuleModalOpen(false)}
      >
        <div className="dialog-header">
          <div>
            <p className="kicker">Module</p>
            <h2 id="learn-module-dialog-title" className="dialog-title">
              {editingModule ? 'Edit module' : 'Add module'}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon-sm"
            onClick={() => setModuleModalOpen(false)}
            aria-label="Close dialog"
          >
            <CloseIcon />
          </button>
        </div>

        <form className="uni-form" onSubmit={(e) => void handleSubmitModule(e)}>
          <div className="form-grid-2">
            <label className="field-group">
              <span className="field-label">Module Title *</span>
              <input
                type="text"
                className="input-control"
                value={modTitle}
                onChange={(e) => setModTitle(e.target.value)}
                placeholder="e.g. Consensus & Replication"
                required
              />
            </label>
            <label className="field-group">
              <span className="field-label">Sort Order</span>
              <input
                type="number"
                min="0"
                max="10000"
                className="input-control mono-num"
                value={modSortOrder}
                onChange={(e) => setModSortOrder(e.target.value)}
              />
            </label>
          </div>

          <label className="field-group">
            <span className="field-label">Description (optional)</span>
            <textarea
              className="input-control uni-textarea"
              rows={3}
              value={modDescription}
              onChange={(e) => setModDescription(e.target.value)}
              placeholder="What this module covers…"
            />
          </label>

          {modError && (
            <p className="form-error" role="alert">
              {modError}
            </p>
          )}

          <div className="uni-dialog-footer">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setModuleModalOpen(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={modSaving}
            >
              {modSaving
                ? 'Saving…'
                : editingModule
                  ? 'Save changes'
                  : 'Add module'}
            </button>
          </div>
        </form>
      </dialog>

      {/* Topic Create / Edit Modal */}
      <dialog
        ref={topicDialogRef}
        className="atrium-dialog"
        aria-labelledby="learn-topic-dialog-title"
        {...({ closedby: 'any' } as Record<string, string>)}
        onCancel={(e) => {
          e.preventDefault();
          setTopicModalOpen(false);
        }}
        onClose={() => setTopicModalOpen(false)}
      >
        <div className="dialog-header">
          <div>
            <p className="kicker">Learning Topic</p>
            <h2 id="learn-topic-dialog-title" className="dialog-title">
              {editingTopic ? 'Edit topic' : 'Add topic'}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon-sm"
            onClick={() => setTopicModalOpen(false)}
            aria-label="Close dialog"
          >
            <CloseIcon />
          </button>
        </div>

        <form className="uni-form" onSubmit={(e) => void handleSubmitTopic(e)}>
          <label className="field-group">
            <span className="field-label">Topic Title *</span>
            <input
              type="text"
              className="input-control"
              value={topicTitle}
              onChange={(e) => setTopicTitle(e.target.value)}
              placeholder="e.g. Raft Leader Election"
              required
            />
          </label>

          <div className="form-grid-2">
            <label className="field-group">
              <span className="field-label">Status</span>
              <select
                className="input-control"
                value={topicStatus}
                onChange={(e) =>
                  setTopicStatus(e.target.value as LearningTopicStatus)
                }
              >
                <option value="not_started">Not Started</option>
                <option value="learning">Learning</option>
                <option value="mastered">Mastered</option>
              </select>
            </label>

            <label className="field-group">
              <span className="field-label">Target Mastery %</span>
              <input
                type="number"
                min="0"
                max="100"
                className="input-control mono-num"
                value={topicTargetMastery}
                onChange={(e) => setTopicTargetMastery(e.target.value)}
              />
            </label>
          </div>

          <div className="form-grid-2">
            <label className="field-group">
              <span className="field-label">Sort Order</span>
              <input
                type="number"
                min="0"
                max="10000"
                className="input-control mono-num"
                value={topicSortOrder}
                onChange={(e) => setTopicSortOrder(e.target.value)}
              />
            </label>

            {editingTopic && curriculumDetail && (
              <label className="field-group">
                <span className="field-label">Module</span>
                <select
                  className="input-control"
                  value={topicTargetModuleId}
                  onChange={(e) => setTopicTargetModuleId(e.target.value)}
                >
                  {curriculumDetail.modules.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <label className="field-group">
            <span className="field-label">Description (optional)</span>
            <textarea
              className="input-control uni-textarea"
              rows={2}
              value={topicDescription}
              onChange={(e) => setTopicDescription(e.target.value)}
              placeholder="Core ideas, exercises, or mastery criteria…"
            />
          </label>

          {allCurriculumTopics.some((t) => t.id !== editingTopic?.id) && (
            <div className="field-group">
              <span className="field-label">Prerequisites</span>
              <div className="learn-prereq-checklist">
                {allCurriculumTopics
                  .filter((t) => t.id !== editingTopic?.id)
                  .map((candidate) => (
                    <label
                      key={candidate.id}
                      className="learn-prereq-checkbox"
                    >
                      <input
                        type="checkbox"
                        checked={topicPrerequisiteIds.includes(candidate.id)}
                        onChange={() =>
                          handleTogglePrerequisite(candidate.id)
                        }
                      />
                      <span>{candidate.title}</span>
                    </label>
                  ))}
              </div>
            </div>
          )}

          <div className="field-group">
            <div className="learn-links-modal-head">
              <span className="field-label">External Links</span>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() =>
                  setTopicLinks((prev) => [...prev, { title: '', url: '' }])
                }
              >
                + Add link
              </button>
            </div>
            {topicLinks.length > 0 && (
              <div className="stack-xs">
                {topicLinks.map((row, idx) => (
                  <div key={idx} className="learn-link-editor-row">
                    <input
                      type="text"
                      className="input-control"
                      placeholder="Label"
                      value={row.title}
                      onChange={(e) =>
                        setTopicLinks((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, title: e.target.value } : item,
                          ),
                        )
                      }
                    />
                    <input
                      type="url"
                      className="input-control"
                      placeholder="https://…"
                      value={row.url}
                      onChange={(e) =>
                        setTopicLinks((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, url: e.target.value } : item,
                          ),
                        )
                      }
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon-sm uni-danger-text"
                      aria-label="Remove link"
                      onClick={() =>
                        setTopicLinks((prev) =>
                          prev.filter((_, i) => i !== idx),
                        )
                      }
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {topicError && (
            <p className="form-error" role="alert">
              {topicError}
            </p>
          )}

          <div className="uni-dialog-footer">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setTopicModalOpen(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={topicSaving}
            >
              {topicSaving
                ? 'Saving…'
                : editingTopic
                  ? 'Save changes'
                  : 'Add topic'}
            </button>
          </div>
        </form>
      </dialog>

      <QuizGeneratorModal
        isOpen={Boolean(quizGenTarget)}
        targetLabel={quizGenTarget?.label ?? ''}
        scopeKind={quizGenTarget?.scopeKind ?? 'topic'}
        onClose={() => setQuizGenTarget(null)}
        onSubmit={(opts) => {
          if (!quizGenTarget || !onGenerateQuiz) return;
          onGenerateQuiz(quizGenTarget.curriculum, quizGenTarget.topic, opts);
        }}
      />

      <FlashcardGeneratorModal
        isOpen={Boolean(flashcardGenTarget)}
        targetLabel={flashcardGenTarget?.label ?? ''}
        scopeKind={flashcardGenTarget?.scopeKind ?? 'topic'}
        onClose={() => setFlashcardGenTarget(null)}
        onSubmit={(opts) => {
          if (!flashcardGenTarget || !onGenerateFlashcards) return;
          onGenerateFlashcards(
            flashcardGenTarget.curriculum,
            flashcardGenTarget.topic,
            opts,
          );
        }}
      />

      <ExplainerGeneratorModal
        isOpen={Boolean(explainerGenTarget)}
        targetLabel={explainerGenTarget?.label ?? ''}
        scopeKind={explainerGenTarget?.scopeKind ?? 'topic'}
        onClose={() => setExplainerGenTarget(null)}
        onSubmit={(opts) => {
          if (!explainerGenTarget || !onGenerateExplainer) return;
          onGenerateExplainer(
            explainerGenTarget.curriculum,
            explainerGenTarget.topic,
            opts,
          );
        }}
      />

      <ExplainerViewerModal
        explainer={activeExplainer}
        loading={loadingExplainer}
        theme={theme}
        onClose={() => setActiveExplainer(null)}
        onIterateInChat={(explainer, errorContext) => {
          setActiveExplainer(null);
          onIterateExplainerInChat?.(explainer, errorContext);
        }}
        onRestoreRevision={handleRestoreExplainerRevision}
        onDelete={handleDeleteExplainer}
      />

      <MobileActionSheet
        isOpen={Boolean(mobileSheet)}
        title={mobileSheet?.title ?? ''}
        subtitle={mobileSheet?.subtitle}
        actions={mobileSheet?.actions ?? []}
        onClose={() => setMobileSheet(null)}
      />
    </main>
  );
}

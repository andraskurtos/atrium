import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AccountPage } from './features/account/AccountPage';
import { DEFAULT_NOTIFICATION_PREFERENCES } from './features/account/notificationPreferences';
import { AuthLoadingBadge, AuthScreen } from './features/account/AuthScreen';
import { CalendarCard } from './features/calendar/CalendarCard';
import { ChatSidebar } from './features/chat/ChatSidebar';
import {
  applyDesktopChatShortcut,
  loadDesktopChatMode,
  resolveChatShortcutForViewport,
  resolveEffectiveDesktopChatMode,
  saveDesktopChatMode,
  toggleStudioMode,
} from './features/chat/chatModeHelpers';
import { ChecklistCard } from './features/dashboard/ChecklistCard';
import { CommandPalette, type CommandItem } from './shared/components/CommandPalette';
import { DailyNoteCard } from './features/dashboard/DailyNoteCard';
import { AgentProposalsCard } from './features/dashboard/AgentProposalsCard';
import { EmailDigestCard } from './features/email/EmailDigestCard';
import { EmailSummariesPage } from './features/email/EmailSummariesPage';
import { StudyNextCard } from './features/dashboard/StudyNextCard';
import { ChevronLeftIcon, ChevronRightIcon } from './shared/components/Icons';
import { LearnSourcePickerModal } from './features/learning/LearnSourcePickerModal';
import { LearnWorkspace } from './features/learning/LearnWorkspace';
import { LearningPage, type LearningSubTab } from './features/learning/LearningPage';
import { MobileDepthPager } from './shared/components/MobileDepthPager';
import {
  DEFAULT_MOBILE_PAGE_INDEX,
  clampMobilePageIndex,
  createInitialVisitedIndices,
  getMobilePageIndexById,
  markPageVisited,
} from './shared/lib/mobileDepthPager';
import { QuickCapture } from './features/dashboard/QuickCapture';
import { TodayProgressRing } from './features/dashboard/TodayProgressRing';
import { TodayTimelineCard } from './features/dashboard/TodayTimelineCard';
import { TopBar } from './shared/components/TopBar';
import { UniversityPage } from './features/university/UniversityPage';
import { UniversityTileCard } from './features/university/UniversityTileCard';
import { useStudyActivityLauncher } from './features/study/useStudyActivityLauncher';
import {
  formatLongDate,
  formatShortDate,
  getGreeting,
  parseDateKey,
  toDateKey,
} from './data/mockData';
import { useApiHealth } from './shared/hooks/useApiHealth';
import { OfflineBanner } from './features/offline/OfflineBanner';
import {
  OfflineStatusProvider,
  useOfflineStatus,
} from './features/offline/OfflineStatus';
import { OfflineFeatureGate } from './features/offline/OfflineFeatureGate';
import {
  needsConnectionMessage,
  shouldExitOfflineMirror,
} from './features/offline/offlineScope';
import {
  decideOfflineBoot,
  offlineProfileFromMarker,
} from './features/offline/sessionMarker';
import { useOfflineSyncStatus } from './features/offline/useOfflineSyncStatus';
import { bindSyncTriggers } from './features/offline/syncTriggers';
import { ConflictResolutionDialog } from './features/offline/ConflictResolutionDialog';
import { useConflictResolutionDialog } from './features/offline/useConflictResolutionDialog';
import { entityIdsFromKeys } from './features/offline/conflicts';
import {
  clearOfflineUserData,
  completeOfflineSignIn,
  exitOfflineMirrorSession,
  getOfflineSyncTriggerController,
  handleOfflineSessionExpiry,
  inspectOfflineMirrorAvailability,
  loadOfflineMirrorSession,
  readOfflineLastSyncedAt,
  reconcileLegacyNotesDraftForActiveUser,
  refreshOfflineSyncStatus,
  requestOfflineSyncNow,
  setActiveOfflineUser,
  setOfflineMirrorSession,
} from './features/offline/runtime';
import { sessionRecoveryNotice } from './features/offline/sessionRecovery';
import { useIsMobileViewport } from './shared/hooks/useIsMobileViewport';
import { useTheme } from './shared/hooks/useTheme';
import { useVisualViewport } from './shared/hooks/useVisualViewport';
import { getAiConfig } from './features/chat/aiConfigClient';
import { getVoiceConfig } from './features/chat/voiceClient';
import {
  changePassword,
  clearAccessToken,
  createInvite,
  createToken,
  deleteMember,
  getAccountMe,
  getAuthStatus,
  listInvites,
  listMembers,
  listSessions,
  listTokens,
  logout,
  refreshAccessTokenWithOutcome,
  revokeInvite,
  revokeOtherSessions,
  revokeSession,
  revokeToken,
  setMemberActive,
  setUnauthorizedHandler,
  updatePreferences,
  updateProfile,
  type AuthSessionPayload,
  type CreateInvitePayload,
} from './features/account/authClient';
import {
  createCalendar,
  createEvent,
  deleteCalendar,
  deleteEvent,
  downloadCalendarIcs,
  importIcsAsNewCalendar,
  importIcsToCalendar,
  listCalendars,
  listEvents,
  localDateTimeToIso,
  updateCalendar,
  updateEvent,
  type CreateCalendarInput,
  type CreateEventInput,
  type UpdateEventInput,
} from './features/calendar/calendarClient';
import { eventOccursOnDateKey } from './shared/lib/dateTime';
import { usePendingProposals } from './features/email/usePendingProposals';
import {
  createDailyCheckItem,
  deleteDailyCheckItem,
  getDayTracker,
  isValidDateKey,
  shiftDateKey,
  updateDailyCheckItem,
  upsertDailyNote,
} from './features/dashboard/dayClient';
import {
  createUniversityActivity,
  createUniversityCourse,
  createUniversityItem,
  deleteUniversityActivity,
  deleteUniversityCourse,
  deleteUniversityItem,
  generateUniversitySeries,
  getUniversityWorkspace,
  updateUniversityActivity,
  updateUniversityCourse,
  updateUniversityCourseGrading,
  updateUniversityItem,
  updateUniversityItemAttendance,
  updateUniversityItemCompletion,
  updateUniversityItemGrade,
  type CreateActivityInput,
  type CreateActivityItemInput,
  type CreateCourseInput,
  type GenerateSeriesInput,
  type UpdateActivityInput,
  type UpdateActivityItemInput,
  type UpdateCourseGradingInput,
  type UpdateCourseInput,
  type UpdateItemGradeInput,
} from './features/university/universityClient';
import { clearNotesDraft } from './features/notes/markdownUtils';
import { createLearnSession } from './features/learning/learnClient';
import { listCurriculums } from './features/learning/learningClient';
import {
  buildCurriculumBuilderPrompt,
  computeNextReviewEventWindow,
} from './features/learning/learningHelpers';
import {
  deleteChatThread,
  getChatThread,
  listChatThreads,
  streamChat,
} from './features/chat/chatClient';
import type {
  AccountPreferences,
  AgentToken,
  AiConfig,
  ApiState,
  VoiceConfig,
  AppView,
  CalendarEvent,
  CaptureKind,
  ChatAttachment,
  ChatMessage,
  ChatMutationEvent,
  ChatScope,
  ChatThreadSummary,
  DailyCheckItem,
  DailyNote,
  ExplainerGenerateOptions,
  FlashcardGenerateOptions,
  HouseholdMember,
  InviteItem,
  LearnScope,
  LearnSessionDetail,
  LearningCurriculumDetail,
  LearningCurriculumSummary,
  LearningTopic,
  PendingNoteTarget,
  QuizGenerateOptions,
  RecurrenceScope,
  ReviewRecommendation,
  SessionItem,
  StudyGuideJob,
  UniversityAttendanceStatus,
  UniversityCourseActivity,
  UniversityActivityItem,
  UpdatePreferencesPayload,
  UniversityCourse,
  UniversityExplainerDetail,
  UserCalendar,
  UserProfile,
} from './types/atrium';
import { errorMessage } from './shared/lib/errorMessage';

const NotesPage = lazy(() =>
  import('./features/notes/NotesPage').then((m) => ({ default: m.NotesPage })),
);

function readInviteCodeFromHash(): string {
  if (typeof window === 'undefined') return '';
  const match = window.location.hash.match(/^#invite=([^&]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

function readInitialView(): AppView {
  if (typeof window === 'undefined') return 'dashboard';
  if (window.location.hash === '#account') return 'account';
  if (window.location.hash === '#university') return 'university';
  if (
    window.location.hash === '#learning' ||
    window.location.hash === '#learning/sessions' ||
    window.location.hash === '#learning/review'
  ) {
    return 'learning';
  }
  if (window.location.hash === '#notes') return 'notes';
  if (window.location.hash === '#email') return 'email';
  return 'dashboard';
}

function readInitialLearningTab(): LearningSubTab {
  if (typeof window === 'undefined') return 'curriculums';
  if (window.location.hash === '#learning/sessions') return 'sessions';
  if (window.location.hash === '#learning/review') return 'review';
  if (window.location.hash === '#learning/graph') return 'graph';
  return 'curriculums';
}

function readDateKeyFromHash(): string | null {
  if (typeof window === 'undefined') return null;
  const match = window.location.hash.match(/^#day\/(\d{4}-\d{2}-\d{2})$/);
  if (!match) return null;
  return isValidDateKey(match[1]) ? match[1] : null;
}

function getRelativeDayLabel(selectedDateKey: string, todayKey: string): string {
  if (selectedDateKey === todayKey) return 'Today';
  if (selectedDateKey === shiftDateKey(todayKey, -1)) return 'Yesterday';
  if (selectedDateKey === shiftDateKey(todayKey, 1)) return 'Tomorrow';
  return selectedDateKey < todayKey ? 'Past day' : 'Upcoming';
}

function buildCalendarFetchRange(viewYear: number): {
  from: string;
  to: string;
} {
  return {
    from: new Date(Date.UTC(viewYear - 1, 11, 1, 0, 0, 0)).toISOString(),
    to: new Date(Date.UTC(viewYear + 1, 1, 1, 0, 0, 0)).toISOString(),
  };
}

function buildTodayFetchRange(today: Date): {
  from: string;
  to: string;
} {
  const y = today.getFullYear();
  const m = today.getMonth();
  const d = today.getDate();
  return {
    from: new Date(Date.UTC(y, m, d - 1, 0, 0, 0)).toISOString(),
    to: new Date(Date.UTC(y, m, d + 2, 0, 0, 0)).toISOString(),
  };
}

interface AppContentProps {
  apiState: ApiState;
  apiLabel: string;
  lastChecked: string;
  refreshHealth: () => void;
  offlineSession: boolean;
  setOfflineSession: (active: boolean) => void;
}

export function App() {
  const {
    apiState,
    label: apiLabel,
    lastChecked,
    refresh: refreshHealth,
  } = useApiHealth();
  const [offlineSession, setOfflineSession] = useState(false);
  return (
    <OfflineStatusProvider apiState={apiState} offlineSession={offlineSession}>
      <AppContent
        apiState={apiState}
        apiLabel={apiLabel}
        lastChecked={lastChecked}
        refreshHealth={refreshHealth}
        offlineSession={offlineSession}
        setOfflineSession={setOfflineSession}
      />
    </OfflineStatusProvider>
  );
}

function AppContent({
  apiState,
  apiLabel,
  lastChecked,
  refreshHealth,
  offlineSession,
  setOfflineSession,
}: AppContentProps) {
  const today = useMemo(() => new Date(), []);
  const todayKey = useMemo(() => toDateKey(today), [today]);
  const todayYear = today.getFullYear();

  const { theme, setTheme, cycleTheme } = useTheme();
  const { isKeyboardOpen } = useVisualViewport();

  const [authBooting, setAuthBooting] = useState(true);
  const [initialized, setInitialized] = useState(true);
  const [initialInviteCode] = useState(readInviteCodeFromHash);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [mirrorLastSyncedAt, setMirrorLastSyncedAt] = useState<string | null>(null);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(null);
  const offlineSyncStatus = useOfflineSyncStatus();
  const pendingEventIds = useMemo(
    () => entityIdsFromKeys(offlineSyncStatus.pendingEntityKeys, 'calendarEvent'),
    [offlineSyncStatus.pendingEntityKeys],
  );
  const conflictedEventIds = useMemo(
    () => entityIdsFromKeys(offlineSyncStatus.conflictedEntityKeys, 'calendarEvent'),
    [offlineSyncStatus.conflictedEntityKeys],
  );
  const { isOffline: offlineScopeActive } = useOfflineStatus();
  const [preferences, setPreferences] = useState<AccountPreferences>({
    theme: 'system',
    weekStartsOn: 'monday',
    timeFormat: '24h',
    requireAgentApproval: true,
    defaultAllowAgentRead: true,
    morningBrief: true,
    eventReminders: true,
    ...DEFAULT_NOTIFICATION_PREFERENCES,
  });
  const [agentTokens, setAgentTokens] = useState<AgentToken[]>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [invites, setInvites] = useState<InviteItem[]>([]);
  const [members, setMembers] = useState<HouseholdMember[]>([]);

  const [activeView, setActiveView] = useState<AppView>(readInitialView);
  const [selectedDateKey, setSelectedDateKey] = useState<string>(
    () => readDateKeyFromHash() ?? todayKey,
  );
  const [dayItems, setDayItems] = useState<DailyCheckItem[]>([]);
  const [dayNote, setDayNote] = useState<DailyNote | null>(null);
  const [dayLoadedDateKey, setDayLoadedDateKey] = useState<string | null>(null);
  const [dayLoading, setDayLoading] = useState(false);
  const [dayLoadError, setDayLoadError] = useState<string | null>(null);
  const [calendars, setCalendars] = useState<UserCalendar[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [todayEvents, setTodayEvents] = useState<CalendarEvent[]>([]);
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [universityCalendar, setUniversityCalendar] = useState<UserCalendar | null>(null);
  const [universitySemesters, setUniversitySemesters] = useState<string[]>([]);
  const [universityCourses, setUniversityCourses] = useState<UniversityCourse[]>([]);
  const [universityLoading, setUniversityLoading] = useState(false);
  const [focusedUniversityCourseId, setFocusedUniversityCourseId] = useState<string | null>(null);
  const [focusedUniversityItemId, setFocusedUniversityItemId] = useState<string | null>(null);
  const [learningCurriculums, setLearningCurriculums] = useState<LearningCurriculumSummary[]>([]);
  const [learningLoading, setLearningLoading] = useState(false);
  const [learningRefreshKey, setLearningRefreshKey] = useState(0);
  const [learnSessionsRefreshKey, setLearnSessionsRefreshKey] = useState(0);
  const [learningSubTab, setLearningSubTab] = useState<LearningSubTab>(readInitialLearningTab);
  const [focusedLearningCurriculumId, setFocusedLearningCurriculumId] = useState<string | null>(null);
  const [focusedGraphConceptId, setFocusedGraphConceptId] = useState<string | null>(null);
  const [activeLearnSessionId, setActiveLearnSessionId] = useState<string | null>(null);
  const [activeLearnSessionSeed, setActiveLearnSessionSeed] = useState<LearnSessionDetail | null>(null);
  const [activeLearnAutoPrompt, setActiveLearnAutoPrompt] = useState<string | null>(null);
  const [learnPickerOpen, setLearnPickerOpen] = useState(false);
  const [learnPickerInitialScope, setLearnPickerInitialScope] = useState<Partial<LearnScope> | null>(null);
  const [learnPickerInitialTitle, setLearnPickerInitialTitle] = useState<string | null>(null);
  const [pendingNoteTarget, setPendingNoteTarget] = useState<PendingNoteTarget | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [dismissedSuggestionKey, setDismissedSuggestionKey] = useState<string | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const isMobileViewport = useIsMobileViewport();
  const [mobilePageIndex, setMobilePageIndex] = useState<number>(DEFAULT_MOBILE_PAGE_INDEX);
  const [mobileVisitedIndices, setMobileVisitedIndices] = useState<Record<number, boolean>>(
    () => createInitialVisitedIndices(),
  );
  const [isMobileAccountOpen, setIsMobileAccountOpen] = useState(false);
  const [isCommandOpen, setIsCommandOpen] = useState(false);
  const [isCalendarExpanded, setIsCalendarExpanded] = useState(false);
  const [announcement, setAnnouncement] = useState<string>('');

  const quickCaptureRef = useRef<HTMLInputElement | null>(null);
  const viewPaneRef = useRef<HTMLDivElement | null>(null);
  const [viewSwipeDir, setViewSwipeDir] = useState<'forward' | 'backward' | null>(null);
  const activeViewRef = useRef<AppView>(activeView);
  const selectedDateKeyRef = useRef<string>(selectedDateKey);
  const calendarViewYearRef = useRef<number>(parseDateKey(selectedDateKey).getFullYear());
  const eventsRequestSeqRef = useRef<number>(0);
  const dayRequestSeqRef = useRef<number>(0);
  const pendingNoteSavesRef = useRef<Map<string, Promise<void>>>(new Map());
  const startingLearnRef = useRef(false);

  activeViewRef.current = activeView;
  selectedDateKeyRef.current = selectedDateKey;

  const announce = useCallback((message: string) => {
    setAnnouncement(message);
  }, []);

  const { conflictDialog, openConflictDialog, closeConflictDialog } =
    useConflictResolutionDialog(announce);

  const clearAuthState = useCallback(() => {
    clearAccessToken();
    setActiveOfflineUser(null);
    setOfflineMirrorSession(false);
    setOfflineSession(false);
    setMirrorLastSyncedAt(null);
    dayRequestSeqRef.current += 1;
    pendingNoteSavesRef.current.clear();
    setProfile(null);
    setAgentTokens([]);
    setSessions([]);
    setInvites([]);
    setMembers([]);
    setDayItems([]);
    setDayNote(null);
    setDayLoadedDateKey(null);
    setDayLoading(false);
    setDayLoadError(null);
    setCalendars([]);
    setEvents([]);
    setTodayEvents([]);
    setUniversityCalendar(null);
    setUniversitySemesters([]);
    setUniversityCourses([]);
    setFocusedUniversityCourseId(null);
    setLearningCurriculums([]);
    setFocusedLearningCurriculumId(null);
    setActiveLearnSessionId(null);
    setActiveLearnSessionSeed(null);
    setActiveLearnAutoPrompt(null);
    setLearnPickerOpen(false);
    setLearnPickerInitialScope(null);
    setLearnPickerInitialTitle(null);
    setIsCommandOpen(false);
  }, [setOfflineSession]);

  const loadDayData = useCallback(async (targetDateKey: string) => {
    const seq = ++dayRequestSeqRef.current;
    setDayLoading(true);
    setDayLoadError(null);
    try {
      // Wait for any in-flight flush PUT for this date (e.g. rapid A -> B -> A switch)
      const pendingSave = pendingNoteSavesRef.current.get(targetDateKey);
      if (pendingSave) {
        await pendingSave.catch(() => undefined);
      }
      if (seq !== dayRequestSeqRef.current) return;

      const data = await getDayTracker(targetDateKey);
      if (seq !== dayRequestSeqRef.current) return;
      setDayItems(data.checklistItems);
      setDayNote(data.note);
      setDayLoadedDateKey(targetDateKey);
    } catch (err) {
      if (seq !== dayRequestSeqRef.current) return;
      setDayItems([]);
      setDayNote(null);
      setDayLoadedDateKey(null);
      setDayLoadError(
        errorMessage(err, 'Could not load day tracker data.'),
      );
    } finally {
      if (seq === dayRequestSeqRef.current) {
        setDayLoading(false);
      }
    }
  }, []);

  const selectDay = useCallback(
    (nextDateKey: string, syncHash = true) => {
      if (!isValidDateKey(nextDateKey)) return;
      if (nextDateKey !== selectedDateKeyRef.current) {
        selectedDateKeyRef.current = nextDateKey;
        setSelectedDateKey(nextDateKey);
        setDayItems([]);
        setDayNote(null);
        setDayLoadedDateKey(null);
        setDayLoadError(null);
        setDayLoading(true);
      }
      if (syncHash && typeof window !== 'undefined' && activeViewRef.current === 'dashboard') {
        const nextHash = nextDateKey === todayKey ? '' : `#day/${nextDateKey}`;
        const nextUrl = `${window.location.pathname}${nextHash}`;
        if (window.location.hash !== nextHash) {
          window.history.replaceState(null, '', nextUrl);
        }
      }
    },
    [todayKey],
  );

  const shiftSelectedDay = useCallback(
    (deltaDays: number) => {
      const nextKey = shiftDateKey(selectedDateKeyRef.current, deltaDays);
      selectDay(nextKey, true);
    },
    [selectDay],
  );

  const reloadEvents = useCallback(
    async (
      targetYear = calendarViewYearRef.current,
      refreshToday = true,
    ) => {
      const seq = ++eventsRequestSeqRef.current;
      const range = buildCalendarFetchRange(targetYear);
      const shouldFetchTodaySeparately = refreshToday && targetYear !== todayYear;
      const [nextEvents, nextTodayEvents] = await Promise.all([
        listEvents(range),
        shouldFetchTodaySeparately
          ? listEvents(buildTodayFetchRange(today))
          : Promise.resolve<CalendarEvent[] | null>(null),
      ]);
      if (seq !== eventsRequestSeqRef.current) return;
      setEvents(nextEvents);
      if (targetYear === todayYear) {
        setTodayEvents(nextEvents);
      } else if (nextTodayEvents !== null) {
        setTodayEvents(nextTodayEvents);
      }
    },
    [today, todayYear],
  );

  const handleCalendarConflictResolved = useCallback(async () => {
    await reloadEvents().catch(() => undefined);
  }, [reloadEvents]);

  const loadCalendarData = useCallback(
    async (targetYear = calendarViewYearRef.current) => {
      const seq = ++eventsRequestSeqRef.current;
      setCalendarLoading(true);
      try {
        const range = buildCalendarFetchRange(targetYear);
        const shouldFetchTodaySeparately = targetYear !== todayYear;
        const [nextCalendars, nextEvents, nextTodayEvents] = await Promise.all([
          listCalendars(),
          listEvents(range),
          shouldFetchTodaySeparately
            ? listEvents(buildTodayFetchRange(today))
            : Promise.resolve<CalendarEvent[] | null>(null),
        ]);
        if (seq !== eventsRequestSeqRef.current) return;
        setCalendars(nextCalendars);
        setEvents(nextEvents);
        if (targetYear === todayYear) {
          setTodayEvents(nextEvents);
        } else if (nextTodayEvents !== null) {
          setTodayEvents(nextTodayEvents);
        }
      } finally {
        if (seq === eventsRequestSeqRef.current) {
          setCalendarLoading(false);
        }
      }
    },
    [today, todayYear],
  );

  const loadUniversityData = useCallback(async () => {
    setUniversityLoading(true);
    try {
      const workspace = await getUniversityWorkspace();
      setUniversityCalendar(workspace.calendar);
      setUniversitySemesters(workspace.semesters);
      setUniversityCourses(workspace.courses);
    } finally {
      setUniversityLoading(false);
    }
  }, []);

  const refreshAfterProposalApplied = useCallback(async () => {
    await Promise.all([reloadEvents(), loadUniversityData()]);
  }, [reloadEvents, loadUniversityData]);

  const {
    pendingProposals,
    proposalsLoading,
    proposalsLoadError,
    loadPendingProposals,
    handleApproveProposal,
    handleRejectProposal,
  } = usePendingProposals({
    scopeKey: profile?.id ?? null,
    onApproveApplied: refreshAfterProposalApplied,
    announce,
  });

  const loadLearningCurriculums = useCallback(async () => {
    setLearningLoading(true);
    try {
      const list = await listCurriculums('all');
      setLearningCurriculums(list);
    } finally {
      setLearningLoading(false);
    }
  }, []);

  const loadAccountSecurityData = useCallback(async (role: UserProfile['role']) => {
    const [nextSessions, nextTokens] = await Promise.all([
      listSessions(),
      listTokens(),
    ]);
    setSessions(nextSessions);
    setAgentTokens(nextTokens);

    if (role === 'Owner') {
      const [nextInvites, nextMembers] = await Promise.all([
        listInvites(),
        listMembers(),
      ]);
      setInvites(nextInvites);
      setMembers(nextMembers);
    } else {
      setInvites([]);
      setMembers([]);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      void (async () => {
        try {
          const recovery = await handleOfflineSessionExpiry('rejected');
          if (recovery.action === 'prompt-relogin') {
            setSessionExpiredNotice(sessionRecoveryNotice(recovery));
          }
        } finally {
          // Non-destructive: clears in-memory auth state only; the user's
          // mirror, outbox, cursor, and session marker stay intact.
          clearAuthState();
        }
      })();
    });
    return () => setUnauthorizedHandler(null);
  }, [clearAuthState]);

  const bootFromOfflineMirror = useCallback(async (): Promise<boolean> => {
    const session = await loadOfflineMirrorSession();
    if (!session) return false;
    setOfflineSession(true);
    setSessionExpiredNotice(null);
    setMirrorLastSyncedAt(session.lastSyncedAt);
    await reconcileLegacyNotesDraftForActiveUser(session.marker.userId);
    setProfile(offlineProfileFromMarker(session.marker));
    try {
      await loadCalendarData();
    } catch {
      // Calendar mirror may be empty; other views still work from the mirror.
    }
    return true;
  }, [loadCalendarData, setOfflineSession]);

  useEffect(() => {
    let active = true;
    void (async () => {
      let sessionValid = false;
      let authRejected = false;
      let serverReachable = false;
      try {
        const status = await getAuthStatus();
        serverReachable = true;
        if (!active) return;
        setInitialized(status.initialized);

        if (status.initialized) {
          const outcome = await refreshAccessTokenWithOutcome();
          if (!active) return;
          if (outcome === 'refreshed') {
            try {
              const me = await getAccountMe();
              if (!active) return;
              sessionValid = true;
              try {
                await completeOfflineSignIn(me.user);
              } catch {
                // Storage/sync recovery is best-effort; never block a valid session.
                setActiveOfflineUser(me.user.id);
                setOfflineMirrorSession(false);
                setOfflineSession(false);
              }
              if (!active) return;
              setOfflineMirrorSession(false);
              setOfflineSession(false);
              setSessionExpiredNotice(null);
              await reconcileLegacyNotesDraftForActiveUser(me.user.id);
              if (!active) return;
              setProfile(me.user);
              setPreferences(me.preferences);
              setTheme(me.preferences.theme);
              setMirrorLastSyncedAt(await readOfflineLastSyncedAt(me.user.id));
              await Promise.all([
                loadAccountSecurityData(me.user.role),
                loadUniversityData()
                  .catch(() => undefined)
                  .then(() => loadCalendarData()),
                loadLearningCurriculums().catch(() => undefined),
                loadPendingProposals(),
              ]);
            } catch {
              // Session verification failed mid-boot; try the local mirror below.
            }
          } else if (outcome === 'rejected') {
            authRejected = true;
          } else {
            serverReachable = false;
          }
        }
      } catch {
        // Server unreachable; try the local mirror below.
      }

      if (active && !sessionValid) {
        const availability = await inspectOfflineMirrorAvailability().catch(
          () => ({ marker: null, mirrorHasData: false }),
        );
        const mode = decideOfflineBoot({
          sessionValid,
          serverReachable,
          marker: availability.marker,
          mirrorHasData: availability.mirrorHasData,
        });
        if (mode === 'offline-mirror') {
          try {
            await bootFromOfflineMirror();
          } catch {
            // No usable mirror; AuthScreen handles retry.
          }
        } else if (mode === 'signed-out' && authRejected) {
          try {
            const recovery = await handleOfflineSessionExpiry('rejected');
            if (active && recovery.action === 'prompt-relogin') {
              setSessionExpiredNotice(sessionRecoveryNotice(recovery));
            }
          } catch {
            // No usable local state to preserve; AuthScreen still shows sign-in.
          }
        }
      }
      if (active) setAuthBooting(false);
    })();

    return () => {
      active = false;
    };
  }, [
    bootFromOfflineMirror,
    loadAccountSecurityData,
    loadCalendarData,
    loadLearningCurriculums,
    loadPendingProposals,
    loadUniversityData,
    setOfflineSession,
    setTheme,
  ]);

  const offlineExitInFlightRef = useRef(false);
  useEffect(() => {
    if (!profile || !shouldExitOfflineMirror(apiState, offlineSession)) return;
    if (offlineExitInFlightRef.current) return;
    offlineExitInFlightRef.current = true;
    let active = true;
    void (async () => {
      try {
        const outcome = await refreshAccessTokenWithOutcome();
        if (outcome !== 'refreshed') return;
        const me = await getAccountMe();
        if (!active) return;
        const exited = await exitOfflineMirrorSession();
        if (!exited) return;
        setOfflineSession(false);
        setSessionExpiredNotice(null);
        await reconcileLegacyNotesDraftForActiveUser(me.user.id);
        if (!active) return;
        setProfile(me.user);
        setPreferences(me.preferences);
        setTheme(me.preferences.theme);
        setMirrorLastSyncedAt(await readOfflineLastSyncedAt(me.user.id));
        await Promise.all([
          loadAccountSecurityData(me.user.role),
          loadUniversityData()
            .catch(() => undefined)
            .then(() => loadCalendarData()),
          loadLearningCurriculums().catch(() => undefined),
          loadPendingProposals(),
        ]);
      } catch {
        // Stay in mirror mode; the next health recovery retries the handoff.
      } finally {
        offlineExitInFlightRef.current = false;
      }
    })();
    return () => {
      active = false;
    };
  }, [
    apiState,
    offlineSession,
    profile,
    loadAccountSecurityData,
    loadCalendarData,
    loadLearningCurriculums,
    loadPendingProposals,
    loadUniversityData,
    setOfflineSession,
    setTheme,
  ]);

  useEffect(() => {
    if (!profile) return;
    const controller = getOfflineSyncTriggerController();
    void refreshOfflineSyncStatus();
    if (!offlineSession) {
      void controller.trigger('boot');
    }
    let unbind: () => void = () => undefined;
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      unbind = bindSyncTriggers(controller, {
        windowTarget: window,
        documentTarget: document,
      });
    }
    return () => unbind();
  }, [profile, offlineSession]);

  useEffect(() => {
    if (!announcement) return;
    const timer = window.setTimeout(() => setAnnouncement(''), 3600);
    return () => window.clearTimeout(timer);
  }, [announcement]);

  useEffect(() => {
    if (!profile) return;
    if (offlineSession) {
      dayRequestSeqRef.current += 1;
      setDayItems([]);
      setDayNote(null);
      setDayLoadedDateKey(null);
      setDayLoading(false);
      setDayLoadError(null);
      return;
    }
    void loadDayData(selectedDateKey);
  }, [loadDayData, offlineSession, profile, selectedDateKey]);

  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash;
      if (hash === '#account') {
        setActiveView('account');
      } else if (hash === '#university') {
        setActiveView('university');
      } else if (
        hash === '#learning' ||
        hash === '#learning/sessions' ||
        hash === '#learning/review'
      ) {
        setLearningSubTab(
          hash === '#learning/sessions'
            ? 'sessions'
            : hash === '#learning/review'
              ? 'review'
              : 'curriculums',
        );
        setActiveView('learning');
      } else if (hash === '#notes') {
        setActiveView('notes');
      } else if (hash === '#email') {
        setActiveView('email');
      } else {
        setActiveView('dashboard');
        const hashDate = readDateKeyFromHash();
        setSelectedDateKey(hashDate ?? todayKey);
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [todayKey]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === 'k'
      ) {
        event.preventDefault();
        if (profile) {
          setIsCommandOpen((prev) => !prev);
        }
        return;
      }

      if (
        !profile ||
        activeView !== 'dashboard' ||
        isCommandOpen ||
        isCalendarExpanded ||
        activeLearnSessionId !== null
      ) {
        return;
      }

      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (document.querySelector('dialog[open]')) {
        return;
      }

      if (
        (event.altKey && !event.ctrlKey && !event.metaKey && event.key === 'ArrowLeft') ||
        (!event.altKey && !event.ctrlKey && !event.metaKey && event.key === '[')
      ) {
        event.preventDefault();
        shiftSelectedDay(-1);
      } else if (
        (event.altKey && !event.ctrlKey && !event.metaKey && event.key === 'ArrowRight') ||
        (!event.altKey && !event.ctrlKey && !event.metaKey && event.key === ']')
      ) {
        event.preventDefault();
        shiftSelectedDay(1);
      } else if (
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        event.key.toLowerCase() === 't'
      ) {
        event.preventDefault();
        selectDay(todayKey, true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeLearnSessionId,
    activeView,
    isCalendarExpanded,
    isCommandOpen,
    profile,
    selectDay,
    shiftSelectedDay,
    todayKey,
  ]);

  const handleAuthenticated = async (session: AuthSessionPayload) => {
    setInitialized(true);
    try {
      await completeOfflineSignIn(session.user);
    } catch {
      // Storage/sync recovery is best-effort; never block a successful login.
      setActiveOfflineUser(session.user.id);
      setOfflineMirrorSession(false);
      setOfflineSession(false);
    }
    setSessionExpiredNotice(null);
    await reconcileLegacyNotesDraftForActiveUser(session.user.id).catch(
      () => undefined,
    );
    void refreshOfflineSyncStatus();
    setProfile(session.user);
    setPreferences(session.preferences);
    setTheme(session.preferences.theme);
    setActiveView('dashboard');
    if (window.location.hash.startsWith('#invite=')) {
      window.history.replaceState(null, '', window.location.pathname);
    }
    try {
      await Promise.all([
        loadAccountSecurityData(session.user.role),
        loadUniversityData()
          .catch(() => undefined)
          .then(() => loadCalendarData()),
        loadLearningCurriculums().catch(() => undefined),
        loadPendingProposals(),
      ]);
    } catch {
      // Non-fatal; individual views can refresh
    }
    announce(`Signed in as ${session.user.displayName || session.user.username}`);
  };

  const signedOutNotesUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!profile && signedOutNotesUserIdRef.current !== null) {
      clearNotesDraft(signedOutNotesUserIdRef.current);
      signedOutNotesUserIdRef.current = null;
    }
  }, [profile]);

  const handleSignOut = async () => {
    const signingOutUserId = profile?.id ?? '';
    signedOutNotesUserIdRef.current = signingOutUserId;
    setSessionExpiredNotice(null);
    try {
      await logout();
    } catch {
      // Offline sign-out: still clear local auth and mirror state below.
    }
    clearNotesDraft(signingOutUserId);
    clearAuthState();
    if (signingOutUserId) {
      try {
        await clearOfflineUserData(signingOutUserId);
      } catch {
        // Partition cleanup is best-effort.
      }
    }
    announce('Signed out');
  };

  const navigateTo = (view: AppView, nextLearningTab?: LearningSubTab) => {
    const viewOrder: AppView[] = [
      'dashboard',
      'university',
      'learning',
      'notes',
      'email',
      'account',
    ];
    const prevIdx = viewOrder.indexOf(activeViewRef.current);
    const nextIdx = viewOrder.indexOf(view);
    if (view !== activeViewRef.current && prevIdx !== -1 && nextIdx !== -1) {
      setViewSwipeDir(nextIdx > prevIdx ? 'forward' : 'backward');
    }
    setActiveLearnSessionId(null);
    setActiveLearnSessionSeed(null);
    setActiveLearnAutoPrompt(null);
    activeViewRef.current = view;
    setActiveView(view);
    if (view !== 'learning') {
      setFocusedLearningCurriculumId(null);
      setFocusedGraphConceptId(null);
    }
    const resolvedLearningTab = nextLearningTab ?? learningSubTab;
    if (nextLearningTab) {
      setLearningSubTab(nextLearningTab);
    }
    if (view === 'account' && profile) {
      void loadAccountSecurityData(profile.role);
    } else if (view === 'university' && profile) {
      void loadUniversityData();
    } else if (view === 'learning' && profile) {
      void loadLearningCurriculums();
    }
    if (isMobileViewport) {
      if (view === 'account') {
        setIsMobileAccountOpen(true);
      } else if (view === 'email') {
        setIsMobileAccountOpen(false);
      } else {
        setIsMobileAccountOpen(false);
        const targetIndex =
          view === 'notes'
            ? getMobilePageIndexById('notes')
            : view === 'university'
              ? getMobilePageIndexById('uni')
              : view === 'learning'
                ? getMobilePageIndexById('learning')
                : getMobilePageIndexById('today');
        setMobilePageIndex(targetIndex);
        setMobileVisitedIndices((prev) => markPageVisited(prev, targetIndex));
      }
    }
    if (typeof window !== 'undefined') {
      const nextHash =
        view === 'account'
          ? '#account'
          : view === 'university'
            ? '#university'
            : view === 'learning'
              ? resolvedLearningTab === 'sessions'
                ? '#learning/sessions'
                : resolvedLearningTab === 'review'
                  ? '#learning/review'
                  : '#learning'
              : view === 'notes'
                ? '#notes'
                : view === 'email'
                  ? '#email'
                  : selectedDateKeyRef.current === todayKey
                    ? ''
                    : `#day/${selectedDateKeyRef.current}`;
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${nextHash}`,
      );
    }
    viewPaneRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const openUniversityView = (courseId?: string, itemId?: string) => {
    setFocusedUniversityCourseId(courseId ?? null);
    setFocusedUniversityItemId(itemId ?? null);
    navigateTo('university');
  };

  const openLearningView = (curriculumId?: string, tab?: LearningSubTab) => {
    setFocusedLearningCurriculumId(curriculumId ?? null);
    navigateTo('learning', tab);
  };

  const handleOpenConceptInGraph = (conceptId: string) => {
    setFocusedGraphConceptId(conceptId);
    navigateTo('learning', 'graph');
  };

  const handleSelectMobilePage = useCallback(
    (nextIndex: number) => {
      const clamped = clampMobilePageIndex(nextIndex);
      setMobilePageIndex(clamped);
      if (clamped === 3 && !mobileVisitedIndices[3] && !pendingNoteTarget) {
        setPendingNoteTarget({ kind: 'daily', dailyDate: todayKey });
      }
      setMobileVisitedIndices((prev) => markPageVisited(prev, clamped));
      if (clamped === 4 && profile) {
        void loadUniversityData();
      } else if (clamped === 5 && profile) {
        void loadLearningCurriculums();
      }
    },
    [mobileVisitedIndices, pendingNoteTarget, profile, todayKey],
  );

  const handleUpdateProfile = async (next: {
    displayName: string;
    username: string;
    email: string;
    bio: string;
    timezone: string;
    avatarDataUrl: string | null;
  }) => {
    const updated = await updateProfile(next);
    setProfile(updated);
  };

  const handleUpdatePreferences = async (next: UpdatePreferencesPayload) => {
    const previous = preferences;
    setPreferences(next);
    try {
      const saved = await updatePreferences(next);
      setPreferences(saved);
    } catch (err) {
      setPreferences(previous);
      announce('Could not save preferences');
      throw err;
    }
  };

  // Collapsible & Fullscreenable AI Chat Sidebar with persisted history
  const [aiConfig, setAiConfig] = useState<AiConfig | null>(null);
  const [voiceConfig, setVoiceConfig] = useState<VoiceConfig | null>(null);
  const [selectedChatModelId, setSelectedChatModelId] = useState<string | null>(null);
  const [chatEnableWebSearch, setChatEnableWebSearch] = useState(true);
  const [chatAllowWriteTools, setChatAllowWriteTools] = useState(true);
  const [chatEnableEmailRead, setChatEnableEmailRead] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [desktopChatMode, setDesktopChatMode] = useState(() => loadDesktopChatMode());
  const effectiveDesktopChatMode = resolveEffectiveDesktopChatMode(
    desktopChatMode,
    isMobileViewport,
  );
  const lastNonStudioChatModeRef = useRef(
    desktopChatMode === 'studio' ? 'sidecar' : desktopChatMode,
  );
  const handleSelectDesktopChatMode = useCallback(
    (nextMode: 'spotlight' | 'sidecar' | 'studio') => {
      if (isMobileViewport) return;
      setDesktopChatMode(nextMode);
      saveDesktopChatMode(nextMode);
      if (nextMode !== 'studio') {
        lastNonStudioChatModeRef.current = nextMode;
      }
    },
    [isMobileViewport],
  );
  const handleToggleChatStudio = useCallback(() => {
    if (isMobileViewport) return;
    setDesktopChatMode((prev) => {
      const next = toggleStudioMode(prev, lastNonStudioChatModeRef.current);
      saveDesktopChatMode(next);
      if (next !== 'studio') {
        lastNonStudioChatModeRef.current = next;
      }
      return next;
    });
  }, [isMobileViewport]);
  useEffect(() => {
    const handleChatShortcut = (event: KeyboardEvent) => {
      if (activeLearnSessionId) return;
      const chatShortcutMode = resolveChatShortcutForViewport(
        event,
        isMobileViewport,
      );
      if (!chatShortcutMode) return;
      event.preventDefault();
      if (isMobileViewport || !profile) return;
      const next = applyDesktopChatShortcut(
        { isOpen: isChatOpen, mode: effectiveDesktopChatMode },
        chatShortcutMode,
      );
      setIsChatOpen(next.isOpen);
      setDesktopChatMode(next.mode);
      saveDesktopChatMode(next.mode);
      if (next.mode !== 'studio') {
        lastNonStudioChatModeRef.current = next.mode;
      }
    };
    window.addEventListener('keydown', handleChatShortcut);
    return () => window.removeEventListener('keydown', handleChatShortcut);
  }, [
    activeLearnSessionId,
    effectiveDesktopChatMode,
    isMobileViewport,
    isChatOpen,
    profile,
  ]);
  const [chatScope, setChatScope] = useState<ChatScope>({ courseId: null });
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatThreads, setChatThreads] = useState<ChatThreadSummary[]>([]);
  const [activeChatThreadId, setActiveChatThreadId] = useState<string | null>(null);
  const [loadingChatThread, setLoadingChatThread] = useState(false);
  const [chatStreaming, setChatStreaming] = useState(false);
  const [chatStatusText, setChatStatusText] = useState<string | null>(null);
  const [notesRefreshKey, setNotesRefreshKey] = useState(0);
  const [explainerRefreshKey, setExplainerRefreshKey] = useState(0);
  const handleStudyActivityChanged = useCallback(() => {
    setLearningRefreshKey((k) => k + 1);
  }, []);
  const studyLauncher = useStudyActivityLauncher({
    onActivityChanged: handleStudyActivityChanged,
    onAnnounce: announce,
  });
  const {
    quizRefreshKey,
    flashcardRefreshKey,
    bumpQuizRefresh,
    bumpFlashcardRefresh,
  } = studyLauncher;
  const [studyGuideJobs, setStudyGuideJobs] = useState<Record<string, StudyGuideJob>>({});
  const [quizJobs, setQuizJobs] = useState<Record<string, StudyGuideJob>>({});
  const [flashcardJobs, setFlashcardJobs] = useState<Record<string, StudyGuideJob>>({});
  const [explainerJobs, setExplainerJobs] = useState<Record<string, StudyGuideJob>>({});
  const [chatPrefillDraft, setChatPrefillDraft] = useState<{
    text: string;
    nonce: number;
  } | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const activeChatThreadIdRef = useRef<string | null>(null);
  const bgStreamsRef = useRef<
    Record<
      string,
      {
        assistantId: string;
        content: string;
        reasoning: string;
        statusText: string | null;
        streaming: boolean;
        error?: boolean;
      }
    >
  >({});

  activeChatThreadIdRef.current = activeChatThreadId;

  const syncBgStreamToChat = useCallback((threadId: string) => {
    if (activeChatThreadIdRef.current !== threadId) return;
    const live = bgStreamsRef.current[threadId];
    if (!live) return;
    setChatStreaming(live.streaming);
    setChatStatusText(live.statusText);
    setChatMessages((prev) => {
      const idx = prev.findIndex((m) => m.id === live.assistantId);
      const nextMsg: ChatMessage = {
        id: live.assistantId,
        role: 'assistant',
        content: live.content,
        reasoning: live.reasoning,
        error: live.error,
      };
      if (idx >= 0) {
        const copy = prev.slice();
        copy[idx] = nextMsg;
        return copy;
      }
      return [...prev, nextMsg];
    });
  }, []);

  useEffect(() => {
    if (!profile) {
      setAiConfig(null);
      setVoiceConfig(null);
      setSelectedChatModelId(null);
      return;
    }
    void getAiConfig()
      .then((cfg) => {
        setAiConfig(cfg);
        setSelectedChatModelId((prev) =>
          prev && cfg.models.some((m) => m.id === prev)
            ? prev
            : cfg.defaultModelId ?? cfg.models[0]?.id ?? null,
        );
      })
      .catch(() => undefined);
    void getVoiceConfig()
      .then((cfg) => setVoiceConfig(cfg))
      .catch(() => undefined);
  }, [profile]);

  const handleAiConfigChange = useCallback((next: AiConfig) => {
    setAiConfig(next);
    setSelectedChatModelId((prev) =>
      prev && next.models.some((m) => m.id === prev)
        ? prev
        : next.defaultModelId ?? next.models[0]?.id ?? null,
    );
  }, []);

  const isAiConfigured = aiConfig !== null
    ? aiConfig.models.length > 0
    : Boolean(preferences.aiInferenceUrl?.trim() && preferences.aiModel?.trim());

  const refreshChatThreads = useCallback(async () => {
    try {
      const list = await listChatThreads();
      setChatThreads(list);
    } catch {
      // Ignore background history refresh failure
    }
  }, []);

  useEffect(() => {
    if (isChatOpen && profile) {
      void refreshChatThreads();
      void getAiConfig()
        .then(handleAiConfigChange)
        .catch(() => undefined);
    }
  }, [isChatOpen, desktopChatMode, profile, refreshChatThreads, handleAiConfigChange]);

  const handleStopChat = useCallback(() => {
    chatAbortRef.current?.abort();
    chatAbortRef.current = null;
    setChatStreaming(false);
    setChatStatusText(null);
  }, []);

  const handleNewChat = useCallback(() => {
    setActiveChatThreadId(null);
    setChatMessages([]);
  }, []);

  const refreshAiDomain = useCallback(
    (
      domain: 'notes' | 'tasks' | 'calendar' | 'university' | 'learning',
    ) => {
      if (domain === 'notes') {
        setNotesRefreshKey((k) => k + 1);
        setExplainerRefreshKey((k) => k + 1);
      } else if (domain === 'tasks') {
        void loadDayData(selectedDateKeyRef.current);
      } else if (domain === 'calendar') {
        void loadCalendarData(calendarViewYearRef.current);
      } else if (domain === 'university') {
        void loadUniversityData();
        void loadCalendarData(calendarViewYearRef.current);
        bumpQuizRefresh();
        bumpFlashcardRefresh();
        setExplainerRefreshKey((k) => k + 1);
      } else if (domain === 'learning') {
        void loadLearningCurriculums();
        setLearningRefreshKey((k) => k + 1);
        setLearnSessionsRefreshKey((k) => k + 1);
        bumpQuizRefresh();
        bumpFlashcardRefresh();
        setExplainerRefreshKey((k) => k + 1);
        setNotesRefreshKey((k) => k + 1);
      }
    },
    [
      loadCalendarData,
      loadDayData,
      loadLearningCurriculums,
      loadUniversityData,
    ],
  );

  const handleOpenLearnPicker = useCallback(
    (initialScope?: Partial<LearnScope>, initialTitle?: string | null) => {
      if (offlineScopeActive) {
        announce(needsConnectionMessage('learn'));
        return;
      }
      if (!isAiConfigured) {
        announce('Configure AI Assistant in Account settings first');
        return;
      }
      setLearnPickerInitialScope(initialScope ?? null);
      setLearnPickerInitialTitle(initialTitle ?? null);
      setLearnPickerOpen(true);
    },
    [announce, isAiConfigured, offlineScopeActive],
  );

  const handleOpenLearnSession = useCallback(
    (
      sessionId: string,
      seed?: LearnSessionDetail | null,
      autoPrompt?: string | null,
    ) => {
      setIsChatOpen(false);
      setActiveLearnSessionSeed(seed ?? null);
      setActiveLearnAutoPrompt(autoPrompt ?? null);
      setActiveLearnSessionId(sessionId);
    },
    [],
  );

  const handleStartLearnDirect = useCallback(
    async (scope: LearnScope, title?: string, autoPrompt?: string) => {
      if (offlineScopeActive) {
        announce(needsConnectionMessage('learn'));
        return;
      }
      if (!isAiConfigured) {
        announce('Configure AI Assistant in Account settings first');
        return;
      }
      if (startingLearnRef.current) return;
      startingLearnRef.current = true;
      try {
        const created = await createLearnSession({
          scope,
          title: title?.trim() || undefined,
        });
        setLearnSessionsRefreshKey((k) => k + 1);
        handleOpenLearnSession(created.id, created, autoPrompt ?? null);
      } catch (err) {
        announce(
          errorMessage(err, 'Could not start Learn session'),
        );
      } finally {
        startingLearnRef.current = false;
      }
    },
    [announce, handleOpenLearnSession, isAiConfigured, offlineScopeActive],
  );

  const handleOpenCourseChat = useCallback(
    (course: UniversityCourse, prefillPrompt?: string) => {
      const label = course.code ? `${course.code} · ${course.name}` : course.name;
      setChatScope({ courseId: course.id, courseLabel: label });
      setActiveChatThreadId(null);
      setChatMessages([]);
      if (prefillPrompt) {
        setChatAllowWriteTools(true);
        setChatPrefillDraft({ text: prefillPrompt, nonce: Date.now() });
      } else {
        setChatPrefillDraft(null);
      }
      setIsChatOpen(true);
    },
    [],
  );

  const handleOpenLearningChat = useCallback((prefillPrompt: string) => {
    setChatScope({ courseId: null, courseLabel: null });
    setChatAllowWriteTools(true);
    setActiveChatThreadId(null);
    setChatMessages([]);
    setChatPrefillDraft({ text: prefillPrompt, nonce: Date.now() });
    setIsChatOpen(true);
  }, []);

  const handleSelectChatThread = useCallback(async (threadId: string) => {
    setLoadingChatThread(true);
    try {
      const detail = await getChatThread(threadId);
      activeChatThreadIdRef.current = detail.id;
      setActiveChatThreadId(detail.id);
      setChatScope({
        courseId: detail.courseId,
        courseLabel: detail.courseLabel ?? null,
      });
      const live = bgStreamsRef.current[detail.id];
      if (live && live.streaming) {
        setChatMessages([
          ...detail.messages,
          {
            id: live.assistantId,
            role: 'assistant',
            content: live.content,
            reasoning: live.reasoning,
            error: live.error,
          },
        ]);
        setChatStreaming(true);
        setChatStatusText(live.statusText);
      } else {
        setChatMessages(detail.messages);
        setChatStreaming(false);
        setChatStatusText(null);
      }
      if (detail.lastModelId && aiConfig?.models.some((m) => m.id === detail.lastModelId)) {
        setSelectedChatModelId(detail.lastModelId);
      }
    } catch {
      announce('Could not load chat conversation');
    } finally {
      setLoadingChatThread(false);
    }
  }, [aiConfig, announce]);

  const handleDeleteChatThread = useCallback(
    async (threadId: string) => {
      try {
        await deleteChatThread(threadId);
        setChatThreads((prev) => prev.filter((t) => t.id !== threadId));
        if (activeChatThreadId === threadId) {
          setActiveChatThreadId(null);
          setChatMessages([]);
        }
      } catch {
        announce('Could not delete chat conversation');
      }
    },
    [activeChatThreadId, announce],
  );

  const handleSendChat = useCallback(
    async (prompt: string, attachments: ChatAttachment[] = []) => {
      if (chatStreaming) return;
      const scopeCourseId = chatScope.courseId;
      const targetThreadId = activeChatThreadId;
      const userMsg: ChatMessage = {
        id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        role: 'user',
        content: prompt,
        attachments: attachments.length > 0 ? attachments : undefined,
      };
      const assistantId = `a_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        reasoning: '',
      };

      const historyPayload = [
        ...chatMessages
          .filter((m) => !m.error && m.content.trim().length > 0)
          .map((m) => ({ role: m.role, content: m.content })),
        { role: 'user' as const, content: prompt },
      ];

      setChatMessages((prev) => [...prev, userMsg, assistantMsg]);
      setChatStreaming(true);
      setChatStatusText('Thinking…');

      const controller = new AbortController();
      chatAbortRef.current = controller;

      try {
        await streamChat({
          messages: historyPayload,
          courseId: scopeCourseId,
          threadId: targetThreadId,
          modelId: selectedChatModelId,
          attachmentIds: attachments.map((a) => a.id),
          enableWebSearch: chatEnableWebSearch,
          allowWriteTools: chatAllowWriteTools,
          enableEmailRead: chatEnableEmailRead,
          signal: controller.signal,
          onThread: (thread) => {
            setActiveChatThreadId(thread.id);
            setChatThreads((prev) => {
              const without = prev.filter((t) => t.id !== thread.id);
              return [thread, ...without];
            });
          },
          onStatus: (status) => setChatStatusText(status),
          onReasoning: (reasoningDelta) => {
            setChatMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, reasoning: (m.reasoning ?? '') + reasoningDelta }
                  : m,
              ),
            );
          },
          onDelta: (delta) => {
            setChatStatusText(null);
            setChatMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: m.content + delta } : m,
              ),
            );
          },
          onCitations: (citations) => {
            setChatMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, citations } : m,
              ),
            );
          },
          onMutation: (mutation) => {
            refreshAiDomain(mutation.domain);
          },
          onError: (message) => {
            setChatMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, content: m.content || message, error: true }
                  : m,
              ),
            );
          },
        });
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          const message =
            errorMessage(err, 'Chat request failed.');
          setChatMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, content: m.content || message, error: true }
                : m,
            ),
          );
        }
      } finally {
        if (chatAbortRef.current === controller) {
          chatAbortRef.current = null;
        }
        setChatStreaming(false);
        setChatStatusText(null);
        void refreshChatThreads();
        void loadPendingProposals();
      }
    },
    [
      activeChatThreadId,
      chatAllowWriteTools,
      chatEnableEmailRead,
      chatEnableWebSearch,
      chatMessages,
      chatScope.courseId,
      chatStreaming,
      loadPendingProposals,
      refreshChatThreads,
      refreshAiDomain,
      selectedChatModelId,
    ],
  );

  const runBackgroundStudyJob = useCallback(
    async ({
      jobKey,
      setJobs,
      courseId,
      prompt,
      startStatusText,
      enableWebSearch = false,
      assistantIdPrefix = 'bg_lrn',
      clearJobOnDone = false,
      onMutation,
      onDoneRefresh,
      successAnnouncement,
      failurePrefix,
      fallbackErrorMessage,
      errorContentPrefix = '',
      deleteStreamOnError = false,
      syncStreamOnCatch = false,
    }: {
      jobKey: string;
      setJobs: React.Dispatch<React.SetStateAction<Record<string, StudyGuideJob>>>;
      courseId: string | null;
      prompt: string;
      startStatusText: string;
      enableWebSearch?: boolean;
      assistantIdPrefix?: string;
      clearJobOnDone?: boolean;
      onMutation: (mutation: ChatMutationEvent) => void;
      onDoneRefresh: () => void;
      successAnnouncement: string;
      failurePrefix: string;
      fallbackErrorMessage?: string;
      errorContentPrefix?: string;
      deleteStreamOnError?: boolean;
      syncStreamOnCatch?: boolean;
    }) => {
      setJobs((prev) => ({
        ...prev,
        [jobKey]: {
          threadId: null,
          status: 'generating',
          statusText: startStatusText,
        },
      }));
      let liveThreadId: string | null = null;
      const bgAssistantId = `${assistantIdPrefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

      try {
        await streamChat({
          messages: [{ role: 'user', content: prompt }],
          courseId,
          modelId: selectedChatModelId,
          allowWriteTools: true,
          enableWebSearch,
          onThread: (thread) => {
            liveThreadId = thread.id;
            bgStreamsRef.current[thread.id] = {
              assistantId: bgAssistantId,
              content: '',
              reasoning: '',
              statusText: startStatusText,
              streaming: true,
            };
            setJobs((prev) => ({
              ...prev,
              [jobKey]: {
                ...(prev[jobKey] ?? { status: 'generating' }),
                threadId: thread.id,
              },
            }));
            setChatThreads((prev) => [
              thread,
              ...prev.filter((t) => t.id !== thread.id),
            ]);
            syncBgStreamToChat(thread.id);
          },
          onStatus: (status) => {
            setJobs((prev) => ({
              ...prev,
              [jobKey]: {
                ...(prev[jobKey] ?? { threadId: null, status: 'generating' }),
                statusText: status,
              },
            }));
            if (liveThreadId && bgStreamsRef.current[liveThreadId]) {
              bgStreamsRef.current[liveThreadId].statusText = status;
              syncBgStreamToChat(liveThreadId);
            }
          },
          onReasoning: (delta) => {
            if (liveThreadId && bgStreamsRef.current[liveThreadId]) {
              bgStreamsRef.current[liveThreadId].reasoning += delta;
              syncBgStreamToChat(liveThreadId);
            }
          },
          onDelta: (delta) => {
            if (liveThreadId && bgStreamsRef.current[liveThreadId]) {
              bgStreamsRef.current[liveThreadId].statusText = null;
              bgStreamsRef.current[liveThreadId].content += delta;
              syncBgStreamToChat(liveThreadId);
            }
          },
          onMutation,
          onError: (message) => {
            setJobs((prev) => ({
              ...prev,
              [jobKey]: {
                ...(prev[jobKey] ?? { threadId: null }),
                status: 'error',
                error: message,
              },
            }));
            if (liveThreadId && bgStreamsRef.current[liveThreadId]) {
              bgStreamsRef.current[liveThreadId].streaming = false;
              bgStreamsRef.current[liveThreadId].statusText = null;
              bgStreamsRef.current[liveThreadId].error = true;
              if (!bgStreamsRef.current[liveThreadId].content) {
                bgStreamsRef.current[liveThreadId].content = errorContentPrefix
                  ? `${errorContentPrefix}${message}`
                  : message;
              }
              syncBgStreamToChat(liveThreadId);
              if (deleteStreamOnError) {
                delete bgStreamsRef.current[liveThreadId];
              }
            }
            announce(`${failurePrefix}: ${message}`);
          },
          onDone: () => {
            if (clearJobOnDone) {
              setJobs((prev) => {
                const next = { ...prev };
                delete next[jobKey];
                return next;
              });
            } else {
              setJobs((prev) => {
                const current = prev[jobKey];
                if (current?.status === 'error') return prev;
                return {
                  ...prev,
                  [jobKey]: {
                    ...(current ?? { threadId: null }),
                    status: 'done',
                    statusText: null,
                  },
                };
              });
            }
            if (liveThreadId && bgStreamsRef.current[liveThreadId]) {
              bgStreamsRef.current[liveThreadId].streaming = false;
              bgStreamsRef.current[liveThreadId].statusText = null;
              syncBgStreamToChat(liveThreadId);
              delete bgStreamsRef.current[liveThreadId];
            }
            onDoneRefresh();
            void refreshChatThreads();
            announce(successAnnouncement);
          },
        });
      } catch (err) {
        const message = errorMessage(
          err,
          fallbackErrorMessage ?? `${failurePrefix} failed.`,
        );
        if (liveThreadId && bgStreamsRef.current[liveThreadId]) {
          if (syncStreamOnCatch) {
            bgStreamsRef.current[liveThreadId].streaming = false;
            bgStreamsRef.current[liveThreadId].statusText = null;
            bgStreamsRef.current[liveThreadId].error = true;
            if (!bgStreamsRef.current[liveThreadId].content) {
              bgStreamsRef.current[liveThreadId].content = message;
            }
            syncBgStreamToChat(liveThreadId);
          }
          delete bgStreamsRef.current[liveThreadId];
        }
        setJobs((prev) => ({
          ...prev,
          [jobKey]: {
            ...(prev[jobKey] ?? { threadId: null }),
            status: 'error',
            error: message,
          },
        }));
        announce(`${failurePrefix}: ${message}`);
      }
    },
    [announce, refreshChatThreads, selectedChatModelId, syncBgStreamToChat],
  );

  const handleGenerateStudyGuide = useCallback(
    async (
      course: UniversityCourse,
      activity: UniversityCourseActivity,
      item: UniversityActivityItem,
    ) => {
      if (!isAiConfigured) {
        announce('Configure AI Assistant in Account settings first');
        return;
      }

      const courseLabel = course.code ? `${course.code} · ${course.name}` : course.name;
      const actLabel = activity.title || activity.activityType;
      const prompt = [
        `Create a comprehensive, rich Markdown study guide for the lecture "${item.title}" (${actLabel}) in course "${courseLabel}".`,
        `Target universityActivityItemId: ${item.id}`,
        '',
        'Steps:',
        `1. Inspect any existing notes and uploaded slides/PDFs for this lecture (call list_artifacts with universityActivityItemId="${item.id}", read_artifact_text on relevant files, and search_knowledge/read_note if helpful).`,
        `2. Create a new note attached to universityActivityItemId="${item.id}" using create_note titled "Study Guide — ${item.title}".`,
        '3. Format the note with rich Markdown: clear H1/H2/H3 headings, concise bullet summaries, Obsidian callouts (> [!note] Key Concept, > [!tip] Exam Tip, > [!warning] Common Pitfall), GFM comparison/summary tables, syntax-highlighted fenced code blocks, LaTeX math ($...$ / $$...$$) where relevant, and a short Self-Check Questions section.',
        '4. Cite source slides/PDFs, referenced notes, and websites inline inside the note (not in chat replies) using `[Short Label](atrium://pdf/<attachmentId>?page=<1-based-page>&quote=<url-encoded-short-excerpt>)`, `[Note Title](atrium://note/<noteId>?section=<url-encoded-heading>&quote=<url-encoded-short-excerpt>)`, and `[Site or Page Title](atrium://web?url=<url-encoded-https-url>&title=<url-encoded-title>&quote=<optional-url-encoded-excerpt>)` with exact IDs and 1-based page numbers from read_artifact_text (URL-encode spaces and parentheses or use plain-word excerpts without parentheses) so every citation renders as a numbered superscript with hover details and a numbered Sources list at the bottom.',
        '5. If any PDF slides on this lecture contain important diagrams or architecture figures, call extract_pdf_images(attachmentId, noteId, pages=[...]) with the specific 1-based slide numbers (up to 6 slides), then call update_note to embed the returned ![caption](/api/attachments/...) Markdown images directly in the relevant sections. Never leave placeholder comments like <!-- FIGURE: ... --> in the note.',
        '6. Finish with a brief summary of what you created.',
      ].join('\n');

      announce(`Generating study guide for ${item.title} in background`);
      await runBackgroundStudyJob({
        jobKey: item.id,
        setJobs: setStudyGuideJobs,
        courseId: course.id,
        prompt,
        startStatusText: 'Starting study guide…',
        enableWebSearch: true,
        assistantIdPrefix: 'bg_sg',
        onMutation: (mutation) => {
          if (mutation.domain === 'notes') {
            setNotesRefreshKey((k) => k + 1);
          }
        },
        onDoneRefresh: () => {
          setNotesRefreshKey((k) => k + 1);
        },
        successAnnouncement: `Study guide ready for ${item.title}`,
        failurePrefix: 'Study guide failed',
        fallbackErrorMessage: 'Study guide generation failed.',
        syncStreamOnCatch: true,
      });
    },
    [announce, isAiConfigured, runBackgroundStudyJob],
  );

  const handleOpenStudyGuideThread = useCallback(
    async (itemId: string) => {
      const job = studyGuideJobs[itemId];
      setIsChatOpen(true);
      if (job?.threadId) {
        await handleSelectChatThread(job.threadId);
      }
    },
    [handleSelectChatThread, studyGuideJobs],
  );

  const handleGenerateQuiz = useCallback(
    async (
      course: UniversityCourse,
      activity: UniversityCourseActivity | null,
      item: UniversityActivityItem | null,
      options: QuizGenerateOptions,
    ) => {
      if (!isAiConfigured) {
        announce('Configure AI Assistant in Account settings first');
        return;
      }

      const jobKey = item ? item.id : `course:${course.id}`;
      const courseLabel = course.code ? `${course.code} · ${course.name}` : course.name;
      const targetTitle = item
        ? `${item.title} (${activity?.title || activity?.activityType || 'Lecture'})`
        : `the entire course "${courseLabel}"`;

      const prompt = [
        `Generate a playable multiple-choice quiz for ${targetTitle} in course "${courseLabel}".`,
        item
          ? `Target universityActivityItemId: ${item.id} (courseId: ${course.id})`
          : `Target courseId: ${course.id} (leave universityActivityItemId empty for a whole-course quiz)`,
        `Requested question count: ${options.questionCount}`,
        `Requested difficulty: ${options.difficulty}`,
        options.customInstructions
          ? `\nUser's custom content & focus instructions:\n${options.customInstructions}`
          : '',
        '',
        'Required steps (do not skip):',
        item
          ? `1. Read the lecture's materials first: call list_artifacts(universityActivityItemId="${item.id}"), read_artifact_text on relevant slides/PDFs, and search_knowledge / read_note for any linked notes.`
          : `1. Read the course's materials first: call get_course(courseId="${course.id}"), list_artifacts(universityCourseId="${course.id}"), and read_artifact_text / read_note / search_knowledge across the lectures.`,
        '2. Call the `create_quiz` tool with a concise title, short description, and the exact requested number of well-crafted multiple-choice questions.',
        '3. Every question MUST have: `prompt` (clear question; supports Markdown and LaTeX $...$), `options` (4 distinct, plausible choices), `correctIndex` (0-based integer), `explanation` (clear explanation of why the correct option is right and why key distractors are wrong), and optional `sourceReference` (slide/page or note title).',
        '4. Finish with a brief confirmation of the quiz title and question count.',
      ]
        .filter(Boolean)
        .join('\n');

      announce(`Generating quiz for ${item ? item.title : course.name} in background`);
      await runBackgroundStudyJob({
        jobKey,
        setJobs: setQuizJobs,
        courseId: course.id,
        prompt,
        startStatusText: 'Starting quiz generation…',
        assistantIdPrefix: 'bg_qz',
        onMutation: () => {
          bumpQuizRefresh();
        },
        onDoneRefresh: () => {
          bumpQuizRefresh();
        },
        successAnnouncement: `Quiz ready for ${item ? item.title : course.name}`,
        failurePrefix: 'Quiz generation failed',
        fallbackErrorMessage: 'Quiz generation failed.',
        syncStreamOnCatch: true,
      });
    },
    [announce, bumpQuizRefresh, isAiConfigured, runBackgroundStudyJob],
  );

  const handleOpenQuizThread = useCallback(
    async (jobKey: string) => {
      const job = quizJobs[jobKey];
      setIsChatOpen(true);
      if (job?.threadId) {
        await handleSelectChatThread(job.threadId);
      }
    },
    [handleSelectChatThread, quizJobs],
  );

  const handleGenerateFlashcards = useCallback(
    async (
      course: UniversityCourse,
      activity: UniversityCourseActivity | null,
      item: UniversityActivityItem | null,
      options: FlashcardGenerateOptions,
    ) => {
      if (!isAiConfigured) {
        announce('Configure AI Assistant in Account settings first');
        return;
      }

      const jobKey = item ? item.id : `course:${course.id}`;
      const courseLabel = course.code
        ? `${course.code} · ${course.name}`
        : course.name;
      const targetTitle = item
        ? `${item.title} (${activity?.title || activity?.activityType || 'Lecture'})`
        : `the entire course "${courseLabel}"`;

      const focusDescription =
        options.focus === 'glossary'
          ? 'glossary terms, key vocabulary, and crisp definitions'
          : options.focus === 'formulas'
            ? 'formulas, theorems, equations, and proof ideas'
            : options.focus === 'exam_cram'
              ? 'high-yield exam-cram concepts, common pitfalls, and rapid recall Q&A'
              : 'balanced mix of key concepts, glossary definitions, formulas, and comparisons';

      const prompt = [
        `Generate a playable flashcard deck for ${targetTitle} in course "${courseLabel}".`,
        item
          ? `Target universityActivityItemId: ${item.id} (courseId: ${course.id})`
          : `Target courseId: ${course.id} (leave universityActivityItemId empty for a whole-course deck)`,
        `Requested card count: ${options.cardCount}`,
        `Requested focus: ${focusDescription}`,
        options.customInstructions
          ? `\nUser's custom content & focus instructions:\n${options.customInstructions}`
          : '',
        '',
        'Required steps (do not skip):',
        item
          ? `1. Read the lecture's materials first: call list_artifacts(universityActivityItemId="${item.id}"), read_artifact_text on relevant slides/PDFs, and search_knowledge / read_note for any linked notes.`
          : `1. Read the course's materials first: call get_course(courseId="${course.id}"), list_artifacts(universityCourseId="${course.id}"), and read_artifact_text / read_note / search_knowledge across the lectures.`,
        '2. Call the `create_flashcards` tool with a concise title, short description, and the exact requested number of well-crafted flashcards.',
        '3. Every card MUST have: `front` (concise term, concept, question, or formula name; supports Markdown and LaTeX $...$), `back` (clear, accurate definition, explanation, or formula; supports Markdown and LaTeX $...$), optional `hint` (brief memory cue without spoiling the answer), optional `category` (e.g. Glossary, Concept, Formula, Theorem, Comparison, Example), and optional `sourceReference` (slide/page or note title).',
        '4. Finish with a brief confirmation of the flashcard deck title and card count.',
      ]
        .filter(Boolean)
        .join('\n');

      announce(
        `Generating flashcards for ${item ? item.title : course.name} in background`,
      );
      await runBackgroundStudyJob({
        jobKey,
        setJobs: setFlashcardJobs,
        courseId: course.id,
        prompt,
        startStatusText: 'Starting flashcard generation…',
        assistantIdPrefix: 'bg_fc',
        clearJobOnDone: true,
        onMutation: () => {
          bumpFlashcardRefresh();
        },
        onDoneRefresh: () => {
          bumpFlashcardRefresh();
        },
        successAnnouncement: `Flashcards ready for ${item ? item.title : course.name}`,
        failurePrefix: 'Flashcard generation failed',
        fallbackErrorMessage: 'Flashcard generation failed',
        errorContentPrefix: 'Flashcard generation error: ',
        deleteStreamOnError: true,
      });
    },
    [announce, bumpFlashcardRefresh, isAiConfigured, runBackgroundStudyJob],
  );

  const handleOpenFlashcardThread = useCallback(
    async (jobKey: string) => {
      const job = flashcardJobs[jobKey];
      setIsChatOpen(true);
      if (job?.threadId) {
        await handleSelectChatThread(job.threadId);
      }
    },
    [handleSelectChatThread, flashcardJobs],
  );

  const handleGenerateLearningQuiz = useCallback(
    async (
      curriculum: LearningCurriculumDetail,
      topic: LearningTopic | null,
      options: QuizGenerateOptions,
    ) => {
      if (!isAiConfigured) {
        announce('Configure AI Assistant in Account settings first');
        return;
      }

      const jobKey = topic ? `topic:${topic.id}` : `curriculum:${curriculum.id}`;
      const targetLabel = topic
        ? `topic "${topic.title}" in curriculum "${curriculum.title}"`
        : `curriculum "${curriculum.title}"`;
      const prompt = [
        `Generate a playable multiple-choice quiz for ${targetLabel}.`,
        `Target learningCurriculumId: ${curriculum.id}`,
        topic
          ? `Target learningTopicId: ${topic.id}`
          : 'Curriculum-wide quiz (leave learningTopicId empty).',
        `Requested question count: ${options.questionCount}`,
        `Requested difficulty: ${options.difficulty}`,
        options.customInstructions
          ? `\nUser's custom instructions:\n${options.customInstructions}`
          : '',
        '',
        'Required steps:',
        `1. Call get_curriculum(curriculumId="${curriculum.id}") and search_knowledge / read_note to inspect existing notes and materials for this curriculum/topic.`,
        topic
          ? `2. Call create_quiz with learningCurriculumId="${curriculum.id}", learningTopicId="${topic.id}", 4 options per question, clear explanations, and set targetKind="learning_topic" + targetId="${topic.id}" on each question so attempts track topic mastery.`
          : `2. Call create_quiz with learningCurriculumId="${curriculum.id}", 4 options per question, clear explanations, and set targetKind="learning_topic" + targetId matching the relevant topic GUID for each question when applicable.`,
        '3. Briefly confirm the quiz title and question count.',
      ]
        .filter(Boolean)
        .join('\n');

      announce(`Generating quiz for ${topic ? topic.title : curriculum.title} in background`);
      await runBackgroundStudyJob({
        jobKey,
        setJobs: setQuizJobs,
        courseId: null,
        prompt,
        startStatusText: 'Starting topic quiz generation…',
        onMutation: () => {
          bumpQuizRefresh();
          setLearningRefreshKey((k) => k + 1);
        },
        onDoneRefresh: () => {
          bumpQuizRefresh();
          setLearningRefreshKey((k) => k + 1);
          void loadLearningCurriculums();
        },
        successAnnouncement: `Quiz ready for ${topic ? topic.title : curriculum.title}`,
        failurePrefix: 'Quiz generation failed',
      });
    },
    [announce, isAiConfigured, loadLearningCurriculums, runBackgroundStudyJob],
  );

  const handleGenerateLearningFlashcards = useCallback(
    async (
      curriculum: LearningCurriculumDetail,
      topic: LearningTopic | null,
      options: FlashcardGenerateOptions,
    ) => {
      if (!isAiConfigured) {
        announce('Configure AI Assistant in Account settings first');
        return;
      }

      const jobKey = topic ? `topic:${topic.id}` : `curriculum:${curriculum.id}`;
      const targetLabel = topic
        ? `topic "${topic.title}" in curriculum "${curriculum.title}"`
        : `curriculum "${curriculum.title}"`;
      const prompt = [
        `Generate a playable flashcard deck for ${targetLabel}.`,
        `Target learningCurriculumId: ${curriculum.id}`,
        topic
          ? `Target learningTopicId: ${topic.id}`
          : 'Curriculum-wide deck (leave learningTopicId empty).',
        `Requested card count: ${options.cardCount}`,
        `Focus: ${options.focus}`,
        options.customInstructions
          ? `\nUser's custom instructions:\n${options.customInstructions}`
          : '',
        '',
        'Required steps:',
        `1. Call get_curriculum(curriculumId="${curriculum.id}") and search_knowledge / read_note to review existing notes and material.`,
        topic
          ? `2. Call create_flashcards with learningCurriculumId="${curriculum.id}", learningTopicId="${topic.id}", concise front/back cards (with Markdown/LaTeX where helpful), optional hints, and categories.`
          : `2. Call create_flashcards with learningCurriculumId="${curriculum.id}", concise front/back cards covering the curriculum's key concepts.`,
        '3. Briefly confirm the deck title and card count.',
      ]
        .filter(Boolean)
        .join('\n');

      announce(
        `Flashcards generation started for ${topic ? topic.title : curriculum.title}`,
      );
      await runBackgroundStudyJob({
        jobKey,
        setJobs: setFlashcardJobs,
        courseId: null,
        prompt,
        startStatusText: 'Starting flashcard generation…',
        onMutation: () => {
          bumpFlashcardRefresh();
          setLearningRefreshKey((k) => k + 1);
        },
        onDoneRefresh: () => {
          bumpFlashcardRefresh();
          setLearningRefreshKey((k) => k + 1);
          void loadLearningCurriculums();
        },
        successAnnouncement: `Flashcards ready for ${topic ? topic.title : curriculum.title}`,
        failurePrefix: 'Flashcard generation failed',
      });
    },
    [announce, isAiConfigured, loadLearningCurriculums, runBackgroundStudyJob],
  );

  const handleGenerateLearningExplainer = useCallback(
    async (
      curriculum: LearningCurriculumDetail,
      topic: LearningTopic | null,
      options: ExplainerGenerateOptions,
    ) => {
      if (!isAiConfigured) {
        announce('Configure AI Assistant in Account settings first');
        return;
      }

      const jobKey = topic ? `topic:${topic.id}` : `curriculum:${curriculum.id}`;
      const targetLabel = topic
        ? `topic "${topic.title}" in curriculum "${curriculum.title}"`
        : `curriculum "${curriculum.title}"`;
      const styleLabelMap: Record<ExplainerGenerateOptions['stylePreset'], string> = {
        'interactive-deep-dive':
          'Interactive Deep Dive (narrative intuition + interactive SVG/Canvas visualization + worked examples + quick self-check)',
        'visual-playground':
          'Visual Playground & Simulation (hands-on parameter sliders, live interactive SVG/Canvas lab, and concise conceptual callouts)',
        'step-by-step':
          'Step-by-Step Walkthrough (interactive stepper with Next/Prev/Play controls tracing the algorithm, proof, or derivation state-by-state)',
        'exam-concept-map':
          'Concept Map & Checks (interactive tabbed/filterable concept breakdown, comparison tables, common traps, and quick recall checks)',
      };

      const prompt = [
        `Generate an immersive, interactive HTML explainer page for ${targetLabel}.`,
        `Target learningCurriculumId: ${curriculum.id}`,
        topic
          ? `Target learningTopicId: ${topic.id}`
          : 'Curriculum-wide explainer (leave learningTopicId empty).',
        options.conceptFocus
          ? `Specific concept to focus on: ${options.conceptFocus}`
          : '',
        `Style preset: ${styleLabelMap[options.stylePreset]}`,
        options.customInstructions
          ? `\nUser's custom content & visualization instructions:\n${options.customInstructions}`
          : '',
        '',
        'Required steps (do not skip):',
        `1. Call get_curriculum(curriculumId="${curriculum.id}") and search_knowledge / read_note to inspect existing notes and context.`,
        "2. Build a polished, self-contained HTML body fragment (optional <style> + semantic HTML + vanilla <script>) designed for Atrium's Atelier Shell (no <!doctype>/<html>/<head>/<body> tags, zero external CDN URLs, use Atrium CSS tokens and window.atrium.onThemeChange, $...$ and $$...$$ for math).",
        topic
          ? `3. Call \`create_explainer\` with learningCurriculumId="${curriculum.id}", learningTopicId="${topic.id}", concise title, 1-sentence description, and the complete HTML fragment.`
          : `3. Call \`create_explainer\` with learningCurriculumId="${curriculum.id}", concise title, 1-sentence description, and the complete HTML fragment.`,
        '4. Finish with a brief summary of what the explainer covers and what the user can interact with.',
      ]
        .filter(Boolean)
        .join('\n');

      announce(
        `Generating interactive explainer for ${topic ? topic.title : curriculum.title} in background`,
      );
      await runBackgroundStudyJob({
        jobKey,
        setJobs: setExplainerJobs,
        courseId: null,
        prompt,
        startStatusText: 'Starting explainer generation…',
        onMutation: () => {
          setExplainerRefreshKey((k) => k + 1);
          setLearningRefreshKey((k) => k + 1);
        },
        onDoneRefresh: () => {
          setExplainerRefreshKey((k) => k + 1);
          setLearningRefreshKey((k) => k + 1);
          void loadLearningCurriculums();
        },
        successAnnouncement: `Interactive explainer ready for ${topic ? topic.title : curriculum.title}`,
        failurePrefix: 'Explainer generation failed',
      });
    },
    [announce, isAiConfigured, loadLearningCurriculums, runBackgroundStudyJob],
  );

  const handleConsumeInitialLearningCurriculumId = useCallback(() => {
    setFocusedLearningCurriculumId(null);
  }, []);

  const handleConsumeInitialGraphConceptId = useCallback(() => {
    setFocusedGraphConceptId(null);
  }, []);

  const handleAddReviewToChecklist = useCallback(
    async (title: string) => {
      try {
        const created = await createDailyCheckItem(todayKey, { title });
        if (selectedDateKeyRef.current === todayKey) {
          setDayItems((prev) => [...prev, created]);
        }
        announce(`Added "${title}" to today's checklist`);
      } catch (err) {
        announce(
          errorMessage(err, "Could not add review item to today's checklist"),
        );
        throw err;
      }
    },
    [announce, todayKey],
  );

  const handleScheduleReview = useCallback(
    async (rec: ReviewRecommendation): Promise<string> => {
      const slot = computeNextReviewEventWindow();
      try {
        const created = await createEvent({
          title: `Review: ${rec.title}`,
          description: rec.parentTitle
            ? `Spaced review for ${rec.parentTitle} (${Math.round(rec.effectiveMasteryPercent)}% effective mastery)`
            : `Spaced review (${Math.round(rec.effectiveMasteryPercent)}% effective mastery)`,
          startAt: slot.startAt,
          endAt: slot.endAt,
          isAllDay: false,
          source: 'Learning Review Queue',
        });
        setEvents((prev) => [...prev, created]);
        if (eventOccursOnDateKey(created, todayKey)) {
          setTodayEvents((prev) => [...prev, created]);
        }
        announce(`Scheduled review for ${slot.label}`);
        return slot.label;
      } catch (err) {
        announce(
          errorMessage(err, 'Could not schedule review event'),
        );
        throw err;
      }
    },
    [announce, todayKey],
  );

  const handleGenerateExplainer = useCallback(
    async (
      course: UniversityCourse,
      activity: UniversityCourseActivity | null,
      item: UniversityActivityItem | null,
      options: ExplainerGenerateOptions,
    ) => {
      if (!isAiConfigured) {
        announce('Configure AI Assistant in Account settings first');
        return;
      }

      const jobKey = item ? item.id : `course:${course.id}`;
      const courseLabel = course.code ? `${course.code} · ${course.name}` : course.name;
      const targetTitle = item
        ? `${item.title} (${activity?.title || activity?.activityType || 'Lecture'})`
        : `the entire course "${courseLabel}"`;

      const styleLabelMap: Record<ExplainerGenerateOptions['stylePreset'], string> = {
        'interactive-deep-dive':
          'Interactive Deep Dive (narrative intuition + interactive SVG/Canvas visualization + worked examples + quick self-check)',
        'visual-playground':
          'Visual Playground & Simulation (hands-on parameter sliders, live interactive SVG/Canvas lab, and concise conceptual callouts)',
        'step-by-step':
          'Step-by-Step Walkthrough (interactive stepper with Next/Prev/Play controls tracing the algorithm, proof, or derivation state-by-state)',
        'exam-concept-map':
          'Exam Concept Map & Checks (interactive tabbed/filterable concept breakdown, comparison tables, common traps, and quick recall checks)',
      };

      const prompt = [
        `Generate an immersive, interactive HTML explainer page for ${targetTitle} in course "${courseLabel}".`,
        item
          ? `Target universityActivityItemId: ${item.id} (courseId: ${course.id})`
          : `Target courseId: ${course.id} (leave universityActivityItemId empty for a course-wide explainer)`,
        options.conceptFocus
          ? `Specific concept to focus on: ${options.conceptFocus}`
          : '',
        `Style preset: ${styleLabelMap[options.stylePreset]}`,
        options.customInstructions
          ? `\nUser's custom content & visualization instructions:\n${options.customInstructions}`
          : '',
        '',
        'Required steps (do not skip):',
        item
          ? `1. Read the session's materials first: call list_artifacts(universityActivityItemId="${item.id}"), read_artifact_text on relevant slides/PDFs, and search_knowledge / read_note for any linked notes.`
          : `1. Read the course's materials first: call get_course(courseId="${course.id}"), list_artifacts(universityCourseId="${course.id}"), and read_artifact_text / read_note / search_knowledge across the lectures.`,
        '2. Build a polished, self-contained HTML body fragment (optional <style> + semantic HTML + vanilla <script>) designed for Atrium\'s Atelier Shell:',
        '   - Do NOT include <!doctype>, <html>, <head>, or <body> tags, and NEVER import external CDN scripts/stylesheets/fonts (strict offline CSP).',
        '   - Use Atrium CSS variables (--bg, --surface, --surface-subtle, --surface-muted, --border, --border-strong, --text, --text-muted, --accent, --accent-soft, --accent-soft-text, --ok, --warn, --danger, --font-display, --font-body, --font-mono) and built-in classes (.card, .card-subtle, .callout, .callout.ok, .callout.warn, .grid-2, .controls, .control-group, .tabs, .pill, button.primary).',
        '   - For Canvas/SVG visuals, read live theme colors via window.atrium.getCssVar("--accent") etc., and redraw inside window.atrium.onThemeChange(() => draw()) so light/dark toggling updates seamlessly.',
        '   - Use $...$ and $$...$$ for math formulas (rendered offline to MathML by Atrium).',
        '   - Make layouts fluid and mobile-friendly (responsive SVG viewBox, resize-aware Canvas, wrapping controls).',
        '3. Call the `create_explainer` tool with a concise title, short 1-sentence description, and the complete HTML fragment.',
        '4. Finish with a brief summary of what the explainer covers and what the user can interact with (so they can iterate on it with you in this thread).',
      ]
        .filter(Boolean)
        .join('\n');

      announce(
        `Generating interactive explainer for ${item ? item.title : course.name} in background`,
      );
      await runBackgroundStudyJob({
        jobKey,
        setJobs: setExplainerJobs,
        courseId: course.id,
        prompt,
        startStatusText: 'Starting explainer generation…',
        assistantIdPrefix: 'bg_ex',
        onMutation: () => {
          setExplainerRefreshKey((k) => k + 1);
        },
        onDoneRefresh: () => {
          setExplainerRefreshKey((k) => k + 1);
        },
        successAnnouncement: `Interactive explainer ready for ${item ? item.title : course.name}`,
        failurePrefix: 'Explainer generation failed',
        fallbackErrorMessage: 'Explainer generation failed.',
        syncStreamOnCatch: true,
      });
    },
    [announce, isAiConfigured, runBackgroundStudyJob],
  );

  const handleOpenExplainerThread = useCallback(
    async (jobKey: string) => {
      const job = explainerJobs[jobKey];
      setIsChatOpen(true);
      if (job?.threadId) {
        await handleSelectChatThread(job.threadId);
      }
    },
    [explainerJobs, handleSelectChatThread],
  );

  const handleIterateExplainerInChat = useCallback(
    async (explainer: UniversityExplainerDetail, errorContext?: string) => {
      setChatAllowWriteTools(true);
      setIsChatOpen(true);

      if (explainer.chatThreadId) {
        await handleSelectChatThread(explainer.chatThreadId);
      } else {
        const course = explainer.courseId
          ? universityCourses.find((c) => c.id === explainer.courseId)
          : null;
        if (course) {
          setChatScope({
            courseId: course.id,
            courseLabel: course.code ? `${course.code} · ${course.name}` : course.name,
          });
        } else {
          setChatScope({ courseId: null, courseLabel: null });
        }
        setActiveChatThreadId(null);
        setChatMessages([]);
      }

      const prefill = errorContext
        ? `Fix this runtime script error in interactive explainer "${explainer.title}" (explainerId: ${explainer.id}, v${explainer.version}) using read_explainer and patch_explainer:\n${errorContext}`
        : `Update interactive explainer "${explainer.title}" (explainerId: ${explainer.id}, v${explainer.version}) using read_explainer and patch_explainer: `;

      setChatPrefillDraft({ text: prefill, nonce: Date.now() });
    },
    [handleSelectChatThread, universityCourses],
  );

  const handleChangePassword = async (
    currentPassword: string,
    newPassword: string,
  ) => {
    const res = await changePassword({ currentPassword, newPassword });
    setProfile((prev) =>
      prev ? { ...prev, passwordUpdatedAt: res.passwordUpdatedAt } : prev,
    );
    const refreshedSessions = await listSessions();
    setSessions(refreshedSessions);
  };

  const handleCreateToken = async (
    name: string,
    scopes: string[],
  ): Promise<string> => {
    const created = await createToken(name, scopes);
    setAgentTokens((prev) => [created.token, ...prev]);
    announce(`Created scoped token for ${name}`);
    return created.secret;
  };

  const handleRevokeToken = async (id: string) => {
    await revokeToken(id);
    setAgentTokens((prev) => prev.filter((item) => item.id !== id));
    announce('MCP agent token revoked');
  };

  const handleRevokeSession = async (id: string) => {
    await revokeSession(id);
    setSessions((prev) => prev.filter((item) => item.id !== id));
    announce('Session signed out');
  };

  const handleSignOutOtherSessions = async () => {
    await revokeOtherSessions();
    setSessions((prev) => prev.filter((item) => item.isCurrent));
    announce('Signed out all other sessions');
  };

  const handleCreateInvite = async (
    label: string | null,
    expiresInDays: number,
  ): Promise<CreateInvitePayload> => {
    const created = await createInvite(label, expiresInDays);
    setInvites((prev) => [created.invite, ...prev]);
    announce('Created household invite');
    return created;
  };

  const handleRevokeInvite = async (id: string) => {
    await revokeInvite(id);
    setInvites((prev) =>
      prev.map((item) => (item.id === id ? { ...item, status: 'revoked' } : item)),
    );
    announce('Invite revoked');
  };

  const handleToggleMemberActive = async (id: string, isActive: boolean) => {
    const updated = await setMemberActive(id, isActive);
    setMembers((prev) => prev.map((m) => (m.id === id ? updated : m)));
    announce(isActive ? 'Member reactivated' : 'Member deactivated and sessions revoked');
  };

  const handleDeleteMember = async (id: string) => {
    await deleteMember(id);
    setMembers((prev) => prev.filter((m) => m.id !== id));
    announce('Household member removed');
  };

  const handleCreateCalendar = async (input: CreateCalendarInput) => {
    const created = await createCalendar(input);
    setCalendars((prev) =>
      created.isDefault
        ? [created, ...prev.map((c) => ({ ...c, isDefault: false }))]
        : [...prev, created],
    );
    announce(`Created calendar "${created.name}"`);
  };

  const handleToggleCalendarVisibility = async (calendar: UserCalendar) => {
    const nextVisible = !calendar.isVisible;
    setCalendars((prev) =>
      prev.map((c) => (c.id === calendar.id ? { ...c, isVisible: nextVisible } : c)),
    );
    if (universityCalendar?.id === calendar.id) {
      setUniversityCalendar({ ...universityCalendar, isVisible: nextVisible });
    }
    try {
      const updated = await updateCalendar(calendar.id, {
        name: calendar.name,
        description: calendar.description,
        color: calendar.color,
        timezone: calendar.timezone,
        isVisible: nextVisible,
      });
      setCalendars((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      if (universityCalendar?.id === updated.id) {
        setUniversityCalendar(updated);
      }
    } catch {
      setCalendars((prev) => prev.map((c) => (c.id === calendar.id ? calendar : c)));
      if (universityCalendar?.id === calendar.id) {
        setUniversityCalendar(calendar);
      }
      announce('Could not update calendar visibility');
    }
  };

  const handleDeleteCalendar = async (id: string) => {
    try {
      await deleteCalendar(id);
      await loadCalendarData();
      announce('Deleted calendar');
    } catch (err) {
      announce(errorMessage(err, 'Could not delete calendar'));
    }
  };

  const handleViewYearChange = useCallback(
    (nextYear: number) => {
      if (nextYear === calendarViewYearRef.current) return;
      calendarViewYearRef.current = nextYear;
      if (profile) {
        void reloadEvents(nextYear, false);
      }
    },
    [profile, reloadEvents],
  );

  const handleCreateEvent = async (input: CreateEventInput) => {
    const created = await createEvent(input);
    await reloadEvents();
    announce(
      created.isRecurring
        ? `Added repeating series: ${created.title}`
        : `Added event: ${created.title}`,
    );
  };

  const handleUpdateEvent = async (id: string, input: UpdateEventInput) => {
    const updated = await updateEvent(id, input);
    await Promise.all([
      reloadEvents(),
      universityCalendar && input.calendarId === universityCalendar.id
        ? loadUniversityData()
        : Promise.resolve(),
    ]);
    if (input.scope === 'single') {
      announce(`Updated single occurrence: ${updated.title}`);
    } else if (updated.isRecurring) {
      announce(`Updated repeating series: ${updated.title}`);
    } else {
      announce(`Updated event: ${updated.title}`);
    }
  };

  const handleDeleteEvent = async (
    evt: CalendarEvent,
    scope: RecurrenceScope,
  ) => {
    await deleteEvent(evt.id, {
      scope: evt.isRecurring ? scope : 'series',
      occurrenceStartAt:
        evt.isRecurring && scope === 'single'
          ? (evt.occurrenceStartAt ?? evt.startAt)
          : null,
    });
    await Promise.all([
      reloadEvents(),
      universityCalendar && evt.calendarId === universityCalendar.id
        ? loadUniversityData()
        : Promise.resolve(),
    ]);
    if (evt.isRecurring) {
      announce(
        scope === 'single'
          ? `Removed single occurrence of "${evt.title}"`
          : `Removed entire series "${evt.title}"`,
      );
    } else {
      announce('Removed event');
    }
  };

  const handleCreateUniversityCourse = async (
    input: CreateCourseInput,
  ): Promise<UniversityCourse> => {
    const created = await createUniversityCourse(input);
    await Promise.all([loadUniversityData(), loadCalendarData()]);
    announce(`Added course: ${created.name}`);
    return created;
  };

  const handleUpdateUniversityCourse = async (
    courseId: string,
    input: UpdateCourseInput,
  ): Promise<UniversityCourse> => {
    const updated = await updateUniversityCourse(courseId, input);
    await Promise.all([loadUniversityData(), reloadEvents()]);
    announce(`Updated course: ${updated.name}`);
    return updated;
  };

  const handleDeleteUniversityCourse = async (courseId: string) => {
    try {
      await deleteUniversityCourse(courseId);
      await Promise.all([loadUniversityData(), reloadEvents()]);
      announce('Deleted university course');
    } catch (err) {
      announce(
        errorMessage(err, 'Could not delete university course'),
      );
      throw err;
    }
  };

  const handleCreateUniversityActivity = async (
    courseId: string,
    input: CreateActivityInput,
  ) => {
    await createUniversityActivity(courseId, input);
    await loadUniversityData();
    announce('Added course activity');
  };

  const handleUpdateUniversityActivity = async (
    activityId: string,
    input: UpdateActivityInput,
  ) => {
    await updateUniversityActivity(activityId, input);
    await loadUniversityData();
    announce('Updated course activity');
  };

  const handleDeleteUniversityActivity = async (activityId: string) => {
    try {
      await deleteUniversityActivity(activityId);
      await Promise.all([loadUniversityData(), reloadEvents()]);
      announce('Removed course activity');
    } catch (err) {
      announce(
        errorMessage(err, 'Could not remove course activity'),
      );
      throw err;
    }
  };

  const handleCreateUniversityItem = async (
    activityId: string,
    input: CreateActivityItemInput,
  ) => {
    const created = await createUniversityItem(activityId, input);
    await Promise.all([
      loadUniversityData(),
      created.calendarEventId ? reloadEvents() : Promise.resolve(),
    ]);
    announce(`Added: ${created.title}`);
  };

  const handleUpdateUniversityItem = async (
    itemId: string,
    input: UpdateActivityItemInput,
  ) => {
    const updated = await updateUniversityItem(itemId, input);
    await Promise.all([loadUniversityData(), reloadEvents()]);
    announce(`Updated: ${updated.title}`);
  };

  const handleUpdateUniversityCourseGrading = async (
    courseId: string,
    input: UpdateCourseGradingInput,
  ) => {
    const updated = await updateUniversityCourseGrading(courseId, input);
    setUniversityCourses((prev) =>
      prev.map((course) => (course.id === updated.id ? updated : course)),
    );
    announce('Updated course grading');
  };

  const handleUpdateUniversityItemGrade = async (
    itemId: string,
    input: UpdateItemGradeInput,
  ) => {
    const result = await updateUniversityItemGrade(itemId, input);
    setUniversityCourses((prev) =>
      prev.map((course) => {
        if (course.id !== result.item.courseId) return course;
        return {
          ...course,
          gradeSummary: result.gradeSummary,
          activities: course.activities.map((act) => {
            if (act.id !== result.item.activityId) return act;
            return {
              ...act,
              items: act.items.map((it) =>
                it.id === result.item.id ? result.item : it,
              ),
            };
          }),
        };
      }),
    );
    announce(`Updated grade for ${result.item.title}`);
  };

  const handleUpdateUniversityItemAttendance = async (
    itemId: string,
    status: UniversityAttendanceStatus,
  ) => {
    try {
      const result = await updateUniversityItemAttendance(itemId, status);
      setUniversityCourses((prev) =>
        prev.map((course) => {
          if (course.id !== result.item.courseId) return course;
          return {
            ...course,
            gradeSummary: result.gradeSummary ?? course.gradeSummary,
            activities: course.activities.map((act) => {
              if (act.id !== result.item.activityId) return act;
              return {
                ...act,
                attendance: result.attendance,
                items: act.items.map((it) =>
                  it.id === result.item.id ? result.item : it,
                ),
              };
            }),
          };
        }),
      );
    } catch (err) {
      announce(
        errorMessage(err, 'Could not update attendance'),
      );
      throw err;
    }
  };

  const handleUpdateUniversityItemCompletion = async (
    itemId: string,
    isCompleted: boolean,
  ) => {
    try {
      const updated = await updateUniversityItemCompletion(itemId, isCompleted);
      setUniversityCourses((prev) =>
        prev.map((course) => {
          if (course.id !== updated.courseId) return course;
          return {
            ...course,
            activities: course.activities.map((act) => {
              if (act.id !== updated.activityId) return act;
              return {
                ...act,
                items: act.items.map((it) =>
                  it.id === updated.id ? updated : it,
                ),
              };
            }),
          };
        }),
      );
    } catch (err) {
      announce(
        errorMessage(err, 'Could not update completion'),
      );
      throw err;
    }
  };

  const handleDeleteUniversityItem = async (itemId: string) => {
    try {
      await deleteUniversityItem(itemId);
      await Promise.all([loadUniversityData(), reloadEvents()]);
      announce('Removed item');
    } catch (err) {
      announce(errorMessage(err, 'Could not remove item'));
      throw err;
    }
  };

  const handleGenerateUniversitySeries = async (
    activityId: string,
    input: GenerateSeriesInput,
  ) => {
    const res = await generateUniversitySeries(activityId, input);
    await Promise.all([loadUniversityData(), reloadEvents()]);
    announce(`Generated ${res.createdItems.length} scheduled sessions`);
  };

  const handleImportIcs = async (file: File, targetCalendarId: string) => {
    const summary =
      targetCalendarId === 'new'
        ? await importIcsAsNewCalendar(file)
        : await importIcsToCalendar(targetCalendarId, file);
    await loadCalendarData();
    const parts = [`${summary.importedCount} imported`];
    if (summary.updatedCount > 0) parts.push(`${summary.updatedCount} updated`);
    if (summary.skippedCount > 0) parts.push(`${summary.skippedCount} skipped`);
    announce(`Imported into "${summary.calendar.name}" (${parts.join(', ')})`);
  };

  const handleExportIcs = async (calendar: UserCalendar) => {
    try {
      await downloadCalendarIcs(calendar.id, calendar.name);
      announce(`Exported "${calendar.name}.ics"`);
    } catch {
      announce('Could not export calendar');
    }
  };

  const handleCapture = ({
    kind,
    text,
    time,
  }: {
    kind: CaptureKind;
    text: string;
    time?: string;
  }) => {
    const targetDateKey = selectedDateKeyRef.current;
    if (kind === 'task') {
      void createDailyCheckItem(targetDateKey, { title: text })
        .then((created) => {
          if (selectedDateKeyRef.current === targetDateKey) {
            setDayItems((prev) => [...prev, created]);
          }
          announce(
            `Added task for ${
              targetDateKey === todayKey
                ? 'Today'
                : formatShortDate(parseDateKey(targetDateKey))
            }`,
          );
        })
        .catch((err) => {
          announce(errorMessage(err, 'Could not add task'));
        });
    } else {
      const startIso = localDateTimeToIso(targetDateKey, time || '15:30');
      const endIso = new Date(new Date(startIso).getTime() + 30 * 60_000).toISOString();
      void createEvent({
        title: text,
        startAt: startIso,
        endAt: endIso,
        isAllDay: false,
        source: 'Quick Capture',
      })
        .then((created) => {
          setEvents((prev) => [...prev, created]);
          if (eventOccursOnDateKey(created, todayKey)) {
            setTodayEvents((prev) => [...prev, created]);
          }
          announce(
            `Scheduled "${text}" for ${formatShortDate(parseDateKey(targetDateKey))}`,
          );
        })
        .catch(() => {
          announce('Could not schedule event');
        });
    }
  };

  const handleToggleDailyItem = async (item: DailyCheckItem) => {
    try {
      const updated = await updateDailyCheckItem(item.id, {
        isCompleted: !item.isCompleted,
      });
      setDayItems((prev) =>
        prev.map((row) => (row.id === updated.id ? updated : row)),
      );
    } catch (err) {
      announce(errorMessage(err, 'Could not update task'));
      throw err;
    }
  };

  const handleEditDailyItemTitle = async (
    item: DailyCheckItem,
    title: string,
  ) => {
    try {
      const updated = await updateDailyCheckItem(item.id, { title });
      setDayItems((prev) =>
        prev.map((row) => (row.id === updated.id ? updated : row)),
      );
      announce('Updated task');
    } catch (err) {
      announce(errorMessage(err, 'Could not update task'));
      throw err;
    }
  };

  const handleMoveDailyItemToNextDay = async (item: DailyCheckItem) => {
    const nextDateKey = shiftDateKey(item.date, 1);
    try {
      await updateDailyCheckItem(item.id, { date: nextDateKey });
      setDayItems((prev) => prev.filter((row) => row.id !== item.id));
      announce(
        `Moved "${item.title}" to ${formatShortDate(parseDateKey(nextDateKey))}`,
      );
    } catch (err) {
      announce(errorMessage(err, 'Could not move task'));
      throw err;
    }
  };

  const handleDeleteDailyItem = async (item: DailyCheckItem) => {
    try {
      await deleteDailyCheckItem(item.id);
      setDayItems((prev) => prev.filter((row) => row.id !== item.id));
      announce('Removed task');
    } catch (err) {
      announce(errorMessage(err, 'Could not remove task'));
      throw err;
    }
  };

  const handleSaveDailyNote = useCallback(
    async (
      dateKey: string,
      content: string,
      options?: { background?: boolean },
    ) => {
      const savePromise = (async () => {
        try {
          const res = await upsertDailyNote(dateKey, content);
          if (selectedDateKeyRef.current === dateKey) {
            setDayNote(res.note);
          }
        } catch (err) {
          if (options?.background) {
            announce(
              `Could not save note for ${formatShortDate(parseDateKey(dateKey))}`,
            );
          }
          throw err;
        }
      })();

      pendingNoteSavesRef.current.set(dateKey, savePromise);
      try {
        await savePromise;
      } finally {
        if (pendingNoteSavesRef.current.get(dateKey) === savePromise) {
          pendingNoteSavesRef.current.delete(dateKey);
        }
      }
    },
    [announce],
  );

  const handleExportData = () => {
    if (!profile) return;
    const archive = {
      exportedAt: new Date().toISOString(),
      profile: {
        ...profile,
        avatarDataUrl: profile.avatarDataUrl ? '[embedded image]' : null,
      },
      preferences,
      calendars,
      events,
      selectedDay: {
        date: selectedDateKey,
        checklistItems: dayItems,
        note: dayNote,
      },
      universityCourses,
    };
    const blob = new Blob([JSON.stringify(archive, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `atrium-export-${todayKey}.json`;
    link.click();
    URL.revokeObjectURL(url);
    announce('Exported Atrium JSON archive');
  };

  if (authBooting) {
    return <AuthLoadingBadge />;
  }

  if (!profile) {
    return (
      <AuthScreen
        initialized={initialized}
        initialInviteCode={initialInviteCode}
        apiState={apiState}
        apiLabel={apiLabel}
        theme={theme}
        sessionNotice={sessionExpiredNotice ?? undefined}
        onCycleTheme={cycleTheme}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const visibleCalIds = new Set(calendars.filter((c) => c.isVisible).map((c) => c.id));
  const openTaskCount = dayItems.filter((t) => !t.isCompleted).length;
  const completedTaskCount = dayItems.length - openTaskCount;
  const selectedDayEventsSource =
    selectedDateKey === todayKey && todayEvents.length > 0 ? todayEvents : events;
  const selectedDayEventCount = selectedDayEventsSource.filter(
    (e) => visibleCalIds.has(e.calendarId) && eventOccursOnDateKey(e, selectedDateKey),
  ).length;

  const commands: CommandItem[] = [
    {
      id: 'cmd-dashboard',
      label: 'Go to Day Tracker',
      hint: 'Day',
      group: 'Navigation',
      onSelect: () => navigateTo('dashboard'),
    },
    {
      id: 'cmd-prev-day',
      label: 'Previous Day',
      hint: '[ or Alt+←',
      group: 'Day Tracker',
      onSelect: () => {
        navigateTo('dashboard');
        shiftSelectedDay(-1);
      },
    },
    {
      id: 'cmd-next-day',
      label: 'Next Day',
      hint: '] or Alt+→',
      group: 'Day Tracker',
      onSelect: () => {
        navigateTo('dashboard');
        shiftSelectedDay(1);
      },
    },
    {
      id: 'cmd-university',
      label: 'Open University Courses & Calendar',
      hint: `${universityCourses.filter((c) => c.status === 'active').length} courses`,
      group: 'Navigation',
      onSelect: () => openUniversityView(),
    },
    {
      id: 'cmd-learning',
      label: 'Go to Learning',
      keywords: ['structured learning', 'curriculums', 'self-paced', 'roadmap'],
      hint: `${learningCurriculums.filter((c) => c.status === 'active').length} curriculums`,
      group: 'Navigation',
      onSelect: () => openLearningView(undefined, 'curriculums'),
    },
    {
      id: 'cmd-learning-review',
      label: 'Review Queue',
      keywords: ['spaced repetition', 'due reviews', 'weak topics', 'learning'],
      hint: 'Due & Weak',
      group: 'Navigation',
      onSelect: () => openLearningView(undefined, 'review'),
    },
    {
      id: 'cmd-learn-sessions',
      label: 'Learn Sessions',
      keywords: ['learn mode', 'textbook', 'tutor', 'resume', 'learning'],
      hint: 'Archive',
      group: 'Navigation',
      onSelect: () => openLearningView(undefined, 'sessions'),
    },
    {
      id: 'cmd-knowledge-map',
      label: 'Open Knowledge Map',
      keywords: ['concepts', 'graph', 'mind map', 'connections', 'knowledge'],
      hint: 'Graph',
      group: 'Navigation',
      onSelect: () => openLearningView(undefined, 'graph'),
    },
    {
      id: 'cmd-learn-start',
      label: 'Start Learn Session',
      keywords: ['learn mode', 'textbook', 'tutor', 'diagnostic', 'study'],
      hint: 'Split-View',
      group: 'Learning',
      onSelect: () => handleOpenLearnPicker(),
    },
    {
      id: 'cmd-notes',
      label: 'Open Markdown Notes Editor',
      hint: 'Notes',
      group: 'Navigation',
      onSelect: () => navigateTo('notes'),
    },
    {
      id: 'cmd-account',
      label: 'Open Account & Settings',
      hint: 'Profile & Security',
      group: 'Navigation',
      onSelect: () => navigateTo('account'),
    },
    {
      id: 'cmd-capture',
      label: 'Focus Quick Capture',
      hint: 'Day',
      group: 'Navigation',
      onSelect: () => {
        navigateTo('dashboard');
        requestAnimationFrame(() => quickCaptureRef.current?.focus());
      },
    },
    {
      id: 'cmd-calendar',
      label: 'Open Expanded Calendar',
      hint: 'Month View',
      group: 'Calendar',
      onSelect: () => {
        navigateTo('dashboard');
        setIsCalendarExpanded(true);
      },
    },
    {
      id: 'cmd-today',
      label: 'Jump to Today',
      hint: `T · ${formatShortDate(today)}`,
      group: 'Day Tracker',
      onSelect: () => {
        navigateTo('dashboard');
        selectDay(todayKey, true);
        announce('Jumped to today');
      },
    },
    {
      id: 'cmd-theme',
      label: `Switch Color Theme (currently ${theme})`,
      hint: 'Appearance',
      group: 'Preferences',
      onSelect: cycleTheme,
    },
    {
      id: 'cmd-health',
      label: 'Refresh Local API Health',
      hint: '/api/health',
      group: 'System',
      onSelect: () => {
        refreshHealth();
        announce('Refreshing local API status');
      },
    },
    {
      id: 'cmd-signout',
      label: 'Sign out of Atrium',
      hint: 'Session',
      group: 'Account',
      onSelect: () => void handleSignOut(),
    },
  ];

  const selectedDate = parseDateKey(selectedDateKey);
  const selectedDateFormatted = formatLongDate(selectedDate);
  const isViewingToday = selectedDateKey === todayKey;
  const relativeDayLabel = getRelativeDayLabel(selectedDateKey, todayKey);
  const selectedDateLabel = isViewingToday
    ? 'Today'
    : formatShortDate(selectedDate);

  const greetingText = `${getGreeting(today)}, ${profile.displayName || profile.username}`;
  const userDisplayName = profile.displayName || profile.username;
  const userInitials = userDisplayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'A';

  const accountPageNode = (
    <AccountPage
      profile={profile}
      preferences={preferences}
      aiConfig={aiConfig}
      voiceConfig={voiceConfig}
      theme={theme}
      agentTokens={agentTokens}
      sessions={sessions}
      invites={invites}
      members={members}
      apiState={apiState}
      apiLabel={apiLabel}
      lastChecked={lastChecked}
      onBackToDashboard={() => {
        setIsMobileAccountOpen(false);
        navigateTo('dashboard');
      }}
      onUpdateProfile={handleUpdateProfile}
      onUpdatePreferences={handleUpdatePreferences}
      onAiConfigChange={handleAiConfigChange}
      onVoiceConfigChange={setVoiceConfig}
      onSetTheme={setTheme}
      onChangePassword={handleChangePassword}
      onCreateToken={handleCreateToken}
      onRevokeToken={handleRevokeToken}
      onRevokeSession={handleRevokeSession}
      onSignOutOtherSessions={handleSignOutOtherSessions}
      onCreateInvite={handleCreateInvite}
      onRevokeInvite={handleRevokeInvite}
      onToggleMemberActive={handleToggleMemberActive}
      onDeleteMember={handleDeleteMember}
      onExportData={handleExportData}
      onSignOut={() => void handleSignOut()}
      onRefreshHealth={refreshHealth}
      onAnnounce={announce}
      onRefreshProposals={loadPendingProposals}
    />
  );

  const notesPageNode = (
    <Suspense
      fallback={
        <main className="notes-page-shell" role="status" aria-live="polite">
          <div className="notes-canvas">
            <div className="notes-loading-shell" role="status" aria-label="Loading notes">
              <div className="card notes-loading-sheet">
                <div className="notes-skeleton-kicker" />
                <div className="notes-skeleton-title" />
                <div className="notes-skeleton-divider" />
                <div className="notes-skeleton-line is-w-90" />
                <div className="notes-skeleton-line is-w-75" />
                <div className="notes-skeleton-line is-w-85" />
                <div className="notes-skeleton-line is-w-50" />
              </div>
            </div>
          </div>
        </main>
      }
    >
      <NotesPage
        key={profile.id}
        userId={profile.id}
        initialTarget={pendingNoteTarget}
        onConsumeInitialTarget={() => setPendingNoteTarget(null)}
        onJumpToUniversityCourse={(courseId) => {
          setFocusedUniversityCourseId(courseId);
          navigateTo('university');
        }}
        onJumpToLearningCurriculum={(curriculumId) =>
          openLearningView(curriculumId, 'curriculums')
        }
        theme={theme}
        voiceConfig={voiceConfig}
        explainerRefreshKey={explainerRefreshKey}
        onIterateExplainerInChat={(explainer, errorContext) =>
          void handleIterateExplainerInChat(explainer, errorContext)
        }
        onAnnounce={announce}
      />
    </Suspense>
  );

  return (
    <div
      className={`app-shell ${!isMobileViewport && isChatOpen && effectiveDesktopChatMode === 'sidecar' ? 'is-chat-sidecar-open' : ''}`}
      data-keyboard-open={isKeyboardOpen ? 'true' : undefined}
    >
      <OfflineBanner
        lastSyncedAt={offlineSyncStatus.lastSyncedAt ?? mirrorLastSyncedAt}
        pendingCount={offlineSyncStatus.pendingCount}
        conflictCount={offlineSyncStatus.conflictCount}
        syncing={offlineSyncStatus.syncing}
        onSyncNow={() => void requestOfflineSyncNow()}
      />
      {isMobileViewport ? (
        activeView === 'email' ? (
          <div className="app-view-pane email-summaries-mobile">
            <EmailSummariesPage
              todayKey={todayKey}
              onBackToDashboard={() => navigateTo('dashboard')}
              onAnnounce={announce}
            />
          </div>
        ) : (
        <MobileDepthPager
          activeIndex={mobilePageIndex}
          visitedIndices={mobileVisitedIndices}
          userInitials={userInitials}
          userDisplayName={userDisplayName}
          isAccountOpen={isMobileAccountOpen}
          onSelectIndex={handleSelectMobilePage}
          onOpenAccount={() => {
            setIsMobileAccountOpen(true);
            void loadAccountSecurityData(profile.role);
          }}
          onCloseAccount={() => setIsMobileAccountOpen(false)}
          accountOverlay={accountPageNode}
          slides={{
            calendar: (
              <>
                <CalendarCard
                  todayKey={todayKey}
                  selectedDateKey={selectedDateKey}
                  calendars={calendars}
                  events={events}
                  loading={calendarLoading}
                  isExpandedOpen={isCalendarExpanded}
                  weekStartsOn={preferences.weekStartsOn}
                  timeFormat={preferences.timeFormat}
                  onSelectDate={(nextDate) => selectDay(nextDate, true)}
                  onViewYearChange={handleViewYearChange}
                  onCreateCalendar={handleCreateCalendar}
                  onToggleCalendarVisibility={handleToggleCalendarVisibility}
                  onDeleteCalendar={handleDeleteCalendar}
                  onCreateEvent={handleCreateEvent}
                  onUpdateEvent={handleUpdateEvent}
                  onDeleteEvent={handleDeleteEvent}
                  onImportIcs={handleImportIcs}
                  onExportIcs={handleExportIcs}
                  onToggleExpanded={setIsCalendarExpanded}
                  pendingProposals={pendingProposals}
                  onApproveProposal={handleApproveProposal}
                  onRejectProposal={handleRejectProposal}
                  onOpenLinkedNote={(target) => {
                    setPendingNoteTarget(target);
                    handleSelectMobilePage(getMobilePageIndexById('notes'));
                  }}
                  pendingEventIds={pendingEventIds}
                  conflictedEventIds={conflictedEventIds}
                  onResolveConflict={(eventId) => void openConflictDialog('calendarEvent', eventId)}
                />
                <TodayTimelineCard
                  selectedDateKey={selectedDateKey}
                  selectedDateLabel={selectedDateLabel}
                  isToday={isViewingToday}
                  nowMs={nowMs}
                  calendars={calendars}
                  events={events}
                  timeFormat={preferences.timeFormat}
                  onOpenCalendarExpanded={() => setIsCalendarExpanded(true)}
                  onOpenLinkedNote={(target) => {
                    setPendingNoteTarget(target);
                    handleSelectMobilePage(getMobilePageIndexById('notes'));
                  }}
                />
              </>
            ),
            today: (
              <>
                <header
                  className="stream-header bento-header"
                  data-daylight={
                    new Date().getHours() >= 6 && new Date().getHours() < 12
                      ? 'morning'
                      : new Date().getHours() >= 12 && new Date().getHours() < 18
                        ? 'afternoon'
                        : 'evening'
                  }
                >
                  <div className="bento-header-top mobile-today-header-row">
                    <div className="stream-header-titles">
                      <p className="kicker">{greetingText}</p>
                      <h1 className="stream-greeting">
                        {selectedDateFormatted}
                        {relativeDayLabel ? ` · ${relativeDayLabel}` : ''}
                      </h1>
                    </div>
                    <TodayProgressRing
                      completed={
                        dayLoadedDateKey === selectedDateKey
                          ? dayItems.filter((item) => item.isCompleted).length
                          : 0
                      }
                      total={
                        dayLoadedDateKey === selectedDateKey ? dayItems.length : 0
                      }
                    />
                  </div>
                </header>
                <QuickCapture
                  inputRef={quickCaptureRef}
                  selectedDateLabel={selectedDateLabel}
                  timeFormat={preferences.timeFormat}
                  onCapture={handleCapture}
                />
                <ChecklistCard
                  dateLabel={selectedDateLabel}
                  isToday={isViewingToday}
                  items={dayLoadedDateKey === selectedDateKey ? dayItems : []}
                  loading={dayLoading || dayLoadedDateKey !== selectedDateKey}
                  onToggleItem={handleToggleDailyItem}
                  onEditItemTitle={handleEditDailyItemTitle}
                  onMoveItemToNextDay={handleMoveDailyItemToNextDay}
                  onDeleteItem={handleDeleteDailyItem}
                />
                <DailyNoteCard
                  dateKey={selectedDateKey}
                  dateLabel={selectedDateLabel}
                  initialContent={
                    dayNote?.date === selectedDateKey ? dayNote.content : ''
                  }
                  loading={dayLoading || dayLoadedDateKey !== selectedDateKey}
                  loadError={dayLoadError}
                  onRetryLoad={() => void loadDayData(selectedDateKey)}
                  onOpenInNotes={(dateKey) => {
                    setPendingNoteTarget({ kind: 'daily', dailyDate: dateKey });
                    handleSelectMobilePage(getMobilePageIndexById('notes'));
                  }}
                  onOpenWikilink={(target, section) => {
                    setPendingNoteTarget({ kind: 'wikilink', target, section });
                    handleSelectMobilePage(getMobilePageIndexById('notes'));
                  }}
                  onSaveNote={handleSaveDailyNote}
                />
                <StudyNextCard
                  refreshKey={learningRefreshKey + quizRefreshKey + flashcardRefreshKey}
                  onOpenUniversityItem={(courseId, itemId) =>
                    openUniversityView(courseId, itemId)
                  }
                  onOpenLearningTopic={(curriculumId) =>
                    openLearningView(curriculumId, 'curriculums')
                  }
                  onOpenReviewQueue={() => openLearningView(undefined, 'review')}
                  onStartLearn={(scope, title, autoPrompt) =>
                    void handleStartLearnDirect(scope, title, autoPrompt)
                  }
                  onLaunchQuiz={(quizId) =>
                    void studyLauncher.launchQuiz(quizId)
                  }
                  onLaunchFlashcardDeck={(deckId) =>
                    void studyLauncher.launchFlashcardDeck(deckId)
                  }
                  onAnnounce={announce}
                />
                <AgentProposalsCard
                  proposals={pendingProposals}
                  loading={proposalsLoading}
                  loadError={proposalsLoadError}
                  onRetry={loadPendingProposals}
                  onApprove={handleApproveProposal}
                  onReject={handleRejectProposal}
                />
              </>
            ),
            email: (
              <div className="email-summaries-mobile">
                <EmailSummariesPage
                  todayKey={todayKey}
                  onBackToDashboard={() =>
                    handleSelectMobilePage(DEFAULT_MOBILE_PAGE_INDEX)
                  }
                  onAnnounce={announce}
                />
              </div>
            ),
            notes: (
              <div className="mobile-notes-slide-wrap">
                <div className="mobile-notes-daily-bar">
                  <button
                    type="button"
                    className="mobile-notes-daily-pill"
                    onClick={() =>
                      setPendingNoteTarget({ kind: 'daily', dailyDate: todayKey })
                    }
                  >
                    Go to Daily
                  </button>
                </div>
                <div className="mobile-notes-slide-body">{notesPageNode}</div>
              </div>
            ),
            uni: (
              <UniversityPage
                todayKey={todayKey}
                selectedDateKey={selectedDateKey}
                calendar={universityCalendar}
                semesters={universitySemesters}
                courses={universityCourses}
                loading={universityLoading}
                initialCourseId={focusedUniversityCourseId}
                initialFocusItemId={focusedUniversityItemId}
                weekStartsOn={preferences.weekStartsOn}
                timeFormat={preferences.timeFormat}
                onBackToDashboard={() => handleSelectMobilePage(DEFAULT_MOBILE_PAGE_INDEX)}
                onSelectDate={(nextDate) => selectDay(nextDate, false)}
                pendingProposals={pendingProposals}
                onApproveProposal={handleApproveProposal}
                onRejectProposal={handleRejectProposal}
                onCreateCourse={handleCreateUniversityCourse}
                onUpdateCourse={handleUpdateUniversityCourse}
                onUpdateCourseGrading={handleUpdateUniversityCourseGrading}
                onDeleteCourse={handleDeleteUniversityCourse}
                onCreateActivity={handleCreateUniversityActivity}
                onUpdateActivity={handleUpdateUniversityActivity}
                onDeleteActivity={handleDeleteUniversityActivity}
                onCreateItem={handleCreateUniversityItem}
                onUpdateItem={handleUpdateUniversityItem}
                onUpdateItemGrade={handleUpdateUniversityItemGrade}
                onUpdateItemAttendance={handleUpdateUniversityItemAttendance}
                onUpdateItemCompletion={handleUpdateUniversityItemCompletion}
                onDeleteItem={handleDeleteUniversityItem}
                onGenerateSeries={handleGenerateUniversitySeries}
                onToggleCalendarVisibility={handleToggleCalendarVisibility}
                onExportIcs={handleExportIcs}
                onOpenLinkedNote={(target) => {
                  setPendingNoteTarget(target);
                  handleSelectMobilePage(getMobilePageIndexById('notes'));
                }}
                onAskAboutCourse={handleOpenCourseChat}
                notesRefreshKey={notesRefreshKey}
                isAiConfigured={isAiConfigured}
                studyGuideJobs={studyGuideJobs}
                onGenerateStudyGuide={(course, activity, item) =>
                  void handleGenerateStudyGuide(course, activity, item)
                }
                onOpenStudyGuideThread={(itemId) =>
                  void handleOpenStudyGuideThread(itemId)
                }
                quizRefreshKey={quizRefreshKey}
                quizJobs={quizJobs}
                onGenerateQuiz={(course, activity, item, opts) =>
                  void handleGenerateQuiz(course, activity, item, opts)
                }
                onOpenQuizThread={(jobKey) => void handleOpenQuizThread(jobKey)}
                onLaunchQuiz={(quizId) => void studyLauncher.launchQuiz(quizId)}
                flashcardRefreshKey={flashcardRefreshKey}
                flashcardJobs={flashcardJobs}
                onGenerateFlashcards={(course, activity, item, opts) =>
                  void handleGenerateFlashcards(course, activity, item, opts)
                }
                onOpenFlashcardThread={(jobKey) =>
                  void handleOpenFlashcardThread(jobKey)
                }
                onLaunchFlashcardDeck={(deckId) =>
                  void studyLauncher.launchFlashcardDeck(deckId)
                }
                theme={theme}
                explainerRefreshKey={explainerRefreshKey}
                explainerJobs={explainerJobs}
                onGenerateExplainer={(course, activity, item, opts) =>
                  void handleGenerateExplainer(course, activity, item, opts)
                }
                onOpenExplainerThread={(jobKey) =>
                  void handleOpenExplainerThread(jobKey)
                }
                onIterateExplainerInChat={(explainer, errorContext) =>
                  void handleIterateExplainerInChat(explainer, errorContext)
                }
                learnSessionsRefreshKey={learnSessionsRefreshKey}
                onStartLearn={(scope, title, autoPrompt) =>
                  void handleStartLearnDirect(scope, title, autoPrompt)
                }
                onOpenLearnSession={(sessionId) => handleOpenLearnSession(sessionId)}
                onAnnounce={announce}
              />
            ),
            learning: (
              <LearningPage
                curriculums={learningCurriculums}
                loading={learningLoading}
                initialCurriculumId={focusedLearningCurriculumId}
                initialConceptId={focusedGraphConceptId}
                initialTab={learningSubTab}
                refreshKey={learningRefreshKey}
                learnSessionsRefreshKey={learnSessionsRefreshKey}
                notesRefreshKey={notesRefreshKey}
                quizRefreshKey={quizRefreshKey}
                flashcardRefreshKey={flashcardRefreshKey}
                explainerRefreshKey={explainerRefreshKey}
                isAiConfigured={isAiConfigured}
                theme={theme}
                quizJobs={quizJobs}
                flashcardJobs={flashcardJobs}
                explainerJobs={explainerJobs}
                onRefreshCurriculums={loadLearningCurriculums}
                onConsumeInitialCurriculumId={handleConsumeInitialLearningCurriculumId}
                onConsumeInitialConceptId={handleConsumeInitialGraphConceptId}
                onTabChange={(nextTab) => setLearningSubTab(nextTab)}
                onBackToDashboard={() => handleSelectMobilePage(DEFAULT_MOBILE_PAGE_INDEX)}
                onGenerateWithAi={(topicHint) =>
                  handleOpenLearningChat(buildCurriculumBuilderPrompt(topicHint))
                }
                onAskAboutCurriculum={(curriculum) =>
                  handleOpenLearningChat(
                    [
                      `Let's study the curriculum "${curriculum.title}" (learningCurriculumId: ${curriculum.id}).`,
                      'Use `get_curriculum` and `search_knowledge` to inspect the roadmap, prerequisites, and notes, and help me review or update the curriculum.',
                    ].join('\n'),
                  )
                }
                onGenerateExplainer={(curriculum, topic, opts) =>
                  void handleGenerateLearningExplainer(curriculum, topic, opts)
                }
                onOpenExplainerThread={(jobKey) =>
                  void handleOpenExplainerThread(jobKey)
                }
                onIterateExplainerInChat={(explainer, errorContext) =>
                  void handleIterateExplainerInChat(explainer, errorContext)
                }
                onGenerateQuiz={(curriculum, topic, opts) =>
                  void handleGenerateLearningQuiz(curriculum, topic, opts)
                }
                onGenerateFlashcards={(curriculum, topic, opts) =>
                  void handleGenerateLearningFlashcards(curriculum, topic, opts)
                }
                onOpenQuizThread={(jobKey) => void handleOpenQuizThread(jobKey)}
                onOpenFlashcardThread={(jobKey) =>
                  void handleOpenFlashcardThread(jobKey)
                }
                onOpenLinkedNote={(target) => {
                  setPendingNoteTarget(target);
                  handleSelectMobilePage(getMobilePageIndexById('notes'));
                }}
                onOpenUniversityCourse={(courseId) => openUniversityView(courseId)}
                onOpenNote={(noteId) => {
                  setPendingNoteTarget({ kind: 'note_id', noteId });
                  handleSelectMobilePage(getMobilePageIndexById('notes'));
                }}
                onOpenCurriculum={(curriculumId) =>
                  openLearningView(curriculumId, 'curriculums')
                }
                onAddToTodayChecklist={handleAddReviewToChecklist}
                onScheduleReview={handleScheduleReview}
                onStartLearn={(scope, title, autoPrompt) =>
                  void handleStartLearnDirect(scope, title, autoPrompt)
                }
                onOpenLearnSession={(sessionId) => handleOpenLearnSession(sessionId)}
                onOpenLearnPicker={(initialScope) =>
                  handleOpenLearnPicker(initialScope)
                }
                onLaunchQuiz={(quizId) => void studyLauncher.launchQuiz(quizId)}
                onLaunchFlashcardDeck={(deckId) =>
                  void studyLauncher.launchFlashcardDeck(deckId)
                }
                onAnnounce={announce}
              />
            ),
            ai: (
              <ChatSidebar
                isOpen={true}
                mode="sidecar"
                isMobile
                isFullscreen={false}
                scope={chatScope}
                isConfigured={isAiConfigured}
                modelLabel={
                  aiConfig?.models.find((m) => m.id === selectedChatModelId)?.displayName ??
                  preferences.aiModel
                }
                models={aiConfig?.models ?? []}
                selectedModelId={selectedChatModelId}
                defaultVisionModelId={aiConfig?.defaultVisionModelId ?? null}
                enableWebSearch={chatEnableWebSearch}
                allowWriteTools={chatAllowWriteTools}
                enableEmailRead={chatEnableEmailRead}
                messages={chatMessages}
                threads={chatThreads}
                activeThreadId={activeChatThreadId}
                loadingThread={loadingChatThread}
                streaming={chatStreaming}
                statusText={chatStatusText}
                onClose={() => handleSelectMobilePage(DEFAULT_MOBILE_PAGE_INDEX)}
                onSelectMode={handleSelectDesktopChatMode}
                onToggleFullscreen={handleToggleChatStudio}
                onClearScope={() => {
                  setChatScope({ courseId: null });
                  setActiveChatThreadId(null);
                  setChatMessages([]);
                }}
                onNewChat={handleNewChat}
                onSelectThread={(id) => void handleSelectChatThread(id)}
                onDeleteThread={(id) => void handleDeleteChatThread(id)}
                onSelectModel={(id) => setSelectedChatModelId(id)}
                onToggleWebSearch={() => setChatEnableWebSearch((prev) => !prev)}
                onToggleWriteTools={() => setChatAllowWriteTools((prev) => !prev)}
                onToggleEmailRead={() => setChatEnableEmailRead((prev) => !prev)}
                onSend={(prompt, attachments) => void handleSendChat(prompt, attachments)}
                onStop={handleStopChat}
                onOpenSettings={() => {
                  setIsMobileAccountOpen(true);
                  void loadAccountSecurityData(profile.role);
                }}
                onOpenNote={(noteId) => {
                  setPendingNoteTarget({ kind: 'note_id', noteId });
                  handleSelectMobilePage(getMobilePageIndexById('notes'));
                }}
                theme={theme}
                voiceConfig={voiceConfig}
                prefillDraft={chatPrefillDraft}
                onOpenLearnPicker={(initialScope) => handleOpenLearnPicker(initialScope)}
              />
            ),
          }}
        />
        )
      ) : (
      <>
      <TopBar
        activeView={activeView}
        profile={profile}
        theme={theme}
        mobileTitle="Today"
        showMobileBack={activeView === 'account'}
        onMobileBack={() => navigateTo('dashboard')}
        isChatOpen={isChatOpen}
        onToggleChat={() => setIsChatOpen((prev) => !prev)}
        onCycleTheme={cycleTheme}
        onOpenCommandPalette={() => setIsCommandOpen(true)}
        onNavigate={navigateTo}
        onSignOut={() => void handleSignOut()}
      />

      <div
        ref={viewPaneRef}
        className={`app-view-pane ${activeView === 'notes' ? 'is-fixed-pane' : ''}`}
      >
        <div
          key={activeView}
          className={`app-view-stage ${viewSwipeDir ? `is-swipe-${viewSwipeDir}` : ''}`}
        >
        {activeView === 'account' ? (
          <AccountPage
            profile={profile}
            preferences={preferences}
            aiConfig={aiConfig}
            voiceConfig={voiceConfig}
            theme={theme}
            agentTokens={agentTokens}
            sessions={sessions}
            invites={invites}
            members={members}
            apiState={apiState}
            apiLabel={apiLabel}
            lastChecked={lastChecked}
            onBackToDashboard={() => navigateTo('dashboard')}
            onUpdateProfile={handleUpdateProfile}
            onUpdatePreferences={handleUpdatePreferences}
            onAiConfigChange={handleAiConfigChange}
            onVoiceConfigChange={setVoiceConfig}
            onSetTheme={setTheme}
            onChangePassword={handleChangePassword}
            onCreateToken={handleCreateToken}
            onRevokeToken={handleRevokeToken}
            onRevokeSession={handleRevokeSession}
            onSignOutOtherSessions={handleSignOutOtherSessions}
            onCreateInvite={handleCreateInvite}
            onRevokeInvite={handleRevokeInvite}
            onToggleMemberActive={handleToggleMemberActive}
            onDeleteMember={handleDeleteMember}
            onExportData={handleExportData}
            onSignOut={() => void handleSignOut()}
            onRefreshHealth={refreshHealth}
            onAnnounce={announce}
            onRefreshProposals={loadPendingProposals}
          />
        ) : activeView === 'university' ? (
          <UniversityPage
            todayKey={todayKey}
            selectedDateKey={selectedDateKey}
            calendar={universityCalendar}
            semesters={universitySemesters}
            courses={universityCourses}
            loading={universityLoading}
            initialCourseId={focusedUniversityCourseId}
            initialFocusItemId={focusedUniversityItemId}
            weekStartsOn={preferences.weekStartsOn}
            timeFormat={preferences.timeFormat}
            onBackToDashboard={() => navigateTo('dashboard')}
            onSelectDate={(nextDate) => selectDay(nextDate, false)}
            pendingProposals={pendingProposals}
            onApproveProposal={handleApproveProposal}
            onRejectProposal={handleRejectProposal}
            onCreateCourse={handleCreateUniversityCourse}
            onUpdateCourse={handleUpdateUniversityCourse}
            onUpdateCourseGrading={handleUpdateUniversityCourseGrading}
            onDeleteCourse={handleDeleteUniversityCourse}
            onCreateActivity={handleCreateUniversityActivity}
            onUpdateActivity={handleUpdateUniversityActivity}
            onDeleteActivity={handleDeleteUniversityActivity}
            onCreateItem={handleCreateUniversityItem}
            onUpdateItem={handleUpdateUniversityItem}
            onUpdateItemGrade={handleUpdateUniversityItemGrade}
            onUpdateItemAttendance={handleUpdateUniversityItemAttendance}
            onUpdateItemCompletion={handleUpdateUniversityItemCompletion}
            onDeleteItem={handleDeleteUniversityItem}
            onGenerateSeries={handleGenerateUniversitySeries}
            onToggleCalendarVisibility={handleToggleCalendarVisibility}
            onExportIcs={handleExportIcs}
            onOpenLinkedNote={(target) => {
              setPendingNoteTarget(target);
              navigateTo('notes');
            }}
            onAskAboutCourse={handleOpenCourseChat}
            notesRefreshKey={notesRefreshKey}
            isAiConfigured={isAiConfigured}
            studyGuideJobs={studyGuideJobs}
            onGenerateStudyGuide={(course, activity, item) =>
              void handleGenerateStudyGuide(course, activity, item)
            }
            onOpenStudyGuideThread={(itemId) =>
              void handleOpenStudyGuideThread(itemId)
            }
            quizRefreshKey={quizRefreshKey}
            quizJobs={quizJobs}
            onGenerateQuiz={(course, activity, item, opts) =>
              void handleGenerateQuiz(course, activity, item, opts)
            }
            onOpenQuizThread={(jobKey) => void handleOpenQuizThread(jobKey)}
            onLaunchQuiz={(quizId) => void studyLauncher.launchQuiz(quizId)}
            flashcardRefreshKey={flashcardRefreshKey}
            flashcardJobs={flashcardJobs}
            onGenerateFlashcards={(course, activity, item, opts) =>
              void handleGenerateFlashcards(course, activity, item, opts)
            }
            onOpenFlashcardThread={(jobKey) =>
              void handleOpenFlashcardThread(jobKey)
            }
            onLaunchFlashcardDeck={(deckId) =>
              void studyLauncher.launchFlashcardDeck(deckId)
            }
            theme={theme}
            explainerRefreshKey={explainerRefreshKey}
            explainerJobs={explainerJobs}
            onGenerateExplainer={(course, activity, item, opts) =>
              void handleGenerateExplainer(course, activity, item, opts)
            }
            onOpenExplainerThread={(jobKey) =>
              void handleOpenExplainerThread(jobKey)
            }
            onIterateExplainerInChat={(explainer, errorContext) =>
              void handleIterateExplainerInChat(explainer, errorContext)
            }
            learnSessionsRefreshKey={learnSessionsRefreshKey}
            onStartLearn={(scope, title, autoPrompt) =>
              void handleStartLearnDirect(scope, title, autoPrompt)
            }
            onOpenLearnSession={(sessionId) => handleOpenLearnSession(sessionId)}
            onAnnounce={announce}
          />
        ) : activeView === 'learning' ? (
          <LearningPage
            curriculums={learningCurriculums}
            loading={learningLoading}
            initialCurriculumId={focusedLearningCurriculumId}
            initialConceptId={focusedGraphConceptId}
            initialTab={learningSubTab}
            refreshKey={learningRefreshKey}
            learnSessionsRefreshKey={learnSessionsRefreshKey}
            notesRefreshKey={notesRefreshKey}
            quizRefreshKey={quizRefreshKey}
            flashcardRefreshKey={flashcardRefreshKey}
            explainerRefreshKey={explainerRefreshKey}
            isAiConfigured={isAiConfigured}
            theme={theme}
            quizJobs={quizJobs}
            flashcardJobs={flashcardJobs}
            explainerJobs={explainerJobs}
            onRefreshCurriculums={loadLearningCurriculums}
            onConsumeInitialCurriculumId={handleConsumeInitialLearningCurriculumId}
            onConsumeInitialConceptId={handleConsumeInitialGraphConceptId}
            onTabChange={(nextTab) => {
              setLearningSubTab(nextTab);
              if (typeof window !== 'undefined') {
                const nextHash =
                  nextTab === 'sessions'
                    ? '#learning/sessions'
                    : nextTab === 'review'
                      ? '#learning/review'
                      : nextTab === 'graph'
                        ? '#learning/graph'
                        : '#learning';
                window.history.replaceState(
                  null,
                  '',
                  `${window.location.pathname}${nextHash}`,
                );
              }
            }}
            onBackToDashboard={() => navigateTo('dashboard')}
            onGenerateWithAi={(topicHint) =>
              handleOpenLearningChat(buildCurriculumBuilderPrompt(topicHint))
            }
            onAskAboutCurriculum={(curriculum) =>
              handleOpenLearningChat(
                [
                  `Let's study the curriculum "${curriculum.title}" (learningCurriculumId: ${curriculum.id}).`,
                  'Use `get_curriculum` and `search_knowledge` to inspect the roadmap, prerequisites, and notes, and help me review or update the curriculum.',
                ].join('\n'),
              )
            }
            onGenerateExplainer={(curriculum, topic, opts) =>
              void handleGenerateLearningExplainer(curriculum, topic, opts)
            }
            onOpenExplainerThread={(jobKey) =>
              void handleOpenExplainerThread(jobKey)
            }
            onIterateExplainerInChat={(explainer, errorContext) =>
              void handleIterateExplainerInChat(explainer, errorContext)
            }
            onGenerateQuiz={(curriculum, topic, opts) =>
              void handleGenerateLearningQuiz(curriculum, topic, opts)
            }
            onGenerateFlashcards={(curriculum, topic, opts) =>
              void handleGenerateLearningFlashcards(curriculum, topic, opts)
            }
            onOpenQuizThread={(jobKey) => void handleOpenQuizThread(jobKey)}
            onOpenFlashcardThread={(jobKey) =>
              void handleOpenFlashcardThread(jobKey)
            }
            onOpenLinkedNote={(target) => {
              setPendingNoteTarget(target);
              navigateTo('notes');
            }}
            onOpenUniversityCourse={(courseId) => openUniversityView(courseId)}
            onOpenNote={(noteId) => {
              setPendingNoteTarget({ kind: 'note_id', noteId });
              navigateTo('notes');
            }}
            onOpenCurriculum={(curriculumId) =>
              openLearningView(curriculumId, 'curriculums')
            }
            onAddToTodayChecklist={handleAddReviewToChecklist}
            onScheduleReview={handleScheduleReview}
            onStartLearn={(scope, title, autoPrompt) =>
              void handleStartLearnDirect(scope, title, autoPrompt)
            }
            onOpenLearnSession={(sessionId) => handleOpenLearnSession(sessionId)}
            onOpenLearnPicker={(initialScope) =>
              handleOpenLearnPicker(initialScope)
            }
            onLaunchQuiz={(quizId) => void studyLauncher.launchQuiz(quizId)}
            onLaunchFlashcardDeck={(deckId) =>
              void studyLauncher.launchFlashcardDeck(deckId)
            }
            onAnnounce={announce}
          />
        ) : activeView === 'notes' ? (
          <Suspense
            fallback={
              <main
                className="notes-page-shell"
                role="status"
                aria-live="polite"
              >
                <div className="notes-canvas">
                  <div className="notes-loading-shell" role="status" aria-label="Loading notes">
              <div className="card notes-loading-sheet">
                <div className="notes-skeleton-kicker" />
                <div className="notes-skeleton-title" />
                <div className="notes-skeleton-divider" />
                <div className="notes-skeleton-line is-w-90" />
                <div className="notes-skeleton-line is-w-75" />
                <div className="notes-skeleton-line is-w-85" />
                <div className="notes-skeleton-line is-w-50" />
              </div>
            </div>
                </div>
              </main>
            }
          >
            <NotesPage
              key={profile.id}
              userId={profile.id}
              initialTarget={pendingNoteTarget}
              onConsumeInitialTarget={() => setPendingNoteTarget(null)}
              onJumpToUniversityCourse={(courseId) => {
                setFocusedUniversityCourseId(courseId);
                navigateTo('university');
              }}
              onJumpToLearningCurriculum={(curriculumId) =>
                openLearningView(curriculumId, 'curriculums')
              }
              theme={theme}
              voiceConfig={voiceConfig}
              explainerRefreshKey={explainerRefreshKey}
              onIterateExplainerInChat={(explainer, errorContext) =>
                void handleIterateExplainerInChat(explainer, errorContext)
              }
              onAnnounce={announce}
            />
          </Suspense>
        ) : activeView === 'email' ? (
          <EmailSummariesPage
            todayKey={todayKey}
            onBackToDashboard={() => navigateTo('dashboard')}
            onAnnounce={announce}
          />
        ) : (
          <div className="dashboard-container bento-dashboard">
            <aside className="bento-left-rail context-rail" aria-label="Calendar and today timeline">
              <div className="rail-group" data-mobile-section="calendar">
                <CalendarCard
                  todayKey={todayKey}
                  selectedDateKey={selectedDateKey}
                  calendars={calendars}
                  events={events}
                  loading={calendarLoading}
                  isExpandedOpen={isCalendarExpanded}
                  weekStartsOn={preferences.weekStartsOn}
                  timeFormat={preferences.timeFormat}
                  onSelectDate={(nextDate) => selectDay(nextDate, true)}
                  onViewYearChange={handleViewYearChange}
                  onCreateCalendar={handleCreateCalendar}
                  onToggleCalendarVisibility={handleToggleCalendarVisibility}
                  onDeleteCalendar={handleDeleteCalendar}
                  onCreateEvent={handleCreateEvent}
                  onUpdateEvent={handleUpdateEvent}
                  onDeleteEvent={handleDeleteEvent}
                  onImportIcs={handleImportIcs}
                  onExportIcs={handleExportIcs}
                  onToggleExpanded={setIsCalendarExpanded}
                  pendingProposals={pendingProposals}
                  onApproveProposal={handleApproveProposal}
                  onRejectProposal={handleRejectProposal}
                  onOpenLinkedNote={(target) => {
                    setPendingNoteTarget(target);
                    navigateTo('notes');
                  }}
                  pendingEventIds={pendingEventIds}
                  conflictedEventIds={conflictedEventIds}
                  onResolveConflict={(eventId) => void openConflictDialog('calendarEvent', eventId)}
                />
                <TodayTimelineCard
                  selectedDateKey={selectedDateKey}
                  selectedDateLabel={selectedDateLabel}
                  isToday={isViewingToday}
                  nowMs={nowMs}
                  calendars={calendars}
                  events={events}
                  timeFormat={preferences.timeFormat}
                  onOpenCalendarExpanded={() => setIsCalendarExpanded(true)}
                  onOpenLinkedNote={(target) => {
                    setPendingNoteTarget(target);
                    navigateTo('notes');
                  }}
                />
              </div>

              <div className="rail-footer-compact" data-mobile-section="stream">
                <button
                  type="button"
                  className="rail-status-btn"
                  onClick={refreshHealth}
                  title={lastChecked ? `Last checked ${lastChecked}` : 'Refresh status'}
                >
                  <span className="status-dot" data-state={apiState} aria-hidden="true" />
                  <span className="meta-text">{apiLabel}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => openUniversityView()}
                >
                  University →
                </button>
              </div>
            </aside>

            <main className="bento-main focus-stream">
              <header
                className="bento-header-card"
                data-mobile-section="stream"
                data-daylight={
                  new Date().getHours() >= 6 && new Date().getHours() < 12
                    ? 'morning'
                    : new Date().getHours() >= 12 && new Date().getHours() < 18
                      ? 'afternoon'
                      : 'evening'
                }
              >
                <div className="day-header-row">
                  <div className="day-header-title-group">
                    <TodayProgressRing
                      completed={completedTaskCount}
                      total={openTaskCount + completedTaskCount}
                    />
                    <div className="bento-header-titles">
                      <span className="kicker">
                        {isViewingToday ? greetingText : relativeDayLabel}
                      </span>
                      <h1 className="page-title">{selectedDateFormatted}</h1>
                    </div>
                  </div>
                  <div className="day-nav-bar" role="group" aria-label="Day navigation">
                    <button
                      id="day-prev-btn"
                      type="button"
                      className="btn btn-secondary btn-compact"
                      onClick={() => shiftSelectedDay(-1)}
                      title="Previous day ([ or Alt+←)"
                      aria-label="Previous day"
                    >
                      <ChevronLeftIcon />
                      <span>Prev</span>
                    </button>
                    {!isViewingToday && (
                      <button
                        id="day-today-btn"
                        type="button"
                        className="btn btn-ghost btn-compact"
                        onClick={() => selectDay(todayKey, true)}
                        title="Jump to today (T)"
                      >
                        Today
                      </button>
                    )}
                    <button
                      id="day-next-btn"
                      type="button"
                      className="btn btn-secondary btn-compact"
                      onClick={() => shiftSelectedDay(1)}
                      title="Next day (] or Alt+→)"
                      aria-label="Next day"
                    >
                      <span>Next</span>
                      <ChevronRightIcon />
                    </button>
                  </div>
                </div>

                {preferences.morningBrief && (
                  <p className="stream-summary">
                    <span className="mono-num">{openTaskCount}</span> open ·{' '}
                    <span className="mono-num">{completedTaskCount}</span> done ·{' '}
                    <span className="mono-num">{selectedDayEventCount}</span>{' '}
                    {selectedDayEventCount === 1 ? 'event' : 'events'}
                  </p>
                )}

                {isViewingToday && (() => {
                  const SOON_WINDOW_MS = 10 * 60_000;
                  type LiveSuggestion = {
                    key: string;
                    status: 'live' | 'soon';
                    label: string;
                    priority: number;
                    target: PendingNoteTarget;
                  };

                  const candidates: LiveSuggestion[] = [];

                  for (const course of universityCourses) {
                    const courseLabel = course.code || course.name;
                    for (const act of course.activities) {
                      for (const item of act.items) {
                        if (!item.startAt || !item.endAt || item.isAllDay) continue;
                        const s = Date.parse(item.startAt);
                        const e = Date.parse(item.endAt);
                        if (Number.isNaN(s) || Number.isNaN(e)) continue;
                        if (s <= nowMs && nowMs < e) {
                          candidates.push({
                            key: `uni:${item.id}`,
                            status: 'live',
                            label: `${courseLabel} · ${item.title}`,
                            priority: 0,
                            target: {
                              kind: 'university_item',
                              universityActivityItemId: item.id,
                            },
                          });
                        } else if (s > nowMs && s - nowMs <= SOON_WINDOW_MS) {
                          candidates.push({
                            key: `uni:${item.id}`,
                            status: 'soon',
                            label: `${courseLabel} · ${item.title}`,
                            priority: 2,
                            target: {
                              kind: 'university_item',
                              universityActivityItemId: item.id,
                            },
                          });
                        }
                      }
                    }
                  }

                  const uniCalIds = new Set(
                    calendars
                      .filter((c) => c.module === 'university')
                      .map((c) => c.id),
                  );

                  for (const evt of todayEvents) {
                    if (
                      evt.isAllDay ||
                      evt.status === 'cancelled' ||
                      uniCalIds.has(evt.calendarId) ||
                      evt.universityActivityItemId
                    ) {
                      continue;
                    }
                    const s = Date.parse(evt.startAt);
                    const e = Date.parse(evt.endAt);
                    if (Number.isNaN(s) || Number.isNaN(e)) continue;
                    const masterId = evt.seriesMasterId ?? evt.id;
                    const occStart = evt.isRecurring
                      ? evt.occurrenceStartAt ?? evt.startAt
                      : null;
                    if (s <= nowMs && nowMs < e) {
                      candidates.push({
                        key: `evt:${masterId}:${occStart ?? 'single'}`,
                        status: 'live',
                        label: evt.title,
                        priority: 1,
                        target: {
                          kind: 'calendar_event',
                          calendarEventId: masterId,
                          occurrenceStartAt: occStart,
                        },
                      });
                    } else if (s > nowMs && s - nowMs <= SOON_WINDOW_MS) {
                      candidates.push({
                        key: `evt:${masterId}:${occStart ?? 'single'}`,
                        status: 'soon',
                        label: evt.title,
                        priority: 3,
                        target: {
                          kind: 'calendar_event',
                          calendarEventId: masterId,
                          occurrenceStartAt: occStart,
                        },
                      });
                    }
                  }

                  candidates.sort((a, b) => a.priority - b.priority);
                  const best = candidates.find(
                    (c) => c.key !== dismissedSuggestionKey,
                  );
                  if (!best) return null;

                  return (
                    <div className="today-live-suggestion" role="status">
                      <button
                        type="button"
                        className="today-live-suggestion-btn"
                        onClick={() => {
                          setPendingNoteTarget(best.target);
                          navigateTo('notes');
                        }}
                      >
                        <span
                          className={`today-live-dot ${best.status === 'live' ? 'is-live' : ''}`}
                          aria-hidden="true"
                        />
                        <span>
                          {best.status === 'live'
                            ? `Open notes for ${best.label}?`
                            : `Starting soon: Open notes for ${best.label}?`}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="today-live-suggestion-dismiss"
                        aria-label="Dismiss suggestion"
                        title="Dismiss"
                        onClick={() => setDismissedSuggestionKey(best.key)}
                      >
                        ×
                      </button>
                    </div>
                  );
                })()}
              </header>

              <div data-mobile-section="stream">
                <QuickCapture
                  inputRef={quickCaptureRef}
                  selectedDateLabel={selectedDateLabel}
                  timeFormat={preferences.timeFormat}
                  onCapture={handleCapture}
                />
              </div>

              <div className="bento-grid-2col" data-mobile-section="stream">
                <ChecklistCard
                  dateLabel={selectedDateLabel}
                  isToday={isViewingToday}
                  items={
                    dayLoadedDateKey === selectedDateKey ? dayItems : []
                  }
                  loading={dayLoading || dayLoadedDateKey !== selectedDateKey}
                  onToggleItem={handleToggleDailyItem}
                  onEditItemTitle={handleEditDailyItemTitle}
                  onMoveItemToNextDay={handleMoveDailyItemToNextDay}
                  onDeleteItem={handleDeleteDailyItem}
                />
                <StudyNextCard
                  refreshKey={learningRefreshKey + quizRefreshKey + flashcardRefreshKey}
                  onOpenUniversityItem={(courseId, itemId) =>
                    openUniversityView(courseId, itemId)
                  }
                  onOpenLearningTopic={(curriculumId) =>
                    openLearningView(curriculumId, 'curriculums')
                  }
                  onOpenReviewQueue={() => openLearningView(undefined, 'review')}
                  onStartLearn={(scope, title, autoPrompt) =>
                    void handleStartLearnDirect(scope, title, autoPrompt)
                  }
                  onLaunchQuiz={(quizId) =>
                    void studyLauncher.launchQuiz(quizId)
                  }
                  onLaunchFlashcardDeck={(deckId) =>
                    void studyLauncher.launchFlashcardDeck(deckId)
                  }
                  onAnnounce={announce}
                />
              </div>

              <div data-mobile-section="stream">
                <EmailDigestCard
                  dateKey={selectedDateKey}
                  todayKey={todayKey}
                  dateLabel={selectedDateLabel}
                  isToday={isViewingToday}
                  onOpenSummaries={() => navigateTo('email')}
                  onAnnounce={announce}
                />
              </div>

              <div data-mobile-section="stream">
                <DailyNoteCard
                  dateKey={selectedDateKey}
                  dateLabel={selectedDateLabel}
                  initialContent={
                    dayNote?.date === selectedDateKey ? dayNote.content : ''
                  }
                  loading={dayLoading || dayLoadedDateKey !== selectedDateKey}
                  loadError={dayLoadError}
                  onRetryLoad={() => void loadDayData(selectedDateKey)}
                  onOpenInNotes={(dateKey) => {
                    setPendingNoteTarget({ kind: 'daily', dailyDate: dateKey });
                    navigateTo('notes');
                  }}
                  onOpenWikilink={(target, section) => {
                    setPendingNoteTarget({ kind: 'wikilink', target, section });
                    navigateTo('notes');
                  }}
                  onSaveNote={handleSaveDailyNote}
                />
              </div>

              <div data-mobile-section="stream">
                <AgentProposalsCard
                  proposals={pendingProposals}
                  loading={proposalsLoading}
                  loadError={proposalsLoadError}
                  onRetry={loadPendingProposals}
                  onApprove={handleApproveProposal}
                  onReject={handleRejectProposal}
                />
              </div>

              <div className="dashboard-mobile-uni-tile" data-mobile-section="stream">
                <UniversityTileCard
                  courses={universityCourses}
                  loading={universityLoading}
                  timeFormat={preferences.timeFormat}
                  onOpenUniversity={openUniversityView}
                />
              </div>
            </main>
          </div>
        )}
        </div>
      </div>

      <ChatSidebar
        isOpen={isChatOpen}
        mode={effectiveDesktopChatMode}
        isFullscreen={effectiveDesktopChatMode === 'studio'}
        scope={chatScope}
        isConfigured={isAiConfigured}
        modelLabel={
          aiConfig?.models.find((m) => m.id === selectedChatModelId)?.displayName ??
          preferences.aiModel
        }
        models={aiConfig?.models ?? []}
        selectedModelId={selectedChatModelId}
        defaultVisionModelId={aiConfig?.defaultVisionModelId ?? null}
        enableWebSearch={chatEnableWebSearch}
        allowWriteTools={chatAllowWriteTools}
        enableEmailRead={chatEnableEmailRead}
        messages={chatMessages}
        threads={chatThreads}
        activeThreadId={activeChatThreadId}
        loadingThread={loadingChatThread}
        streaming={chatStreaming}
        statusText={chatStatusText}
        onClose={() => {
          setIsChatOpen(false);
        }}
        onSelectMode={handleSelectDesktopChatMode}
        onToggleFullscreen={handleToggleChatStudio}
        onClearScope={() => {
          setChatScope({ courseId: null });
          setActiveChatThreadId(null);
          setChatMessages([]);
        }}
        onNewChat={handleNewChat}
        onSelectThread={(id) => void handleSelectChatThread(id)}
        onDeleteThread={(id) => void handleDeleteChatThread(id)}
        onSelectModel={(id) => setSelectedChatModelId(id)}
        onToggleWebSearch={() => setChatEnableWebSearch((prev) => !prev)}
        onToggleWriteTools={() => setChatAllowWriteTools((prev) => !prev)}
        onToggleEmailRead={() => setChatEnableEmailRead((prev) => !prev)}
        onSend={(prompt, attachments) => void handleSendChat(prompt, attachments)}
        onStop={handleStopChat}
        onOpenSettings={() => {
          setIsChatOpen(false);
          navigateTo('account');
        }}
        onOpenNote={(noteId) => {
          if (effectiveDesktopChatMode === 'studio' || effectiveDesktopChatMode === 'spotlight') {
            handleSelectDesktopChatMode('sidecar');
          }
          if (typeof window !== 'undefined' && window.innerWidth < 768) {
            setIsChatOpen(false);
          }
          setPendingNoteTarget({ kind: 'note_id', noteId });
          navigateTo('notes');
        }}
        theme={theme}
        voiceConfig={voiceConfig}
        prefillDraft={chatPrefillDraft}
        onOpenLearnPicker={(initialScope) => handleOpenLearnPicker(initialScope)}
      />
      </>
      )}

      <LearnSourcePickerModal
        isOpen={learnPickerOpen}
        initialScope={learnPickerInitialScope}
        initialTitle={learnPickerInitialTitle}
        onClose={() => {
          setLearnPickerOpen(false);
          setLearnPickerInitialScope(null);
          setLearnPickerInitialTitle(null);
        }}
        onCreated={(created) => {
          setLearnPickerOpen(false);
          setLearnPickerInitialScope(null);
          setLearnPickerInitialTitle(null);
          setLearnSessionsRefreshKey((k) => k + 1);
          handleOpenLearnSession(created.id, created);
        }}
      />

      {activeLearnSessionId && offlineScopeActive ? (
        <OfflineFeatureGate feature="learn" />
      ) : (
      <LearnWorkspace
        isOpen={Boolean(activeLearnSessionId)}
        sessionId={activeLearnSessionId}
        initialSession={activeLearnSessionSeed}
        models={aiConfig?.models ?? []}
        selectedModelId={selectedChatModelId}
        defaultVisionModelId={aiConfig?.defaultVisionModelId ?? null}
        theme={theme}
        desktopChatMode={effectiveDesktopChatMode}
        onSelectDesktopChatMode={handleSelectDesktopChatMode}
        voiceConfig={voiceConfig}
        autoPrompt={activeLearnAutoPrompt}
        onConsumeAutoPrompt={() => setActiveLearnAutoPrompt(null)}
        onClose={() => {
          setActiveLearnSessionId(null);
          setActiveLearnSessionSeed(null);
          setActiveLearnAutoPrompt(null);
        }}
        onSelectModel={(id) => setSelectedChatModelId(id)}
        onOpenNote={(noteId) => {
          setActiveLearnSessionId(null);
          setActiveLearnSessionSeed(null);
          setActiveLearnAutoPrompt(null);
          setPendingNoteTarget({ kind: 'note_id', noteId });
          navigateTo('notes');
        }}
        onOpenConceptInGraph={(conceptId) => {
          setActiveLearnSessionId(null);
          setActiveLearnSessionSeed(null);
          setActiveLearnAutoPrompt(null);
          handleOpenConceptInGraph(conceptId);
        }}
        onSessionMutated={() => setLearnSessionsRefreshKey((k) => k + 1)}
        onRefreshDomain={refreshAiDomain}
        onLaunchQuiz={(quizId, options) =>
          void studyLauncher.launchQuiz(quizId, options)
        }
        onLaunchFlashcardDeck={(deckId, options) =>
          void studyLauncher.launchFlashcardDeck(deckId, options)
        }
      />
      )}

      {studyLauncher.studyModals}

      <ConflictResolutionDialog
        isOpen={conflictDialog !== null}
        conflict={conflictDialog}
        onClose={closeConflictDialog}
        onResolved={handleCalendarConflictResolved}
      />

      <CommandPalette
        isOpen={isCommandOpen}
        theme={theme}
        commands={commands}
        onClose={() => setIsCommandOpen(false)}
      />

      {announcement && (
        <div className="toast-status" role="status" aria-live="polite">
          {announcement}
        </div>
      )}
    </div>
  );
}

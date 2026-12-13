export type ApiState = 'checking' | 'ok' | 'degraded' | 'offline';

export type ThemePreference = 'system' | 'light' | 'dark';

export type AppView =
  | 'dashboard'
  | 'university'
  | 'learning'
  | 'notes'
  | 'account';

export type UserRole = 'Owner' | 'Member';

export type CaptureKind = 'task' | 'event';

export type MobileTab = 'stream' | 'calendar' | 'university' | 'notes';

export interface DailyCheckItem {
  id: string;
  date: string;
  title: string;
  isCompleted: boolean;
  completedAt: string | null;
  dueTime: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface DailyNote {
  id: string;
  date: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface DailyTrackerData {
  date: string;
  checklistItems: DailyCheckItem[];
  note: DailyNote | null;
}

export interface NoteFolder {
  id: string;
  parentFolderId: string | null;
  name: string;
  allowAgentRead: boolean;
  effectiveAllowAgentRead: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  syncToKnowledgeGraph?: boolean | null;
  effectiveSyncToKnowledgeGraph?: boolean;
}

export interface NoteTagCount {
  tag: string;
  count: number;
}

export type NoteLinkKind =
  | 'general'
  | 'university_course'
  | 'university_item'
  | 'learning_curriculum'
  | 'learning_topic'
  | 'calendar_event'
  | 'daily'
  | 'recipe';

export interface IngredientItem {
  id: string;
  name: string;
  normalizedName: string;
  category: string | null;
  defaultUnit: string | null;
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface RecipeIngredientItem {
  id: string;
  ingredientId: string;
  ingredientName: string;
  category: string | null;
  quantity: number | null;
  unit: string | null;
  preparation: string | null;
  groupName: string | null;
  sortOrder: number;
}

export interface RecipeIngredientInput {
  ingredientId?: string | null;
  name?: string | null;
  category?: string | null;
  quantity?: number | null;
  unit?: string | null;
  preparation?: string | null;
  groupName?: string | null;
}

export interface RecipeSummary {
  id: string;
  noteId: string;
  ownerUserId: string;
  ownerDisplayName: string;
  isOwner: boolean;
  isShared: boolean;
  title: string;
  tags: string[];
  excerpt: string;
  servings: number | null;
  prepMinutes: number | null;
  cookMinutes: number | null;
  sourceUrl: string | null;
  ingredientCount: number;
  allowAgentRead: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface RecipeDetail {
  id: string;
  noteId: string;
  ownerUserId: string;
  ownerDisplayName: string;
  isOwner: boolean;
  isShared: boolean;
  title: string;
  content: string;
  tags: string[];
  contentHash: string;
  version: number;
  allowAgentRead: boolean;
  servings: number | null;
  prepMinutes: number | null;
  cookMinutes: number | null;
  sourceUrl: string | null;
  ingredients: RecipeIngredientItem[];
  createdAt: string;
  updatedAt: string;
}

export type NoteKind = 'markdown' | 'handwritten';

export interface NoteSketch {
  id: string;
  noteId: string | null;
  learnSessionId: string | null;
  title: string;
  strokeJson: string;
  previewUrl: string | null;
  pageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TranscribeHandwritingResponse {
  markdown: string;
  modelDisplayName: string;
}

export interface AttachmentSummary {
  id: string;
  kind: 'artifact' | 'inline_image' | 'generated_plot' | 'sketch_preview';
  fileName: string;
  contentType: string;
  sizeBytes: number;
  url: string;
  createdAt: string;
  textExtractionStatus?: string;
  extractedPageCount?: number | null;
  learningCurriculumId?: string | null;
  learningTopicId?: string | null;
  allowAgentRead?: boolean;
}

export interface NoteSummary {
  id: string;
  folderId: string | null;
  title: string;
  tags: string[];
  excerpt: string;
  allowAgentRead: boolean;
  effectiveAllowAgentRead: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  universityCourseId?: string | null;
  universityActivityItemId?: string | null;
  calendarEventId?: string | null;
  calendarOccurrenceStartAt?: string | null;
  dailyDate?: string | null;
  recipeId?: string | null;
  linkKind?: NoteLinkKind;
  linkLabel?: string | null;
  learningCurriculumId?: string | null;
  learningTopicId?: string | null;
  syncToKnowledgeGraph?: boolean | null;
  effectiveSyncToKnowledgeGraph?: boolean;
  noteKind?: NoteKind;
  primarySketchId?: string | null;
}

export interface NoteDetail {
  id: string;
  folderId: string | null;
  title: string;
  content: string;
  tags: string[];
  contentHash: string;
  version: number;
  allowAgentRead: boolean;
  effectiveAllowAgentRead: boolean;
  createdAt: string;
  updatedAt: string;
  universityCourseId?: string | null;
  universityActivityItemId?: string | null;
  calendarEventId?: string | null;
  calendarOccurrenceStartAt?: string | null;
  dailyDate?: string | null;
  recipeId?: string | null;
  linkKind?: NoteLinkKind;
  linkLabel?: string | null;
  learningCurriculumId?: string | null;
  learningTopicId?: string | null;
  syncToKnowledgeGraph?: boolean | null;
  effectiveSyncToKnowledgeGraph?: boolean;
  noteKind?: NoteKind;
  primarySketchId?: string | null;
}

export interface UniversityItemNotesTree {
  id: string;
  title: string;
  sequenceNumber: number | null;
  note: NoteSummary | null;
  notes?: NoteSummary[];
  artifacts: AttachmentSummary[];
}

export interface UniversityActivityNotesTree {
  id: string;
  activityType: UniversityActivityType;
  title: string;
  items: UniversityItemNotesTree[];
}

export interface UniversityCourseNotesTree {
  id: string;
  name: string;
  code: string | null;
  color: string;
  semester: string;
  notes: NoteSummary[];
  artifacts: AttachmentSummary[];
  activities: UniversityActivityNotesTree[];
}

export interface UniversitySemesterNotesTree {
  semester: string;
  courses: UniversityCourseNotesTree[];
}

export interface EventOccurrenceNotes {
  occurrenceStartAt: string;
  note: NoteSummary | null;
  artifacts: AttachmentSummary[];
}

export interface EventNotesGroup {
  calendarEventId: string;
  title: string;
  startAt: string;
  isRecurring: boolean;
  sharedNote: NoteSummary | null;
  sharedArtifacts: AttachmentSummary[];
  occurrences: EventOccurrenceNotes[];
}

export interface LearningTopicNotesTree {
  id: string;
  title: string;
  sortOrder: number;
  notes: NoteSummary[];
  artifacts: AttachmentSummary[];
}

export interface LearningModuleNotesTree {
  id: string;
  title: string;
  sortOrder: number;
  topics: LearningTopicNotesTree[];
}

export interface LearningCurriculumNotesTree {
  id: string;
  title: string;
  color: string;
  status: LearningCurriculumStatus;
  notes: NoteSummary[];
  artifacts: AttachmentSummary[];
  modules: LearningModuleNotesTree[];
}

export interface NotesTreeResponse {
  folders: NoteFolder[];
  notes: NoteSummary[];
  tags: NoteTagCount[];
  university: UniversitySemesterNotesTree[];
  events: EventNotesGroup[];
  daily: NoteSummary[];
  recipes?: RecipeSummary[];
  learningCurriculums?: LearningCurriculumNotesTree[];
}

export type NoteTreeResponse = NotesTreeResponse;

export type PendingNoteTarget =
  | { kind: 'note_id'; noteId: string }
  | { kind: 'wikilink'; target: string; section?: string | null }
  | { kind: 'university_item'; universityActivityItemId: string }
  | {
      kind: 'calendar_event';
      calendarEventId: string;
      occurrenceStartAt?: string | null;
    }
  | { kind: 'new_course_note'; universityCourseId: string }
  | {
      kind: 'new_learning_curriculum_note';
      learningCurriculumId: string;
      defaultTitle?: string;
    }
  | {
      kind: 'new_learning_topic_note';
      learningCurriculumId: string;
      learningTopicId: string;
      defaultTitle?: string;
    }
  | { kind: 'daily'; dailyDate: string };

export type UniversityActivityType =
  | 'lecture'
  | 'practice'
  | 'laboratory'
  | 'homework_assignment'
  | 'semester_assignment'
  | 'midterm'
  | 'exam';

export type UniversityCourseStatus = 'active' | 'completed' | 'archived';

export type UniversityAttendanceStatus =
  | 'pending'
  | 'attended'
  | 'missed'
  | 'excused';

export type AttendanceSummaryStatus =
  | 'not_applicable'
  | 'not_configured'
  | 'no_data'
  | 'met'
  | 'on_track'
  | 'at_risk'
  | 'impossible';

export interface AttendanceSummary {
  supportsAttendance: boolean;
  hasRequirement: boolean;
  attendedCount: number;
  missedCount: number;
  excusedCount: number;
  pendingCount: number;
  totalItemsCount: number;
  effectiveTotalCount: number;
  minAttendanceCount: number | null;
  minAttendancePercent: number | null;
  plannedTotalCount: number | null;
  requiredCount: number | null;
  remainingRequired: number | null;
  remainingOpportunities: number | null;
  maxAllowedMissesLeft: number | null;
  currentRatePercent: number | null;
  recordedRatePercent: number | null;
  status: AttendanceSummaryStatus;
}

export interface GradeScaleBand {
  label: string;
  minPercent: number;
  isPassing: boolean;
}

export type SignatureCheckStatus = 'passed' | 'failed' | 'pending' | 'at_risk';

export interface SignatureCheckItem {
  kind: 'attendance' | 'grade';
  label: string;
  activityId: string;
  itemId: string | null;
  status: SignatureCheckStatus;
  detail: string;
}

export type SignatureStatus =
  | 'earned'
  | 'in_progress'
  | 'at_risk'
  | 'failed'
  | 'not_configured';

export interface SignatureSummary {
  status: SignatureStatus;
  passedCount: number;
  failedCount: number;
  pendingCount: number;
  totalCount: number;
  checks: SignatureCheckItem[];
}

export type TargetGradeStatus =
  | 'not_set'
  | 'achieved'
  | 'achievable'
  | 'impossible'
  | 'no_equation';

export interface CourseGradeSummary {
  hasEquation: boolean;
  equation: string | null;
  equationError: string | null;
  gradeScale: GradeScaleBand[];
  currentPercent: number | null;
  projectedPercent: number | null;
  maxPossiblePercent: number | null;
  currentGrade: GradeScaleBand | null;
  projectedGrade: GradeScaleBand | null;
  maxPossibleGrade: GradeScaleBand | null;
  gradedItemCount: number;
  totalTrackedItemCount: number;
  targetGradeLabel: string | null;
  targetMinPercent: number | null;
  targetStatus: TargetGradeStatus;
  minimumRequiredAveragePercent: number | null;
  remainingUngradedLabels: string[];
  signature: SignatureSummary;
}

export interface UniversityActivityItem {
  id: string;
  activityId: string;
  courseId: string;
  calendarEventId: string | null;
  title: string;
  theme: string | null;
  notes: string | null;
  sequenceNumber: number | null;
  attendanceStatus: UniversityAttendanceStatus;
  startAt: string | null;
  endAt: string | null;
  isAllDay: boolean;
  location: string | null;
  metadataJson: string | null;
  createdAt: string;
  updatedAt: string;
  linkedNoteId?: string | null;
  artifactCount?: number;
  gradePercent?: number | null;
  gradeScore?: number | null;
  gradeMaxScore?: number | null;
  effectiveGradePercent?: number | null;
  passingGradePercent?: number | null;
  effectivePassingGradePercent?: number;
  gradePassed?: boolean | null;
  requiredForSignature?: boolean | null;
  effectiveRequiredForSignature?: boolean;
}

export interface UniversityCourseActivity {
  id: string;
  courseId: string;
  activityType: UniversityActivityType;
  title: string | null;
  description: string | null;
  defaultLocation: string | null;
  minAttendanceCount: number | null;
  minAttendancePercent: number | null;
  plannedTotalCount: number | null;
  sortOrder: number;
  metadataJson: string | null;
  attendance: AttendanceSummary;
  items: UniversityActivityItem[];
  createdAt: string;
  updatedAt: string;
  requiredForSignature?: boolean;
  defaultPassingGradePercent?: number | null;
}

export interface UniversityCourse {
  id: string;
  name: string;
  code: string | null;
  semester: string | null;
  description: string | null;
  instructor: string | null;
  credits: number | null;
  color: string;
  status: UniversityCourseStatus;
  metadataJson: string | null;
  activities: UniversityCourseActivity[];
  createdAt: string;
  updatedAt: string;
  noteCount?: number;
  artifactCount?: number;
  finalGradeEquation?: string | null;
  gradeScale?: GradeScaleBand[] | null;
  targetGradeLabel?: string | null;
  gradeSummary?: CourseGradeSummary | null;
  targetMasteryPercent?: number | null;
}

export interface UniversityWorkspace {
  calendar: UserCalendar;
  semesters: string[];
  courses: UniversityCourse[];
}

export interface UserProfile {
  id: string;
  displayName: string;
  username: string;
  email: string;
  bio: string;
  timezone: string;
  avatarDataUrl: string | null;
  role: UserRole;
  passwordUpdatedAt: string;
  createdAt: string;
}

export interface AccountPreferences {
  theme: ThemePreference;
  weekStartsOn: 'monday' | 'sunday';
  timeFormat: '24h' | '12h';
  requireAgentApproval: boolean;
  morningBrief: boolean;
  eventReminders: boolean;
  aiInferenceUrl?: string | null;
  aiModel?: string | null;
  hasAiApiKey?: boolean;
}

export interface UpdatePreferencesPayload extends AccountPreferences {
  aiApiKey?: string | null;
  clearAiApiKey?: boolean;
}

export interface ChatCitation {
  sourceType: 'note' | 'artifact';
  id: string;
  title: string;
  linkLabel?: string | null;
  pageLabel?: string | null;
}

export interface ChatAttachment {
  id: string;
  fileName: string;
  contentType: string;
  kind: 'image' | 'ics' | 'document';
  sizeBytes: number;
  summary?: string | null;
  url: string;
  createdAt: string;
}

export interface AiProvider {
  id: string;
  name: string;
  baseUrl: string;
  hasApiKey: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AiModel {
  id: string;
  providerId: string;
  providerName: string;
  modelId: string;
  displayName: string;
  supportsVision: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export type WebSearchProviderKind = 'duckduckgo' | 'tavily' | 'brave' | 'searxng';

export interface WebSearchConfig {
  provider: WebSearchProviderKind;
  url?: string | null;
  hasApiKey: boolean;
}

export interface HouseholdAiSharing {
  isOwner: boolean;
  shareWithHousehold: boolean;
  ownerSharingAvailable: boolean;
  usingOwnerConfig: boolean;
  ownerDisplayName?: string | null;
}

export interface AiConfig {
  providers: AiProvider[];
  models: AiModel[];
  defaultModelId: string | null;
  defaultVisionModelId: string | null;
  defaultFastModelId?: string | null;
  webSearch: WebSearchConfig;
  sharing: HouseholdAiSharing;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string | null;
  citations?: ChatCitation[];
  attachments?: ChatAttachment[];
  learnPageIndex?: number | null;
  learnEventKind?: string | null;
  error?: boolean;
  createdAt?: string;
}

export interface ChatThreadSummary {
  id: string;
  courseId: string | null;
  courseLabel?: string | null;
  title: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
}

export interface ChatThreadDetail extends ChatThreadSummary {
  messages: ChatMessage[];
  lastModelId?: string | null;
}

export interface ChatScope {
  courseId: string | null;
  courseLabel?: string | null;
}

export interface ChatMutationEvent {
  domain: 'notes' | 'calendar' | 'tasks' | 'university' | 'learning';
  id: string;
  title: string;
}

export interface StudyGuideJob {
  threadId: string | null;
  status: 'generating' | 'done' | 'error';
  statusText?: string | null;
  error?: string | null;
}

export type MasteryTargetKind = 'uni_item' | 'learning_topic';

export type QuizAttemptMode = 'study' | 'exam';

export type QuizPurpose = 'practice' | 'diagnostic' | 'verification';

export interface QuizQuestion {
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  sourceReference?: string | null;
  concepts?: string[] | null;
  targetKind?: MasteryTargetKind | string | null;
  targetId?: string | null;
}

export interface UniversityQuizSummary {
  id: string;
  courseId: string | null;
  universityActivityItemId: string | null;
  title: string;
  description: string | null;
  questionCount: number;
  attemptCount: number;
  lastScore: number | null;
  bestScore: number | null;
  lastPlayedAt: string | null;
  createdAt: string;
  updatedAt: string;
  learningCurriculumId?: string | null;
  learningTopicId?: string | null;
  learnSessionId?: string | null;
  purpose?: QuizPurpose | string;
}

export interface UniversityQuizDetail extends UniversityQuizSummary {
  questions: QuizQuestion[];
}

export interface QuizQuestionAnswerInput {
  questionIndex: number;
  selectedOptionIndex: number;
}

export interface RecordQuizAttemptOptions {
  mode?: QuizAttemptMode;
  durationSeconds?: number | null;
  answers?: QuizQuestionAnswerInput[];
  learnSessionId?: string | null;
}

export interface QuizQuestionAttemptResult {
  questionIndex: number;
  selectedOptionIndex: number;
  correctOptionIndex: number;
  isCorrect: boolean;
  concepts: string[];
  targetKind: MasteryTargetKind | string | null;
  targetId: string | null;
}

export interface QuizAttemptDetail {
  id: string;
  quizId: string;
  mode: QuizAttemptMode | string;
  score: number;
  totalQuestions: number;
  percent: number;
  completedAt: string;
  questions: QuizQuestionAttemptResult[];
  durationSeconds?: number | null;
  learnSessionId?: string | null;
}

export interface QuizGenerateOptions {
  questionCount: number;
  difficulty: 'mixed' | 'easy' | 'medium' | 'hard';
  customInstructions: string;
}

export interface FlashcardItem {
  front: string;
  back: string;
  hint?: string | null;
  category?: string | null;
  sourceReference?: string | null;
}

export interface UniversityFlashcardDeckSummary {
  id: string;
  courseId: string | null;
  universityActivityItemId: string | null;
  title: string;
  description: string | null;
  cardCount: number;
  attemptCount: number;
  lastMasteredCount: number | null;
  bestMasteredCount: number | null;
  lastPlayedAt: string | null;
  createdAt: string;
  updatedAt: string;
  learningCurriculumId?: string | null;
  learningTopicId?: string | null;
  learnSessionId?: string | null;
}

export type LearningCurriculumStatus = 'active' | 'completed' | 'archived';

export type LearningTopicStatus = 'not_started' | 'learning' | 'mastered';

export interface TopicExternalLink {
  title: string;
  url: string;
}

export interface LearningTopic {
  id: string;
  curriculumId: string;
  moduleId: string;
  title: string;
  description: string | null;
  sortOrder: number;
  status: LearningTopicStatus;
  prerequisiteTopicIds: string[];
  externalLinks: TopicExternalLink[];
  targetMasteryPercent: number;
  masteryPercent: number | null;
  effectiveMasteryPercent: number | null;
  attemptCount: number;
  lastAssessedAt: string | null;
  nextReviewAt: string | null;
  weakConcepts: string[];
  noteCount: number;
  artifactCount: number;
  quizCount: number;
  flashcardCount: number;
  explainerCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface LearningModule {
  id: string;
  curriculumId: string;
  title: string;
  description: string | null;
  sortOrder: number;
  topics: LearningTopic[];
  createdAt: string;
  updatedAt: string;
}

export interface LearningCurriculumSummary {
  id: string;
  title: string;
  description: string | null;
  goal: string | null;
  color: string;
  status: LearningCurriculumStatus;
  moduleCount: number;
  topicCount: number;
  masteredTopicCount: number;
  masteryPercent: number | null;
  noteCount: number;
  artifactCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface LearningCurriculumDetail extends LearningCurriculumSummary {
  modules: LearningModule[];
}

export interface ReviewRecommendation {
  targetKind: MasteryTargetKind | string;
  targetId: string;
  title: string;
  parentTitle: string | null;
  courseId: string | null;
  curriculumId: string | null;
  masteryPercent: number;
  effectiveMasteryPercent: number;
  targetMasteryPercent: number;
  attemptCount: number;
  lastAssessedAt: string | null;
  nextReviewAt: string | null;
  daysOverdue: number;
  isDue: boolean;
  hasUpcomingExam: boolean;
  upcomingExamDaysRemaining: number | null;
  upcomingExamTitle: string | null;
  quizId: string | null;
  weakConcepts: string[];
  priorityScore: number;
}

export interface ExamReadinessItem {
  itemId: string;
  activityId: string;
  activityType: UniversityActivityType | string;
  title: string;
  theme: string | null;
  startAt: string | null;
  masteryPercent: number | null;
  effectiveMasteryPercent: number | null;
  isAssessed: boolean;
  isBelowTarget: boolean;
}

export interface CourseExamReadiness {
  courseId: string;
  courseName: string;
  targetMasteryPercent: number;
  hasUpcomingExam: boolean;
  nextExamItemId: string | null;
  nextExamTitle: string | null;
  nextExamActivityType: UniversityActivityType | string | null;
  nextExamAt: string | null;
  daysUntilExam: number | null;
  totalWindowItemCount: number;
  belowTargetCount: number;
  unassessedCount: number;
  weakItems: ExamReadinessItem[];
}

export interface UniversityFlashcardDeckDetail
  extends UniversityFlashcardDeckSummary {
  cards: FlashcardItem[];
}

export interface FlashcardGenerateOptions {
  cardCount: number;
  focus: 'balanced' | 'glossary' | 'formulas' | 'exam_cram';
  customInstructions: string;
}

export interface UniversityExplainerRevision {
  version: number;
  title: string;
  description: string | null;
  savedAt: string;
}

export interface UniversityExplainerSummary {
  id: string;
  courseId: string | null;
  universityActivityItemId: string | null;
  learningCurriculumId?: string | null;
  learningTopicId?: string | null;
  chatThreadId: string | null;
  title: string;
  description: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface UniversityExplainerDetail extends UniversityExplainerSummary {
  htmlContent: string;
  revisions: UniversityExplainerRevision[];
}

export interface ExplainerGenerateOptions {
  conceptFocus: string;
  stylePreset:
    | 'interactive-deep-dive'
    | 'visual-playground'
    | 'step-by-step'
    | 'exam-concept-map';
  customInstructions: string;
}

export interface AgentToken {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
}

export interface SessionItem {
  id: string;
  device: string;
  location: string;
  lastActiveAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface InviteItem {
  id: string;
  codePrefix: string;
  label: string | null;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
  status: 'pending' | 'used' | 'revoked' | 'expired';
}

export interface HouseholdMember {
  id: string;
  username: string;
  displayName: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  lastActiveAt: string | null;
  activeSessionCount: number;
  activeTokenCount: number;
}

export interface TaskItem {
  id: string;
  title: string;
  completed: boolean;
  category: string;
  dueTime?: string;
  source?: string;
}

export type CalendarEventStatus = 'confirmed' | 'tentative' | 'cancelled';

export type RecurrenceScope = 'single' | 'series';

export interface UserCalendar {
  id: string;
  name: string;
  description: string;
  color: string;
  timezone: string;
  isDefault: boolean;
  isVisible: boolean;
  module?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CalendarEvent {
  id: string;
  calendarId: string;
  calendarName: string;
  calendarColor: string;
  title: string;
  description: string | null;
  location: string | null;
  /** UTC ISO-8601 timestamp */
  startAt: string;
  /** UTC ISO-8601 timestamp */
  endAt: string;
  isAllDay: boolean;
  timezone: string | null;
  status: CalendarEventStatus;
  externalUid: string | null;
  recurrenceRule: string | null;
  source: string | null;
  createdAt: string;
  updatedAt: string;
  seriesMasterId: string | null;
  occurrenceStartAt: string | null;
  isRecurring: boolean;
  isRecurrenceException: boolean;
  universityActivityItemId?: string | null;
  hasNote?: boolean;
  artifactCount?: number;
}

export interface IcsImportSummary {
  calendar: UserCalendar;
  importedCount: number;
  updatedCount: number;
  skippedCount: number;
  warnings: string[];
  events: CalendarEvent[];
}

export interface AgentProposal {
  id: string;
  source: string;
  relativeTime: string;
  title: string;
  summary: string;
  details: string;
  kind: 'event' | 'task';
  payload:
    | {
        kind: 'event';
        dateKey: string;
        startTime: string;
        duration: string;
        title: string;
        location?: string;
        category: string;
      }
    | {
        kind: 'task';
        title: string;
        category: string;
        dueTime?: string;
      };
}

export interface NoteItem {
  id: string;
  title: string;
  excerpt: string;
  tag: string;
  updatedAt: string;
}

export interface VaultItem {
  id: string;
  title: string;
  format: string;
  updatedAt: string;
  summary: string;
  body: string[];
}

export type LearnStage =
  | 'intake'
  | 'diagnostic'
  | 'planning'
  | 'teaching'
  | 'verifying'
  | 'completed';

export type LearnGoalKind = 'recall' | 'deepen' | 'custom';

export type LearnExamFormat = 'mcq' | 'detailed_answer';

export type LearnPageStatus = 'pending' | 'active' | 'completed';

export type LearnEventKind =
  | 'quiz_result'
  | 'stage_transition'
  | 'side_question'
  | 'check_in';

export interface LearnScope {
  courseIds: string[];
  activityItemIds: string[];
  curriculumIds: string[];
  topicIds: string[];
  freeformTopic?: string | null;
  allowWebSearch: boolean;
}

export interface LearnScopeSourceLabel {
  kind: 'course' | 'activity_item' | 'curriculum' | 'topic' | 'freeform' | string;
  id: string | null;
  label: string;
}

export interface LearnTargetRef {
  kind: MasteryTargetKind | string;
  id: string;
}

export interface LearnPage {
  id: string;
  pageIndex: number;
  title: string;
  objective: string;
  prerequisitePageIndices: number[];
  targetSourceRefs: LearnTargetRef[];
  status: LearnPageStatus | string;
  markdownContent: string | null;
  checkInPrompt: string | null;
  analogyConceptIds: string[];
  citations: ChatCitation[];
  updatedAt: string;
  analogyConcepts?: LearnPageAnalogy[];
}

export interface LearnSessionSummary {
  id: string;
  chatThreadId: string;
  title: string;
  stage: LearnStage;
  goalKind: LearnGoalKind | null;
  examFormat: LearnExamFormat | null;
  targetMasteryPercent: number | null;
  scope: LearnScope;
  sourceLabels: LearnScopeSourceLabel[];
  pageCount: number;
  completedPageCount: number;
  currentPageIndex: number;
  diagnosticQuizId: string | null;
  verificationQuizId: string | null;
  savedReferenceNoteId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LearnSessionDetail {
  id: string;
  chatThreadId: string;
  title: string;
  stage: LearnStage;
  goalKind: LearnGoalKind | null;
  goalDescription: string | null;
  examFormat: LearnExamFormat | null;
  targetMasteryPercent: number | null;
  scope: LearnScope;
  sourceLabels: LearnScopeSourceLabel[];
  diagnosticSummary: string | null;
  diagnosticQuizId: string | null;
  verificationQuizId: string | null;
  savedReferenceNoteId: string | null;
  currentPageIndex: number;
  pages: LearnPage[];
  messages: ChatMessage[];
  quizzes: UniversityQuizSummary[];
  flashcards: UniversityFlashcardDeckSummary[];
  lastModelId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LearnQuizReadyEvent {
  quizId: string;
  purpose: QuizPurpose | string;
  title: string;
}

export interface CreateLearnSessionInput {
  scope: LearnScope;
  title?: string | null;
  initialGoalPrompt?: string | null;
}

export type KnowledgeRelationType =
  | 'prerequisite'
  | 'builds_on'
  | 'contrasts_with'
  | 'analogy_to'
  | 'part_of'
  | 'related';

export type KnowledgeSourceKind =
  | 'learn_session'
  | 'note'
  | 'uni_course'
  | 'uni_item'
  | 'learning_curriculum'
  | 'learning_topic'
  | 'quiz';

export interface LearnPageAnalogy {
  id: string;
  canonicalName: string;
  domain: string;
  effectiveMastery: number;
  summary: string;
}

export interface KnowledgeConceptSummary {
  id: string;
  canonicalName: string;
  slug: string;
  aliases: string[];
  domain: string;
  summary: string;
  masteryScore: number;
  masteryOverride: number | null;
  effectiveMastery: number;
  confidence: number;
  exposureCount: number;
  isManuallyEdited: boolean;
  isManual: boolean;
  isDueForReview: boolean;
  lastReviewedAt: string | null;
  nextReviewAt: string | null;
  degree: number;
  updatedAt: string;
}

export interface KnowledgeEdge {
  id: string;
  sourceConceptId: string;
  sourceName: string;
  targetConceptId: string;
  targetName: string;
  relationType: KnowledgeRelationType | string;
  rationale: string | null;
  weight: number;
  isManual: boolean;
  createdAt: string;
}

export interface KnowledgeSourceLink {
  id: string;
  sourceKind: KnowledgeSourceKind | string;
  sourceId: string;
  sourceLabel: string;
  createdAt: string;
}

export interface KnowledgeConceptDetail {
  concept: KnowledgeConceptSummary;
  incomingEdges: KnowledgeEdge[];
  outgoingEdges: KnowledgeEdge[];
  sourceLinks: KnowledgeSourceLink[];
}

export interface KnowledgeConceptTombstone {
  id: string;
  slug: string;
  canonicalName: string;
  deletedAt: string;
}

export interface KnowledgeGraphSettings {
  autoExtractNotesToGraph: boolean;
  pendingJobsCount: number;
  failedJobsCount: number;
  tombstoneCount: number;
}

export interface KnowledgeGraphSnapshot {
  nodes: KnowledgeConceptSummary[];
  edges: KnowledgeEdge[];
  domains: string[];
  settings: KnowledgeGraphSettings;
}

export interface KnowledgeGraphQueryHit {
  conceptId: string;
  canonicalName: string;
  domain: string;
  summary: string;
  effectiveMastery: number;
  isDueForReview: boolean;
  matchReason: string | null;
  connectedVia: string[];
}

export interface KnowledgeGraphQueryResult {
  mode: string;
  topic: string;
  currentDomain: string | null;
  hits: KnowledgeGraphQueryHit[];
}

export type TtsProviderKind = 'browser' | 'elevenlabs' | 'openai_compatible';
export type SttProviderKind = 'browser' | 'openai_compatible';

export interface VoiceConfig {
  ttsProvider: TtsProviderKind;
  ttsBaseUrl: string | null;
  hasTtsApiKey: boolean;
  ttsModel: string | null;
  ttsVoice: string | null;
  ttsRate: number;
  sttProvider: SttProviderKind;
  sttBaseUrl: string | null;
  hasSttApiKey: boolean;
  sttModel: string | null;
  sttLanguage: string | null;
  usingOwnerConfig: boolean;
}

export interface UpdateVoiceConfigInput {
  ttsProvider?: TtsProviderKind | null;
  ttsBaseUrl?: string | null;
  ttsApiKey?: string | null;
  clearTtsApiKey?: boolean;
  ttsModel?: string | null;
  ttsVoice?: string | null;
  ttsRate?: number | null;
  sttProvider?: SttProviderKind | null;
  sttBaseUrl?: string | null;
  sttApiKey?: string | null;
  clearSttApiKey?: boolean;
  sttModel?: string | null;
  sttLanguage?: string | null;
}

export interface ElevenLabsVoice {
  voiceId: string;
  name: string;
  category: string | null;
  previewUrl: string | null;
}

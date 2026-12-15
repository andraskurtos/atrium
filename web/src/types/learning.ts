import type { ChatCitation, ChatMessage } from './ai';
import type { LearnPageAnalogy } from './knowledgeGraph';
import type { MasteryTargetKind, QuizPurpose, UniversityFlashcardDeckSummary, UniversityQuizSummary } from './study';
import type { UniversityActivityType } from './university';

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
  isNew?: boolean;
  projectedMasteryPercent?: number | null;
  upcomingExamTargetMasteryPercent?: number | null;
  upcomingExamItemId?: string | null;
  upcomingExamAt?: string | null;
  isExamPullForward?: boolean;
  isWholeExamPractice?: boolean;
  reason?: string | null;
  flashcardDeckId?: string | null;
  hasStudyMaterials?: boolean;
  hasPriorLearnSession?: boolean;
}

export interface UpcomingExam {
  examItemId: string;
  courseId: string;
  courseName: string;
  courseCode: string | null;
  courseColor: string | null;
  title: string;
  activityType: string;
  examAt: string;
  daysRemaining: number;
  targetMasteryPercent: number;
  currentAverageMasteryPercent: number;
  projectedAverageMasteryPercent: number;
  coveredItemCount: number;
  belowTargetCount: number;
  unassessedCount: number;
}

export interface StudyNextResponse {
  upcomingExams: UpcomingExam[];
  upcomingDeadlines: import('./university').UpcomingDeadline[];
  recommendations: ReviewRecommendation[];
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
  projectedMasteryPercent?: number;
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
  currentAverageMasteryPercent?: number | null;
  projectedAverageMasteryPercent?: number | null;
  hasCustomExamScope?: boolean;
  examTargetMasteryOverride?: number | null;
  coveredItems?: ExamReadinessItem[] | null;
}

export interface ExamScopeCandidateItem {
  itemId: string;
  activityId: string;
  activityType: UniversityActivityType | string;
  title: string;
  theme: string | null;
  startAt: string | null;
  isInDefaultScope: boolean;
  isInResolvedScope: boolean;
}

export interface ExamScopeConfig {
  examItemId: string;
  courseId: string;
  examTitle: string;
  examActivityType: UniversityActivityType | string;
  examAt: string | null;
  isPast: boolean;
  hasCustomScope: boolean;
  customScopeItemIds: string[] | null;
  resolvedScopeItemIds: string[];
  examTargetMasteryPercent: number | null;
  courseTargetMasteryPercent: number;
  effectiveTargetMasteryPercent: number;
  currentAverageMasteryPercent: number | null;
  projectedAverageMasteryPercent: number | null;
  coveredItemCount: number;
  belowTargetCount: number;
  unassessedCount: number;
  availableItems: ExamScopeCandidateItem[];
  coveredItems: ExamReadinessItem[];
}

export interface UpdateExamScopeInput {
  scopeItemIds?: string[] | null;
  resetScopeToDefault?: boolean;
  targetMasteryPercent?: number | null;
  clearTargetMasteryPercent?: boolean;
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
  readAloudScript?: string | null;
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

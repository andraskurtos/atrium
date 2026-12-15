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

export interface FlashcardMasteryUpdate {
  targetKind: MasteryTargetKind | string;
  targetId: string;
  masteryPercent: number;
  nextReviewAt: string | null;
  rating: string;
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
  masteryUpdate?: FlashcardMasteryUpdate | null;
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

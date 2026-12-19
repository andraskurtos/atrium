import type { LearningCurriculumStatus } from './learning';
import type { RecipeSummary } from './recipes';
import type { UniversityActivityType } from './university';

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
  version?: number;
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
  readAloudScript?: string | null;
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

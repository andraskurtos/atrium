import type { NoteKind } from '../../types/atrium';

export interface CreateNotePayloadInput {
  title?: string;
  folderId?: string | null;
  universityCourseId?: string | null;
  universityActivityItemId?: string | null;
  learningCurriculumId?: string | null;
  learningTopicId?: string | null;
  content?: string;
  allowAgentRead?: boolean;
  syncToKnowledgeGraph?: boolean | null;
  noteKind?: NoteKind | null;
  readAloudScript?: string | null;
}

/**
 * Builds the POST /api/notes body. `allowAgentRead` is intentionally omitted
 * when the caller did not choose a value so the server can apply the user's
 * DefaultAllowAgentRead preference.
 */
export function buildCreateNoteBody(input: CreateNotePayloadInput): Record<string, unknown> {
  const body: Record<string, unknown> = {
    title: input.title ?? null,
    folderId: input.folderId ?? null,
    universityCourseId: input.universityCourseId ?? null,
    universityActivityItemId: input.universityActivityItemId ?? null,
    learningCurriculumId: input.learningCurriculumId ?? null,
    learningTopicId: input.learningTopicId ?? null,
    content: input.content ?? '',
    syncToKnowledgeGraph: input.syncToKnowledgeGraph ?? null,
    noteKind: input.noteKind ?? null,
    readAloudScript: input.readAloudScript ?? null,
  };
  if (input.allowAgentRead !== undefined) {
    body.allowAgentRead = input.allowAgentRead;
  }
  return body;
}

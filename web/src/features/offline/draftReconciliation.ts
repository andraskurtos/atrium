import {
  DEFAULT_SAMPLE_NOTE,
  clearNotesDraft,
  loadNotesDraftIncludingLegacy,
  planLegacyDraftAdoption,
} from '../notes/markdownUtils.ts';
import type { MirroredNote, OfflineStorageAdapter } from './types.ts';
import { createNoteLocally } from './optimisticMutations.ts';

export interface ReconcileLegacyDraftResult {
  adopted: boolean;
  cleared: boolean;
  noteId?: string;
}

export interface ReconcileLegacyDraftOptions {
  readDraft?: (userId?: string) => string;
  clearDraft?: (userId?: string) => void;
  now?: () => string;
}

/**
 * Returns the stored draft only when it still needs adoption (non-blank,
 * non-sample, and not already present in the mirror). Prevents the editor's
 * restore affordance from competing with an already-reconciled mirror note.
 */
export async function getPendingLegacyNotesDraft(
  adapter: OfflineStorageAdapter,
  userId: string,
  options: Pick<ReconcileLegacyDraftOptions, 'readDraft'> = {},
): Promise<string | null> {
  const readDraft =
    options.readDraft ?? ((id?: string) => loadNotesDraftIncludingLegacy(id));
  const draft = readDraft(userId);
  const records = await adapter.getAll<MirroredNote>('notes');
  const existingContents = records
    .map((record) => record.detail?.content)
    .filter((content): content is string => typeof content === 'string');
  return planLegacyDraftAdoption(draft, existingContents) ? draft : null;
}

/**
 * Moves a legacy localStorage editor draft into the offline mirror/outbox once
 * and clears the competing localStorage copy. Content already present in the
 * mirror is treated as already adopted (no duplicate notes).
 */
export async function reconcileLegacyNotesDraft(
  adapter: OfflineStorageAdapter,
  userId: string,
  options: ReconcileLegacyDraftOptions = {},
): Promise<ReconcileLegacyDraftResult> {
  const readDraft =
    options.readDraft ?? ((id?: string) => loadNotesDraftIncludingLegacy(id));
  const clearDraft = options.clearDraft ?? ((id?: string) => clearNotesDraft(id));
  const draft = readDraft(userId);

  const records = await adapter.getAll<MirroredNote>('notes');
  const existingContents = records
    .map((record) => record.detail?.content)
    .filter((content): content is string => typeof content === 'string');

  const hasActualLegacyDraft =
    typeof draft === 'string' &&
    draft.trim().length > 0 &&
    draft !== DEFAULT_SAMPLE_NOTE;

  const plan = planLegacyDraftAdoption(draft, existingContents);
  if (!plan) {
    if (hasActualLegacyDraft) {
      clearDraft(userId);
      return { adopted: false, cleared: true };
    }
    return { adopted: false, cleared: false };
  }

  const note = await createNoteLocally(
    adapter,
    {
      title: plan.title,
      content: plan.content,
      noteKind: 'markdown',
    },
    { now: options.now },
  );
  clearDraft(userId);
  return { adopted: true, cleared: true, noteId: note.id };
}

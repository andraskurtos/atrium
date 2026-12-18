import type { LearnSessionDetail } from '../../types/atrium';
import type { LearnFooterAction } from './learnHelpers';
import { LearnFooterPageControl } from './LearnPageGenerationControls';

export interface LearnTextbookFooterProps {
  session: LearnSessionDetail;
  canGoPrev: boolean;
  hasNextPage: boolean;
  streaming: boolean;
  isPageGenerating: boolean;
  footerAction: LearnFooterAction | null;
  onPrevPage: () => void;
  onNextPage: () => void;
  onOpenReferenceNote: (noteId: string) => void;
  onSaveReferenceNote: () => void;
  onFooterAction: (action: LearnFooterAction | null) => void;
  onRetryGeneration: (targetPageIndex: number) => void;
}

/**
 * Learn textbook footer: Prev/next navigation, reference note actions, and
 * the stateful silent Page-generation footer control.
 */
export function LearnTextbookFooter({
  session,
  canGoPrev,
  hasNextPage,
  streaming,
  isPageGenerating,
  footerAction,
  onPrevPage,
  onNextPage,
  onOpenReferenceNote,
  onSaveReferenceNote,
  onFooterAction,
  onRetryGeneration,
}: LearnTextbookFooterProps) {
  return (
    <footer className="learn-textbook-footer">
      <button
        type="button"
        className="btn btn-ghost btn-compact"
        disabled={!canGoPrev || streaming}
        onClick={onPrevPage}
      >
        ← Prev Page
      </button>

      <div className="learn-footer-center">
        {session.savedReferenceNoteId ? (
          <button
            type="button"
            className="btn btn-outline btn-compact"
            onClick={() => onOpenReferenceNote(session.savedReferenceNoteId!)}
          >
            Open Reference Note →
          </button>
        ) : (
          (session.stage === 'verifying' || session.stage === 'completed') && (
            <button
              type="button"
              className="btn btn-outline btn-compact"
              disabled={streaming}
              onClick={onSaveReferenceNote}
            >
              Save Reference Note
            </button>
          )
        )}
      </div>

      {session.stage === 'teaching' && session.pages.length > 0 && footerAction && (
        <LearnFooterPageControl
          action={footerAction}
          disabled={
            streaming ||
            (isPageGenerating && footerAction.kind !== 'turn-page')
          }
          onAction={() => onFooterAction(footerAction)}
          onRetry={() => {
            if (footerAction.targetPageIndex !== null) {
              onRetryGeneration(footerAction.targetPageIndex);
            }
          }}
        />
      )}

      {session.stage !== 'teaching' && hasNextPage && (
        <button
          type="button"
          className="btn btn-outline btn-compact"
          disabled={streaming}
          onClick={onNextPage}
        >
          Next Page →
        </button>
      )}
    </footer>
  );
}

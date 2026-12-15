import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { attachClosedByFallback } from '../../shared/lib/dialogDismiss';
import { normalizeBlockMathFences } from '../notes/markdownUtils';
import type {
  FlashcardItem,
  FlashcardMasteryUpdate,
  UniversityFlashcardDeckDetail,
  UniversityFlashcardDeckSummary,
} from '../../types/atrium';
import { CloseIcon } from '../../shared/components/Icons';

interface FlashcardPlayerModalProps {
  deck: UniversityFlashcardDeckDetail | null;
  loading: boolean;
  onClose: () => void;
  onRecordAttempt: (
    deckId: string,
    masteredCount: number,
  ) => Promise<UniversityFlashcardDeckSummary | void>;
  onDelete: (deckId: string) => Promise<void>;
}

function formatNextReviewTiming(nextReviewAt: string | null): string {
  if (!nextReviewAt) return 'Not scheduled';
  const target = new Date(nextReviewAt);
  if (Number.isNaN(target.getTime())) return 'Scheduled';
  const diffMs = target.getTime() - Date.now();
  if (diffMs <= 0) return 'Due now';
  const diffHours = Math.round(diffMs / (1000 * 60 * 60));
  if (diffHours < 24) {
    return diffHours <= 1 ? 'in ~1 hour' : `in ${diffHours} hours`;
  }
  const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));
  return diffDays === 1 ? 'in 1 day' : `in ${diffDays} days`;
}

const SWIPE_THRESHOLD_PX = 84;
const TAP_DRAG_TOLERANCE_PX = 10;

function FlashcardMarkdown({ content }: { content: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[rehypeKatex]}
    >
      {normalizeBlockMathFences(content)}
    </ReactMarkdown>
  );
}

function shuffleIndices(indices: number[]): number[] {
  const copy = [...indices];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function FlashcardPlayerModal({
  deck,
  loading,
  onClose,
  onRecordAttempt,
  onDelete,
}: FlashcardPlayerModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [queue, setQueue] = useState<number[]>([]);
  const [currentPos, setCurrentPos] = useState(0);
  const [roundNumber, setRoundNumber] = useState(1);
  const [passedInRound, setPassedInRound] = useState<number[]>([]);
  const [missedInRound, setMissedInRound] = useState<number[]>([]);
  const [history, setHistory] = useState<
    Array<{ cardIndex: number; outcome: 'pass' | 'miss' }>
  >([]);
  const [flipped, setFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [swapSides, setSwapSides] = useState(false);
  const [roundFinished, setRoundFinished] = useState(false);
  const [firstPassRecorded, setFirstPassRecorded] = useState(false);
  const [savingAttempt, setSavingAttempt] = useState(false);
  const [lastMasteryUpdate, setLastMasteryUpdate] =
    useState<FlashcardMasteryUpdate | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Swipe gesture state
  const [dragX, setDragX] = useState(0);
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [flyOutDir, setFlyOutDir] = useState<'left' | 'right' | null>(null);
  const pointerStartRef = useRef<{
    id: number;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);
  const animatingRef = useRef(false);

  const isOpen = Boolean(deck || loading);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !isOpen) return;
    return attachClosedByFallback(dialog, () => onCloseRef.current());
  }, [isOpen]);

  const lastDeckIdRef = useRef<string | null>(null);
  const flyOutTimerRef = useRef<number | null>(null);

  const clearFlyOutTimer = useCallback(() => {
    if (flyOutTimerRef.current !== null) {
      window.clearTimeout(flyOutTimerRef.current);
      flyOutTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearFlyOutTimer, [clearFlyOutTimer]);

  const startRound = useCallback(
    (indices: number[], nextRound: number, resetFirstPass: boolean) => {
      clearFlyOutTimer();
      setQueue(indices);
      setCurrentPos(0);
      setRoundNumber(nextRound);
      setPassedInRound([]);
      setMissedInRound([]);
      setHistory([]);
      setFlipped(false);
      setShowHint(false);
      setRoundFinished(false);
      setDragX(0);
      setDragY(0);
      setIsDragging(false);
      setFlyOutDir(null);
      animatingRef.current = false;
      if (resetFirstPass) {
        setFirstPassRecorded(false);
        setLastMasteryUpdate(null);
      }
    },
    [clearFlyOutTimer],
  );

  useEffect(() => {
    if (!deck) {
      lastDeckIdRef.current = null;
      clearFlyOutTimer();
      return;
    }
    if (lastDeckIdRef.current === deck.id) return;
    lastDeckIdRef.current = deck.id;
    startRound(
      deck.cards.map((_, idx) => idx),
      1,
      true,
    );
    setSwapSides(false);
    setConfirmDelete(false);
  }, [deck, startRound, clearFlyOutTimer]);

  const currentCardIndex =
    !roundFinished && currentPos < queue.length ? queue[currentPos] : null;
  const currentCard: FlashcardItem | null =
    deck && currentCardIndex !== null ? deck.cards[currentCardIndex] ?? null : null;

  const commitOutcome = useCallback(
    (outcome: 'pass' | 'miss') => {
      if (!deck || currentCardIndex === null || animatingRef.current) return;
      animatingRef.current = true;
      setFlyOutDir(outcome === 'pass' ? 'right' : 'left');
      setIsDragging(false);

      const deckId = deck.id;
      const nextPassed =
        outcome === 'pass'
          ? [...passedInRound, currentCardIndex]
          : passedInRound;
      const nextMissed =
        outcome === 'miss'
          ? [...missedInRound, currentCardIndex]
          : missedInRound;
      const nextPos = currentPos + 1;
      const isLast = nextPos >= queue.length;

      clearFlyOutTimer();
      flyOutTimerRef.current = window.setTimeout(() => {
        flyOutTimerRef.current = null;
        if (lastDeckIdRef.current !== deckId) {
          animatingRef.current = false;
          return;
        }
        setPassedInRound(nextPassed);
        setMissedInRound(nextMissed);
        setHistory((prev) => [...prev, { cardIndex: currentCardIndex, outcome }]);
        setFlipped(false);
        setShowHint(false);
        setDragX(0);
        setDragY(0);
        setFlyOutDir(null);
        animatingRef.current = false;

        if (isLast) {
          setRoundFinished(true);
          if (roundNumber === 1 && !firstPassRecorded) {
            setFirstPassRecorded(true);
            setSavingAttempt(true);
            void Promise.resolve(onRecordAttempt(deckId, nextPassed.length))
              .then((result) => {
                if (result && result.masteryUpdate) {
                  setLastMasteryUpdate(result.masteryUpdate);
                }
              })
              .catch(() => {
                // Error announced by parent handler
              })
              .finally(() => {
                setSavingAttempt(false);
              });
          }
        } else {
          setCurrentPos(nextPos);
        }
      }, 190);
    },
    [
      deck,
      currentCardIndex,
      passedInRound,
      missedInRound,
      currentPos,
      queue.length,
      roundNumber,
      firstPassRecorded,
      onRecordAttempt,
      clearFlyOutTimer,
    ],
  );

  const handleUndo = useCallback(() => {
    if (history.length === 0 || animatingRef.current || roundFinished) return;
    const last = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    if (last.outcome === 'pass') {
      setPassedInRound((prev) => prev.slice(0, -1));
    } else {
      setMissedInRound((prev) => prev.slice(0, -1));
    }
    setCurrentPos((p) => Math.max(0, p - 1));
    setFlipped(false);
    setShowHint(false);
  }, [history, roundFinished]);

  // Keyboard shortcuts while playing
  useEffect(() => {
    if (!isOpen || !deck || roundFinished) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          Boolean(target.closest('button, a, [role="button"]')))
      ) {
        return;
      }
      if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        setFlipped((v) => !v);
      } else if (e.key === 'ArrowRight' || e.key === '2') {
        e.preventDefault();
        commitOutcome('pass');
      } else if (e.key === 'ArrowLeft' || e.key === '1') {
        e.preventDefault();
        commitOutcome('miss');
      } else if (
        (e.key === 'h' || e.key === 'H') &&
        currentCard?.hint &&
        !swapSides
      ) {
        e.preventDefault();
        setShowHint((v) => !v);
      } else if ((e.key === 'z' || e.key === 'Z') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, deck, roundFinished, commitOutcome, currentCard, swapSides, handleUndo]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (animatingRef.current || roundFinished) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a')) return;
    pointerStartRef.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const start = pointerStartRef.current;
    if (!start || start.id !== e.pointerId) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (
      Math.abs(dx) > TAP_DRAG_TOLERANCE_PX ||
      Math.abs(dy) > TAP_DRAG_TOLERANCE_PX
    ) {
      start.moved = true;
    }
    setDragX(dx);
    setDragY(dy * 0.25);
  };

  const handlePointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    const start = pointerStartRef.current;
    if (!start || start.id !== e.pointerId) return;
    pointerStartRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);
    setDragX(0);
    setDragY(0);
  };

  const handlePointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const start = pointerStartRef.current;
    if (!start || start.id !== e.pointerId) return;
    pointerStartRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);

    const dx = e.clientX - start.x;
    if (dx >= SWIPE_THRESHOLD_PX) {
      commitOutcome('pass');
      return;
    }
    if (dx <= -SWIPE_THRESHOLD_PX) {
      commitOutcome('miss');
      return;
    }

    setDragX(0);
    setDragY(0);
    if (!start.moved) {
      setFlipped((v) => !v);
    }
  };

  const swipeRatio = Math.max(-1, Math.min(1, dragX / SWIPE_THRESHOLD_PX));
  const cardTransform =
    flyOutDir === 'right'
      ? 'translate3d(135%, 24px, 0) rotate(18deg)'
      : flyOutDir === 'left'
        ? 'translate3d(-135%, 24px, 0) rotate(-18deg)'
        : `translate3d(${dragX}px, ${dragY}px, 0) rotate(${dragX * 0.045}deg)`;

  const totalInRound = queue.length;
  const completedInRound = passedInRound.length + missedInRound.length;
  const progressPct =
    totalInRound > 0 ? Math.round((completedInRound / totalInRound) * 100) : 0;

  const frontContent = currentCard
    ? swapSides
      ? currentCard.back
      : currentCard.front
    : '';
  const backContent = currentCard
    ? swapSides
      ? currentCard.front
      : currentCard.back
    : '';

  return (
    <dialog
      ref={dialogRef}
      className="atrium-dialog flashcard-player-modal"
      aria-labelledby="flashcard-player-title"
      {...({ closedby: 'any' } as Record<string, string>)}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (isOpen) onClose();
      }}
    >
      {!isOpen ? null : loading || !deck ? (
        <div className="quiz-player-loading">
          <p className="meta-text">Loading flashcard deck…</p>
        </div>
      ) : (
        <>
          <div className="dialog-header flashcard-player-header">
            <div className="flashcard-header-title-block">
              <h2 id="flashcard-player-title" className="card-title">
                {deck.title}
              </h2>
              {deck.description && (
                <p className="meta-text">{deck.description}</p>
              )}
            </div>
            <div className="flashcard-header-actions">
              <button
                type="button"
                className={`btn btn-xs ${swapSides ? 'btn-secondary' : 'btn-ghost'}`}
                aria-pressed={swapSides}
                title="Swap Front and Back"
                onClick={() => {
                  setSwapSides((v) => !v);
                  setFlipped(false);
                }}
              >
                Swap
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                title="Shuffle remaining deck"
                onClick={() =>
                  startRound(
                    shuffleIndices(deck.cards.map((_, i) => i)),
                    1,
                    true,
                  )
                }
              >
                Shuffle
              </button>
              {confirmDelete ? (
                <span className="uni-inline-confirm">
                  <button
                    type="button"
                    className="btn btn-danger btn-xs"
                    onClick={() => void onDelete(deck.id)}
                  >
                    Delete
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => setConfirmDelete(false)}
                  >
                    Cancel
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost btn-xs uni-danger-text"
                  onClick={() => setConfirmDelete(true)}
                >
                  Delete
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-icon-sm"
                onClick={onClose}
                aria-label="Close flashcard player"
              >
                <CloseIcon />
              </button>
            </div>
          </div>

          <div className="flashcard-player-body">
            {/* Progress & Round Stats */}
            <div className="flashcard-progress-bar-row">
              <div className="flashcard-stats-row">
                <span className="pill-neutral mono-num">
                  Round {roundNumber} ·{' '}
                  {Math.min(currentPos + (roundFinished ? 0 : 1), totalInRound)}/
                  {totalInRound}
                </span>
                <span className="uni-status-pill is-ok mono-num">
                  ✓ {passedInRound.length}
                </span>
                <span className="uni-status-pill is-danger mono-num">
                  ↺ {missedInRound.length}
                </span>
                {history.length > 0 && !roundFinished && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={handleUndo}
                  >
                    Undo
                  </button>
                )}
              </div>
              <div
                className="uni-progress-track"
                role="progressbar"
                aria-valuenow={progressPct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Flashcard round progress"
              >
                <div
                  className="uni-progress-fill is-accent"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            {deck.cards.length === 0 ? (
              <div className="flashcard-summary-panel card-soft">
                <p className="meta-text">This flashcard deck has no cards.</p>
              </div>
            ) : roundFinished ? (
              <div className="flashcard-summary-panel card-soft">
                <p className="kicker">
                  {missedInRound.length === 0
                    ? 'Deck Mastered'
                    : `Round ${roundNumber} Complete`}
                </p>
                <h3 className="dialog-title">
                  {missedInRound.length === 0
                    ? 'You got every card right!'
                    : `${passedInRound.length} got it · ${missedInRound.length} to repeat`}
                </h3>
                <p className="meta-text">
                  {savingAttempt
                    ? 'Saving session progress…'
                    : missedInRound.length > 0
                      ? 'Repeat the missed cards now until you know every concept cold.'
                      : `All ${deck.cardCount} cards mastered in ${roundNumber} ${
                          roundNumber === 1 ? 'round' : 'rounds'
                        }.`}
                </p>
                {!savingAttempt && lastMasteryUpdate && (
                  <p className="meta-text flashcard-mastery-feedback">
                    Mastery: <strong>{Math.round(lastMasteryUpdate.masteryPercent)}%</strong>
                    {' · '}Rating: <strong>{lastMasteryUpdate.rating}</strong>
                    {' · '}Next review:{' '}
                    <strong>{formatNextReviewTiming(lastMasteryUpdate.nextReviewAt)}</strong>
                  </p>
                )}
                <div className="flashcard-summary-actions">
                  {missedInRound.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() =>
                        startRound(
                          shuffleIndices(missedInRound),
                          roundNumber + 1,
                          false,
                        )
                      }
                    >
                      Repeat {missedInRound.length} missed{' '}
                      {missedInRound.length === 1 ? 'card' : 'cards'}
                    </button>
                  )}
                  <button
                    type="button"
                    className={
                      missedInRound.length === 0
                        ? 'btn btn-primary'
                        : 'btn btn-secondary'
                    }
                    onClick={() =>
                      startRound(
                        deck.cards.map((_, i) => i),
                        1,
                        true,
                      )
                    }
                  >
                    Restart full deck
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() =>
                      startRound(
                        shuffleIndices(deck.cards.map((_, i) => i)),
                        1,
                        true,
                      )
                    }
                  >
                    Shuffle &amp; restart
                  </button>
                </div>
              </div>
            ) : currentCard ? (
              <>
                <div className="flashcard-stage">
                  <div
                    className={`flashcard-swipe-wrap ${
                      isDragging ? 'is-dragging' : ''
                    } ${flyOutDir ? `is-fly-${flyOutDir}` : ''}`}
                    style={{ transform: cardTransform }}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerEnd}
                    onPointerCancel={handlePointerCancel}
                  >
                    {/* Directional Swipe Stamps */}
                    {swipeRatio > 0.15 && (
                      <div
                        className="flashcard-swipe-stamp is-pass"
                        style={{ opacity: Math.min(1, swipeRatio) }}
                        aria-hidden="true"
                      >
                        GOT IT ✓
                      </div>
                    )}
                    {swipeRatio < -0.15 && (
                      <div
                        className="flashcard-swipe-stamp is-miss"
                        style={{ opacity: Math.min(1, -swipeRatio) }}
                        aria-hidden="true"
                      >
                        REPEAT ↺
                      </div>
                    )}

                    <div
                      className={`flashcard-3d ${flipped ? 'is-flipped' : ''}`}
                    >
                      {/* Front Face */}
                      <div
                        className="flashcard-face flashcard-face-front"
                        aria-hidden={flipped}
                        inert={flipped}
                      >
                        <div className="flashcard-face-top">
                          <span className="kicker">
                            {swapSides ? 'Definition / Answer' : 'Concept / Term'}
                          </span>
                          {currentCard.category && (
                            <span className="pill-neutral">
                              {currentCard.category}
                            </span>
                          )}
                        </div>
                        <div className="flashcard-face-content">
                          <FlashcardMarkdown content={frontContent} />
                        </div>
                        <div className="flashcard-face-bottom">
                          {currentCard.hint && !swapSides ? (
                            showHint ? (
                              <div className="flashcard-hint-box">
                                <span className="kicker">Hint: </span>
                                <FlashcardMarkdown content={currentCard.hint} />
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setShowHint(true);
                                }}
                              >
                                Show hint (H)
                              </button>
                            )
                          ) : (
                            <span className="meta-text">
                              Tap card or press Space to flip
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Back Face */}
                      <div
                        className="flashcard-face flashcard-face-back"
                        aria-hidden={!flipped}
                        inert={!flipped}
                      >
                        <div className="flashcard-face-top">
                          <span className="kicker">
                            {swapSides ? 'Concept / Term' : 'Answer / Definition'}
                          </span>
                          {currentCard.category && (
                            <span className="pill-neutral">
                              {currentCard.category}
                            </span>
                          )}
                        </div>
                        <div className="flashcard-face-content">
                          <FlashcardMarkdown content={backContent} />
                        </div>
                        <div className="flashcard-face-bottom">
                          {currentCard.sourceReference ? (
                            <span className="meta-text">
                              Source: {currentCard.sourceReference}
                            </span>
                          ) : (
                            <span className="meta-text">
                              Swipe right if you knew it, left to repeat
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Controls */}
                <div className="flashcard-controls">
                  <button
                    type="button"
                    className="btn flashcard-btn-miss"
                    onClick={() => commitOutcome('miss')}
                  >
                    <span>← Missed (Repeat)</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setFlipped((v) => !v)}
                  >
                    {flipped ? 'Show Front' : 'Flip Card'}
                  </button>
                  <button
                    type="button"
                    className="btn flashcard-btn-pass"
                    onClick={() => commitOutcome('pass')}
                  >
                    <span>Got it ✓ →</span>
                  </button>
                </div>

                <p className="meta-text flashcard-shortcuts-hint">
                  Swipe left / right · Keyboard: <code>Space</code> flip ·{' '}
                  <code>←</code> repeat · <code>→</code> got it
                  {currentCard.hint && !swapSides ? (
                    <>
                      {' '}
                      · <code>H</code> hint
                    </>
                  ) : null}
                </p>
              </>
            ) : null}
          </div>
        </>
      )}
    </dialog>
  );
}

import {
  isValidElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { getAttachmentMeta } from '../notes/attachmentsClient';
import { formatRelativeTime } from '../account/authClient';
import {
  downloadChatAttachment,
  uploadChatAttachment,
} from '../chat/chatClient';
import {
  createFlashcardsFromMissedAttempt,
  deleteUniversityQuiz,
  getQuiz,
  recordQuizAttempt,
} from '../study/quizClient';
import {
  deleteFlashcardDeck,
  getFlashcardDeck,
  recordFlashcardAttempt,
} from '../study/flashcardClient';
import { attachClosedByFallback } from '../../shared/lib/dialogDismiss';
import {
  createEmptyInkDocument,
  exportInkPageToPngBlob,
  parseInkDocument,
  serializeInkDocument,
  type InkDocument,
} from '../notes/inkEngine';
import {
  blobToBase64,
  getLearnScratchpad,
  saveLearnScratchpad,
} from '../notes/sketchClient';
import {
  getLearnSession,
  setLearnSessionPage,
  streamLearnQuizResult,
  streamLearnTurn,
} from './learnClient';
import {
  LEARN_STAGE_PIPELINE,
  beginQuizResultSubmission,
  buildLearnScopeSummary,
  buildNextPageAdvancePrompt,
  filterMessagesForLearnPage,
  finishQuizResultSubmission,
  formatLearnStageLabel,
  formatQuotedSelection,
  getLearnStageIndex,
  getQuickRepliesForStage,
  resolveLearnQuizCardState,
} from './learnHelpers';
import {
  createReadingMarkdownComponents,
  readingRehypePlugins,
  readingRemarkPlugins,
  readingUrlTransform,
} from '../notes/markdownReading';
import {
  normalizeBlockMathFences,
  sanitizeMarkdownUrl,
} from '../notes/markdownUtils';
import { useVoice } from '../chat/useVoice';
import { resolveReadAloudText } from '../chat/voiceHelpers';
import { formatAnalogyPillLabel } from './knowledgeGraphHelpers';
import {
  extractNoteCitations,
  parseNoteCitationUrl,
  type IndexedNoteCitation,
  type ParsedNoteCitation,
} from '../notes/noteCitations';
import type {
  AiModel,
  AttachmentSummary,
  ChatAttachment,
  ChatCitation,
  ChatMessage,
  LearnEventKind,
  LearnSessionDetail,
  QuizAttemptDetail,
  RecordQuizAttemptOptions,
  ThemePreference,
  UniversityFlashcardDeckDetail,
  UniversityQuizDetail,
  VoiceConfig,
} from '../../types/atrium';
import { FlashcardPlayerModal } from '../study/FlashcardPlayerModal';
import { ChevronLeftIcon, CloseIcon, PlusIcon } from '../../shared/components/Icons';
import { InlineExplainerFrame } from '../study/InlineExplainerFrame';
import { InkCanvas } from '../notes/InkCanvas';
import {
  ChatAttachmentThumb,
  MarkdownAttachmentImage,
} from '../notes/MarkdownAttachmentImage';
import { NoteSourcesFooter } from '../notes/NoteSourcesFooter';
import { ReadAloudScriptPanel } from '../notes/ReadAloudScriptPanel';
import { QuizPlayerModal } from '../study/QuizPlayerModal';
import { PdfViewerPane } from '../notes/SplitPanes';
import { StaticSvgFigure } from '../study/StaticSvgFigure';

const CHAT_REMARK_PLUGINS = [remarkGfm, remarkMath];
const CHAT_REHYPE_PLUGINS = [rehypeKatex];

export interface LearnWorkspaceProps {
  isOpen: boolean;
  sessionId: string | null;
  initialSession?: LearnSessionDetail | null;
  models: AiModel[];
  selectedModelId: string | null;
  defaultVisionModelId: string | null;
  theme: ThemePreference;
  voiceConfig?: VoiceConfig | null;
  autoPrompt?: string | null;
  onConsumeAutoPrompt?: () => void;
  onClose: () => void;
  onSelectModel: (modelId: string | null) => void;
  onOpenNote: (noteId: string) => void;
  onOpenPdfCitation?: (attachmentId: string, page?: number | null) => void;
  onOpenConceptInGraph?: (conceptId: string) => void;
  onSessionMutated?: (session: LearnSessionDetail) => void;
  onRefreshDomain?: (
    domain: 'notes' | 'calendar' | 'tasks' | 'university' | 'learning',
  ) => void;
}

interface PdfPreviewState {
  attachment: AttachmentSummary;
  page: number | null;
  quote: string | null;
  jumpKey: number;
}

interface FloatingAskState {
  text: string;
  top: number;
  left: number;
}

function renderChatPreBlock(
  children: ReactNode,
  theme: ThemePreference,
  isStreaming: boolean,
) {
  if (isValidElement(children)) {
    const props = children.props as {
      className?: string;
      children?: ReactNode;
    };
    const classTokens = (props.className ?? '').split(/\s+/);
    const rawCode =
      typeof props.children === 'string'
        ? props.children
        : Array.isArray(props.children)
          ? props.children.join('')
          : '';
    if (
      classTokens.includes('language-explainer') ||
      classTokens.includes('language-atrium-explainer')
    ) {
      return (
        <InlineExplainerFrame
          html={rawCode}
          theme={theme}
          isFullscreen
          isStreaming={isStreaming}
        />
      );
    }
    if (
      classTokens.includes('language-svg') &&
      rawCode.toLowerCase().includes('<svg')
    ) {
      return (
        <StaticSvgFigure
          svg={rawCode}
          isStreaming={isStreaming}
          allowSourceToggle
        />
      );
    }
  }
  return <pre>{children}</pre>;
}

export function LearnWorkspace({
  isOpen,
  sessionId,
  initialSession,
  models,
  selectedModelId,
  defaultVisionModelId,
  theme,
  voiceConfig = null,
  autoPrompt,
  onConsumeAutoPrompt,
  onClose,
  onSelectModel,
  onOpenNote,
  onOpenPdfCitation,
  onOpenConceptInGraph,
  onSessionMutated,
  onRefreshDomain,
}: LearnWorkspaceProps) {
  const [session, setSession] = useState<LearnSessionDetail | null>(null);
  const [loadingSession, setLoadingSession] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activePageIndex, setActivePageIndex] = useState<number>(0);
  const [expandedAnalogyId, setExpandedAnalogyId] = useState<string | null>(null);
  const [showReadAloudScript, setShowReadAloudScript] = useState(false);
  const [planDrawerOpen, setPlanDrawerOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<'textbook' | 'chat'>('textbook');
  const [unreadTextbookUpdate, setUnreadTextbookUpdate] = useState(false);

  const [enableWebSearch, setEnableWebSearch] = useState(true);
  const [showAllMessages, setShowAllMessages] = useState(false);

  const [streaming, setStreaming] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [streamingReplyText, setStreamingReplyText] = useState('');
  const [streamingReasoning, setStreamingReasoning] = useState('');
  const [streamingCitations, setStreamingCitations] = useState<ChatCitation[]>(
    [],
  );

  const [draft, setDraft] = useState('');
  const [checkInInput, setCheckInInput] = useState('');
  const [voiceMode, setVoiceMode] = useState(false);
  const [voiceHeardBanner, setVoiceHeardBanner] = useState<string | null>(null);
  const voiceModeRef = useRef(false);
  voiceModeRef.current = voiceMode;
  const lastSpokenAssistantIdRef = useRef<string | null>(null);
  const seededSessionIdRef = useRef<string | null>(null);
  const voiceBannerTimerRef = useRef<number | null>(null);
  const handleVoiceTurnTranscriptRef = useRef<(text: string) => void>(() => {});
  const voice = useVoice(voiceConfig);

  const findLatestSpeakableAssistantId = (list: ChatMessage[]): string | null =>
    [...list]
      .reverse()
      .find((m) => m.role === 'assistant' && !m.error && m.content.trim().length > 0)
      ?.id ?? null;
  const [pendingAttachments, setPendingAttachments] = useState<
    ChatAttachment[]
  >([]);
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const [floatingAsk, setFloatingAsk] = useState<FloatingAskState | null>(null);
  const [pdfPreview, setPdfPreview] = useState<PdfPreviewState | null>(null);
  const [pdfLoadError, setPdfLoadError] = useState<string | null>(null);

  const [activeQuiz, setActiveQuiz] = useState<UniversityQuizDetail | null>(
    null,
  );
  const [loadingQuiz, setLoadingQuiz] = useState(false);
  const [failedQuizSubmission, setFailedQuizSubmission] = useState<{
    quizId: string;
    attempt: QuizAttemptDetail;
    error: string;
  } | null>(null);
  const [activeFlashcardDeck, setActiveFlashcardDeck] =
    useState<UniversityFlashcardDeckDetail | null>(null);
  const [loadingFlashcardDeck, setLoadingFlashcardDeck] = useState(false);

  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const [scratchpadDoc, setScratchpadDoc] = useState<InkDocument>(() =>
    createEmptyInkDocument('dots', 'landscape'),
  );
  const [scratchpadLoading, setScratchpadLoading] = useState(false);
  const [scratchpadSaveStatus, setScratchpadSaveStatus] = useState<
    'idle' | 'saving' | 'saved' | 'error'
  >('idle');
  const [scratchpadError, setScratchpadError] = useState<string | null>(null);
  const [sendingScratchpad, setSendingScratchpad] = useState(false);
  const [showVisionChips, setShowVisionChips] = useState(false);
  const [isMobileScratchpad, setIsMobileScratchpad] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false,
  );

  const abortRef = useRef<AbortController | null>(null);
  const loadSeqRef = useRef(0);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const textbookScrollRef = useRef<HTMLDivElement | null>(null);
  const textbookBodyRef = useRef<HTMLDivElement | null>(null);
  const sentQuizAttemptIdsRef = useRef<Set<string>>(new Set());
  const inFlightQuizAttemptIdsRef = useRef<Set<string>>(new Set());
  const consumedAutoPromptKeyRef = useRef<string | null>(null);
  const mobilePaneRef = useRef(mobilePane);
  mobilePaneRef.current = mobilePane;
  const activeSessionIdRef = useRef<string | null>(sessionId);
  activeSessionIdRef.current = isOpen ? sessionId : null;
  const scratchpadLoadedSessionRef = useRef<string | null>(null);
  const scratchpadSaveTimerRef = useRef<number | null>(null);
  const scratchpadDirtyRef = useRef<{ sessionId: string; doc: InkDocument } | null>(null);
  const pendingScratchpadSavesRef = useRef<Map<string, Promise<void>>>(new Map());
  const scratchpadExportPngRef = useRef<(() => Promise<Blob>) | null>(null);
  const scratchpadDialogRef = useRef<HTMLDialogElement | null>(null);

  const enqueueScratchpadSave = useCallback(
    (targetSessionId: string, task: () => Promise<void>) => {
      const prev =
        pendingScratchpadSavesRef.current.get(targetSessionId) ??
        Promise.resolve();
      const next = prev.catch(() => undefined).then(task);
      const tracked = next.finally(() => {
        if (pendingScratchpadSavesRef.current.get(targetSessionId) === tracked) {
          pendingScratchpadSavesRef.current.delete(targetSessionId);
        }
      });
      pendingScratchpadSavesRef.current.set(targetSessionId, tracked);
      return tracked;
    },
    [],
  );

  const persistScratchpad = useCallback(
    (targetSessionId: string, doc: InkDocument) => {
      return enqueueScratchpadSave(targetSessionId, async () => {
        if (activeSessionIdRef.current === targetSessionId) {
          setScratchpadSaveStatus('saving');
          setScratchpadError(null);
        }
        try {
          const page = doc.pages[doc.activePageIndex] ?? doc.pages[0];
          let previewPngBase64: string | null = null;
          if (page) {
            const blob = await exportInkPageToPngBlob(page);
            previewPngBase64 = await blobToBase64(blob);
          }
          await saveLearnScratchpad(targetSessionId, {
            title: 'Scratchpad',
            strokeJson: serializeInkDocument(doc),
            previewPngBase64,
            pageCount: doc.pages.length,
          });
          if (activeSessionIdRef.current === targetSessionId) {
            setScratchpadSaveStatus('saved');
          }
        } catch (err) {
          if (activeSessionIdRef.current === targetSessionId) {
            setScratchpadSaveStatus('error');
            setScratchpadError(
              err instanceof Error
                ? err.message
                : 'Failed to auto-save scratchpad.',
            );
          }
        }
      });
    },
    [enqueueScratchpadSave],
  );

  const flushScratchpadSave = useCallback(() => {
    if (scratchpadSaveTimerRef.current !== null) {
      window.clearTimeout(scratchpadSaveTimerRef.current);
      scratchpadSaveTimerRef.current = null;
    }
    const dirty = scratchpadDirtyRef.current;
    if (dirty) {
      scratchpadDirtyRef.current = null;
      void persistScratchpad(dirty.sessionId, dirty.doc);
    }
  }, [persistScratchpad]);

  const abortCurrentStream = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setStatusText(null);
  }, []);

  // Load LearnSessionDetail when sessionId opens or changes
  useEffect(() => {
    if (!isOpen || !sessionId) {
      abortCurrentStream();
      setSession(null);
      setLoadError(null);
      setFloatingAsk(null);
      setPdfPreview(null);
      setPlanDrawerOpen(false);
      setActiveQuiz(null);
      setFailedQuizSubmission(null);
      inFlightQuizAttemptIdsRef.current.clear();
      setActiveFlashcardDeck(null);
      consumedAutoPromptKeyRef.current = null;
      flushScratchpadSave();
      setScratchpadOpen(false);
      scratchpadLoadedSessionRef.current = null;
      setScratchpadSaveStatus('idle');
      setScratchpadError(null);
      setShowVisionChips(false);
      return;
    }

    abortCurrentStream();
    setFloatingAsk(null);
    setPdfPreview(null);
    setPdfLoadError(null);
    setFailedQuizSubmission(null);
    inFlightQuizAttemptIdsRef.current.clear();
    setCheckInInput('');
    setPendingAttachments([]);
    setUploadError(null);
    flushScratchpadSave();
    setScratchpadOpen(false);
    scratchpadLoadedSessionRef.current = null;
    setScratchpadDoc(createEmptyInkDocument('dots', 'landscape'));
    setScratchpadSaveStatus('idle');
    setScratchpadError(null);
    setShowVisionChips(false);

    if (initialSession && initialSession.id === sessionId) {
      setSession(initialSession);
      setActivePageIndex(initialSession.currentPageIndex ?? 0);
      setEnableWebSearch(initialSession.scope.allowWebSearch);
      setShowAllMessages(initialSession.stage !== 'teaching');
      if (initialSession.lastModelId) {
        onSelectModel(initialSession.lastModelId);
      }
    }

    const seq = ++loadSeqRef.current;
    setLoadingSession(!initialSession || initialSession.id !== sessionId);
    setLoadError(null);

    void getLearnSession(sessionId)
      .then((detail) => {
        if (seq !== loadSeqRef.current) return;
        setSession(detail);
        setActivePageIndex(detail.currentPageIndex ?? 0);
        setEnableWebSearch(detail.scope.allowWebSearch);
        setShowAllMessages(detail.stage !== 'teaching');
        if (detail.lastModelId) {
          onSelectModel(detail.lastModelId);
        }
      })
      .catch((err) => {
        if (seq !== loadSeqRef.current) return;
        setLoadError(
          err instanceof Error ? err.message : 'Could not load Learn session.',
        );
      })
      .finally(() => {
        if (seq === loadSeqRef.current) {
          setLoadingSession(false);
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps Justification: reload when session ID changes
  }, [isOpen, sessionId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsMobileScratchpad(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    const dialog = scratchpadDialogRef.current;
    if (!dialog) return;
    return attachClosedByFallback(dialog, () => setScratchpadOpen(false));
  }, []);

  useEffect(() => {
    const dialog = scratchpadDialogRef.current;
    if (!dialog) return;
    const shouldShow = scratchpadOpen && isMobileScratchpad;
    if (shouldShow && !dialog.open) {
      dialog.showModal();
    } else if (!shouldShow && dialog.open) {
      dialog.close();
    }
  }, [scratchpadOpen, isMobileScratchpad]);

  const currentSessionId = session?.id ?? null;

  useEffect(() => {
    if (!scratchpadOpen || !currentSessionId) return;
    if (scratchpadLoadedSessionRef.current === currentSessionId) return;

    let cancelled = false;
    const targetSessionId = currentSessionId;
    setScratchpadLoading(true);
    setScratchpadError(null);

    void (async () => {
      try {
        const pending = pendingScratchpadSavesRef.current.get(targetSessionId);
        if (pending) {
          await pending.catch(() => undefined);
        }
        if (cancelled) return;
        const sketch = await getLearnScratchpad(targetSessionId);
        if (cancelled) return;
        scratchpadLoadedSessionRef.current = targetSessionId;
        if (sketch) {
          setScratchpadDoc(
            parseInkDocument(sketch.strokeJson, 'dots', 'landscape'),
          );
        } else {
          setScratchpadDoc(createEmptyInkDocument('dots', 'landscape'));
        }
      } catch (err) {
        if (cancelled) return;
        setScratchpadError(
          err instanceof Error ? err.message : 'Could not load scratchpad.',
        );
      } finally {
        if (!cancelled) setScratchpadLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [scratchpadOpen, currentSessionId]);

  useEffect(() => {
    return () => {
      flushScratchpadSave();
    };
  }, [flushScratchpadSave]);

  const handleScratchpadChange = useCallback(
    (nextDoc: InkDocument) => {
      setScratchpadDoc(nextDoc);
      const targetSessionId = activeSessionIdRef.current;
      if (!targetSessionId) return;
      scratchpadDirtyRef.current = { sessionId: targetSessionId, doc: nextDoc };
      setScratchpadSaveStatus('saving');
      setScratchpadError(null);

      if (scratchpadSaveTimerRef.current !== null) {
        window.clearTimeout(scratchpadSaveTimerRef.current);
      }

      scratchpadSaveTimerRef.current = window.setTimeout(() => {
        scratchpadSaveTimerRef.current = null;
        flushScratchpadSave();
      }, 1500);
    },
    [flushScratchpadSave],
  );

  const handleSendScratchpadToTutor = useCallback(async () => {
    if (!session || sendingScratchpad) return;
    if (pendingAttachments.length >= 5) {
      setScratchpadError('Maximum 5 attachments per message.');
      return;
    }

    setSendingScratchpad(true);
    setScratchpadError(null);
    setUploadError(null);
    try {
      const page =
        scratchpadDoc.pages[scratchpadDoc.activePageIndex] ??
        scratchpadDoc.pages[0];
      const blob = scratchpadExportPngRef.current
        ? await scratchpadExportPngRef.current()
        : await exportInkPageToPngBlob(page);
      const file = new File([blob], 'scratchpad.png', { type: 'image/png' });
      const uploaded = await uploadChatAttachment(file);
      setPendingAttachments((prev) => [...prev, uploaded]);
      setShowVisionChips(true);
      if (isMobileScratchpad) {
        setScratchpadOpen(false);
        setMobilePane('chat');
      }
      window.setTimeout(() => composerRef.current?.focus(), 60);
    } catch (err) {
      setScratchpadError(
        err instanceof Error
          ? err.message
          : 'Failed to attach scratchpad snapshot.',
      );
    } finally {
      setSendingScratchpad(false);
    }
  }, [session, sendingScratchpad, pendingAttachments.length, scratchpadDoc, isMobileScratchpad]);

  useEffect(() => {
    if (!isOpen || !isNearBottomRef.current) return;
    const el = chatScrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [isOpen, session?.messages, streamingReplyText, statusText]);

  const reloadSessionQuietly = useCallback(
    async (targetId: string) => {
      try {
        const fresh = await getLearnSession(targetId);
        setSession(fresh);
        onSessionMutated?.(fresh);
        return fresh;
      } catch {
        return null;
      }
    },
    [onSessionMutated],
  );

  const handleOpenCitation = useCallback(
    async (citation: ParsedNoteCitation) => {
      if (citation.kind === 'web') {
        window.open(citation.url, '_blank', 'noopener,noreferrer');
        return;
      }

      if (citation.kind === 'note') {
        onOpenNote(citation.id);
        return;
      }

      if (onOpenPdfCitation) {
        onOpenPdfCitation(citation.id, citation.page);
        return;
      }

      setPdfLoadError(null);
      try {
        const att = await getAttachmentMeta(citation.id);
        setPdfPreview({
          attachment: att,
          page: citation.page,
          quote: citation.quote,
          jumpKey: Date.now(),
        });
      } catch (err) {
        setPdfLoadError(
          err instanceof Error
            ? `Could not open cited PDF: ${err.message}`
            : 'Could not open cited PDF.',
        );
      }
    },
    [onOpenNote, onOpenPdfCitation],
  );

  const handleOpenQuiz = useCallback(async (quizId: string) => {
    setLoadingQuiz(true);
    try {
      const detail = await getQuiz(quizId);
      setActiveQuiz(detail);
    } catch {
      // Keep UI resilient
    } finally {
      setLoadingQuiz(false);
    }
  }, []);

  const handleOpenFlashcardDeck = useCallback(async (deckId: string) => {
    setLoadingFlashcardDeck(true);
    try {
      const detail = await getFlashcardDeck(deckId);
      setActiveFlashcardDeck(detail);
    } finally {
      setLoadingFlashcardDeck(false);
    }
  }, []);

  const runStreamTurn = useCallback(
    async (
      message: string,
      options?: {
        pageIndex?: number | null;
        eventKind?: LearnEventKind | null;
        attachments?: ChatAttachment[];
        advanceToPageIndex?: number | null;
      },
    ) => {
      if (!session || streaming) return;
      const trimmed = message.trim();
      if (!trimmed) return;

      const attached = options?.attachments ?? [];
      const targetPageIdx =
        options?.advanceToPageIndex !== undefined
          ? options.advanceToPageIndex
          : options?.pageIndex !== undefined
            ? options.pageIndex
            : session.stage === 'teaching' && session.pages.length > 0
              ? activePageIndex
              : null;

      const optimisticUser: ChatMessage = {
        id: `temp-u-${Date.now()}`,
        role: 'user',
        content: trimmed,
        attachments: attached.length > 0 ? attached : undefined,
        learnPageIndex: targetPageIdx,
        learnEventKind: options?.eventKind ?? null,
        createdAt: new Date().toISOString(),
      };

      setSession((prev) =>
        prev
          ? {
              ...prev,
              messages: [...prev.messages, optimisticUser],
            }
          : prev,
      );

      setStreaming(true);
      setStatusText('Thinking…');
      setStreamingReplyText('');
      setStreamingReasoning('');
      setStreamingCitations([]);

      const ctrl = new AbortController();
      abortRef.current = ctrl;

      let accText = '';
      let accReason = '';
      let accCitations: ChatCitation[] = [];
      let receivedStreamError = false;
      const refreshedDomains = new Set<
        'notes' | 'calendar' | 'tasks' | 'university' | 'learning'
      >();

      try {
        await streamLearnTurn(session.id, {
          message: trimmed,
          pageIndex:
            options?.pageIndex !== undefined
              ? options.pageIndex
              : session.pages.length > 0
                ? activePageIndex
                : null,
          eventKind: options?.eventKind ?? null,
          modelId: selectedModelId,
          attachmentIds: attached.map((a) => a.id),
          enableWebSearch: enableWebSearch && session.scope.allowWebSearch,
          advanceToPageIndex: options?.advanceToPageIndex ?? null,
          signal: ctrl.signal,
          onLearnState: (updatedSession) => {
            setSession((prev) => {
              if (
                mobilePaneRef.current === 'chat' &&
                prev &&
                (updatedSession.pages[updatedSession.currentPageIndex]
                  ?.markdownContent !==
                  prev.pages[prev.currentPageIndex]?.markdownContent ||
                  updatedSession.stage !== prev.stage)
              ) {
                setUnreadTextbookUpdate(true);
              }
              return updatedSession;
            });
            setActivePageIndex(updatedSession.currentPageIndex ?? 0);
            if (updatedSession.stage === 'teaching') {
              setShowAllMessages(false);
            } else if (
              updatedSession.stage === 'verifying' ||
              updatedSession.stage === 'completed'
            ) {
              setShowAllMessages(true);
            }
            onSessionMutated?.(updatedSession);
          },
          onQuizReady: (quizEvt) => {
            if (mobilePaneRef.current === 'chat') {
              setUnreadTextbookUpdate(true);
            }
            setStatusText(`Quiz ready: ${quizEvt.title}`);
          },
          onStatus: (msg) => setStatusText(msg),
          onReasoning: (txt) => {
            accReason += txt;
            setStreamingReasoning(accReason);
          },
          onDelta: (txt) => {
            accText += txt;
            setStreamingReplyText(accText);
          },
          onCitations: (cits) => {
            accCitations = cits;
            setStreamingCitations(cits);
          },
          onMutation: (mut) => {
            if (!refreshedDomains.has(mut.domain)) {
              refreshedDomains.add(mut.domain);
              onRefreshDomain?.(mut.domain);
            }
          },
          onError: (errMsg) => {
            receivedStreamError = true;
            setStatusText(null);
            setSession((prev) =>
              prev
                ? {
                    ...prev,
                    messages: [
                      ...prev.messages,
                      {
                        id: `err-${Date.now()}`,
                        role: 'assistant',
                        content: errMsg,
                        error: true,
                      },
                    ],
                  }
                : prev,
            );
          },
        });
      } catch (err) {
        if ((err as Error).name !== 'AbortError' && !receivedStreamError) {
          const errMessage =
            err instanceof Error ? err.message : 'Streaming turn failed.';
          setSession((prev) =>
            prev
              ? {
                  ...prev,
                  messages: [
                    ...prev.messages,
                    {
                      id: `err-${Date.now()}`,
                      role: 'assistant',
                      content: errMessage,
                      error: true,
                    },
                  ],
                }
              : prev,
          );
        }
      } finally {
        abortRef.current = null;
        setStreaming(false);
        setStatusText(null);
        setStreamingReplyText('');
        setStreamingReasoning('');
        setStreamingCitations([]);

        const fresh = await reloadSessionQuietly(session.id);
        if (fresh?.stage === 'completed') {
          onRefreshDomain?.('learning');
          onRefreshDomain?.('university');
        }
        if (accCitations.length > 0) {
          onRefreshDomain?.('notes');
        }
      }
    },
    [
      activePageIndex,
      enableWebSearch,
      onRefreshDomain,
      onSessionMutated,
      reloadSessionQuietly,
      selectedModelId,
      session,
      streaming,
    ],
  );

  // Trigger optional initial autoPrompt once session finishes loading with 0 messages
  useEffect(() => {
    if (
      !isOpen ||
      !session ||
      loadingSession ||
      streaming ||
      !autoPrompt ||
      session.messages.length > 0
    ) {
      return;
    }
    const key = `${session.id}:${autoPrompt}`;
    if (consumedAutoPromptKeyRef.current === key) return;
    consumedAutoPromptKeyRef.current = key;
    onConsumeAutoPrompt?.();
    void runStreamTurn(autoPrompt);
  }, [
    autoPrompt,
    isOpen,
    loadingSession,
    onConsumeAutoPrompt,
    runStreamTurn,
    session,
    streaming,
  ]);

  const handleSubmitQuizResult = useCallback(
    async (quizId: string, attempt: QuizAttemptDetail) => {
      if (!session) return;

      const isLearnLifecycleQuiz =
        quizId === session.diagnosticQuizId ||
        quizId === session.verificationQuizId;

      onRefreshDomain?.('learning');
      onRefreshDomain?.('university');

      if (!isLearnLifecycleQuiz) {
        await reloadSessionQuietly(session.id);
        return;
      }

      if (
        !beginQuizResultSubmission(
          sentQuizAttemptIdsRef.current,
          inFlightQuizAttemptIdsRef.current,
          attempt.id,
        )
      ) {
        return;
      }

      if (streaming) {
        finishQuizResultSubmission(
          sentQuizAttemptIdsRef.current,
          inFlightQuizAttemptIdsRef.current,
          attempt.id,
          false,
        );
        setFailedQuizSubmission({
          quizId,
          attempt,
          error:
            'Wait for the current tutor response to finish, then retry submitting your quiz results.',
        });
        return;
      }

      setFailedQuizSubmission(null);
      setStreaming(true);
      setStatusText('Reviewing quiz results…');
      setStreamingReplyText('');
      setStreamingReasoning('');
      setStreamingCitations([]);

      const ctrl = new AbortController();
      abortRef.current = ctrl;
      let accText = '';
      let accReason = '';
      let receivedStreamError = false;
      let streamCompleted = false;
      let failureMessage: string | null = null;

      try {
        await streamLearnQuizResult(session.id, {
          quizId,
          attemptId: attempt.id,
          modelId: selectedModelId,
          enableWebSearch: enableWebSearch && session.scope.allowWebSearch,
          signal: ctrl.signal,
          onLearnState: (updatedSession) => {
            setSession(updatedSession);
            setActivePageIndex(updatedSession.currentPageIndex ?? 0);
            if (mobilePaneRef.current === 'chat') {
              setUnreadTextbookUpdate(true);
            }
            if (updatedSession.stage === 'verifying' || updatedSession.stage === 'completed') {
              setShowAllMessages(true);
            }
            onSessionMutated?.(updatedSession);
          },
          onQuizReady: (quizEvt) => {
            if (mobilePaneRef.current === 'chat') {
              setUnreadTextbookUpdate(true);
            }
            setStatusText(`Quiz ready: ${quizEvt.title}`);
          },
          onStatus: (msg) => setStatusText(msg),
          onReasoning: (txt) => {
            accReason += txt;
            setStreamingReasoning(accReason);
          },
          onDelta: (txt) => {
            accText += txt;
            setStreamingReplyText(accText);
          },
          onCitations: (cits) => setStreamingCitations(cits),
          onMutation: (mut) => onRefreshDomain?.(mut.domain),
          onError: (errMsg) => {
            receivedStreamError = true;
            failureMessage = errMsg || 'Quiz result stream returned an error.';
            sentQuizAttemptIdsRef.current.delete(attempt.id);
          },
          onDone: () => {
            if (!receivedStreamError) {
              streamCompleted = true;
            }
          },
        });
      } catch (err) {
        sentQuizAttemptIdsRef.current.delete(attempt.id);
        if (!receivedStreamError) {
          failureMessage =
            (err as Error).name === 'AbortError'
              ? 'Quiz result submission was stopped before completion.'
              : err instanceof Error
                ? err.message
                : 'Could not submit quiz results to the tutor.';
        }
      } finally {
        const succeeded =
          streamCompleted && !receivedStreamError && failureMessage === null;
        finishQuizResultSubmission(
          sentQuizAttemptIdsRef.current,
          inFlightQuizAttemptIdsRef.current,
          attempt.id,
          succeeded,
        );
        if (!succeeded) {
          setFailedQuizSubmission({
            quizId,
            attempt,
            error:
              failureMessage ??
              'Quiz result stream ended unexpectedly. Please retry.',
          });
          if (mobilePaneRef.current === 'chat') {
            setUnreadTextbookUpdate(true);
          }
        }
        abortRef.current = null;
        setStreaming(false);
        setStatusText(null);
        setStreamingReplyText('');
        setStreamingReasoning('');
        setStreamingCitations([]);
        await reloadSessionQuietly(session.id);
      }
    },
    [
      enableWebSearch,
      onRefreshDomain,
      onSessionMutated,
      reloadSessionQuietly,
      selectedModelId,
      session,
      streaming,
    ],
  );

  async function handleSelectPage(targetIndex: number) {
    if (!session || targetIndex < 0 || targetIndex >= session.pages.length) {
      return;
    }
    setActivePageIndex(targetIndex);
    setFloatingAsk(null);
    setUnreadTextbookUpdate(false);
    setPlanDrawerOpen(false);
    try {
      const updated = await setLearnSessionPage(session.id, targetIndex);
      setSession(updated);
      onSessionMutated?.(updated);
    } catch {
      // Ignore transient PATCH failure; local selection already updated
    }
  }

  async function handleNextPage() {
    if (!session) return;
    const currentPage = session.pages[activePageIndex] ?? null;
    const nextIdx = activePageIndex + 1;
    if (nextIdx >= session.pages.length) {
      // Last page -> ask tutor to wrap up teaching & verify
      void runStreamTurn(
        session.goalKind === 'deepen'
          ? 'Ready to wrap up the teaching phase and summarize key takeaways.'
          : 'Ready to wrap up the teaching phase and move to verification.',
        { pageIndex: activePageIndex, eventKind: 'stage_transition' },
      );
      return;
    }

    const nextPage = session.pages[nextIdx];
    await handleSelectPage(nextIdx);
    if (!nextPage.markdownContent) {
      const pageMessages = filterMessagesForLearnPage(
        session.messages,
        activePageIndex,
        false,
      );
      const prompt = buildNextPageAdvancePrompt(
        currentPage,
        nextPage,
        pageMessages,
      );
      void runStreamTurn(prompt, {
        pageIndex: activePageIndex,
        eventKind: 'stage_transition',
        advanceToPageIndex: nextIdx,
      });
    }
  }

  // Stop voice on close or session switch
  useEffect(() => {
    if (!isOpen) {
      setVoiceMode(false);
      seededSessionIdRef.current = null;
      voice.stopSpeaking();
      voice.cancelListening();
    }
  }, [isOpen, voice.cancelListening, voice.stopSpeaking]);

  useEffect(() => {
    return () => {
      if (voiceBannerTimerRef.current !== null) {
        window.clearTimeout(voiceBannerTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    voice.stopSpeaking();
    voice.cancelListening();
    seededSessionIdRef.current = null;
  }, [sessionId, voice.cancelListening, voice.stopSpeaking]);

  // Seed lastSpokenAssistantIdRef once a newly opened/switched session finishes loading
  useEffect(() => {
    if (!isOpen || loadingSession || !session || session.id !== sessionId) return;
    if (seededSessionIdRef.current === session.id) return;
    seededSessionIdRef.current = session.id;
    lastSpokenAssistantIdRef.current = findLatestSpeakableAssistantId(
      session.messages,
    );
  }, [isOpen, loadingSession, session, sessionId]);

  const handleVoiceTurnTranscript = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setVoiceHeardBanner(trimmed);
    if (voiceBannerTimerRef.current !== null) {
      window.clearTimeout(voiceBannerTimerRef.current);
    }
    voiceBannerTimerRef.current = window.setTimeout(() => {
      voiceBannerTimerRef.current = null;
      setVoiceHeardBanner((prev) => (prev === trimmed ? null : prev));
    }, 4500);
    if (voiceModeRef.current && !streaming) {
      void runStreamTurn(trimmed, {
        pageIndex: session?.stage === 'teaching' ? activePageIndex : null,
      });
    } else {
      setDraft((prev) => (prev.trim() ? `${prev.trim()} ${trimmed}` : trimmed));
    }
  };
  handleVoiceTurnTranscriptRef.current = handleVoiceTurnTranscript;

  useEffect(() => {
    if (!isOpen || !voiceMode || streaming || loadingSession || !session) return;
    if (seededSessionIdRef.current !== session.id) return;
    const latestAssistant = [...session.messages]
      .reverse()
      .find((m) => m.role === 'assistant' && !m.error && m.content.trim().length > 0);
    if (!latestAssistant) return;
    if (lastSpokenAssistantIdRef.current === latestAssistant.id) return;
    lastSpokenAssistantIdRef.current = latestAssistant.id;
    voice.speak(latestAssistant.content, latestAssistant.id, () => {
      if (voiceModeRef.current) {
        voice.startListening((t) => handleVoiceTurnTranscriptRef.current(t));
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Justification: auto-speak triggers specifically when streaming finishes on a new assistant message in Voice Mode.
  }, [isOpen, voiceMode, streaming, loadingSession, session?.id, session?.messages]);

  function handleComposerSubmit(e?: FormEvent) {
    e?.preventDefault();
    voice.stopSpeaking();
    voice.cancelListening();
    const trimmed = draft.trim();
    if ((!trimmed && pendingAttachments.length === 0) || streaming || uploadingFiles) {
      return;
    }
    const attached = pendingAttachments;
    const promptToSend =
      trimmed || `Please inspect the ${attached.length} attached file(s).`;
    setDraft('');
    setPendingAttachments([]);
    setUploadError(null);
    void runStreamTurn(promptToSend, {
      attachments: attached,
      eventKind: session?.stage === 'teaching' ? 'side_question' : null,
    });
  }

  function handleComposerKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleComposerSubmit();
    }
  }

  function handleComposerVisionChip(prompt: string) {
    if (streaming || pendingAttachments.length === 0) return;
    const attached = pendingAttachments;
    setPendingAttachments([]);
    setShowVisionChips(false);
    void runStreamTurn(prompt, {
      attachments: attached,
      eventKind: session?.stage === 'teaching' ? 'side_question' : null,
    });
  }

  function handleCheckInSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = checkInInput.trim();
    if (!trimmed || streaming || !session) return;
    setCheckInInput('');
    if (typeof window !== 'undefined' && window.innerWidth < 900) {
      setMobilePane('chat');
    }
    void runStreamTurn(trimmed, {
      pageIndex: activePageIndex,
      eventKind: 'check_in',
    });
  }

  async function handleUploadFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const remaining = 5 - pendingAttachments.length;
    if (remaining <= 0) {
      setUploadError('Maximum 5 attachments per message.');
      return;
    }

    setUploadError(null);
    setUploadingFiles(true);
    try {
      const uploaded: ChatAttachment[] = [];
      for (const file of files.slice(0, remaining)) {
        uploaded.push(await uploadChatAttachment(file));
      }
      setPendingAttachments((prev) => [...prev, ...uploaded]);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'File upload failed.',
      );
    } finally {
      setUploadingFiles(false);
    }
  }

  function handleFileInputChange(e: ChangeEvent<HTMLInputElement>) {
    if (e.target.files) {
      void handleUploadFiles(e.target.files);
    }
    e.target.value = '';
  }

  function handlePaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (let i = 0; i < items.length; i += 1) {
      if (items[i].kind === 'file') {
        const f = items[i].getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      void handleUploadFiles(files);
    }
  }

  function handleDragOver(e: DragEvent<HTMLElement>) {
    e.preventDefault();
    if (!isDragOver) setIsDragOver(true);
  }

  function handleDragLeave(e: DragEvent<HTMLElement>) {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDragOver(false);
  }

  function handleDrop(e: DragEvent<HTMLElement>) {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      void handleUploadFiles(e.dataTransfer.files);
    }
  }

  function handleTextbookSelection() {
    const bodyEl = textbookBodyRef.current;
    const containerEl = textbookScrollRef.current;
    if (!bodyEl || !containerEl) return;

    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
      setFloatingAsk(null);
      return;
    }

    const rawText = sel.toString();
    if (!rawText.trim()) {
      setFloatingAsk(null);
      return;
    }

    const range = sel.getRangeAt(0);
    if (!bodyEl.contains(range.commonAncestorContainer)) {
      setFloatingAsk(null);
      return;
    }

    const rect = range.getBoundingClientRect();
    const containerRect = containerEl.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      setFloatingAsk(null);
      return;
    }

    const top = Math.max(
      8,
      rect.top - containerRect.top + containerEl.scrollTop - 40,
    );
    const maxLeft = Math.max(12, containerRect.width - 132);
    const left = Math.min(
      maxLeft,
      Math.max(12, rect.left - containerRect.left + rect.width / 2 - 52),
    );
    setFloatingAsk({ text: rawText, top, left });
  }

  function handleClickAskFloating() {
    if (!floatingAsk) return;
    const prefix = formatQuotedSelection(floatingAsk.text);
    setDraft((prev) => (prev ? `${prefix}${prev}` : prefix));
    setFloatingAsk(null);
    window.getSelection()?.removeAllRanges();
    setMobilePane('chat');
    window.setTimeout(() => {
      composerRef.current?.focus();
    }, 30);
  }

  const activePage = session?.pages[activePageIndex] ?? null;
  const activePageMarkdown = activePage?.markdownContent ?? '';
  const citationIndex = useMemo(
    () => extractNoteCitations(activePageMarkdown),
    [activePageMarkdown],
  );

  const mergedPageCitations = useMemo<IndexedNoteCitation[]>(() => {
    const items: IndexedNoteCitation[] = [...citationIndex.items];
    const seenKeys = new Set<string>(citationIndex.byKey.keys());
    for (const c of activePage?.citations ?? []) {
      if (c.sourceType !== 'web' || !c.url) continue;
      const safeUrl = sanitizeMarkdownUrl(c.url, 'link');
      if (!safeUrl) continue;
      const key = `web:${safeUrl}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      let site = c.linkLabel ?? '';
      if (!site) {
        try {
          site = new URL(safeUrl).hostname.replace(/^www\./i, '');
        } catch {
          site = safeUrl;
        }
      }
      items.push({
        index: items.length + 1,
        key,
        label: c.title || site,
        citation: {
          kind: 'web',
          url: safeUrl,
          site,
          title: c.title || null,
          quote: null,
          rawUrl: `atrium://web?url=${encodeURIComponent(safeUrl)}`,
        },
      });
    }
    return items;
  }, [activePage?.citations, citationIndex]);

  const textbookMarkdownComponents: Components = useMemo(() => {
    const base = createReadingMarkdownComponents({
      citationIndex,
      onOpenCitation: (citation) => void handleOpenCitation(citation),
      renderImage: ({ src, alt }) => (
        <MarkdownAttachmentImage src={src} alt={alt} />
      ),
    });
    return {
      ...base,
      pre({ children }) {
        if (isValidElement(children)) {
          const props = children.props as {
            className?: string;
            children?: ReactNode;
          };
          const tokens = (props.className ?? '').split(/\s+/);
          if (
            tokens.includes('language-explainer') ||
            tokens.includes('language-atrium-explainer')
          ) {
            const rawCode =
              typeof props.children === 'string'
                ? props.children
                : Array.isArray(props.children)
                  ? props.children.join('')
                  : '';
            return (
              <InlineExplainerFrame
                html={rawCode}
                theme={theme}
                isFullscreen
                isStreaming={streaming}
              />
            );
          }
        }
        const BasePre = base.pre;
        return BasePre ? <BasePre>{children}</BasePre> : <pre>{children}</pre>;
      },
    };
  }, [citationIndex, handleOpenCitation, streaming, theme]);

  const inlineTextbookMarkdownComponents: Components = useMemo(
    () => ({
      ...textbookMarkdownComponents,
      p({ children }) {
        return <>{children}</>;
      },
    }),
    [textbookMarkdownComponents],
  );

  const chatMarkdownComponents: Components = useMemo(
    () => ({
      table({ children }) {
        return (
          <div className="chat-table-scroll">
            <table>{children}</table>
          </div>
        );
      },
      pre({ children }) {
        return renderChatPreBlock(children, theme, streaming);
      },
      img({ src, alt }) {
        return <MarkdownAttachmentImage src={src} alt={alt} />;
      },
      a({ href, children }) {
        const citation = href ? parseNoteCitationUrl(href) : null;
        if (citation) {
          if (citation.kind === 'web') {
            return (
              <a
                href={citation.url}
                target="_blank"
                rel="noopener noreferrer"
                className="notes-reading-link"
                title={citation.title ?? citation.site}
              >
                {children}
              </a>
            );
          }
          return (
            <button
              type="button"
              className="btn btn-ghost btn-xs notes-reading-link"
              onClick={() => void handleOpenCitation(citation)}
            >
              {children}
            </button>
          );
        }
        const safeHref = href ? sanitizeMarkdownUrl(href, 'link') : null;
        if (!safeHref) {
          return <span className="cm-md-link-invalid">{children}</span>;
        }
        return (
          <a
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="notes-reading-link"
          >
            {children}
          </a>
        );
      },
    }),
    [handleOpenCitation, streaming, theme],
  );

  if (!isOpen) return null;

  const sourceChips = session
    ? buildLearnScopeSummary(session.scope, session.sourceLabels)
    : [];
  const stageIndex = session ? getLearnStageIndex(session.stage) : 0;
  const quizCard = session ? resolveLearnQuizCardState(session) : null;
  const quickReplies = session
    ? getQuickRepliesForStage(
        session.stage,
        session.goalKind,
        session.examFormat,
      )
    : [];

  const hasPages = (session?.pages.length ?? 0) > 0;
  const visibleMessages = session
    ? filterMessagesForLearnPage(
        session.messages,
        hasPages && session.stage === 'teaching' ? activePageIndex : null,
        showAllMessages || session.stage !== 'teaching',
      )
    : [];

  const canGoPrev = activePageIndex > 0;
  const hasNextPage = Boolean(
    session && activePageIndex + 1 < session.pages.length,
  );
  const nextPage =
    session && hasNextPage ? session.pages[activePageIndex + 1] : null;
  const isWaitingForPlanApproval = Boolean(
    session &&
      (session.stage === 'planning' ||
        (session.stage === 'teaching' && hasPages && !activePage?.markdownContent)),
  );

  const visionActiveModel = pendingAttachments.some((a) => a.kind === 'image')
    ? models.find((m) => m.id === selectedModelId) ??
      models.find((m) => m.id === defaultVisionModelId)
    : models.find((m) => m.id === selectedModelId);

  return (
    <div
      className="learn-ws-overlay"
      role="region"
      aria-label={session ? `Learn session: ${session.title}` : 'Learn Mode'}
    >
      {/* Top Header */}
      <header className="learn-ws-header">
        <div className="learn-ws-header-left">
          <button
            type="button"
            className="btn btn-ghost btn-sm learn-ws-back-btn"
            onClick={onClose}
            aria-label="Exit Learn Mode"
          >
            <ChevronLeftIcon />
            <span>Back</span>
          </button>

          <div className="learn-ws-title-group">
            <div className="learn-ws-title-row">
              <h1 className="learn-ws-title">
                {session?.title ?? 'Loading Learn Session…'}
              </h1>
              {session && (
                <span className="learn-stage-badge">
                  {formatLearnStageLabel(session.stage)}
                </span>
              )}
              {session?.goalKind && (
                <span className="learn-goal-pill">
                  {session.goalKind === 'recall'
                    ? `Recall${session.examFormat === 'detailed_answer' ? ' · Detailed' : ' · MCQ'}${session.targetMasteryPercent ? ` · ${session.targetMasteryPercent}%` : ''}`
                    : session.goalKind === 'deepen'
                      ? 'Deepen'
                      : 'Custom'}
                </span>
              )}
            </div>
            {sourceChips.length > 0 && (
              <div className="learn-ws-source-chips">
                {sourceChips.map((chip) => (
                  <span key={chip} className="learn-source-chip">
                    {chip}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="learn-ws-header-center">
          <ol className="learn-stage-pills" aria-label="Session stages">
            {LEARN_STAGE_PIPELINE.map((item, idx) => {
              const isDone =
                session?.stage === 'completed' || stageIndex > idx;
              const isActive =
                session?.stage !== 'completed' && stageIndex === idx;
              return (
                <li
                  key={item.stage}
                  className={`learn-stage-pill ${isDone ? 'is-done' : ''} ${isActive ? 'is-active' : ''}`}
                >
                  <span className="learn-stage-num mono-num">{idx + 1}</span>
                  <span>{item.label}</span>
                </li>
              );
            })}
          </ol>
        </div>

        <div className="learn-ws-header-right">
          {session && (
            <button
              type="button"
              className={`btn btn-sm ${scratchpadOpen ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => setScratchpadOpen((prev) => !prev)}
              aria-expanded={scratchpadOpen}
            >
              ✏️ Scratchpad
            </button>
          )}

          {session && session.pages.length > 0 && (
            <button
              type="button"
              className={`btn btn-sm ${planDrawerOpen ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => setPlanDrawerOpen((prev) => !prev)}
              aria-expanded={planDrawerOpen}
            >
              Study Plan (
              {session.pages.filter((p) => p.status === 'completed').length}/
              {session.pages.length})
            </button>
          )}

          {models.length > 0 && (
            <select
              className="learn-ws-model-select"
              value={selectedModelId ?? ''}
              onChange={(e) => onSelectModel(e.target.value || null)}
              aria-label="AI model"
              disabled={streaming}
            >
              <option value="">
                Default ({visionActiveModel?.displayName ?? 'Auto'})
              </option>
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName}
                  {m.supportsVision ? ' 👁' : ''}
                </option>
              ))}
            </select>
          )}

          {session?.scope.allowWebSearch && (
            <button
              type="button"
              className={`chat-tool-chip ${enableWebSearch ? 'is-active' : ''}`}
              onClick={() => setEnableWebSearch((prev) => !prev)}
              disabled={streaming}
              title="Toggle web search for this turn"
            >
              🌐 Web
            </button>
          )}
        </div>
      </header>

      {/* Collapsible Study Plan Drawer */}
      {planDrawerOpen && session && session.pages.length > 0 && (
        <aside className="learn-plan-drawer" aria-label="Study Plan">
          <div className="learn-plan-drawer-header">
            <h2 className="kicker">Study Plan Outline</h2>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => setPlanDrawerOpen(false)}
            >
              Hide
            </button>
          </div>
          <ol className="learn-plan-drawer-list">
            {session.pages.map((p) => {
              const isCurrent = p.pageIndex === activePageIndex;
              const isPublished = Boolean(p.markdownContent);
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    className={`learn-plan-item ${isCurrent ? 'is-current' : ''} is-${p.status}`}
                    onClick={() => void handleSelectPage(p.pageIndex)}
                  >
                    <span className="learn-plan-item-status" aria-hidden="true">
                      {p.status === 'completed'
                        ? '✓'
                        : isCurrent
                          ? '●'
                          : isPublished
                            ? '◐'
                            : '○'}
                    </span>
                    <div className="learn-plan-item-body">
                      <div className="learn-plan-item-title">
                        <span className="mono-num">P{p.pageIndex + 1}.</span>{' '}
                        {p.title}
                      </div>
                      <div className="learn-plan-item-obj muted">
                        {p.objective}
                      </div>
                      {p.prerequisitePageIndices.length > 0 && (
                        <div className="learn-plan-prereqs">
                          Requires:{' '}
                          {p.prerequisitePageIndices
                            .map((i) => `P${i + 1}`)
                            .join(', ')}
                        </div>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ol>
        </aside>
      )}

      {/* Collapsible Desktop Scratchpad Drawer */}
      {scratchpadOpen && !isMobileScratchpad && session && (
        <aside className="learn-scratchpad-drawer" aria-label="Scratchpad">
          <div className="learn-scratchpad-header">
            <div className="learn-scratchpad-title-row">
              <span className="kicker">Scratchpad</span>
              {scratchpadSaveStatus === 'saving' && (
                <span className="meta-text">Saving…</span>
              )}
              {scratchpadSaveStatus === 'saved' && (
                <span className="meta-text">Saved</span>
              )}
              {scratchpadError && (
                <span className="chat-upload-error">{scratchpadError}</span>
              )}
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => setScratchpadOpen(false)}
            >
              Hide
            </button>
          </div>
          {scratchpadLoading ? (
            <div className="learn-scratchpad-loading muted">
              Loading scratchpad…
            </div>
          ) : (
            <InkCanvas
              key={`learn-pad-${session.id}`}
              document={scratchpadDoc}
              onChange={handleScratchpadChange}
              theme={theme}
              multiPage
              compact
              onExportPngRef={scratchpadExportPngRef}
              extraActions={
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  disabled={sendingScratchpad || uploadingFiles}
                  onClick={() => void handleSendScratchpadToTutor()}
                >
                  {sendingScratchpad
                    ? 'Attaching…'
                    : 'Send Sketch to Tutor'}
                </button>
              }
            />
          )}
        </aside>
      )}

      {/* Mobile Pane Toggle */}
      <div className="learn-mobile-switcher" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === 'textbook'}
          className={`learn-mobile-tab ${mobilePane === 'textbook' ? 'is-active' : ''}`}
          onClick={() => {
            setMobilePane('textbook');
            setUnreadTextbookUpdate(false);
          }}
        >
          <span>📖 Textbook</span>
          {unreadTextbookUpdate && mobilePane !== 'textbook' && (
            <span className="learn-unread-dot" aria-label="Updated" />
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === 'chat'}
          className={`learn-mobile-tab ${mobilePane === 'chat' ? 'is-active' : ''}`}
          onClick={() => setMobilePane('chat')}
        >
          <span>💬 Tutor Q&amp;A</span>
        </button>
      </div>

      {/* Main Split Body */}
      {loadingSession && !session ? (
        <div className="learn-ws-loading muted">Loading Learn workspace…</div>
      ) : loadError && !session ? (
        <div className="learn-ws-error">
          <p>{loadError}</p>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Return
          </button>
        </div>
      ) : session ? (
        <div className="learn-ws-split" data-mobile-pane={mobilePane}>
          {/* LEFT PANE: Textbook */}
          <section
            className="learn-textbook-pane"
            aria-label="Interactive Textbook"
          >
            {pdfPreview && (
              <div className="learn-pdf-overlay">
                <PdfViewerPane
                  attachment={pdfPreview.attachment}
                  initialPage={pdfPreview.page}
                  highlightQuote={pdfPreview.quote}
                  jumpKey={pdfPreview.jumpKey}
                  onSwap={() => undefined}
                  onClose={() => setPdfPreview(null)}
                />
              </div>
            )}

            <div
              ref={textbookScrollRef}
              className="learn-textbook-scroll"
              onScroll={() => setFloatingAsk(null)}
            >
              {pdfLoadError && (
                <div className="alert alert-danger">{pdfLoadError}</div>
              )}

              {floatingAsk && (
                <button
                  type="button"
                  className="btn btn-primary btn-xs learn-highlight-ask-btn"
                  style={{
                    top: `${floatingAsk.top}px`,
                    left: `${floatingAsk.left}px`,
                  }}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleClickAskFloating}
                >
                  💬 Ask tutor
                </button>
              )}

              {/* Pre-teaching Intake Card */}
              {session.stage === 'intake' && (
                <div className="learn-stage-card">
                  <span className="kicker">Step 1 · Set Learning Goal</span>
                  <h2 className="learn-card-heading">
                    How would you like to study today?
                  </h2>
                  <p className="muted">
                    Choose exam recall if you want a diagnostic baseline and
                    target mastery check, or pick Deepen Understanding for pure
                    intuition without memorization drills.
                  </p>
                  <div className="learn-goal-cards">
                    <button
                      type="button"
                      className="learn-goal-card"
                      disabled={streaming}
                      onClick={() =>
                        void runStreamTurn(
                          'Help me prepare for an MCQ exam with 80% target mastery.',
                        )
                      }
                    >
                      <strong>Exam Recall (MCQ)</strong>
                      <span className="muted">
                        Diagnostic MCQ quiz → targeted study plan → mastery check
                      </span>
                    </button>
                    <button
                      type="button"
                      className="learn-goal-card"
                      disabled={streaming}
                      onClick={() =>
                        void runStreamTurn(
                          'Help me prepare for a detailed written/oral exam with 80% target mastery.',
                        )
                      }
                    >
                      <strong>Exam Recall (Detailed Answer)</strong>
                      <span className="muted">
                        Open-ended baseline questions → derivation-focused plan
                      </span>
                    </button>
                    <button
                      type="button"
                      className="learn-goal-card"
                      disabled={streaming}
                      onClick={() =>
                        void runStreamTurn(
                          'I want to deepen my conceptual understanding without any formal recall drills.',
                        )
                      }
                    >
                      <strong>Deepen Understanding</strong>
                      <span className="muted">
                        Skips recall quizzes · builds mental models &amp; visuals
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {/* Quiz Launcher Card (Diagnostic or Verification) */}
              {quizCard && (
                <div className="learn-quiz-card">
                  <div className="learn-quiz-card-info">
                    <span className="learn-stage-badge">
                      {quizCard.badgeLabel} Quiz
                    </span>
                    <h3>{quizCard.title}</h3>
                    <p className="muted">{quizCard.description}</p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={loadingQuiz}
                    onClick={() => void handleOpenQuiz(quizCard.quizId)}
                  >
                    {loadingQuiz ? 'Loading…' : quizCard.buttonLabel}
                  </button>
                </div>
              )}

              {failedQuizSubmission && (
                <div
                  className="alert alert-danger learn-quiz-error-banner"
                  role="alert"
                >
                  <div className="learn-quiz-error-text">
                    <strong>Quiz results could not be submitted:</strong>{' '}
                    <span>{failedQuizSubmission.error}</span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={streaming}
                    onClick={() =>
                      void handleSubmitQuizResult(
                        failedQuizSubmission.quizId,
                        failedQuizSubmission.attempt,
                      )
                    }
                  >
                    Retry submitting quiz results
                  </button>
                </div>
              )}

              {/* Diagnostic Baseline Summary Banner */}
              {session.diagnosticSummary && (
                <div className="learn-diagnostic-callout">
                  <span className="kicker">Diagnostic Assessment</span>
                  <p>{session.diagnosticSummary}</p>
                </div>
              )}

              {/* Diagnostic detailed-answer waiting card */}
              {session.stage === 'diagnostic' && !quizCard && (
                <div className="learn-stage-card">
                  <span className="kicker">Step 2 · Diagnostic Probe</span>
                  <h2 className="learn-card-heading">
                    {session.examFormat === 'detailed_answer'
                      ? 'Answer baseline prompts in Tutor Q&A'
                      : 'Preparing diagnostic check…'}
                  </h2>
                  <p className="muted">
                    Once the baseline is assessed, your personalized page-by-page
                    study plan will appear here.
                  </p>
                </div>
              )}

              {/* Plan Preview Card (in planning OR before a page is published) */}
              {isWaitingForPlanApproval && (
                <div className="learn-stage-card">
                  <span className="kicker">
                    {session.pages.length > 0
                      ? 'Study Plan Ready'
                      : 'Designing Study Plan'}
                  </span>
                  {session.pages.length > 0 ? (
                    <>
                      <h2 className="learn-card-heading">
                        {activePage
                          ? `Ready for Page ${activePage.pageIndex + 1}: ${activePage.title}`
                          : 'Review Your Personalized Study Plan'}
                      </h2>
                      <ol className="learn-plan-outline-list">
                        {session.pages.map((p) => (
                          <li
                            key={p.id}
                            className={
                              p.pageIndex === activePageIndex
                                ? 'is-highlighted'
                                : ''
                            }
                          >
                            <div className="learn-plan-outline-title">
                              <strong className="mono-num">
                                Page {p.pageIndex + 1}.
                              </strong>{' '}
                              {p.title}
                            </div>
                            <div className="muted">{p.objective}</div>
                          </li>
                        ))}
                      </ol>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={streaming}
                        onClick={() => {
                          const targetIdx = activePage?.pageIndex ?? 0;
                          void runStreamTurn(
                            targetIdx === 0
                              ? 'Approve the study plan and generate Page 1 now!'
                              : `Generate textbook Page ${targetIdx + 1}: "${activePage?.title ?? ''}" now!`,
                            {
                              pageIndex: targetIdx,
                              eventKind: 'stage_transition',
                            },
                          );
                        }}
                      >
                        {activePage && activePage.pageIndex > 0
                          ? `Generate Page ${activePage.pageIndex + 1}`
                          : 'Approve Plan & Start Page 1'}
                      </button>
                    </>
                  ) : (
                    <>
                      <h2 className="learn-card-heading">
                        Organizing your study roadmap…
                      </h2>
                      <p className="muted">
                        Tell the tutor your focus areas or ask them to generate
                        a study plan from your selected sources.
                      </p>
                    </>
                  )}
                </div>
              )}

              {/* Active Published Textbook Page */}
              {activePage && activePage.markdownContent && (
                <article
                  className="learn-textbook-article"
                  aria-label={`Page ${activePage.pageIndex + 1}: ${activePage.title}`}
                >
                  <header className="learn-page-header">
                    <div className="learn-page-meta">
                      <span className="kicker mono-num">
                        Page {activePage.pageIndex + 1} of{' '}
                        {session.pages.length}
                      </span>
                      {activePage.status === 'completed' && (
                        <span className="learn-page-done-pill">
                          ✓ Completed
                        </span>
                      )}
                      <div className="learn-page-voice-actions">
                        {activePage.readAloudScript?.trim() && (
                          <button
                            type="button"
                            className={`btn btn-ghost btn-xs ${
                              showReadAloudScript ? 'is-active' : ''
                            }`}
                            aria-expanded={showReadAloudScript}
                            onClick={() =>
                              setShowReadAloudScript((prev) => !prev)
                            }
                          >
                            {showReadAloudScript ? 'Hide Script' : '📝 Script'}
                          </button>
                        )}
                        <button
                          type="button"
                          className={`btn btn-ghost btn-xs voice-listen-btn ${
                            voice.speakingId === `page:${activePage.id}`
                              ? 'is-speaking'
                              : ''
                          }`}
                          aria-pressed={
                            voice.speakingId === `page:${activePage.id}`
                          }
                          onClick={() => {
                            const pageVoiceId = `page:${activePage.id}`;
                            if (
                              voice.speakingId === pageVoiceId ||
                              voice.ttsLoadingId === pageVoiceId
                            ) {
                              voice.stopSpeaking();
                            } else {
                              voice.speak(
                                resolveReadAloudText({
                                  title: activePage.title,
                                  markdownContent: activePage.markdownContent,
                                  readAloudScript: activePage.readAloudScript,
                                }),
                                pageVoiceId,
                              );
                            }
                          }}
                        >
                          {voice.ttsLoadingId === `page:${activePage.id}`
                            ? 'Loading…'
                            : voice.speakingId === `page:${activePage.id}`
                              ? '⏹ Stop Reading'
                              : '🔊 Read Page'}
                        </button>
                      </div>
                    </div>
                    <h2 className="learn-page-title">{activePage.title}</h2>
                    {activePage.objective && (
                      <p className="learn-page-objective muted">
                        <ReactMarkdown
                          remarkPlugins={readingRemarkPlugins}
                          rehypePlugins={readingRehypePlugins}
                          urlTransform={readingUrlTransform}
                          components={inlineTextbookMarkdownComponents}
                        >
                          {normalizeBlockMathFences(activePage.objective)}
                        </ReactMarkdown>
                      </p>
                    )}
                    {activePage.prerequisitePageIndices.length > 0 && (
                      <div className="learn-page-prereqs">
                        Builds on:{' '}
                        {activePage.prerequisitePageIndices.map((idx) => (
                          <button
                            key={idx}
                            type="button"
                            className="learn-prereq-chip"
                            onClick={() => void handleSelectPage(idx)}
                          >
                            P{idx + 1}: {session.pages[idx]?.title ?? 'Page'}
                          </button>
                        ))}
                      </div>
                    )}
                  </header>

                  {showReadAloudScript && activePage.readAloudScript?.trim() && (
                    <ReadAloudScriptPanel
                      script={activePage.readAloudScript}
                      readOnly
                      onClose={() => setShowReadAloudScript(false)}
                    />
                  )}

                  {activePage.analogyConcepts &&
                    activePage.analogyConcepts.length > 0 && (
                      <div className="learn-analogy-strip">
                        <span className="kicker">Connects to what you know</span>
                        <div className="learn-analogy-pills">
                          {activePage.analogyConcepts.map((analogy) => (
                            <div key={analogy.id} className="learn-analogy-pill-wrap">
                              <button
                                type="button"
                                className="learn-analogy-pill"
                                aria-expanded={expandedAnalogyId === analogy.id}
                                onClick={() =>
                                  setExpandedAnalogyId((prev) =>
                                    prev === analogy.id ? null : analogy.id,
                                  )
                                }
                              >
                                🔗 {formatAnalogyPillLabel(analogy)}
                              </button>
                              {expandedAnalogyId === analogy.id && (
                                <div className="learn-analogy-popover" role="note">
                                  <p className="learn-analogy-summary">
                                    {analogy.summary || 'No summary available.'}
                                  </p>
                                  <p className="meta-text">
                                    Mastery: {Math.round(analogy.effectiveMastery)}%
                                  </p>
                                  {onOpenConceptInGraph && (
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-xs"
                                      onClick={() =>
                                        onOpenConceptInGraph(analogy.id)
                                      }
                                    >
                                      View in Knowledge Map →
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                  <div
                    ref={textbookBodyRef}
                    className="learn-textbook-markdown notes-reading-body"
                    onMouseUp={handleTextbookSelection}
                    onTouchEnd={handleTextbookSelection}
                  >
                    <ReactMarkdown
                      remarkPlugins={readingRemarkPlugins}
                      rehypePlugins={readingRehypePlugins}
                      urlTransform={readingUrlTransform}
                      components={textbookMarkdownComponents}
                    >
                      {normalizeBlockMathFences(activePage.markdownContent)}
                    </ReactMarkdown>
                  </div>

                  <NoteSourcesFooter
                    citations={mergedPageCitations}
                    onOpenCitation={(c) => void handleOpenCitation(c)}
                  />

                  {activePage.checkInPrompt && (
                    <form
                      className="learn-checkin-card"
                      onSubmit={handleCheckInSubmit}
                    >
                      <span className="kicker">Quick Check-In</span>
                      <p className="learn-checkin-question">
                        <ReactMarkdown
                          remarkPlugins={readingRemarkPlugins}
                          rehypePlugins={readingRehypePlugins}
                          urlTransform={readingUrlTransform}
                          components={inlineTextbookMarkdownComponents}
                        >
                          {normalizeBlockMathFences(activePage.checkInPrompt)}
                        </ReactMarkdown>
                      </p>
                      <div className="learn-checkin-row">
                        <input
                          type="text"
                          className="input"
                          value={checkInInput}
                          onChange={(e) => setCheckInInput(e.target.value)}
                          placeholder="Explain in your own words…"
                          disabled={streaming}
                        />
                        <button
                          type="submit"
                          className="btn btn-primary btn-sm"
                          disabled={streaming || !checkInInput.trim()}
                        >
                          Check
                        </button>
                      </div>
                    </form>
                  )}
                </article>
              )}

              {/* Verifying / Completed Practice Decks & Reference Note Summary */}
              {(session.quizzes.length > 0 ||
                session.flashcards.length > 0) &&
                (session.stage === 'verifying' ||
                  session.stage === 'completed') && (
                  <section className="learn-session-artifacts">
                    <h3 className="kicker">Session Quizzes &amp; Flashcards</h3>
                    <div className="learn-artifacts-chips">
                      {session.quizzes.map((q) => (
                        <button
                          key={q.id}
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => void handleOpenQuiz(q.id)}
                        >
                          📝 {q.title}
                          {q.lastScore !== null
                            ? ` (${q.lastScore}/${q.questionCount})`
                            : ''}
                        </button>
                      ))}
                      {session.flashcards.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => void handleOpenFlashcardDeck(d.id)}
                        >
                          🃏 {d.title} ({d.cardCount} cards)
                        </button>
                      ))}
                    </div>
                  </section>
                )}
            </div>

            {/* Textbook Footer Navigation */}
            <footer className="learn-textbook-footer">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={!canGoPrev || streaming}
                onClick={() => void handleSelectPage(activePageIndex - 1)}
              >
                ← Prev Page
              </button>

              <div className="learn-footer-center">
                {session.savedReferenceNoteId ? (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => onOpenNote(session.savedReferenceNoteId!)}
                  >
                    Open Reference Note →
                  </button>
                ) : (
                  (session.stage === 'verifying' ||
                    session.stage === 'completed') && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={streaming}
                      onClick={() =>
                        void runStreamTurn(
                          'Please save a well-structured Reference Note summarizing all key ideas and citations from this session.',
                        )
                      }
                    >
                      Save Reference Note
                    </button>
                  )
                )}
              </div>

              {session.stage === 'teaching' && hasPages && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={streaming}
                  onClick={() => void handleNextPage()}
                >
                  {hasNextPage
                    ? nextPage?.markdownContent
                      ? `Page ${nextPage.pageIndex + 1} →`
                      : `Next: ${nextPage?.title ?? 'Page'} →`
                    : 'Wrap Up & Verify →'}
                </button>
              )}

              {session.stage !== 'teaching' && hasNextPage && (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={streaming}
                  onClick={() => void handleSelectPage(activePageIndex + 1)}
                >
                  Next Page →
                </button>
              )}
            </footer>
          </section>

          {/* RIGHT PANE: Page-Anchored Tutor Q&A */}
          <section
            className={`learn-chat-pane ${isDragOver ? 'is-drag-over' : ''}`}
            aria-label="Tutor Q&A"
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            <div className="learn-chat-header">
              <div className="learn-chat-header-title">
                <span className="kicker">Tutor Q&amp;A</span>
                {hasPages && session.stage === 'teaching' && activePage && (
                  <span className="muted learn-chat-page-label">
                    · P{activePage.pageIndex + 1}: {activePage.title}
                  </span>
                )}
              </div>
              <div className="learn-chat-header-actions">
                <button
                  type="button"
                  className={`btn btn-ghost btn-xs voice-mode-toggle ${voiceMode ? 'is-active' : ''}`}
                  aria-pressed={voiceMode}
                  onClick={() => {
                    const next = !voiceMode;
                    setVoiceMode(next);
                    if (next && session) {
                      lastSpokenAssistantIdRef.current =
                        findLatestSpeakableAssistantId(session.messages);
                    } else if (!next) {
                      voice.stopSpeaking();
                      voice.cancelListening();
                    }
                  }}
                  title={
                    voiceMode
                      ? 'Turn off hands-free Voice Mode'
                      : 'Enable Voice Mode (auto-read tutor replies and listen)'
                  }
                >
                  🎙️ Voice{voiceMode ? ' On' : ''}
                </button>
                {hasPages && session.stage === 'teaching' && (
                  <div className="learn-chat-filter" role="group">
                    <button
                      type="button"
                      className={`learn-filter-pill ${!showAllMessages ? 'is-active' : ''}`}
                      onClick={() => setShowAllMessages(false)}
                    >
                      This page
                    </button>
                    <button
                      type="button"
                      className={`learn-filter-pill ${showAllMessages ? 'is-active' : ''}`}
                      onClick={() => setShowAllMessages(true)}
                    >
                      All
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div
              ref={chatScrollRef}
              className="learn-chat-messages"
              onScroll={() => {
                const el = chatScrollRef.current;
                if (!el) return;
                isNearBottomRef.current =
                  el.scrollHeight - el.scrollTop - el.clientHeight < 64;
              }}
            >
              {visibleMessages.length === 0 && !streaming && (
                <div className="learn-chat-empty muted">
                  <p>
                    Ask anything about{' '}
                    {activePage && session.stage === 'teaching'
                      ? `Page ${activePage.pageIndex + 1} (${activePage.title})`
                      : 'your selected sources'}
                    , or highlight text in the textbook to ask about an exact
                    passage.
                  </p>
                </div>
              )}

              {visibleMessages.map((msg) => (
                <article
                  key={msg.id}
                  className={`chat-message is-${msg.role} ${msg.error ? 'is-error' : ''}`}
                >
                  <div className="chat-message-meta">
                    <span className="chat-message-role">
                      {msg.role === 'user' ? 'You' : 'Atrium Tutor'}
                    </span>
                    {msg.learnEventKind && (
                      <span className="learn-msg-kind-badge">
                        {msg.learnEventKind.replace('_', ' ')}
                      </span>
                    )}
                    {msg.createdAt && (
                      <span className="chat-message-time muted">
                        {formatRelativeTime(msg.createdAt)}
                      </span>
                    )}
                  </div>

                  {msg.role === 'assistant' ? (
                    <>
                      {msg.reasoning && (
                        <details className="chat-reasoning-drawer">
                          <summary className="chat-reasoning-summary">
                            Reasoning
                          </summary>
                          <div className="chat-reasoning-body">
                            {msg.reasoning}
                          </div>
                        </details>
                      )}
                      <div className="chat-markdown-body">
                        <ReactMarkdown
                          remarkPlugins={CHAT_REMARK_PLUGINS}
                          rehypePlugins={CHAT_REHYPE_PLUGINS}
                          urlTransform={readingUrlTransform}
                          components={chatMarkdownComponents}
                        >
                          {normalizeBlockMathFences(msg.content)}
                        </ReactMarkdown>
                      </div>
                      {msg.content.trim().length > 0 && (
                        <div className="voice-msg-actions">
                          <button
                            type="button"
                            className={`btn btn-ghost btn-xs voice-listen-btn ${
                              voice.speakingId === msg.id ? 'is-speaking' : ''
                            }`}
                            aria-pressed={voice.speakingId === msg.id}
                            onClick={() => {
                              if (
                                voice.speakingId === msg.id ||
                                voice.ttsLoadingId === msg.id
                              ) {
                                voice.stopSpeaking();
                              } else {
                                voice.speak(msg.content, msg.id);
                              }
                            }}
                          >
                            {voice.ttsLoadingId === msg.id
                              ? 'Loading…'
                              : voice.speakingId === msg.id
                                ? '⏹ Stop'
                                : '🔊 Listen'}
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="chat-msg-attachments">
                          {msg.attachments.map((att) =>
                            att.kind === 'image' ? (
                              <ChatAttachmentThumb
                                key={att.id}
                                attachment={att}
                              />
                            ) : (
                              <button
                                key={att.id}
                                type="button"
                                className="chat-attachment-chip"
                                onClick={() =>
                                  void downloadChatAttachment(
                                    att.id,
                                    att.fileName,
                                  )
                                }
                              >
                                <span aria-hidden="true">📎</span>
                                <span>{att.fileName}</span>
                              </button>
                            ),
                          )}
                        </div>
                      )}
                      <p className="chat-user-text">{msg.content}</p>
                    </>
                  )}

                  {msg.citations && msg.citations.length > 0 && (
                    <div className="chat-citations">
                      {msg.citations.map((c) => {
                        if (c.sourceType === 'web') {
                          const safeWebUrl = c.url
                            ? sanitizeMarkdownUrl(c.url, 'link')
                            : null;
                          if (!safeWebUrl) return null;
                          return (
                            <a
                              key={`${c.sourceType}:${c.id}`}
                              href={safeWebUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="chat-citation-chip"
                              title={`Open website: ${safeWebUrl}`}
                            >
                              <span aria-hidden="true">🌐</span>
                              <span className="chat-citation-title">
                                {c.title}
                              </span>
                              {c.linkLabel && (
                                <span className="chat-citation-page">
                                  {c.linkLabel}
                                </span>
                              )}
                            </a>
                          );
                        }

                        return (
                          <button
                            key={`${c.sourceType}:${c.id}`}
                            type="button"
                            className="chat-citation-chip"
                            onClick={() => {
                              if (c.sourceType === 'note') {
                                onOpenNote(c.id);
                              } else {
                                void handleOpenCitation({
                                  kind: 'pdf',
                                  id: c.id,
                                  page: null,
                                  quote: null,
                                  rawUrl: `atrium://pdf/${c.id}`,
                                });
                              }
                            }}
                          >
                            <span aria-hidden="true">
                              {c.sourceType === 'note' ? '📄' : '📎'}
                            </span>
                            <span className="chat-citation-title">
                              {c.title}
                            </span>
                            {c.pageLabel && (
                              <span className="chat-citation-page">
                                {c.pageLabel}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </article>
              ))}

              {streaming && (
                <article className="chat-message is-assistant is-streaming">
                  <div className="chat-message-meta">
                    <span className="chat-message-role">Atrium Tutor</span>
                    {statusText && (
                      <span className="chat-status-pill">
                        <span
                          className="status-dot"
                          data-state="checking"
                          aria-hidden="true"
                        />
                        {statusText}
                      </span>
                    )}
                  </div>
                  {streamingReasoning && (
                    <details className="chat-reasoning-drawer" open>
                      <summary className="chat-reasoning-summary">
                        Thinking
                      </summary>
                      <div className="chat-reasoning-body">
                        {streamingReasoning}
                      </div>
                    </details>
                  )}
                  <div className="chat-markdown-body">
                    {streamingReplyText ? (
                      <ReactMarkdown
                        remarkPlugins={CHAT_REMARK_PLUGINS}
                        rehypePlugins={CHAT_REHYPE_PLUGINS}
                        urlTransform={readingUrlTransform}
                        components={chatMarkdownComponents}
                      >
                        {normalizeBlockMathFences(streamingReplyText)}
                      </ReactMarkdown>
                    ) : (
                      <span className="meta-text">
                        {statusText ?? 'Streaming…'}
                      </span>
                    )}
                  </div>
                  {streamingCitations.length > 0 && (
                    <div className="chat-citations">
                      {streamingCitations.map((c) => (
                        <span
                          key={`${c.sourceType}:${c.id}`}
                          className="chat-citation-chip"
                        >
                          <span aria-hidden="true">
                            {c.sourceType === 'web'
                              ? '🌐'
                              : c.sourceType === 'note'
                                ? '📄'
                                : '📎'}
                          </span>
                          <span className="chat-citation-title">{c.title}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </article>
              )}
            </div>

            {/* Quick Replies + Composer */}
            <div className="learn-chat-composer-wrap">
              {showVisionChips &&
                pendingAttachments.some((a) => a.kind === 'image') && (
                  <div className="learn-quick-replies">
                    {[
                      'Check my steps',
                      'Where did I go wrong?',
                      'Give me a hint',
                    ].map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        className="btn btn-ghost btn-xs learn-quick-reply-chip"
                        disabled={streaming}
                        onClick={() => handleComposerVisionChip(chip)}
                      >
                        ✨ {chip}
                      </button>
                    ))}
                  </div>
                )}

              {quickReplies.length > 0 && (
                <div className="learn-quick-replies">
                  {quickReplies.map((qr) => (
                    <button
                      key={qr.label}
                      type="button"
                      className="btn btn-ghost btn-xs learn-quick-reply-chip"
                      disabled={streaming}
                      onClick={() =>
                        void runStreamTurn(qr.prompt, {
                          eventKind: qr.eventKind ?? null,
                        })
                      }
                    >
                      {qr.label}
                    </button>
                  ))}
                </div>
              )}

              {uploadError && (
                <div className="chat-upload-error">{uploadError}</div>
              )}

              {(voice.ttsError || voice.sttError) && (
                <div className="chat-upload-error" role="alert">
                  {voice.ttsError || voice.sttError}
                </div>
              )}

              {(voice.isListening || voice.sttBusy || voiceHeardBanner) && (
                <div className="voice-live-banner" aria-live="polite">
                  {voice.sttBusy ? (
                    <span>Transcribing speech…</span>
                  ) : voice.isListening ? (
                    <span>
                      <span className="voice-live-dot" aria-hidden="true" />{' '}
                      {voice.interimText || 'Listening…'}
                    </span>
                  ) : (
                    <span>Heard: &ldquo;{voiceHeardBanner}&rdquo;</span>
                  )}
                </div>
              )}

              {pendingAttachments.length > 0 && (
                <div className="chat-pending-attachments">
                  {pendingAttachments.map((att) => (
                    <span key={att.id} className="chat-pending-chip">
                      <span>{att.kind === 'image' ? '🖼️' : '📎'}</span>
                      <span className="chat-pending-name">{att.fileName}</span>
                      <button
                        type="button"
                        className="chat-pending-remove"
                        onClick={() =>
                          setPendingAttachments((prev) =>
                            prev.filter((a) => a.id !== att.id),
                          )
                        }
                        aria-label={`Remove ${att.fileName}`}
                      >
                        <CloseIcon />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <form className="learn-chat-composer" onSubmit={handleComposerSubmit}>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  hidden
                  accept="image/*,.pdf,.docx,.pptx,.txt,.md,.csv,.json,.ics"
                  onChange={handleFileInputChange}
                />
                <button
                  type="button"
                  className="btn btn-ghost btn-icon learn-attach-btn"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={streaming || uploadingFiles}
                  title="Attach image or document"
                  aria-label="Attach image or document"
                >
                  <PlusIcon />
                </button>
                <button
                  type="button"
                  className={`btn btn-ghost btn-icon voice-dictate-btn ${
                    voice.isListening ? 'is-recording voice-recording-pulse' : ''
                  }`}
                  disabled={streaming || voice.sttBusy}
                  aria-pressed={voice.isListening}
                  aria-label={voice.isListening ? 'Stop dictation' : 'Dictate question'}
                  title={voice.isListening ? 'Stop dictation' : 'Dictate with microphone'}
                  onClick={() => {
                    if (voice.isListening) {
                      voice.stopListening();
                    } else {
                      voice.stopSpeaking();
                      voice.startListening((t) =>
                        handleVoiceTurnTranscriptRef.current(t),
                      );
                    }
                  }}
                >
                  {voice.sttBusy ? '…' : voice.isListening ? '⏹' : '🎤'}
                </button>
                <textarea
                  ref={composerRef}
                  className="chat-composer-input learn-chat-input"
                  rows={2}
                  value={draft}
                  onChange={(e) => {
                    if (voice.speakingId || voice.ttsLoadingId) {
                      voice.stopSpeaking();
                    }
                    setDraft(e.target.value);
                  }}
                  onKeyDown={handleComposerKeyDown}
                  onPaste={handlePaste}
                  placeholder="Ask a question about this page…"
                  disabled={streaming}
                />
                {streaming ? (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={abortCurrentStream}
                  >
                    Stop
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm"
                    disabled={
                      uploadingFiles ||
                      (!draft.trim() && pendingAttachments.length === 0)
                    }
                  >
                    Send
                  </button>
                )}
              </form>
            </div>
          </section>
        </div>
      ) : null}

      <QuizPlayerModal
        quiz={activeQuiz}
        loading={loadingQuiz}
        onClose={() => setActiveQuiz(null)}
        onRecordAttempt={(quizId, score, options?: RecordQuizAttemptOptions) =>
          recordQuizAttempt(quizId, score, {
            ...options,
            learnSessionId: session?.id ?? null,
          })
        }
        onAttemptCompleted={(attempt) => {
          if (activeQuiz) {
            void handleSubmitQuizResult(activeQuiz.id, attempt);
          }
        }}
        onCreateFlashcardsFromMisses={async (quizId, attemptId) => {
          const deck = await createFlashcardsFromMissedAttempt(
            quizId,
            attemptId,
          );
          setActiveQuiz(null);
          setActiveFlashcardDeck(deck);
          if (session) await reloadSessionQuietly(session.id);
        }}
        onDelete={async (quizId) => {
          await deleteUniversityQuiz(quizId);
          setActiveQuiz(null);
          if (session) await reloadSessionQuietly(session.id);
        }}
      />

      <FlashcardPlayerModal
        deck={activeFlashcardDeck}
        loading={loadingFlashcardDeck}
        onClose={() => setActiveFlashcardDeck(null)}
        onRecordAttempt={async (deckId, masteredCount) => {
          const updated = await recordFlashcardAttempt(deckId, masteredCount);
          if (session) await reloadSessionQuietly(session.id);
          return updated;
        }}
        onDelete={async (deckId) => {
          await deleteFlashcardDeck(deckId);
          setActiveFlashcardDeck(null);
          if (session) await reloadSessionQuietly(session.id);
        }}
      />

      <dialog
        ref={scratchpadDialogRef}
        className="atrium-dialog ink-modal-dialog"
        aria-label="Scratchpad"
        onCancel={(e) => {
          e.preventDefault();
          setScratchpadOpen(false);
        }}
        onClose={() => setScratchpadOpen(false)}
        {...({ closedby: 'any' } as Record<string, string>)}
      >
        <div className="dialog-header">
          <div>
            <h2 className="dialog-title">Scratchpad</h2>
            <span className="meta-text">
              {scratchpadSaveStatus === 'saving'
                ? 'Saving…'
                : scratchpadSaveStatus === 'saved'
                  ? 'Saved'
                  : 'Draw work to share with your Vision Tutor'}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon-sm"
            aria-label="Close scratchpad"
            onClick={() => setScratchpadOpen(false)}
          >
            <CloseIcon />
          </button>
        </div>
        {scratchpadError && (
          <div className="alert alert-danger">{scratchpadError}</div>
        )}
        <div className="ink-modal-body">
          {scratchpadOpen && isMobileScratchpad && session && !scratchpadLoading ? (
            <InkCanvas
              key={`learn-pad-mobile-${session.id}`}
              document={scratchpadDoc}
              onChange={handleScratchpadChange}
              theme={theme}
              multiPage
              compact
              onExportPngRef={scratchpadExportPngRef}
              extraActions={
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  disabled={sendingScratchpad || uploadingFiles}
                  onClick={() => void handleSendScratchpadToTutor()}
                >
                  {sendingScratchpad
                    ? 'Attaching…'
                    : 'Send Sketch to Tutor'}
                </button>
              }
            />
          ) : (
            <div className="learn-scratchpad-loading muted">
              Loading scratchpad…
            </div>
          )}
        </div>
      </dialog>
    </div>
  );
}

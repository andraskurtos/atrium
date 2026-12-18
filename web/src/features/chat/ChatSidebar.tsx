import { useEffect, useRef, useState } from 'react';
import { downloadAttachment } from '../notes/attachmentsClient';
import { formatRelativeTime } from '../../shared/lib/dateTime';
import { sanitizeMarkdownUrl } from '../notes/markdownUtils';
import { useVoice } from './useVoice';
import { ChatComposer } from './ChatComposer';
import { useChatAttachments } from './useChatAttachments';
import type {
  AiModel,
  ChatAttachment,
  ChatCitation,
  ChatMessage,
  ChatScope,
  ChatThreadSummary,
  DesktopChatMode,
  LearnScope,
  ThemePreference,
  VoiceConfig,
} from '../../types/atrium';
import { CloseIcon, PlusIcon } from '../../shared/components/Icons';
import { SegmentedToggle } from '../../shared/components/SegmentedToggle';
import {
  formatChatModeShortcut,
  resolveEffectiveDesktopChatMode,
} from './chatModeHelpers';
import { ChatMessageBubble } from './ChatMessageBubble';

interface ChatSidebarProps {
  isOpen: boolean;
  mode?: DesktopChatMode;
  isMobile?: boolean;
  isFullscreen: boolean;
  scope: ChatScope;
  isConfigured: boolean;
  modelLabel?: string | null;
  models: AiModel[];
  selectedModelId: string | null;
  defaultVisionModelId: string | null;
  enableWebSearch: boolean;
  allowWriteTools: boolean;
  enableEmailRead: boolean;
  allowEmailSuggestions: boolean;
  messages: ChatMessage[];
  threads: ChatThreadSummary[];
  activeThreadId: string | null;
  loadingThread: boolean;
  streaming: boolean;
  statusText: string | null;
  onClose: () => void;
  onSelectMode?: (mode: DesktopChatMode) => void;
  onToggleFullscreen: () => void;
  onClearScope: () => void;
  onNewChat: () => void;
  onSelectThread: (threadId: string) => void;
  onDeleteThread: (threadId: string) => void;
  onSelectModel: (modelId: string) => void;
  onToggleWebSearch: () => void;
  onToggleWriteTools: () => void;
  onToggleEmailRead: () => void;
  onToggleEmailSuggestions: () => void;
  onSend: (prompt: string, attachments: ChatAttachment[]) => void;
  onStop: () => void;
  onOpenSettings: () => void;
  onOpenNote: (noteId: string) => void;
  onOpenLearnPicker?: (initialScope?: Partial<LearnScope>) => void;
  theme?: ThemePreference;
  voiceConfig?: VoiceConfig | null;
  prefillDraft?: { text: string; nonce: number } | null;
}

export function ChatSidebar({
  isOpen,
  mode,
  isMobile = false,
  isFullscreen,
  scope,
  isConfigured,
  models,
  selectedModelId,
  defaultVisionModelId,
  enableWebSearch,
  allowWriteTools,
  enableEmailRead,
  allowEmailSuggestions,
  messages,
  threads,
  activeThreadId,
  loadingThread,
  streaming,
  statusText,
  onClose,
  onSelectMode,
  onToggleFullscreen,
  onClearScope,
  onNewChat,
  onSelectThread,
  onDeleteThread,
  onSelectModel,
  onToggleWebSearch,
  onToggleWriteTools,
  onToggleEmailRead,
  onToggleEmailSuggestions,
  onSend,
  onStop,
  onOpenSettings,
  onOpenNote,
  onOpenLearnPicker,
  theme = 'system',
  voiceConfig = null,
  prefillDraft = null,
}: ChatSidebarProps) {
  const [draft, setDraft] = useState('');
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);
  const [rendered, setRendered] = useState(isOpen);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setRendered(true);
      setClosing(false);
      return;
    }
    if (!rendered) return;
    setClosing(true);
    const timer = window.setTimeout(() => {
      setRendered(false);
      setClosing(false);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [isOpen, rendered]);
  const chatAttachments = useChatAttachments();
  const { pendingAttachments, uploadingFiles, isDragOver } = chatAttachments;
  const [voiceMode, setVoiceMode] = useState(false);
  const [voiceHeardBanner, setVoiceHeardBanner] = useState<string | null>(null);
  const voiceModeRef = useRef(false);
  voiceModeRef.current = voiceMode;
  const lastSpokenAssistantIdRef = useRef<string | null>(null);
  const prevThreadIdRef = useRef<string | null>(activeThreadId);
  const prevLoadingThreadRef = useRef<boolean>(loadingThread);
  const voiceBannerTimerRef = useRef<number | null>(null);
  const handleVoiceTurnTranscriptRef = useRef<(text: string) => void>(() => {});
  const voice = useVoice(voiceConfig);

  const findLatestSpeakableAssistantId = (list: ChatMessage[]): string | null =>
    [...list]
      .reverse()
      .find((m) => m.role === 'assistant' && !m.error && m.content.trim().length > 0)
      ?.id ?? null;
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const handleMessagesScroll = () => {
    const el = messagesContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    isNearBottomRef.current = distanceFromBottom < 96;
  };

  useEffect(() => {
    if (prefillDraft && prefillDraft.text) {
      setDraft(prefillDraft.text);
      window.setTimeout(() => {
        const el = inputRef.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }, 40);
    }
  }, [prefillDraft]);

  // Re-pin to bottom when opening the chat or switching threads
  useEffect(() => {
    if (!isOpen) return;
    isNearBottomRef.current = true;
    const el = messagesContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [isOpen, activeThreadId]);

  // Auto-scroll on new messages/status ONLY if the user hasn't scrolled up
  useEffect(() => {
    if (!isOpen || !isNearBottomRef.current) return;
    const el = messagesContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [isOpen, messages, statusText]);

  useEffect(() => {
    if (isOpen && isConfigured) {
      inputRef.current?.focus();
    }
  }, [isOpen, isConfigured, scope.courseId, activeThreadId]);

  useEffect(() => {
    if (!isOpen) {
      setMobileHistoryOpen(false);
      setVoiceMode(false);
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
    const prevThreadId = prevThreadIdRef.current;
    const prevLoading = prevLoadingThreadRef.current;
    prevThreadIdRef.current = activeThreadId;
    prevLoadingThreadRef.current = loadingThread;

    // When a brand new chat transitions null -> thread.id mid-stream, do NOT seed
    // lastSpokenAssistantIdRef with the streaming placeholder so Voice Mode speaks it on completion.
    const isNewThreadCreatedMidStream =
      prevThreadId === null && activeThreadId !== null && streaming;

    if (prevThreadId !== activeThreadId && !isNewThreadCreatedMidStream) {
      voice.stopSpeaking();
      voice.cancelListening();
      if (!loadingThread) {
        lastSpokenAssistantIdRef.current = findLatestSpeakableAssistantId(messages);
      }
      return;
    }

    if (prevLoading && !loadingThread) {
      lastSpokenAssistantIdRef.current = findLatestSpeakableAssistantId(messages);
    }
  }, [activeThreadId, loadingThread, messages, streaming, voice.cancelListening, voice.stopSpeaking]);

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
    if (voiceModeRef.current && isConfigured && !streaming && !loadingThread) {
      isNearBottomRef.current = true;
      onSend(trimmed, []);
    } else {
      setDraft((prev) => (prev.trim() ? `${prev.trim()} ${trimmed}` : trimmed));
    }
  };
  handleVoiceTurnTranscriptRef.current = handleVoiceTurnTranscript;

  useEffect(() => {
    if (!isOpen || !voiceMode || streaming || loadingThread) return;
    const latestAssistant = [...messages]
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
  }, [isOpen, voiceMode, streaming, loadingThread, messages]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isFullscreen) {
          onToggleFullscreen();
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isFullscreen, onClose, onToggleFullscreen]);

  function submitDraft() {
    voice.stopSpeaking();
    voice.cancelListening();
    const trimmed = draft.trim();
    if ((!trimmed && pendingAttachments.length === 0) || streaming || !isConfigured || uploadingFiles) {
      return;
    }
    const prompt = trimmed || 'Analyze the attached file(s).';
    const atts = pendingAttachments;
    setDraft('');
    chatAttachments.clearAttachments();
    chatAttachments.clearUploadError();
    isNearBottomRef.current = true;
    onSend(prompt, atts);
  }

  function handleCitationClick(citation: ChatCitation) {
    if (citation.sourceType === 'web') {
      const safe = citation.url ? sanitizeMarkdownUrl(citation.url, 'link') : null;
      if (safe) {
        window.open(safe, '_blank', 'noopener,noreferrer');
      }
      return;
    }
    if (citation.sourceType === 'note') {
      onOpenNote(citation.id);
    } else {
      void downloadAttachment(citation.id, citation.title);
    }
  }

  if (!rendered) return null;

  const isCourseScoped = Boolean(scope.courseId);

  const resolvedMode: DesktopChatMode = resolveEffectiveDesktopChatMode(
    mode ?? (isFullscreen ? 'studio' : 'sidecar'),
    isMobile,
  );
  const isStudio = resolvedMode === 'studio';
  const isSpotlight = resolvedMode === 'spotlight';

  const renderSidebarHeader = () => (
    <header className="chat-sidebar-header">
      <div className="chat-sidebar-title-group">
        <button
          type="button"
          className="btn btn-ghost btn-xs chat-history-mobile-toggle"
          onClick={() => setMobileHistoryOpen((prev) => !prev)}
          aria-expanded={mobileHistoryOpen}
        >
          History ({threads.length})
        </button>
        <span className="chat-brand-badge" aria-hidden="true">✦</span>
        <div className="chat-sidebar-title-text">
          <h2 className="chat-sidebar-title">Atrium AI</h2>
          <span className="meta-text chat-sidebar-subtitle">
            {resolvedMode === 'studio'
              ? 'Full-Focus Studio'
              : resolvedMode === 'spotlight'
                ? `Spotlight · ${formatChatModeShortcut('spotlight')}`
                : 'Sidecar'}
          </span>
        </div>
      </div>
      <div className="chat-sidebar-header-actions">
        <button
          type="button"
          className={`btn btn-ghost btn-icon-sm voice-mode-toggle ${voiceMode ? 'is-active' : ''}`}
          aria-pressed={voiceMode}
          aria-label={voiceMode ? 'Turn off Voice Mode' : 'Enable Voice Mode'}
          onClick={() => {
            const next = !voiceMode;
            setVoiceMode(next);
            if (next) {
              lastSpokenAssistantIdRef.current =
                findLatestSpeakableAssistantId(messages);
            } else {
              voice.stopSpeaking();
              voice.cancelListening();
            }
          }}
          title={
            voiceMode
              ? 'Turn off hands-free Voice Mode'
              : 'Enable Voice Mode (auto-read replies and listen)'
          }
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="9" y="2" width="6" height="12" rx="3" />
            <path d="M5 10a7 7 0 0 0 14 0" />
            <line x1="12" y1="17" x2="12" y2="21" />
          </svg>
        </button>
        {(messages.length > 0 || activeThreadId) && (
          <button
            type="button"
            className="btn btn-ghost btn-xs chat-new-pill-btn"
            onClick={onNewChat}
            disabled={streaming}
            title="Start a new chat thread"
          >
            <PlusIcon />
            <span>New</span>
          </button>
        )}
        {onSelectMode && !isMobile && (
          <SegmentedToggle
            value={resolvedMode}
            onChange={onSelectMode}
            ariaLabel="Chat layout mode"
            className="chat-mode-switcher"
            options={[
              {
                id: 'spotlight',
                label: 'Spotlight',
                title: `Floating Spotlight (${formatChatModeShortcut('spotlight', 'full')})`,
              },
              {
                id: 'sidecar',
                label: 'Sidecar',
                title: `Split Sidecar (${formatChatModeShortcut('sidecar', 'full')})`,
              },
              {
                id: 'studio',
                label: 'Studio',
                title: `Full-Focus Studio (${formatChatModeShortcut('studio', 'full')})`,
              },
            ]}
          />
        )}
        {!onSelectMode && !isMobile && (
          <button
            type="button"
            className="btn btn-ghost btn-xs chat-fullscreen-toggle"
            onClick={onToggleFullscreen}
            aria-pressed={isStudio}
            title={
              isStudio
                ? `Exit Studio mode (${formatChatModeShortcut('studio')})`
                : `Expand to Full-Focus Studio (${formatChatModeShortcut('studio')})`
            }
          >
            <span>{isStudio ? 'Compact' : 'Studio'}</span>
          </button>
        )}
        <button
          type="button"
          className="btn btn-ghost btn-icon-sm"
          onClick={onClose}
          aria-label="Close AI Assistant"
          title="Close (Esc)"
        >
          <CloseIcon />
        </button>
      </div>
    </header>
  );

  return (
    <>
      {!isStudio && (
        <div
          className={`chat-sidebar-backdrop ${isSpotlight ? 'is-spotlight' : 'is-sidecar'} ${closing ? 'is-closing' : ''}`}
          aria-hidden="true"
          onClick={onClose}
        />
      )}
      <aside
        className={`chat-sidebar-drawer chat-mode-${resolvedMode} ${isStudio ? 'is-fullscreen' : ''} ${closing ? 'is-closing' : ''} ${isDragOver ? 'is-drag-over' : ''}`}
        data-chat-mode={resolvedMode}
        role="complementary"
        aria-label="Atrium AI Assistant"
        onDragOver={chatAttachments.handleDragOver}
        onDragLeave={chatAttachments.handleDragLeave}
        onDrop={chatAttachments.handleDrop}
      >
        {isDragOver && (
          <div className="chat-drop-overlay" aria-hidden="true">
            <span>Drop files (.ics, PDF, DOCX, images…) to attach</span>
          </div>
        )}
        {!isStudio && renderSidebarHeader()}

        <div className={`chat-body-layout ${isStudio ? 'is-fullscreen' : ''}`}>
          {(isStudio || mobileHistoryOpen) && (
            <nav
              className={`chat-history-rail ${mobileHistoryOpen ? 'is-mobile-open' : ''}`}
              aria-label="Saved chat history"
            >
              <div className="chat-history-rail-top">
                <button
                  type="button"
                  className="btn btn-primary btn-compact chat-history-new-btn"
                  disabled={streaming}
                  onClick={() => {
                    onNewChat();
                    setMobileHistoryOpen(false);
                  }}
                >
                  <PlusIcon />
                  <span>New chat</span>
                </button>
              </div>
              <div className="chat-history-list">
                {threads.length === 0 ? (
                  <p className="meta-text chat-history-empty">
                    No saved chats yet. Start a conversation and it will appear here.
                  </p>
                ) : (
                  threads.map((thread) => {
                    const active = thread.id === activeThreadId;
                    return (
                      <div
                        key={thread.id}
                        className={`chat-history-item ${active ? 'is-active' : ''}`}
                      >
                        <button
                          type="button"
                          className="chat-history-item-btn"
                          disabled={streaming}
                          onClick={() => {
                            onSelectThread(thread.id);
                            setMobileHistoryOpen(false);
                          }}
                        >
                          <span className="chat-history-item-title">
                            {thread.title}
                          </span>
                          <span className="chat-history-item-meta meta-text">
                            {thread.courseLabel ? `${thread.courseLabel} · ` : ''}
                            {formatRelativeTime(thread.updatedAt)}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="chat-history-item-delete"
                          disabled={streaming}
                          aria-label={`Delete chat ${thread.title}`}
                          title="Delete chat"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteThread(thread.id);
                          }}
                        >
                          ×
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </nav>
          )}

          <div className="chat-main-pane">
            {isStudio && renderSidebarHeader()}
            {isCourseScoped && (
              <div className="chat-sidebar-scope-bar">
                <span className="pill-accent chat-scope-pill">
                  <span>Course: {scope.courseLabel || 'Selected course'}</span>
                  <button
                    type="button"
                    className="chat-scope-clear"
                    onClick={onClearScope}
                    disabled={streaming}
                    aria-label="Switch back to All Atrium scope"
                    title="Switch to All Atrium"
                  >
                    ×
                  </button>
                </span>
              </div>
            )}

            <div
              ref={messagesContainerRef}
              onScroll={handleMessagesScroll}
              className="chat-sidebar-messages"
              aria-live="polite"
            >
              <div className="chat-messages-inner">
                {loadingThread ? (
                  <div className="chat-empty-state">
                    <p className="meta-text">Loading conversation…</p>
                  </div>
                ) : !isConfigured ? (
                  <div className="chat-empty-state">
                    <p className="row-title">Connect your AI model</p>
                    <p className="meta-text">
                      Add an OpenAI-compatible Inference URL and Model name (plus
                      optional API key) in Account settings to start chatting with
                      your notes, courses, and schedule.
                    </p>
                    <button
                      type="button"
                      className="btn btn-primary btn-compact"
                      onClick={() => {
                        onClose();
                        onOpenSettings();
                      }}
                    >
                      Open AI Settings
                    </button>
                  </div>
                ) : messages.length === 0 ? (
                  <div className="chat-empty-state">
                    <h3 className="chat-empty-title">
                      {isCourseScoped
                        ? `Ask about ${scope.courseLabel || 'this course'}`
                        : 'What would you like to work on?'}
                    </h3>
                    <p className="meta-text chat-empty-desc">
                      {isCourseScoped
                        ? 'Questions are strictly scoped to this course’s lectures, notes, and uploaded files.'
                        : 'Ask about today’s schedule, upcoming deadlines, courses, or your notes.'}
                    </p>
                    {onOpenLearnPicker && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-compact"
                        disabled={!isConfigured || streaming}
                        onClick={() =>
                          onOpenLearnPicker(
                            scope.courseId ? { courseIds: [scope.courseId] } : undefined,
                          )
                        }
                      >
                        Start Learn Mode
                      </button>
                    )}
                  </div>
                ) : (
                  messages.map((msg) => (
                    <ChatMessageBubble
                      key={msg.id}
                      id={msg.id}
                      role={msg.role}
                      content={msg.content}
                      reasoning={msg.reasoning}
                      error={msg.error}
                      isStreaming={
                        streaming &&
                        msg.id === messages[messages.length - 1]?.id
                      }
                      attachments={msg.attachments}
                      citations={msg.citations}
                      theme={theme}
                      isFullscreen={isFullscreen}
                      onToggleFullscreen={onToggleFullscreen}
                      onCitationClick={handleCitationClick}
                      voice={voice}
                    />
                  ))
                )}

                {streaming && statusText && (
                  <div className="chat-status-indicator meta-text">
                    <span
                      className="status-dot"
                      data-state="checking"
                      aria-hidden="true"
                    />
                    <span>{statusText}</span>
                  </div>
                )}

                <div ref={endRef} />
              </div>
            </div>

            <ChatComposer
              attachments={chatAttachments}
              voice={voice}
              voiceHeardBanner={voiceHeardBanner}
              onVoiceTranscript={(t) =>
                handleVoiceTurnTranscriptRef.current(t)
              }
              draft={draft}
              onDraftChange={setDraft}
              onSubmit={submitDraft}
              streaming={streaming}
              onStop={onStop}
              accept=".ics,.pdf,.docx,.pptx,.txt,.md,.csv,.json,.png,.jpg,.jpeg,.webp"
              placeholder={
                !isConfigured
                  ? 'Configure AI settings in Account first…'
                  : isCourseScoped
                    ? `Ask about ${scope.courseLabel || 'this course'}…`
                    : 'Ask anything, paste a syllabus link, or drop a Neptun .ics…'
              }
              textareaRef={inputRef}
              isConfigured={isConfigured}
              loadingThread={loadingThread}
              hint={(() => {
                const hasPendingImage = pendingAttachments.some(
                  (a) => a.kind === 'image',
                );
                if (!hasPendingImage) return null;
                const activeModel = models.find((m) => m.id === selectedModelId);
                if (activeModel?.supportsVision) return null;
                const visionFallback = models.find(
                  (m) => m.id === defaultVisionModelId && m.supportsVision,
                );
                return (
                  <p className="meta-text chat-vision-hint">
                    {visionFallback
                      ? `Images will auto-route to ${visionFallback.displayName}.`
                      : 'No vision model configured — enable a vision model in Account → AI Assistant.'}
                  </p>
                );
              })()}
            >
              <button
                type="button"
                className="btn btn-ghost btn-icon-sm chat-attach-btn"
                disabled={!isConfigured || streaming || uploadingFiles}
                onClick={() => chatAttachments.openFilePicker()}
                title="Attach .ics, PDF, DOCX, PPTX, text, or image"
                aria-label="Attach file"
              >
                {uploadingFiles ? (
                  '…'
                ) : (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                  </svg>
                )}
              </button>
              <button
                type="button"
                className={`chat-mode-toggle ${enableWebSearch ? 'is-active' : ''}`}
                disabled={streaming}
                aria-pressed={enableWebSearch}
                onClick={onToggleWebSearch}
                title={
                  enableWebSearch
                    ? 'Web search enabled (click to disable)'
                    : 'Web search disabled (click to enable)'
                }
              >
                Web
              </button>
              <button
                type="button"
                className={`chat-mode-toggle ${allowWriteTools ? 'is-active' : ''}`}
                disabled={streaming}
                aria-pressed={allowWriteTools}
                onClick={onToggleWriteTools}
                title={
                  allowWriteTools
                    ? 'Assistant can read and create/edit items (click for Read-only)'
                    : 'Assistant is Read-only (click to allow Read + Write)'
                }
              >
                {allowWriteTools ? 'Write' : 'Read-only'}
              </button>
              <button
                type="button"
                className={`chat-mode-toggle ${enableEmailRead ? 'is-active' : ''}`}
                disabled={streaming}
                aria-pressed={enableEmailRead}
                onClick={onToggleEmailRead}
                title={
                  enableEmailRead
                    ? 'Email reading enabled for connected mailboxes (read-only; click to disable)'
                    : 'Email reading is off by default (click to let the assistant read your connected mailboxes; read-only, never sends)'
                }
              >
                Email
              </button>
              <button
                type="button"
                className={`chat-mode-toggle ${allowEmailSuggestions ? 'is-active' : ''}`}
                disabled={streaming}
                aria-pressed={allowEmailSuggestions}
                onClick={onToggleEmailSuggestions}
                title={
                  allowEmailSuggestions
                    ? 'Email suggestions on: assistant may propose calendar/university changes for your approval (click to turn off)'
                    : 'Email suggestions off (default): assistant cannot propose changes (click to turn on)'
                }
              >
                Email suggestions
              </button>
              {onOpenLearnPicker && (
                <button
                  type="button"
                  className="chat-mode-toggle"
                  disabled={!isConfigured || streaming}
                  onClick={() =>
                    onOpenLearnPicker(
                      scope.courseId ? { courseIds: [scope.courseId] } : undefined,
                    )
                  }
                  title="Launch structured Learn Mode with split-view textbook & diagnostic check"
                >
                  Learn
                </button>
              )}
              {models.length > 0 && (
                <select
                  className="chat-model-picker"
                  aria-label="Select AI model"
                  value={selectedModelId ?? models[0]?.id ?? ''}
                  disabled={streaming}
                  onChange={(e) => onSelectModel(e.target.value)}
                >
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.displayName}
                      {m.supportsVision ? ' · Vision' : ''}
                    </option>
                  ))}
                </select>
              )}
            </ChatComposer>
          </div>
        </div>
      </aside>
    </>
  );
}

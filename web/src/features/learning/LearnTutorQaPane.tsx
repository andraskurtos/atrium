import type { RefObject } from 'react';
import { formatRelativeTime } from '../../shared/lib/dateTime';
import { SegmentedToggle } from '../../shared/components/SegmentedToggle';
import { MicIcon, PlusIcon, SparklesIcon } from '../../shared/components/Icons';
import type {
  ChatAttachment,
  ChatCitation,
  ChatMessage,
  LearnPage,
  LearnSessionDetail,
  ThemePreference,
} from '../../types/atrium';
import { ChatComposer } from '../chat/ChatComposer';
import { ChatMessageBubble } from '../chat/ChatMessageBubble';
import type { UseChatAttachmentsResult } from '../chat/useChatAttachments';
import type { UseVoiceResult } from '../chat/useVoice';
import type { ParsedNoteCitation } from '../notes/noteCitations';
import type {
  LearnQuickReply,
  LearnWorkspaceChatLayout,
} from './learnHelpers';

export interface LearnTutorQaPaneProps {
  session: LearnSessionDetail;
  activePage: LearnPage | null;
  hasPages: boolean;
  chatLayout: LearnWorkspaceChatLayout;
  streaming: boolean;
  streamingHiddenTurn: boolean;
  streamingReplyText: string;
  streamingReasoning: string;
  streamingCitations: ChatCitation[];
  statusText: string | null;
  visibleMessages: ChatMessage[];
  voiceMode: boolean;
  onToggleVoiceMode: () => void;
  showAllMessages: boolean;
  onChangeShowAllMessages: (showAll: boolean) => void;
  isPageGenerating: boolean;
  qaDisabled: boolean;
  showVisionChips: boolean;
  pendingAttachments: ChatAttachment[];
  onVisionChip: (prompt: string) => void;
  quickReplies: LearnQuickReply[];
  onSelectQuickReply: (reply: LearnQuickReply) => void;
  isDragOver: boolean;
  onDragOver: UseChatAttachmentsResult['handleDragOver'];
  onDragLeave: UseChatAttachmentsResult['handleDragLeave'];
  onDrop: UseChatAttachmentsResult['handleDrop'];
  chatAttachments: UseChatAttachmentsResult;
  draft: string;
  onDraftChange: (value: string) => void;
  voice: UseVoiceResult;
  voiceHeardBanner: string | null;
  onVoiceTranscript: (text: string) => void;
  chatScrollRef: RefObject<HTMLDivElement | null>;
  onChatScroll: () => void;
  onOpenCitation: (citation: ParsedNoteCitation) => void;
  onOpenNote: (noteId: string) => void;
  theme: ThemePreference;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  onComposerSubmit: () => void;
  onStopStreaming: () => void;
  isClosing?: boolean;
}

/**
 * Tutor Q&A pane composition for the Learn workspace: header/scope controls,
 * visible message list, streaming bubble, quick replies, and composer.
 */
export function LearnTutorQaPane({
  session,
  activePage,
  hasPages,
  chatLayout,
  streaming,
  streamingHiddenTurn,
  streamingReplyText,
  streamingReasoning,
  streamingCitations,
  statusText,
  visibleMessages,
  voiceMode,
  onToggleVoiceMode,
  showAllMessages,
  onChangeShowAllMessages,
  isPageGenerating,
  qaDisabled,
  showVisionChips,
  pendingAttachments,
  onVisionChip,
  quickReplies,
  onSelectQuickReply,
  isDragOver,
  onDragOver,
  onDragLeave,
  onDrop,
  chatAttachments,
  draft,
  onDraftChange,
  voice,
  voiceHeardBanner,
  onVoiceTranscript,
  chatScrollRef,
  onChatScroll,
  onOpenCitation,
  onOpenNote,
  theme,
  composerRef,
  onComposerSubmit,
  onStopStreaming,
  isClosing = false,
}: LearnTutorQaPaneProps) {
  return (
    <section
      className={`learn-chat-pane ${chatLayout.isSpotlightMode && chatLayout.isChatVisible ? 'is-spotlight-open' : ''} ${isClosing ? 'is-closing' : ''} ${isDragOver ? 'is-drag-over' : ''}`}
      aria-label="Tutor Q&A"
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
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
            onClick={onToggleVoiceMode}
            title={
              voiceMode
                ? 'Turn off hands-free Voice Mode'
                : 'Enable Voice Mode (auto-read tutor replies and listen)'
            }
          >
            <MicIcon width={13} height={13} />
            Voice{voiceMode ? ' On' : ''}
          </button>
          {hasPages && session.stage === 'teaching' && (
            <SegmentedToggle
              value={showAllMessages ? 'all' : 'page'}
              ariaLabel="Message scope"
              onChange={(next) => onChangeShowAllMessages(next === 'all')}
              options={[
                { id: 'page', label: 'This page' },
                { id: 'all', label: 'All' },
              ]}
            />
          )}
        </div>
      </div>

      <div ref={chatScrollRef} className="learn-chat-messages" onScroll={onChatScroll}>
        {visibleMessages.length === 0 && !streaming && (
          <div className="learn-chat-empty muted">
            <p>
              Ask anything about{' '}
              {activePage && session.stage === 'teaching'
                ? `Page ${activePage.pageIndex + 1} (${activePage.title})`
                : 'your selected sources'}
              , or highlight text in the textbook to ask about an exact passage.
            </p>
          </div>
        )}

        {visibleMessages.map((msg) => (
          <ChatMessageBubble
            key={msg.id}
            id={msg.id}
            role={msg.role}
            content={msg.content}
            reasoning={msg.reasoning}
            error={msg.error}
            meta={
              <>
                <span className="chat-message-role">
                  {msg.role === 'user' ? 'You' : 'Atrium Tutor'}
                </span>
                {msg.learnEventKind && (
                  <span className="learn-msg-kind-badge">
                    {msg.learnEventKind.replace('_', ' ')}
                  </span>
                )}
                {msg.createdAt && (
                  <span className="chat-message-time">
                    {formatRelativeTime(msg.createdAt)}
                  </span>
                )}
              </>
            }
            attachments={msg.attachments}
            citations={msg.citations}
            theme={theme}
            onOpenCitation={(c) => void onOpenCitation(c)}
            onOpenNote={onOpenNote}
            voice={voice}
          />
        ))}

        {streaming && !streamingHiddenTurn && (
          <ChatMessageBubble
            id="learn-streaming"
            role="assistant"
            content={streamingReplyText}
            reasoning={streamingReasoning}
            isStreaming
            reasoningOpenByDefault
            reasoningLabel="Thinking"
            emptyPlaceholder={statusText ?? 'Streaming…'}
            meta={
              <>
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
              </>
            }
            citations={streamingCitations}
            citationsInteractive={false}
            theme={theme}
            onOpenCitation={(c) => void onOpenCitation(c)}
          />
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
                  disabled={qaDisabled}
                  onClick={() => onVisionChip(chip)}
                >
                  <SparklesIcon width={12} height={12} />
                  {chip}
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
                disabled={qaDisabled}
                onClick={() => onSelectQuickReply(qr)}
              >
                {qr.label}
              </button>
            ))}
          </div>
        )}

        <ChatComposer
          variant="learn"
          attachments={chatAttachments}
          voice={voice}
          voiceHeardBanner={voiceHeardBanner}
          onVoiceTranscript={onVoiceTranscript}
          draft={draft}
          onDraftChange={onDraftChange}
          onSubmit={onComposerSubmit}
          streaming={streaming}
          disabled={isPageGenerating}
          onStop={onStopStreaming}
          accept="image/*,.pdf,.docx,.pptx,.txt,.md,.csv,.json,.ics"
          placeholder="Ask a question about this page…"
          textareaRef={composerRef}
        >
          <button
            type="button"
            className="btn btn-ghost btn-xs learn-attach-btn"
            onClick={() => chatAttachments.openFilePicker()}
            disabled={qaDisabled || chatAttachments.uploadingFiles}
            title="Attach image or document"
            aria-label="Attach image or document"
          >
            <PlusIcon />
          </button>
        </ChatComposer>
      </div>
    </section>
  );
}

import {
  createContext,
  isValidElement,
  memo,
  useContext,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import type {
  ChatAttachment,
  ChatCitation,
  ThemePreference,
} from '../../types/atrium';
import { InlineExplainerFrame } from '../study/InlineExplainerFrame';
import { StaticSvgFigure } from '../study/StaticSvgFigure';
import {
  ChatAttachmentThumb,
  MarkdownAttachmentImage,
} from '../notes/MarkdownAttachmentImage';
import { readingUrlTransform } from '../notes/markdownReading';
import {
  parseNoteCitationUrl,
  type ParsedNoteCitation,
} from '../notes/noteCitations';
import {
  normalizeBlockMathFences,
  sanitizeMarkdownUrl,
} from '../notes/markdownUtils';
import { downloadChatAttachment } from './chatClient';
import { SpeakerIcon, StopIcon } from '../../shared/components/Icons';

const CHAT_REMARK_PLUGINS = [remarkGfm, remarkMath];
const CHAT_REHYPE_PLUGINS = [rehypeKatex];

interface ChatMarkdownRenderCtx {
  theme: ThemePreference;
  isFullscreen: boolean;
  isStreaming: boolean;
  onToggleFullscreen?: () => void;
  onOpenCitation?: (citation: ParsedNoteCitation) => void;
}

const ChatMarkdownContext = createContext<ChatMarkdownRenderCtx>({
  theme: 'system',
  isFullscreen: false,
  isStreaming: false,
});

function ChatMarkdownTable({ children }: { children?: ReactNode }) {
  return (
    <div className="chat-table-scroll">
      <table>{children}</table>
    </div>
  );
}

function ChatMarkdownPre({ children }: { children?: ReactNode }) {
  const { theme, isFullscreen, isStreaming, onToggleFullscreen } =
    useContext(ChatMarkdownContext);

  if (isValidElement(children)) {
    const props = children.props as {
      className?: string;
      children?: ReactNode;
    };
    const classTokens = (props.className ?? '').split(/\s+/);
    if (
      classTokens.includes('language-explainer') ||
      classTokens.includes('language-atrium-explainer')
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
          isFullscreen={isFullscreen}
          isStreaming={isStreaming}
          onExpandChat={
            !isFullscreen && onToggleFullscreen ? onToggleFullscreen : undefined
          }
        />
      );
    }
    if (classTokens.includes('language-svg')) {
      const rawCode =
        typeof props.children === 'string'
          ? props.children
          : Array.isArray(props.children)
            ? props.children.join('')
            : '';
      if (rawCode.toLowerCase().includes('<svg')) {
        return <StaticSvgFigure svg={rawCode} isStreaming={isStreaming} />;
      }
    }
  }
  return <pre>{children}</pre>;
}

function ChatMarkdownLink({
  href,
  children,
}: {
  href?: string;
  children?: ReactNode;
}) {
  const { onOpenCitation } = useContext(ChatMarkdownContext);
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
    if (onOpenCitation) {
      return (
        <button
          type="button"
          className="btn btn-ghost btn-xs notes-reading-link"
          onClick={() => onOpenCitation(citation)}
        >
          {children}
        </button>
      );
    }
  }
  const safeHref = href ? sanitizeMarkdownUrl(href, 'link') : null;
  if (!safeHref || safeHref.toLowerCase().startsWith('atrium://')) {
    return <span>{children}</span>;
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
}

const CHAT_MARKDOWN_COMPONENTS = {
  table: ChatMarkdownTable,
  pre: ChatMarkdownPre,
  img: MarkdownAttachmentImage,
  a: ChatMarkdownLink,
};

export interface ChatMarkdownContentProps {
  content: string;
  theme: ThemePreference;
  isFullscreen?: boolean;
  isStreaming?: boolean;
  onToggleFullscreen?: () => void;
  onOpenCitation?: (citation: ParsedNoteCitation) => void;
}

export const ChatMarkdownContent = memo(
  function ChatMarkdownContent({
    content,
    theme,
    isFullscreen = false,
    isStreaming = false,
    onToggleFullscreen,
    onOpenCitation,
  }: ChatMarkdownContentProps) {
    const onToggleRef = useRef(onToggleFullscreen);
    onToggleRef.current = onToggleFullscreen;
    const onCitationRef = useRef(onOpenCitation);
    onCitationRef.current = onOpenCitation;

    const normalized = useMemo(
      () => normalizeBlockMathFences(content),
      [content],
    );
    const hasToggle = Boolean(onToggleFullscreen);
    const hasCitation = Boolean(onOpenCitation);

    const ctxValue = useMemo<ChatMarkdownRenderCtx>(
      () => ({
        theme,
        isFullscreen,
        isStreaming,
        onToggleFullscreen: hasToggle
          ? () => onToggleRef.current?.()
          : undefined,
        onOpenCitation: hasCitation
          ? (c) => onCitationRef.current?.(c)
          : undefined,
      }),
      [theme, isFullscreen, isStreaming, hasToggle, hasCitation],
    );

    return (
      <ChatMarkdownContext.Provider value={ctxValue}>
        <ReactMarkdown
          remarkPlugins={CHAT_REMARK_PLUGINS}
          rehypePlugins={CHAT_REHYPE_PLUGINS}
          urlTransform={readingUrlTransform}
          components={CHAT_MARKDOWN_COMPONENTS}
        >
          {normalized}
        </ReactMarkdown>
      </ChatMarkdownContext.Provider>
    );
  },
  (prev, next) =>
    prev.content === next.content &&
    prev.theme === next.theme &&
    prev.isFullscreen === next.isFullscreen &&
    prev.isStreaming === next.isStreaming,
);

export interface ChatVoiceControl {
  speakingId: string | null;
  ttsLoadingId: string | null;
  speak: (text: string, id: string) => void;
  stopSpeaking: () => void;
}

export interface ChatMessageBubbleProps {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  reasoning?: string | null;
  error?: boolean;
  isStreaming?: boolean;
  reasoningOpenByDefault?: boolean;
  reasoningLabel?: string;
  emptyPlaceholder?: string;
  meta?: ReactNode;
  attachments?: ChatAttachment[];
  citations?: ChatCitation[];
  citationsInteractive?: boolean;
  theme: ThemePreference;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onOpenCitation?: (citation: ParsedNoteCitation) => void;
  onOpenNote?: (noteId: string) => void;
  onCitationClick?: (citation: ChatCitation) => void;
  voice?: ChatVoiceControl;
}

export function ChatMessageBubble({
  id,
  role,
  content,
  reasoning,
  error = false,
  isStreaming = false,
  reasoningOpenByDefault = false,
  reasoningLabel = 'Reasoning',
  emptyPlaceholder,
  meta,
  attachments,
  citations,
  citationsInteractive = true,
  theme,
  isFullscreen = false,
  onToggleFullscreen,
  onOpenCitation,
  onOpenNote,
  onCitationClick,
  voice,
}: ChatMessageBubbleProps) {
  const hasContent = content.trim().length > 0;
  const hasReasoning = Boolean(reasoning && reasoning.trim().length > 0);

  return (
    <div
      className={`chat-bubble-row is-${role} ${error ? 'is-error' : ''} ${
        isStreaming ? 'is-streaming' : ''
      }`}
    >
      <div className="chat-bubble">
        {meta && <div className="chat-message-meta">{meta}</div>}

        {role === 'assistant' ? (
          <>
            {hasReasoning && (
              <details
                className="chat-reasoning-box"
                open={reasoningOpenByDefault || undefined}
              >
                <summary className="chat-reasoning-summary">
                  <span>{reasoningLabel}</span>
                </summary>
                <div className="chat-reasoning-body">{reasoning}</div>
              </details>
            )}
            <div className="chat-markdown-body">
              {hasContent ? (
                <ChatMarkdownContent
                  content={content}
                  theme={theme}
                  isFullscreen={isFullscreen}
                  isStreaming={isStreaming}
                  onToggleFullscreen={onToggleFullscreen}
                  onOpenCitation={onOpenCitation}
                />
              ) : (
                <span className="meta-text">
                  {emptyPlaceholder ?? (hasReasoning ? 'Thinking…' : '…')}
                </span>
              )}
            </div>
            {voice && hasContent && !isStreaming && (
              <div className="voice-msg-actions">
                <button
                  type="button"
                  className={`btn btn-ghost btn-xs voice-listen-btn ${
                    voice.speakingId === id ? 'is-speaking' : ''
                  }`}
                  aria-pressed={voice.speakingId === id}
                  onClick={() => {
                    if (
                      voice.speakingId === id ||
                      voice.ttsLoadingId === id
                    ) {
                      voice.stopSpeaking();
                    } else {
                      voice.speak(content, id);
                    }
                  }}
                >
                  {voice.ttsLoadingId === id ? (
                    'Loading…'
                  ) : voice.speakingId === id ? (
                    <>
                      <StopIcon width={12} height={12} />
                      Stop
                    </>
                  ) : (
                    <>
                      <SpeakerIcon width={12} height={12} />
                      Listen
                    </>
                  )}
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            {attachments && attachments.length > 0 && (
              <div className="chat-msg-attachments">
                {attachments.map((att) =>
                  att.kind === 'image' ? (
                    <ChatAttachmentThumb key={att.id} attachment={att} />
                  ) : (
                    <button
                      key={att.id}
                      type="button"
                      className="chat-attachment-chip"
                      onClick={() =>
                        void downloadChatAttachment(att.id, att.fileName)
                      }
                    >
                      <span aria-hidden="true">📎</span>
                      <span>{att.fileName}</span>
                    </button>
                  ),
                )}
              </div>
            )}
            <p className="chat-user-text">{content}</p>
          </>
        )}

        {citations && citations.length > 0 && (
          <div className="chat-citations" aria-label="Sources">
            {citations.map((c) => {
              if (!citationsInteractive) {
                return (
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
                    {(c.linkLabel || c.pageLabel) && (
                      <span className="chat-citation-page">
                        {c.linkLabel ?? c.pageLabel}
                      </span>
                    )}
                  </span>
                );
              }
              if (onCitationClick) {
                return (
                  <button
                    key={`${c.sourceType}:${c.id}`}
                    type="button"
                    className="chat-citation-chip"
                    onClick={() => onCitationClick(c)}
                    title={
                      c.sourceType === 'web'
                        ? `Open website: ${c.url ?? c.title}`
                        : c.sourceType === 'note'
                          ? `Open note: ${c.title}`
                          : `Download artifact: ${c.title}`
                    }
                  >
                    <span aria-hidden="true">
                      {c.sourceType === 'web'
                        ? '🌐'
                        : c.sourceType === 'note'
                          ? '📄'
                          : '📎'}
                    </span>
                    <span className="chat-citation-title">{c.title}</span>
                    {(c.linkLabel || c.pageLabel) && (
                      <span className="chat-citation-page">
                        {c.linkLabel ?? c.pageLabel}
                      </span>
                    )}
                  </button>
                );
              }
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
                    <span className="chat-citation-title">{c.title}</span>
                    {c.linkLabel && (
                      <span className="chat-citation-page">{c.linkLabel}</span>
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
                    if (c.sourceType === 'note' && onOpenNote) {
                      onOpenNote(c.id);
                    } else if (onOpenCitation) {
                      onOpenCitation({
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
                  <span className="chat-citation-title">{c.title}</span>
                  {c.pageLabel && (
                    <span className="chat-citation-page">{c.pageLabel}</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

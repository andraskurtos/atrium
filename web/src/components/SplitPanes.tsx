import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  downloadAttachment,
  formatFileSize,
  resolveAttachmentImageUrl,
} from '../lib/attachmentsClient';
import { stripFrontmatterForReading } from '../lib/frontmatter';
import {
  createReadingMarkdownComponents,
  readingRehypePlugins,
  readingRemarkPlugins,
} from '../lib/markdownReading';
import { normalizeBlockMathFences } from '../lib/markdownUtils';
import type { ParsedNoteCitation } from '../lib/noteCitations';
import { getNote } from '../lib/notesClient';
import type { AttachmentSummary, NoteDetail } from '../types/atrium';
import { ArrowLeftIcon } from './Icons';

interface PaneChromeProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  onSwap: () => void;
  onClose: () => void;
  children: ReactNode;
}

function PaneChrome({
  title,
  subtitle,
  actions,
  onSwap,
  onClose,
  children,
}: PaneChromeProps) {
  return (
    <section className="notes-split-pane" aria-label={title}>
      <header className="notes-split-pane-header">
        <button
          type="button"
          className="btn btn-ghost btn-xs notes-split-mobile-back"
          onClick={onClose}
          aria-label="Back to note"
        >
          <ArrowLeftIcon />
          <span>Back</span>
        </button>
        <div className="notes-split-pane-title">
          <span className="notes-split-pane-name" title={title}>
            {title}
          </span>
          {subtitle && <span className="meta-text">{subtitle}</span>}
        </div>
        <div className="notes-split-pane-actions">
          {actions}
          <button
            type="button"
            className="btn btn-ghost btn-xs notes-split-swap-btn"
            onClick={onSwap}
            title="Swap sides"
            aria-label="Swap sides"
          >
            ⇄
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs notes-split-close-desktop"
            onClick={onClose}
            title="Close split view"
            aria-label="Close split view"
          >
            ×
          </button>
        </div>
      </header>
      <div className="notes-split-pane-body">{children}</div>
    </section>
  );
}

export function PdfViewerPane({
  attachment,
  initialPage = null,
  highlightQuote = null,
  jumpKey = 0,
  onSwap,
  onClose,
}: {
  attachment: AttachmentSummary;
  initialPage?: number | null;
  highlightQuote?: string | null;
  jumpKey?: number;
  onSwap: () => void;
  onClose: () => void;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setBlobUrl(null);
    setFailed(false);
    void resolveAttachmentImageUrl(attachment.url).then((url) => {
      if (cancelled) return;
      if (url) setBlobUrl(url);
      else setFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [attachment.url]);

  const frameSrc = useMemo(() => {
    if (!blobUrl) return null;
    if (initialPage !== null && initialPage >= 1) {
      return `${blobUrl}#page=${initialPage}`;
    }
    return blobUrl;
  }, [blobUrl, initialPage]);

  const subtitle = [
    'PDF',
    initialPage !== null ? `Page ${initialPage}` : null,
    formatFileSize(attachment.sizeBytes),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <PaneChrome
      title={attachment.fileName}
      subtitle={subtitle}
      onSwap={onSwap}
      onClose={onClose}
      actions={
        <button
          type="button"
          className="btn btn-ghost btn-xs"
          onClick={() =>
            void downloadAttachment(attachment.id, attachment.fileName)
          }
        >
          Download
        </button>
      }
    >
      {(initialPage !== null || highlightQuote) && (
        <div className="notes-split-citation-banner" role="status">
          {initialPage !== null && (
            <span className="pill-accent mono-num">Page {initialPage}</span>
          )}
          {highlightQuote && (
            <span className="notes-split-citation-quote">
              “{highlightQuote}”
            </span>
          )}
        </div>
      )}
      {failed ? (
        <p className="meta-text empty-state">
          Could not load this PDF. Try downloading it instead.
        </p>
      ) : !frameSrc ? (
        <p className="meta-text empty-state">Loading PDF…</p>
      ) : (
        <iframe
          key={`${attachment.id}-${initialPage ?? 0}-${jumpKey}`}
          className="notes-split-pdf-frame"
          src={frameSrc}
          title={attachment.fileName}
        />
      )}
    </PaneChrome>
  );
}

function normalizeMatchText(input: string): string {
  return input.toLowerCase().replace(/\s+/g, ' ').trim();
}

export function NoteReadPane({
  noteId,
  refreshKey,
  targetSection = null,
  highlightQuote = null,
  jumpKey = 0,
  onOpenCitation,
  onOpenInEditor,
  onSwap,
  onClose,
}: {
  noteId: string;
  refreshKey: number;
  targetSection?: string | null;
  highlightQuote?: string | null;
  jumpKey?: number;
  onOpenCitation?: (citation: ParsedNoteCitation) => void;
  onOpenInEditor: (noteId: string) => void;
  onSwap: () => void;
  onClose: () => void;
}) {
  const [note, setNote] = useState<NoteDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const articleRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    void getNote(noteId)
      .then((detail) => {
        if (!cancelled) setNote(detail);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setNote(null);
          setError(err instanceof Error ? err.message : 'Could not load note.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [noteId, refreshKey]);

  const body = note ? stripFrontmatterForReading(note.content) : '';
  const components = useMemo(
    () => createReadingMarkdownComponents({ onOpenCitation }),
    [onOpenCitation],
  );

  // Jump to and highlight the referenced section or quoted excerpt
  useEffect(() => {
    const container = articleRef.current;
    if (!container || !note) return;

    // Clear previous highlights
    container
      .querySelectorAll('.note-citation-target-highlight')
      .forEach((el) => el.classList.remove('note-citation-target-highlight'));

    if (!targetSection && !highlightQuote) return;

    const normQuote = highlightQuote ? normalizeMatchText(highlightQuote) : '';
    const normSection = targetSection ? normalizeMatchText(targetSection) : '';

    let matchedEl: HTMLElement | null = null;

    // 1. Prefer matching the exact quoted text inside a paragraph / list item / blockquote / table cell
    if (normQuote) {
      const blocks = Array.from(
        container.querySelectorAll<HTMLElement>(
          'p, li, blockquote, td, th, h1, h2, h3, h4, h5, h6',
        ),
      );
      matchedEl =
        blocks.find((el) =>
          normalizeMatchText(el.textContent ?? '').includes(normQuote),
        ) ?? null;
    }

    // 2. Fallback (or primary if no quote): match heading by targetSection
    if (!matchedEl && normSection) {
      const headings = Array.from(
        container.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6'),
      );
      matchedEl =
        headings.find((el) =>
          normalizeMatchText(el.textContent ?? '').includes(normSection),
        ) ?? null;
    }

    if (matchedEl) {
      matchedEl.classList.add('note-citation-target-highlight');
      requestAnimationFrame(() => {
        matchedEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    }
  }, [note, targetSection, highlightQuote, jumpKey]);

  return (
    <PaneChrome
      title={note?.title ?? 'Note'}
      subtitle={note?.linkLabel ?? 'Read-only'}
      onSwap={onSwap}
      onClose={onClose}
      actions={
        <button
          type="button"
          className="btn btn-secondary btn-xs"
          onClick={() => onOpenInEditor(noteId)}
          title="Edit this note and move the current one here"
        >
          Open in editor
        </button>
      }
    >
      {(targetSection || highlightQuote) && (
        <div className="notes-split-citation-banner" role="status">
          {targetSection && (
            <span className="pill-accent">§ {targetSection}</span>
          )}
          {highlightQuote && (
            <span className="notes-split-citation-quote">
              “{highlightQuote}”
            </span>
          )}
        </div>
      )}
      {error ? (
        <p className="meta-text empty-state">{error}</p>
      ) : !note ? (
        <p className="meta-text empty-state">Loading note…</p>
      ) : body.trim().length === 0 ? (
        <p className="meta-text empty-state">This note is empty.</p>
      ) : (
        <article ref={articleRef} className="notes-reading-prose">
          <ReactMarkdown
            remarkPlugins={readingRemarkPlugins}
            rehypePlugins={readingRehypePlugins}
            components={components}
          >
            {normalizeBlockMathFences(body)}
          </ReactMarkdown>
        </article>
      )}
    </PaneChrome>
  );
}

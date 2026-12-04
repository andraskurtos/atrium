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
  readingUrlTransform,
} from '../lib/markdownReading';
import { normalizeBlockMathFences } from '../lib/markdownUtils';
import {
  extractNoteCitations,
  type ParsedNoteCitation,
} from '../lib/noteCitations';
import {
  type OpenWikilinkDetail,
  type WikilinkNoteEntry,
} from '../lib/noteWikilinks';
import { getNote } from '../lib/notesClient';
import type { AttachmentSummary, NoteDetail } from '../types/atrium';
import { ArrowLeftIcon } from './Icons';
import { NoteSourcesFooter } from './NoteSourcesFooter';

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
  wikilinkNotes,
  onOpenCitation,
  onOpenWikilink,
  onOpenInEditor,
  onSwap,
  onClose,
}: {
  noteId: string;
  refreshKey: number;
  targetSection?: string | null;
  highlightQuote?: string | null;
  jumpKey?: number;
  wikilinkNotes?: readonly WikilinkNoteEntry[];
  onOpenCitation?: (citation: ParsedNoteCitation) => void;
  onOpenWikilink?: (detail: OpenWikilinkDetail) => void;
  onOpenInEditor: (noteId: string) => void;
  onSwap: () => void;
  onClose: () => void;
}) {
  const [note, setNote] = useState<NoteDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const articleRef = useRef<HTMLElement | null>(null);
  const loadedNoteIdRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    if (loadedNoteIdRef.current !== noteId) {
      setNote(null);
    }
    void getNote(noteId)
      .then((detail) => {
        if (!cancelled) {
          loadedNoteIdRef.current = noteId;
          setNote(detail);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          loadedNoteIdRef.current = null;
          setNote(null);
          setError(err instanceof Error ? err.message : 'Could not load note.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [noteId, refreshKey]);

  const body = note ? stripFrontmatterForReading(note.content) : '';
  const citationIndex = useMemo(() => extractNoteCitations(body), [body]);
  const components = useMemo(
    () =>
      createReadingMarkdownComponents({
        onOpenCitation,
        citationIndex,
        wikilinkNotes,
        onOpenWikilink,
      }),
    [onOpenCitation, citationIndex, wikilinkNotes, onOpenWikilink],
  );

  // Jump to and highlight the referenced section or quoted excerpt
  useEffect(() => {
    const container = articleRef.current;
    if (!container || !note || note.id !== noteId) return;

    // Clear previous highlights
    container
      .querySelectorAll('.note-citation-target-highlight')
      .forEach((el) => el.classList.remove('note-citation-target-highlight'));

    if (!targetSection && !highlightQuote) return;

    const normQuote = highlightQuote ? normalizeMatchText(highlightQuote) : '';
    const normSection = targetSection ? normalizeMatchText(targetSection) : '';

    const headings = Array.from(
      container.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6'),
    );
    const sectionHeading = normSection
      ? headings.find((el) =>
          normalizeMatchText(el.textContent ?? '').includes(normSection),
        ) ?? null
      : null;

    const findBestQuoteMatch = (candidates: HTMLElement[]): HTMLElement | null => {
      const matches = candidates.filter((el) =>
        normalizeMatchText(el.textContent ?? '').includes(normQuote),
      );
      if (matches.length === 0) return null;
      // Prefer deepest/leaf-most matching element (avoid highlighting outer blockquote/li when an inner p/li matches)
      const leaf = matches.find(
        (candidate) =>
          !matches.some((other) => other !== candidate && candidate.contains(other)),
      );
      return leaf ?? matches[0];
    };

    let matchedEl: HTMLElement | null = null;

    if (normQuote) {
      const allBlocks = Array.from(
        container.querySelectorAll<HTMLElement>(
          'p, td, th, pre, h1, h2, h3, h4, h5, h6, li, blockquote',
        ),
      );

      // 1a. If targetSection heading was found, search blocks within that section first
      if (sectionHeading) {
        const headingLevel = Number.parseInt(sectionHeading.tagName.slice(1), 10) || 6;
        const sectionIdx = headings.indexOf(sectionHeading);
        const nextHeading =
          headings
            .slice(sectionIdx + 1)
            .find((h) => (Number.parseInt(h.tagName.slice(1), 10) || 6) <= headingLevel) ??
          null;

        const sectionBlocks = allBlocks.filter((el) => {
          const afterStart = Boolean(
            sectionHeading.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING,
          );
          if (!afterStart) return false;
          if (!nextHeading) return true;
          return Boolean(
            el.compareDocumentPosition(nextHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
          );
        });
        matchedEl = findBestQuoteMatch(sectionBlocks);
      }

      // 1b. Fall back to searching the full note
      if (!matchedEl) {
        matchedEl = findBestQuoteMatch(allBlocks);
      }
    }

    // 2. Fallback (or primary if no quote): highlight matched section heading
    if (!matchedEl && sectionHeading) {
      matchedEl = sectionHeading;
    }

    if (!matchedEl) return;

    matchedEl.classList.add('note-citation-target-highlight');
    const rafId = requestAnimationFrame(() => {
      matchedEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [note, noteId, targetSection, highlightQuote, jumpKey]);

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
            urlTransform={readingUrlTransform}
          >
            {normalizeBlockMathFences(body)}
          </ReactMarkdown>
          <NoteSourcesFooter
            citations={citationIndex.items}
            onOpenCitation={(citation) => {
              if (citation.kind === 'web') {
                window.open(citation.url, '_blank', 'noopener,noreferrer');
                return;
              }
              onOpenCitation?.(citation);
            }}
          />
        </article>
      )}
    </PaneChrome>
  );
}

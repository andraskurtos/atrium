import {
  Children,
  createElement,
  isValidElement,
  useEffect,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import hljs from 'highlight.js/lib/common';
import type { Components, ExtraProps } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import {
  isInternalAttachmentUrl,
  resolveAttachmentImageUrl,
} from './attachmentsClient.ts';
import { extractSketchIdFromPreviewUrl } from './inkEngine.ts';
import { StaticSvgFigure } from '../study/staticSvgFigure.ts';
import {
  CALLOUT_GLYPHS,
  formatCalloutDefaultTitle,
  resolveCalloutTone,
  sanitizeMarkdownUrl,
} from './markdownUtils.ts';
import {
  formatCitationHoverMeta,
  getCitationKey,
  parseNoteCitationUrl,
  type NoteCitationIndex,
  type ParsedNoteCitation,
} from './noteCitations.ts';
import {
  parseWikilinkUrl,
  remarkWikilinks,
  resolveWikilinkTarget,
  type OpenWikilinkDetail,
  type WikilinkNoteEntry,
} from './noteWikilinks.ts';

interface RemarkHtmlTreeNode {
  type: string;
  value?: string;
  children?: RemarkHtmlTreeNode[];
}

function stripHtmlCommentNodes(node: RemarkHtmlTreeNode): void {
  if (!Array.isArray(node.children)) return;
  node.children = node.children.filter((child) => {
    if (
      child.type === 'html' &&
      typeof child.value === 'string' &&
      /^\s*<!--[\s\S]*?-->\s*$/.test(child.value)
    ) {
      return false;
    }
    stripHtmlCommentNodes(child);
    return true;
  });
}

function remarkStripHtmlComments() {
  return (tree: RemarkHtmlTreeNode): void => {
    stripHtmlCommentNodes(tree);
  };
}

export const readingRemarkPlugins = [
  remarkGfm,
  remarkMath,
  remarkWikilinks,
  remarkStripHtmlComments,
];
export const readingRehypePlugins = [rehypeKatex];

function extractCodeText(children: ReactNode): string {
  if (typeof children === 'string') return children;
  if (typeof children === 'number') return String(children);
  if (Array.isArray(children)) return children.map(extractCodeText).join('');
  if (isValidElement<{ children?: ReactNode }>(children)) {
    return extractCodeText(children.props.children);
  }
  return '';
}

function ReadingCodeBlock({ children }: { children?: ReactNode }) {
  const [copied, setCopied] = useState(false);

  const childArr = Children.toArray(children);
  const codeEl =
    childArr.length === 1 &&
    isValidElement<{ className?: string; children?: ReactNode }>(childArr[0])
      ? childArr[0]
      : null;

  const className = codeEl?.props.className ?? '';
  const langMatch = className.match(/language-([a-zA-Z0-9_+#-]+)/);
  const rawLang = langMatch ? langMatch[1].toLowerCase() : '';
  const rawCode = extractCodeText(codeEl ? codeEl.props.children : children).replace(
    /\n$/,
    '',
  );

  if (rawLang === 'svg' && rawCode.toLowerCase().includes('<svg')) {
    return createElement(StaticSvgFigure, {
      svg: rawCode,
      allowSourceToggle: true,
    });
  }

  let highlightedHtml: string | null = null;
  if (rawLang && hljs.getLanguage(rawLang)) {
    try {
      highlightedHtml = hljs.highlight(rawCode, {
        language: rawLang,
        ignoreIllegals: true,
      }).value;
    } catch {
      highlightedHtml = null;
    }
  }

  const handleCopy = () => {
    void navigator.clipboard?.writeText(rawCode).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    });
  };

  return createElement(
    'div',
    { className: 'notes-codeblock' },
    createElement(
      'div',
      { className: 'notes-codeblock-header' },
      createElement(
        'span',
        { className: 'notes-codeblock-lang' },
        rawLang || 'code',
      ),
      createElement(
        'button',
        {
          type: 'button',
          className: 'btn btn-ghost btn-xs notes-codeblock-copy',
          onClick: handleCopy,
        },
        copied ? 'Copied' : 'Copy',
      ),
    ),
    createElement(
      'pre',
      { className: 'notes-codeblock-pre' },
      highlightedHtml !== null
        ? createElement('code', {
            className: `hljs language-${rawLang}`,
            dangerouslySetInnerHTML: { __html: highlightedHtml },
          })
        : createElement('code', { className: 'hljs' }, rawCode),
    ),
  );
}

const CALLOUT_PREFIX_RE =
  /^\[!([a-zA-Z0-9_-]+)\][+-]?(?:$|([ \t]+)([\s\S]*)$)/;

type HastNodeProp = ExtraProps['node'];

function getSingleImageProps(
  node: HastNodeProp,
): { src?: string; alt?: string } | null {
  if (!node || node.children.length !== 1) return null;
  const only = node.children[0];
  if (only.type !== 'element' || only.tagName !== 'img') return null;
  const props = only.properties ?? {};
  const src = typeof props.src === 'string' ? props.src : undefined;
  const alt = typeof props.alt === 'string' ? props.alt : undefined;
  return { src, alt };
}

export function SafeReadingImage({
  src,
  alt,
  standalone = false,
  onEditSketch,
  onTranscribeSketch,
}: {
  src?: string;
  alt?: string;
  standalone?: boolean;
  onEditSketch?: (sketchId: string) => void;
  onTranscribeSketch?: (sketchId: string) => void;
}) {
  const safeSrc = src ? sanitizeMarkdownUrl(src, 'image') : null;
  const sketchId = safeSrc ? extractSketchIdFromPreviewUrl(safeSrc) : null;
  const isInternal = safeSrc ? isInternalAttachmentUrl(safeSrc) : false;
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(
    isInternal ? null : safeSrc,
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (!safeSrc) {
      setResolvedSrc(null);
      return;
    }
    if (!isInternal) {
      setResolvedSrc(safeSrc);
      return;
    }

    let cancelled = false;
    void resolveAttachmentImageUrl(safeSrc).then((blobUrl) => {
      if (cancelled) return;
      if (!blobUrl) {
        setFailed(true);
      } else {
        setResolvedSrc(blobUrl);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isInternal, safeSrc]);

  if (!safeSrc || failed) {
    const fallbackMessage = !safeSrc
      ? alt
        ? `Blocked or invalid image URL (${alt})`
        : 'Blocked or invalid image URL'
      : alt
        ? `Image failed to load: ${alt}`
        : 'Image failed to load';
    const badge = createElement(
      'span',
      { className: 'cm-md-image-fallback' },
      fallbackMessage,
    );
    return standalone
      ? createElement('div', { className: 'cm-md-image-figure' }, badge)
      : badge;
  }

  if (!resolvedSrc) {
    return createElement(
      'span',
      { className: 'meta-text' },
      'Loading image…',
    );
  }

  const imgEl = createElement('img', {
    className: standalone ? 'cm-md-image' : 'cm-md-image cm-md-image-inline',
    src: resolvedSrc,
    alt: alt ?? '',
    loading: 'lazy',
    decoding: 'async',
    referrerPolicy: 'no-referrer',
    onError: () => setFailed(true),
  });

  const sketchActionsBar =
    sketchId && (onEditSketch || onTranscribeSketch)
      ? createElement(
          'div',
          { className: 'ink-sketch-actions' },
          onEditSketch
            ? createElement(
                'button',
                {
                  type: 'button',
                  className: 'btn btn-secondary btn-xs',
                  onClick: () => onEditSketch(sketchId),
                },
                '✏️ Edit Sketch',
              )
            : null,
          onTranscribeSketch
            ? createElement(
                'button',
                {
                  type: 'button',
                  className: 'btn btn-secondary btn-xs',
                  onClick: () => onTranscribeSketch(sketchId),
                },
                '✨ Transcribe to Markdown',
              )
            : null,
        )
      : null;

  if (standalone) {
    return createElement(
      'figure',
      {
        className: sketchId
          ? 'cm-md-image-figure ink-sketch-figure'
          : 'cm-md-image-figure',
      },
      imgEl,
      sketchActionsBar,
      alt && alt.trim().length > 0
        ? createElement('figcaption', { className: 'cm-md-image-caption' }, alt)
        : null,
    );
  }

  return createElement(
    'span',
    {
      className: sketchId
        ? 'notes-reading-inline-image ink-sketch-inline'
        : 'notes-reading-inline-image',
    },
    imgEl,
    sketchActionsBar,
  );
}

function ReadingParagraph({
  node,
  children,
  onEditSketch,
  onTranscribeSketch,
}: {
  node?: HastNodeProp;
  children?: ReactNode;
  onEditSketch?: (sketchId: string) => void;
  onTranscribeSketch?: (sketchId: string) => void;
}) {
  const singleImg = getSingleImageProps(node);
  if (singleImg) {
    return createElement(SafeReadingImage, {
      key: singleImg.src ?? '',
      src: singleImg.src,
      alt: singleImg.alt,
      standalone: true,
      onEditSketch,
      onTranscribeSketch,
    });
  }
  return createElement('p', null, children);
}

export function renderReadingBlockquote(children: ReactNode) {
  const childArray = Children.toArray(children).filter(
    (c) => !(typeof c === 'string' && c.trim() === ''),
  );
  const first = childArray[0];

  if (
    isValidElement<{ children?: ReactNode; node?: HastNodeProp }>(first) &&
    (first.type === 'p' ||
      first.type === ReadingParagraph ||
      first.props.node?.tagName === 'p') &&
    !getSingleImageProps(first.props.node)
  ) {
    const firstChildren = Children.toArray(first.props.children);
    const headerNodes: ReactNode[] = [];
    const restFirstParagraph: ReactNode[] = [];
    let foundBreak = false;
    let stripLeadingNewlineAfterBr = false;

    for (const child of firstChildren) {
      if (!foundBreak) {
        if (isValidElement(child) && child.type === 'br') {
          foundBreak = true;
          stripLeadingNewlineAfterBr = true;
          continue;
        }
        if (typeof child === 'string') {
          const nlIndex = child.indexOf('\n');
          if (nlIndex !== -1) {
            const before = child.slice(0, nlIndex);
            const after = child.slice(nlIndex + 1);
            if (before) headerNodes.push(before);
            if (after) restFirstParagraph.push(after);
            foundBreak = true;
            continue;
          }
        }
        headerNodes.push(child);
      } else {
        if (stripLeadingNewlineAfterBr) {
          stripLeadingNewlineAfterBr = false;
          if (typeof child === 'string' && child.startsWith('\n')) {
            const trimmed = child.slice(1);
            if (trimmed) restFirstParagraph.push(trimmed);
            continue;
          }
        }
        restFirstParagraph.push(child);
      }
    }

    const firstHeaderNode = headerNodes[0];
    if (typeof firstHeaderNode === 'string') {
      const match = CALLOUT_PREFIX_RE.exec(firstHeaderNode);
      const hasValidBoundary =
        match !== null && (Boolean(match[2]) || headerNodes.length === 1);

      if (match && hasValidBoundary) {
        const rawType = match[1];
        const tone = resolveCalloutTone(rawType);
        const firstTitleRemainder = match[3] ?? '';
        const rawTitleNodes: ReactNode[] = [
          ...(firstTitleRemainder ? [firstTitleRemainder] : []),
          ...headerNodes.slice(1),
        ];

        if (
          rawTitleNodes.length > 0 &&
          typeof rawTitleNodes[rawTitleNodes.length - 1] === 'string'
        ) {
          const trimmedEnd = (
            rawTitleNodes[rawTitleNodes.length - 1] as string
          ).replace(/[ \t]+$/, '');
          if (trimmedEnd) {
            rawTitleNodes[rawTitleNodes.length - 1] = trimmedEnd;
          } else {
            void rawTitleNodes.pop();
          }
        }

        const hasCustomTitle = rawTitleNodes.some(
          (n) => !(typeof n === 'string' && n.trim() === ''),
        );
        const titleContent: ReactNode = hasCustomTitle
          ? rawTitleNodes
          : formatCalloutDefaultTitle(rawType);

        const bodyNodes: ReactNode[] = [];
        const hasRestFirstParagraph = restFirstParagraph.some(
          (n) => !(typeof n === 'string' && n.trim() === ''),
        );
        if (hasRestFirstParagraph) {
          bodyNodes.push(
            createElement(
              'p',
              { key: 'callout-first-body' },
              ...restFirstParagraph,
            ),
          );
        }
        bodyNodes.push(...childArray.slice(1));

        return createElement(
          'div',
          { className: `notes-callout is-${tone}` },
          createElement(
            'div',
            { className: `notes-callout-header is-${tone}` },
            createElement(
              'span',
              { className: 'cm-md-callout-icon', 'aria-hidden': 'true' },
              CALLOUT_GLYPHS[tone],
            ),
            createElement('span', null, titleContent),
          ),
          bodyNodes.length > 0
            ? createElement('div', { className: 'notes-callout-body' }, bodyNodes)
            : null,
        );
      }
    }
  }

  return createElement('blockquote', null, children);
}

export function readingUrlTransform(
  url: string,
  key?: string,
  node?: { tagName?: string },
): string {
  if (key === 'src' || node?.tagName === 'img') {
    return sanitizeMarkdownUrl(url, 'image') ?? '';
  }
  const citation = parseNoteCitationUrl(url);
  if (citation) {
    return citation.rawUrl;
  }
  const wikilink = parseWikilinkUrl(url);
  if (wikilink) {
    return wikilink.rawUrl;
  }
  const safe = sanitizeMarkdownUrl(url, 'link');
  return safe ?? '';
}

export interface ReadingImageRenderProps {
  src?: string;
  alt?: string;
  standalone: boolean;
}

export function createReadingMarkdownComponents(options?: {
  onOpenCitation?: (citation: ParsedNoteCitation) => void;
  citationIndex?: NoteCitationIndex;
  onOpenWikilink?: (detail: OpenWikilinkDetail) => void;
  wikilinkNotes?: readonly WikilinkNoteEntry[];
  renderImage?: (props: ReadingImageRenderProps) => ReactNode;
  onEditSketch?: (sketchId: string) => void;
  onTranscribeSketch?: (sketchId: string) => void;
}): Components {
  let citationCounter = 0;
  const fallbackNums = new Map<string, number>();
  const customRenderImage = options?.renderImage;

  return {
    p: customRenderImage
      ? ({ node, children }) => {
          const singleImg = getSingleImageProps(node);
          if (singleImg) {
            return customRenderImage({
              src: singleImg.src,
              alt: singleImg.alt,
              standalone: true,
            });
          }
          return createElement('p', null, children);
        }
      : ({ node, children }) =>
          createElement(ReadingParagraph, {
            node,
            onEditSketch: options?.onEditSketch,
            onTranscribeSketch: options?.onTranscribeSketch,
            children,
          }),
    pre({ children }) {
      return createElement(ReadingCodeBlock, null, children);
    },
    blockquote({ children }) {
      return renderReadingBlockquote(children);
    },
    table({ children }) {
      return createElement(
        'div',
        { className: 'chat-table-scroll notes-reading-table-wrap' },
        createElement('table', null, children),
      );
    },
    a({ href, children }) {
      const wikilink = href ? parseWikilinkUrl(href) : null;
      if (wikilink) {
        const isSameNoteSection =
          !wikilink.target && Boolean(wikilink.section);
        const resolvedNote =
          !isSameNoteSection && options?.wikilinkNotes
            ? resolveWikilinkTarget(wikilink.target, options.wikilinkNotes)
            : null;
        const isResolved =
          isSameNoteSection ||
          options?.wikilinkNotes === undefined ||
          resolvedNote !== null;
        const tooltip = isSameNoteSection
          ? `Jump to section “${wikilink.section}”`
          : isResolved
            ? `Open note “${resolvedNote?.title ?? wikilink.target}”${wikilink.section ? ` › § ${wikilink.section}` : ''}`
            : `Create & open note “${wikilink.target}”`;

        return createElement(
          'a',
          {
            href: `#wikilink-${encodeURIComponent(wikilink.target || wikilink.section || '')}`,
            className: `notes-reading-wikilink ${isResolved ? 'is-resolved' : 'is-unresolved'}`,
            'data-wikilink-target': wikilink.target,
            'data-wikilink-section': wikilink.section ?? undefined,
            title: tooltip,
            onClick: (e: ReactMouseEvent<HTMLAnchorElement>) => {
              e.preventDefault();
              options?.onOpenWikilink?.({
                target: wikilink.target,
                section: wikilink.section,
                alias: wikilink.alias,
                openInSplit: e.metaKey || e.ctrlKey || e.altKey,
              });
            },
          },
          children,
        );
      }

      const citation = href ? parseNoteCitationUrl(href) : null;
      if (citation) {
        const meta = formatCitationHoverMeta(citation);
        const key = getCitationKey(citation);
        let num = options?.citationIndex?.byKey.get(key)?.index;
        if (num === undefined) {
          num = fallbackNums.get(key);
          if (num === undefined) {
            num = fallbackNums.size + 1;
            fallbackNums.set(key, num);
          }
        }
        const tooltipId = `note-cit-tip-${num}-${++citationCounter}`;
        const labelText = extractCodeText(children).trim();

        const triggerEl =
          citation.kind === 'web'
            ? createElement(
                'a',
                {
                  href: citation.url,
                  target: '_blank',
                  rel: 'noopener noreferrer',
                  className: 'note-citation-sup is-web mono-num',
                  'aria-describedby': tooltipId,
                },
                String(num),
              )
            : createElement(
                'button',
                {
                  type: 'button',
                  className: `note-citation-sup is-${citation.kind} mono-num`,
                  'aria-describedby': tooltipId,
                  onClick: (e: ReactMouseEvent<HTMLButtonElement>) => {
                    e.preventDefault();
                    options?.onOpenCitation?.(citation);
                  },
                },
                String(num),
              );

        return createElement(
          'sup',
          { className: 'note-citation-wrap' },
          triggerEl,
          createElement(
            'span',
            { id: tooltipId, className: 'note-citation-popover', role: 'tooltip' },
            createElement(
              'span',
              { className: 'note-citation-popover-head' },
              createElement('strong', null, meta.headerLabel),
              createElement(
                'span',
                { className: 'note-citation-popover-action' },
                meta.actionLabel,
              ),
            ),
            labelText
              ? createElement(
                  'span',
                  { className: 'note-citation-popover-label' },
                  labelText,
                )
              : null,
            meta.quote
              ? createElement(
                  'span',
                  { className: 'note-citation-popover-quote' },
                  `“${meta.quote}”`,
                )
              : null,
          ),
        );
      }

      const safeHref = href ? sanitizeMarkdownUrl(href, 'link') : null;
      if (!safeHref) {
        return createElement(
          'span',
          {
            className: 'cm-md-link-invalid',
            title: 'Blocked unsafe or invalid URL',
          },
          children,
        );
      }
      return createElement(
        'a',
        {
          href: safeHref,
          target: '_blank',
          rel: 'noopener noreferrer',
          className: 'notes-reading-link',
        },
        children,
      );
    },
    img({ src, alt }) {
      if (customRenderImage) {
        return customRenderImage({ src, alt, standalone: false });
      }
      return createElement(SafeReadingImage, {
        key: src ?? '',
        src,
        alt,
        standalone: false,
        onEditSketch: options?.onEditSketch,
        onTranscribeSketch: options?.onTranscribeSketch,
      });
    },
  };
}

export const readingMarkdownComponents: Components =
  createReadingMarkdownComponents();

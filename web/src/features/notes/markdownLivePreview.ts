import {
  HighlightStyle,
  syntaxHighlighting,
  syntaxTree,
} from '@codemirror/language';
import {
  Facet,
  StateField,
  type EditorState,
  type Extension,
  type Range,
} from '@codemirror/state';
import {
  Decoration,
  EditorView,
  WidgetType,
  type DecorationSet,
} from '@codemirror/view';
import { tags } from '@lezer/highlight';
import katex from 'katex';
import {
  isInternalAttachmentUrl,
  resolveAttachmentImageUrl,
} from './attachmentsClient.ts';
import { findFrontmatterRange } from './frontmatter.ts';
import { extractSketchIdFromPreviewUrl } from './inkEngine.ts';
import { sanitizeSvgMarkup } from '../study/svgSanitizer.ts';
import {
  CALLOUT_GLYPHS,
  parseCalloutHeaderLine,
  sanitizeMarkdownUrl,
  type CalloutTone,
} from './markdownUtils.ts';
import {
  formatCitationHoverMeta,
  getCitationKey,
  parseNoteCitationUrl,
  type ParsedNoteCitation,
} from './noteCitations.ts';
import {
  findWikilinks,
  parseWikilinkInner,
  resolveWikilinkTarget,
  type OpenWikilinkDetail,
  type WikilinkNoteEntry,
} from './noteWikilinks.ts';

export const wikilinkNotesFacet = Facet.define<
  readonly WikilinkNoteEntry[] | undefined,
  readonly WikilinkNoteEntry[] | undefined
>({
  combine: (values) =>
    values.length > 0 ? values[values.length - 1] : undefined,
});

class CitationSupWidget extends WidgetType {
  readonly index: number;
  readonly label: string;
  readonly citation: ParsedNoteCitation;

  constructor(index: number, label: string, citation: ParsedNoteCitation) {
    super();
    this.index = index;
    this.label = label;
    this.citation = citation;
  }

  eq(other: CitationSupWidget): boolean {
    return (
      other.index === this.index &&
      other.label === this.label &&
      other.citation.rawUrl === this.citation.rawUrl
    );
  }

  toDOM(): HTMLElement {
    const meta = formatCitationHoverMeta(this.citation);
    const sup = document.createElement('sup');
    sup.className = 'note-citation-wrap cm-md-citation-wrap';

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = `note-citation-sup is-${this.citation.kind} mono-num cm-md-citation`;
    trigger.textContent = String(this.index);
    trigger.setAttribute('data-href', this.citation.rawUrl);
    trigger.setAttribute('data-citation', 'true');
    trigger.setAttribute('data-citation-active', 'false');
    trigger.setAttribute(
      'aria-label',
      `Citation ${this.index}: ${meta.headerLabel}`,
    );
    trigger.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (this.citation.kind === 'web') {
        window.open(this.citation.url, '_blank', 'noopener,noreferrer');
        return;
      }
      trigger.dispatchEvent(
        new CustomEvent('atrium:open-citation', {
          detail: this.citation,
          bubbles: true,
        }),
      );
    });
    sup.appendChild(trigger);

    const popover = document.createElement('span');
    popover.className = 'note-citation-popover';
    popover.setAttribute('role', 'tooltip');

    const head = document.createElement('span');
    head.className = 'note-citation-popover-head';
    const strong = document.createElement('strong');
    strong.textContent = meta.headerLabel;
    const action = document.createElement('span');
    action.className = 'note-citation-popover-action';
    action.textContent = meta.actionLabel;
    head.appendChild(strong);
    head.appendChild(action);
    popover.appendChild(head);

    if (this.label) {
      const labelEl = document.createElement('span');
      labelEl.className = 'note-citation-popover-label';
      labelEl.textContent = this.label;
      popover.appendChild(labelEl);
    }

    if (meta.quote) {
      const quoteEl = document.createElement('span');
      quoteEl.className = 'note-citation-popover-quote';
      quoteEl.textContent = `“${meta.quote}”`;
      popover.appendChild(quoteEl);
    }

    sup.appendChild(popover);
    return sup;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

class CalloutHeaderWidget extends WidgetType {
  readonly tone: CalloutTone;
  readonly title: string;

  constructor(tone: CalloutTone, title: string) {
    super();
    this.tone = tone;
    this.title = title;
  }

  override eq(other: CalloutHeaderWidget): boolean {
    return other.tone === this.tone && other.title === this.title;
  }

  override toDOM(): HTMLElement {
    const header = document.createElement('span');
    header.className = `cm-md-callout-title is-${this.tone}`;

    const icon = document.createElement('span');
    icon.className = 'cm-md-callout-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = CALLOUT_GLYPHS[this.tone];

    const label = document.createElement('span');
    label.textContent = this.title;

    header.appendChild(icon);
    header.appendChild(label);
    return header;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

class CodeBlockLangWidget extends WidgetType {
  readonly language: string;

  constructor(language: string) {
    super();
    this.language = language;
  }

  override eq(other: CodeBlockLangWidget): boolean {
    return other.language === this.language;
  }

  override toDOM(): HTMLElement {
    const header = document.createElement('span');
    header.className = 'cm-md-code-lang-bar';
    const badge = document.createElement('span');
    badge.className = 'cm-md-code-lang';
    badge.textContent = this.language || 'code';
    header.appendChild(badge);
    return header;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

class SvgBlockWidget extends WidgetType {
  readonly svgMarkup: string;

  constructor(svgMarkup: string) {
    super();
    this.svgMarkup = svgMarkup;
  }

  override eq(other: SvgBlockWidget): boolean {
    return other.svgMarkup === this.svgMarkup;
  }

  override toDOM(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'cm-md-svg-widget';
    wrap.setAttribute('aria-label', 'SVG illustration (click to edit)');
    wrap.innerHTML = this.svgMarkup;
    return wrap;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

class KatexWidget extends WidgetType {
  readonly expr: string;
  readonly displayMode: boolean;

  constructor(expr: string, displayMode: boolean) {
    super();
    this.expr = expr;
    this.displayMode = displayMode;
  }

  override eq(other: KatexWidget): boolean {
    return other.expr === this.expr && other.displayMode === this.displayMode;
  }

  override toDOM(): HTMLElement {
    const el = document.createElement(this.displayMode ? 'div' : 'span');
    el.className = this.displayMode ? 'cm-md-math-block' : 'cm-md-math-inline';
    try {
      el.innerHTML = katex.renderToString(this.expr, {
        displayMode: this.displayMode,
        throwOnError: false,
        strict: false,
        trust: false,
      });
    } catch {
      el.textContent = this.expr;
    }
    return el;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

class HorizontalRuleWidget extends WidgetType {
  override eq(): boolean {
    return true;
  }

  override toDOM(): HTMLElement {
    const hr = document.createElement('hr');
    hr.className = 'cm-md-hr';
    hr.setAttribute('aria-hidden', 'true');
    return hr;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

class ImageWidget extends WidgetType {
  readonly alt: string;
  readonly safeUrl: string | null;
  readonly rawUrl: string;

  constructor(alt: string, safeUrl: string | null, rawUrl: string) {
    super();
    this.alt = alt;
    this.safeUrl = safeUrl;
    this.rawUrl = rawUrl;
  }

  override eq(other: ImageWidget): boolean {
    return (
      other.alt === this.alt &&
      other.safeUrl === this.safeUrl &&
      other.rawUrl === this.rawUrl
    );
  }

  override toDOM(): HTMLElement {
    const sketchId = this.safeUrl
      ? extractSketchIdFromPreviewUrl(this.safeUrl)
      : null;

    const figure = document.createElement('figure');
    figure.className = sketchId
      ? 'cm-md-image-figure ink-sketch-figure'
      : 'cm-md-image-figure';

    if (!this.safeUrl) {
      const fallback = document.createElement('div');
      fallback.className = 'cm-md-image-fallback';
      fallback.textContent = this.alt
        ? `Blocked or invalid image URL (${this.alt})`
        : 'Blocked or invalid image URL';
      figure.appendChild(fallback);
      return figure;
    }

    const img = document.createElement('img');
    img.className = 'cm-md-image';
    img.alt = this.alt;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';

    const showFallback = () => {
      figure.innerHTML = '';
      const fallback = document.createElement('div');
      fallback.className = 'cm-md-image-fallback';
      fallback.textContent = this.alt
        ? `Image failed to load: ${this.alt}`
        : `Image failed to load (${this.rawUrl})`;
      figure.appendChild(fallback);
    };

    img.addEventListener('error', showFallback);

    if (isInternalAttachmentUrl(this.safeUrl)) {
      void resolveAttachmentImageUrl(this.safeUrl).then((blobUrl) => {
        if (!blobUrl) {
          showFallback();
          return;
        }
        img.src = blobUrl;
      });
    } else {
      img.src = this.safeUrl;
    }

    figure.appendChild(img);

    if (sketchId) {
      const actions = document.createElement('div');
      actions.className = 'ink-sketch-actions';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-secondary btn-xs';
      editBtn.textContent = '✏️ Edit Sketch';
      editBtn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      editBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        editBtn.dispatchEvent(
          new CustomEvent('atrium:edit-sketch', {
            detail: { sketchId, rawUrl: this.rawUrl },
            bubbles: true,
          }),
        );
      });
      actions.appendChild(editBtn);

      const transcribeBtn = document.createElement('button');
      transcribeBtn.type = 'button';
      transcribeBtn.className = 'btn btn-secondary btn-xs';
      transcribeBtn.textContent = '✨ Transcribe to Markdown';
      transcribeBtn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      transcribeBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        transcribeBtn.dispatchEvent(
          new CustomEvent('atrium:transcribe-sketch', {
            detail: { sketchId, rawUrl: this.rawUrl },
            bubbles: true,
          }),
        );
      });
      actions.appendChild(transcribeBtn);

      figure.appendChild(actions);
    }

    if (this.alt.trim()) {
      const caption = document.createElement('figcaption');
      caption.className = 'cm-md-image-caption';
      caption.textContent = this.alt;
      figure.appendChild(caption);
    }

    return figure;
  }

  override ignoreEvent(event: Event): boolean {
    return (
      event.target instanceof Element &&
      Boolean(event.target.closest('.ink-sketch-actions'))
    );
  }
}

function isRangeActive(state: EditorState, from: number, to: number): boolean {
  for (const range of state.selection.ranges) {
    if (range.from <= to && range.to >= from) {
      return true;
    }
  }
  return false;
}

function buildLivePreviewDecorations(state: EditorState): DecorationSet {
  const decorations: Range<Decoration>[] = [];
  const citationNumbers = new Map<string, number>();
  const doc = state.doc;
  const hiddenRanges: Array<{ from: number; to: number }> = [];

  const isFullyHidden = (from: number, to: number): boolean =>
    hiddenRanges.some((r) => from >= r.from && to <= r.to);

  const overlapsHidden = (from: number, to: number): boolean =>
    hiddenRanges.some((r) => from < r.to && to > r.from);

  const pushReplace = (
    from: number,
    to: number,
    spec: Parameters<typeof Decoration.replace>[0] = {},
  ): boolean => {
    if (to <= from || overlapsHidden(from, to)) return false;
    hiddenRanges.push({ from, to });
    decorations.push(Decoration.replace(spec).range(from, to));
    return true;
  };

  const fullText = doc.toString();
  const wikilinkNotes = state.facet(wikilinkNotesFacet);

  // Hide leading YAML frontmatter block in Live Preview when cursor is outside it
  const fmRange = findFrontmatterRange(fullText);
  if (fmRange && !isRangeActive(state, fmRange.from, fmRange.to)) {
    pushReplace(fmRange.from, fmRange.bodyStart);
  }

  const codeSkipRanges: Array<{ from: number; to: number }> = [];
  const wikilinkSkipRanges: Array<{ from: number; to: number }> = [];
  if (fmRange) {
    codeSkipRanges.push({ from: fmRange.from, to: fmRange.bodyStart });
    wikilinkSkipRanges.push({ from: fmRange.from, to: fmRange.bodyStart });
  }
  syntaxTree(state).iterate({
    enter({ name, from, to, node }) {
      if (
        name === 'FencedCode' ||
        name === 'InlineCode' ||
        name === 'CodeBlock'
      ) {
        codeSkipRanges.push({ from, to });
        wikilinkSkipRanges.push({ from, to });
      } else if (
        name === 'HTMLBlock' ||
        ((name === 'Link' || name === 'Image') && node.getChild('URL'))
      ) {
        wikilinkSkipRanges.push({ from, to });
      }
    },
  });

  const overlapsCode = (from: number, to: number): boolean =>
    codeSkipRanges.some((r) => from < r.to && to > r.from);

  // Hide standalone HTML comment lines (e.g. <!-- atrium:ingredients:start -->)
  // in Live Preview when the cursor is outside them
  for (let ln = 1; ln <= doc.lines; ln += 1) {
    const line = doc.line(ln);
    if (!/^\s*<!--.*-->\s*$/.test(line.text)) continue;
    if (overlapsCode(line.from, line.to)) continue;
    if (isRangeActive(state, line.from, line.to)) continue;

    if (ln < doc.lines) {
      pushReplace(line.from, line.to + 1);
    } else if (ln > 1) {
      pushReplace(line.from - 1, line.to);
    } else {
      pushReplace(line.from, line.to);
    }
  }

  const preMathBlockRe = /(\$\$\$|\$\$)([\s\S]+?)\1/g;
  let preBm: RegExpExecArray | null;
  while ((preBm = preMathBlockRe.exec(fullText)) !== null) {
    const mFrom = preBm.index;
    const mTo = mFrom + preBm[0].length;
    if (preBm[2].trim() && !overlapsCode(mFrom, mTo)) {
      wikilinkSkipRanges.push({ from: mFrom, to: mTo });
    }
  }
  const preInlineMathRe = /(?<!\\)(?<!\$)\$(?!\$)([^$\n]+?)(?<!\\)\$(?!\$)/g;
  let preIm: RegExpExecArray | null;
  while ((preIm = preInlineMathRe.exec(fullText)) !== null) {
    const mFrom = preIm.index;
    const mTo = mFrom + preIm[0].length;
    if (preIm[1].trim() && !overlapsCode(mFrom, mTo)) {
      wikilinkSkipRanges.push({ from: mFrom, to: mTo });
    }
  }

  const wikilinks = findWikilinks(fullText, wikilinkSkipRanges);
  const crossesIntoWikilink = (from: number, to: number): boolean =>
    wikilinks.some(
      (w) =>
        (from >= w.from && from < w.to) || (to > w.from && to <= w.to),
    );

  syntaxTree(state).iterate({
    enter(nodeRef) {
      const { name, from, to, node } = nodeRef;

      if (isFullyHidden(from, to)) {
        return false;
      }

      // 1. Headings (ATXHeading1 .. ATXHeading6)
      if (name.startsWith('ATXHeading')) {
        if (overlapsHidden(from, to)) return;
        const level = Number.parseInt(name.slice('ATXHeading'.length), 10);
        if (level >= 1 && level <= 6) {
          const line = doc.lineAt(from);
          decorations.push(
            Decoration.line({
              attributes: { class: `cm-md-line-h${level}` },
            }).range(line.from),
          );

          if (!isRangeActive(state, line.from, line.to)) {
            let seenOpeningMark = false;
            let child = node.firstChild;
            while (child) {
              if (child.name === 'HeaderMark') {
                if (!seenOpeningMark) {
                  seenOpeningMark = true;
                  const nextChar =
                    child.to < line.to
                      ? doc.sliceString(child.to, child.to + 1)
                      : '';
                  pushReplace(
                    child.from,
                    nextChar === ' ' ? child.to + 1 : child.to,
                  );
                } else {
                  const prevChar =
                    child.from > line.from
                      ? doc.sliceString(child.from - 1, child.from)
                      : '';
                  pushReplace(
                    prevChar === ' ' ? child.from - 1 : child.from,
                    child.to,
                  );
                }
              }
              child = child.nextSibling;
            }
          }
        }
        return;
      }

      // 2. Bold (StrongEmphasis)
      if (name === 'StrongEmphasis') {
        if (overlapsHidden(from, to) || crossesIntoWikilink(from, to)) return;
        decorations.push(
          Decoration.mark({ class: 'cm-md-strong' }).range(from, to),
        );
        if (!isRangeActive(state, from, to)) {
          let child = node.firstChild;
          while (child) {
            if (child.name === 'EmphasisMark') {
              pushReplace(child.from, child.to);
            }
            child = child.nextSibling;
          }
        }
        return;
      }

      // 3. Italic (Emphasis)
      if (name === 'Emphasis') {
        if (overlapsHidden(from, to) || crossesIntoWikilink(from, to)) return;
        decorations.push(
          Decoration.mark({ class: 'cm-md-em' }).range(from, to),
        );
        if (!isRangeActive(state, from, to)) {
          let child = node.firstChild;
          while (child) {
            if (child.name === 'EmphasisMark') {
              pushReplace(child.from, child.to);
            }
            child = child.nextSibling;
          }
        }
        return;
      }

      // 3b. Inline code (`code`)
      if (name === 'InlineCode') {
        if (overlapsHidden(from, to)) return;
        if (!isRangeActive(state, from, to)) {
          let child = node.firstChild;
          while (child) {
            if (child.name === 'CodeMark') {
              pushReplace(child.from, child.to);
            }
            child = child.nextSibling;
          }
        }
        return;
      }

      // 4. Blockquotes & Callouts (> [!type] Title)
      if (name === 'Blockquote') {
        const startLineNo = doc.lineAt(from).number;
        const endLineNo = doc.lineAt(to).number;
        const firstLine = doc.line(startLineNo);
        const callout = parseCalloutHeaderLine(
          doc.sliceString(from, firstLine.to),
        );

        if (callout) {
          for (let lineNo = startLineNo; lineNo <= endLineNo; lineNo += 1) {
            const line = doc.line(lineNo);
            const classes = [
              'cm-md-callout',
              `cm-md-callout-${callout.tone}`,
            ];
            if (lineNo === startLineNo) classes.push('cm-md-callout-first');
            if (lineNo === endLineNo) classes.push('cm-md-callout-last');
            decorations.push(
              Decoration.line({
                attributes: { class: classes.join(' ') },
              }).range(line.from),
            );
          }

          if (!isRangeActive(state, firstLine.from, firstLine.to)) {
            pushReplace(from, firstLine.to, {
              widget: new CalloutHeaderWidget(callout.tone, callout.title),
            });
          }
          return;
        }

        for (let lineNo = startLineNo; lineNo <= endLineNo; lineNo += 1) {
          const line = doc.line(lineNo);
          decorations.push(
            Decoration.line({
              attributes: { class: 'cm-md-blockquote' },
            }).range(line.from),
          );
        }
        return;
      }

      if (name === 'QuoteMark') {
        if (overlapsHidden(from, to)) return;
        const line = doc.lineAt(from);
        if (!isRangeActive(state, line.from, line.to)) {
          const nextChar =
            to < line.to ? doc.sliceString(to, to + 1) : '';
          pushReplace(from, nextChar === ' ' ? to + 1 : to);
        }
        return;
      }

      // 5. Horizontal Rule
      if (name === 'HorizontalRule') {
        if (overlapsHidden(from, to)) return false;
        const line = doc.lineAt(from);
        if (!isRangeActive(state, line.from, line.to)) {
          pushReplace(from, to, { widget: new HorizontalRuleWidget() });
          return false;
        }
        return;
      }

      // 6. Images: ![alt](url)
      if (name === 'Image') {
        if (overlapsHidden(from, to)) return;
        const urlNode = node.getChild('URL');
        if (!urlNode) {
          // Reference-style images (e.g. ![alt][1]) have no inline URL child; leave unstyled rather than marking invalid
          return;
        }
        const startLine = doc.lineAt(from);
        const endLine = doc.lineAt(to);
        const rawUrl = doc.sliceString(urlNode.from, urlNode.to);
        const safeUrl = sanitizeMarkdownUrl(rawUrl, 'image');

        let closeBracketPos = -1;
        let child = node.firstChild;
        while (child) {
          if (
            child.name === 'LinkMark' &&
            doc.sliceString(child.from, child.to) === ']'
          ) {
            closeBracketPos = child.from;
            break;
          }
          child = child.nextSibling;
        }
        const altStart = from + 2; // after "!["
        const alt =
          closeBracketPos > altStart
            ? doc.sliceString(altStart, closeBracketPos)
            : '';

        if (!isRangeActive(state, startLine.from, endLine.to)) {
          pushReplace(from, to, {
            widget: new ImageWidget(alt, safeUrl, rawUrl),
          });
          return false;
        }

        // Active line(s): keep raw syntax editable and render live preview below
        decorations.push(
          Decoration.widget({
            widget: new ImageWidget(alt, safeUrl, rawUrl),
            side: 1,
            block: true,
          }).range(endLine.to),
        );
        return false;
      }

      // 7. Links: [label](url)
      if (name === 'Link') {
        if (overlapsHidden(from, to)) return;
        const urlNode = node.getChild('URL');
        if (!urlNode) {
          // Reference-style links (e.g. [ref][1]) have no inline URL child; leave unstyled rather than marking invalid
          return;
        }
        const rawUrl = doc.sliceString(urlNode.from, urlNode.to);
        const safeUrl = sanitizeMarkdownUrl(rawUrl, 'link');

        let openBracketEnd = -1;
        let closeBracketStart = -1;
        let child = node.firstChild;
        while (child) {
          if (child.name === 'LinkMark') {
            const markText = doc.sliceString(child.from, child.to);
            if (markText === '[' && openBracketEnd === -1) {
              openBracketEnd = child.to;
            } else if (markText === ']' && closeBracketStart === -1) {
              closeBracketStart = child.from;
            }
          }
          child = child.nextSibling;
        }

        if (openBracketEnd !== -1 && closeBracketStart > openBracketEnd) {
          const active = isRangeActive(state, from, to);
          const citation = safeUrl ? parseNoteCitationUrl(safeUrl) : null;

          if (citation) {
            const key = getCitationKey(citation);
            let num = citationNumbers.get(key);
            if (num === undefined) {
              num = citationNumbers.size + 1;
              citationNumbers.set(key, num);
            }
            const labelText = doc
              .sliceString(openBracketEnd, closeBracketStart)
              .trim();

            if (!active) {
              decorations.push(
                Decoration.replace({
                  widget: new CitationSupWidget(num, labelText, citation),
                }).range(from, to),
              );
              return;
            }

            const citationMeta = formatCitationHoverMeta(citation);
            decorations.push(
              Decoration.mark({
                class: `cm-md-link cm-md-citation is-${citation.kind}`,
                attributes: {
                  'data-href': safeUrl!,
                  'data-citation': 'true',
                  'data-citation-active': 'true',
                  title: `${citationMeta.tooltip} (Cmd/Ctrl+Click while editing)`,
                },
              }).range(openBracketEnd, closeBracketStart),
            );
            return;
          }

          decorations.push(
            Decoration.mark({
              class: safeUrl ? 'cm-md-link' : 'cm-md-link-invalid',
              attributes: safeUrl
                ? {
                    'data-href': safeUrl,
                    title: 'Cmd/Ctrl+Click to open link',
                  }
                : { title: 'Blocked unsafe or invalid URL' },
            }).range(openBracketEnd, closeBracketStart),
          );

          if (!active) {
            pushReplace(from, openBracketEnd);
            pushReplace(closeBracketStart, to);
          }
        }
        return;
      }

      // 8. Fenced code blocks: ```lang ... ```
      if (name === 'FencedCode') {
        if (overlapsHidden(from, to)) return;
        const firstLine = doc.lineAt(from);
        const lastLine = doc.lineAt(Math.max(from, to - 1));
        const infoNode = node.getChild('CodeInfo');
        const lang = infoNode
          ? doc.sliceString(infoNode.from, infoNode.to).trim().split(/\s+/)[0] ?? ''
          : '';

        if (
          lang.toLowerCase() === 'svg' &&
          lastLine.number > firstLine.number &&
          !isRangeActive(state, firstLine.from, lastLine.to)
        ) {
          const codeBodyFrom = firstLine.to + 1;
          const codeBodyTo = /^\s*(`{3,}|~{3,})\s*$/.test(lastLine.text)
            ? Math.max(codeBodyFrom, lastLine.from - 1)
            : lastLine.to;
          const rawSvg = doc.sliceString(codeBodyFrom, codeBodyTo);
          const sanitized = sanitizeSvgMarkup(rawSvg, {
            idPrefix: `cm_${firstLine.from}_`,
          });
          if (sanitized.valid && sanitized.svg) {
            decorations.push(
              Decoration.replace({
                widget: new SvgBlockWidget(sanitized.svg),
                block: true,
              }).range(firstLine.from, lastLine.to),
            );
            return;
          }
        }

        for (let ln = firstLine.number; ln <= lastLine.number; ln += 1) {
          const line = doc.line(ln);
          const classes = ['cm-md-codeblock'];
          if (ln === firstLine.number) classes.push('cm-md-codeblock-first');
          if (ln === lastLine.number) classes.push('cm-md-codeblock-last');
          decorations.push(
            Decoration.line({ class: classes.join(' ') }).range(line.from),
          );
        }

        if (!isRangeActive(state, firstLine.from, firstLine.to)) {
          decorations.push(
            Decoration.replace({
              widget: new CodeBlockLangWidget(lang),
            }).range(firstLine.from, firstLine.to),
          );
        }

        if (
          lastLine.number > firstLine.number &&
          /^\s*(`{3,}|~{3,})\s*$/.test(lastLine.text) &&
          !isRangeActive(state, lastLine.from, lastLine.to)
        ) {
          pushReplace(lastLine.from, lastLine.to);
        }
        return;
      }
    },
  });

  // 8b. Obsidian-style wikilinks: [[Note name]] and [[note name|display name]]
  for (const wl of wikilinks) {
    if (isFullyHidden(wl.from, wl.to) || overlapsHidden(wl.from, wl.to)) {
      continue;
    }

    const isSameNoteSection = !wl.target && Boolean(wl.section);
    const resolvedNote =
      !isSameNoteSection && wikilinkNotes
        ? resolveWikilinkTarget(wl.target, wikilinkNotes)
        : null;
    const isResolved =
      isSameNoteSection ||
      wikilinkNotes === undefined ||
      resolvedNote !== null;

    const baseTooltip = isSameNoteSection
      ? `Jump to section “${wl.section}”`
      : isResolved
        ? `Open note “${resolvedNote?.title ?? wl.target}”${wl.section ? ` › § ${wl.section}` : ''}`
        : `Create & open note “${wl.target}”`;

    const active = isRangeActive(state, wl.from, wl.to);
    if (!active) {
      pushReplace(wl.from, wl.labelFrom);
      pushReplace(wl.labelTo, wl.to);
      decorations.push(
        Decoration.mark({
          class: `cm-md-wikilink ${isResolved ? 'is-resolved' : 'is-unresolved'}`,
          attributes: {
            'data-wikilink': 'true',
            'data-wikilink-target': wl.target,
            ...(wl.section ? { 'data-wikilink-section': wl.section } : {}),
            ...(wl.alias ? { 'data-wikilink-alias': wl.alias } : {}),
            'data-wikilink-active': 'false',
            title: `${baseTooltip} (Alt+Click for split view)`,
          },
        }).range(wl.labelFrom, wl.labelTo),
      );
    } else {
      decorations.push(
        Decoration.mark({
          class: `cm-md-wikilink is-editing ${isResolved ? 'is-resolved' : 'is-unresolved'}`,
          attributes: {
            'data-wikilink': 'true',
            'data-wikilink-target': wl.target,
            ...(wl.section ? { 'data-wikilink-section': wl.section } : {}),
            ...(wl.alias ? { 'data-wikilink-alias': wl.alias } : {}),
            'data-wikilink-active': 'true',
            title: `${baseTooltip} (Cmd/Ctrl+Click while editing)`,
          },
        }).range(wl.from, wl.to),
      );
      decorations.push(
        Decoration.mark({ class: 'cm-md-wikilink-mark' }).range(
          wl.from,
          wl.from + 2,
        ),
      );
      if (wl.alias !== null && wl.labelFrom > wl.from + 2) {
        decorations.push(
          Decoration.mark({ class: 'cm-md-wikilink-target' }).range(
            wl.from + 2,
            wl.labelFrom,
          ),
        );
      }
      decorations.push(
        Decoration.mark({ class: 'cm-md-wikilink-mark' }).range(
          wl.to - 2,
          wl.to,
        ),
      );
    }
  }

  // 9a. GFM Markdown tables (render as crisp HTML tables when cursor is outside)
  const tableRanges: Array<{ from: number; to: number }> = [];
  const tableSepRe = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/;

  const splitTableRow = (rawLine: string): string[] => {
    let trimmed = rawLine.trim();
    if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
    if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) {
      trimmed = trimmed.slice(0, -1);
    }
    const cells: string[] = [];
    let current = '';
    let inWikilink = false;
    for (let i = 0; i < trimmed.length; i += 1) {
      if (
        !inWikilink &&
        trimmed[i] === '[' &&
        trimmed[i + 1] === '[' &&
        trimmed.indexOf(']]', i + 2) !== -1
      ) {
        inWikilink = true;
        current += '[[';
        i += 1;
      } else if (inWikilink && trimmed[i] === ']' && trimmed[i + 1] === ']') {
        inWikilink = false;
        current += ']]';
        i += 1;
      } else if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
        current += inWikilink ? '\\|' : '|';
        i += 1;
      } else if (trimmed[i] === '|' && !inWikilink) {
        cells.push(current.trim());
        current = '';
      } else {
        current += trimmed[i];
      }
    }
    cells.push(current.trim());
    return cells;
  };

  for (let ln = 1; ln <= doc.lines - 1; ln += 1) {
    const headerLine = doc.line(ln);
    const sepLine = doc.line(ln + 1);
    if (
      !headerLine.text.includes('|') ||
      !tableSepRe.test(sepLine.text) ||
      overlapsCode(headerLine.from, sepLine.to)
    ) {
      continue;
    }

    const headers = splitTableRow(headerLine.text);
    const sepCells = splitTableRow(sepLine.text);
    if (headers.length < 2 || sepCells.length < 2) continue;

    const alignments: Array<'left' | 'center' | 'right'> = sepCells.map((c) => {
      const s = c.trim();
      const left = s.startsWith(':');
      const right = s.endsWith(':');
      if (left && right) return 'center';
      if (right) return 'right';
      return 'left';
    });

    const rows: string[][] = [];
    let endLineNum = ln + 1;
    while (endLineNum + 1 <= doc.lines) {
      const nextLine = doc.line(endLineNum + 1);
      if (
        !nextLine.text.trim() ||
        !nextLine.text.includes('|') ||
        overlapsCode(nextLine.from, nextLine.to)
      ) {
        break;
      }
      rows.push(splitTableRow(nextLine.text));
      endLineNum += 1;
    }

    const tFrom = headerLine.from;
    const tTo = doc.line(endLineNum).to;
    if (!isRangeActive(state, tFrom, tTo)) {
      tableRanges.push({ from: tFrom, to: tTo });
      decorations.push(
        Decoration.replace({
          widget: new MarkdownTableWidget(
            headers,
            alignments,
            rows,
            wikilinkNotes,
          ),
          block: true,
        }).range(tFrom, tTo),
      );
    }

    ln = endLineNum;
  }

  const overlapsTable = (from: number, to: number): boolean =>
    tableRanges.some((r) => from < r.to && to > r.from);

  // 9b. LaTeX math: block ($$$...$$$ or $$...$$) and inline ($...$), skipping code & frontmatter
  const mathBlockRanges: Array<{ from: number; to: number }> = [];

  // Block math: $$$...$$$ or $$...$$
  const blockMathRe = /(\$\$\$|\$\$)([\s\S]+?)\1/g;
  let bm: RegExpExecArray | null;
  while ((bm = blockMathRe.exec(fullText)) !== null) {
    const mFrom = bm.index;
    const mTo = mFrom + bm[0].length;
    const expr = bm[2].trim();
    if (!expr || overlapsCode(mFrom, mTo) || overlapsTable(mFrom, mTo)) continue;
    mathBlockRanges.push({ from: mFrom, to: mTo });
    if (!isRangeActive(state, mFrom, mTo)) {
      const spansLines = fullText.slice(mFrom, mTo).includes('\n');
      decorations.push(
        Decoration.replace({
          widget: new KatexWidget(expr, true),
          block: spansLines,
        }).range(mFrom, mTo),
      );
    }
  }

  // Inline math: $...$ (single line, not preceded/followed by $, not escaped)
  const inlineMathRe = /(?<!\\)(?<!\$)\$(?!\$)([^$\n]+?)(?<!\\)\$(?!\$)/g;
  let im: RegExpExecArray | null;
  while ((im = inlineMathRe.exec(fullText)) !== null) {
    const mFrom = im.index;
    const mTo = mFrom + im[0].length;
    const expr = im[1].trim();
    if (!expr || overlapsCode(mFrom, mTo) || overlapsTable(mFrom, mTo)) continue;
    if (mathBlockRanges.some((r) => mFrom < r.to && mTo > r.from)) continue;
    if (!isRangeActive(state, mFrom, mTo)) {
      decorations.push(
        Decoration.replace({
          widget: new KatexWidget(expr, false),
        }).range(mFrom, mTo),
      );
    }
  }

  // Filter out any earlier syntax-tree decorations that fall inside a replaced table block
  const finalDecorations =
    tableRanges.length === 0
      ? decorations
      : decorations.filter(
          (d) =>
            tableRanges.some((r) => d.from === r.from && d.to === r.to) ||
            !tableRanges.some((r) => d.from >= r.from && d.to <= r.to),
        );

  return Decoration.set(finalDecorations, true);
}

function hasOddLeadingBackslashesInCell(text: string, index: number): boolean {
  let count = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i -= 1) {
    count += 1;
  }
  return count % 2 === 1;
}

function appendFormattedCellContent(
  container: HTMLElement,
  raw: string,
  wikilinkNotes?: readonly WikilinkNoteEntry[],
) {
  const tokenRe =
    /(`[^`]+`|\[\[[^\[\]\r\n]+?\]\]|\*\*[^*]+\*\*|\*[^*]+\*|\$[^$\n]+\$)/g;
  let lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(raw)) !== null) {
    if (m.index > lastIndex) {
      container.appendChild(document.createTextNode(raw.slice(lastIndex, m.index)));
    }
    const tok = m[0];
    const isEscapedOrEmbedWikilink =
      tok.startsWith('[[') &&
      (hasOddLeadingBackslashesInCell(raw, m.index) ||
        (m.index > 0 &&
          raw[m.index - 1] === '!' &&
          !hasOddLeadingBackslashesInCell(raw, m.index - 1)));
    if (tok.startsWith('[[') && tok.endsWith(']]') && !isEscapedOrEmbedWikilink) {
      const parsed = parseWikilinkInner(tok.slice(2, -2), 0);
      if (parsed) {
        const isSameNoteSection = !parsed.target && Boolean(parsed.section);
        const resolvedNote =
          !isSameNoteSection && wikilinkNotes
            ? resolveWikilinkTarget(parsed.target, wikilinkNotes)
            : null;
        const isResolved =
          isSameNoteSection ||
          wikilinkNotes === undefined ||
          resolvedNote !== null;
        const linkSpan = document.createElement('span');
        linkSpan.className = `cm-md-wikilink ${isResolved ? 'is-resolved' : 'is-unresolved'}`;
        linkSpan.textContent = parsed.displayText;
        linkSpan.setAttribute('data-wikilink', 'true');
        linkSpan.setAttribute('data-wikilink-target', parsed.target);
        if (parsed.section) {
          linkSpan.setAttribute('data-wikilink-section', parsed.section);
        }
        if (parsed.alias) {
          linkSpan.setAttribute('data-wikilink-alias', parsed.alias);
        }
        linkSpan.setAttribute('data-wikilink-active', 'false');
        linkSpan.title = isSameNoteSection
          ? `Jump to section “${parsed.section}”`
          : isResolved
            ? `Open note “${resolvedNote?.title ?? parsed.target}”`
            : `Create & open note “${parsed.target}”`;
        linkSpan.addEventListener('mousedown', (event) => {
          if (event.button === 0 && !event.shiftKey) {
            event.preventDefault();
            event.stopPropagation();
          }
        });
        linkSpan.addEventListener('click', (event) => {
          if (event.button !== 0 || event.shiftKey) return;
          event.preventDefault();
          event.stopPropagation();
          linkSpan.dispatchEvent(
            new CustomEvent<OpenWikilinkDetail>('atrium:open-wikilink', {
              detail: {
                target: parsed.target,
                section: parsed.section,
                alias: parsed.alias,
                openInSplit: event.altKey,
              },
              bubbles: true,
            }),
          );
        });
        container.appendChild(linkSpan);
      } else {
        container.appendChild(document.createTextNode(tok));
      }
    } else if (tok.startsWith('**') && tok.endsWith('**')) {
      const strong = document.createElement('strong');
      strong.textContent = tok.slice(2, -2);
      container.appendChild(strong);
    } else if (tok.startsWith('*') && tok.endsWith('*')) {
      const em = document.createElement('em');
      em.textContent = tok.slice(1, -1);
      container.appendChild(em);
    } else if (tok.startsWith('`') && tok.endsWith('`')) {
      const code = document.createElement('code');
      code.textContent = tok.slice(1, -1);
      container.appendChild(code);
    } else if (tok.startsWith('$') && tok.endsWith('$')) {
      const span = document.createElement('span');
      try {
        span.innerHTML = katex.renderToString(tok.slice(1, -1), {
          displayMode: false,
          throwOnError: false,
        });
      } catch {
        span.textContent = tok;
      }
      container.appendChild(span);
    }
    lastIndex = m.index + tok.length;
  }
  if (lastIndex < raw.length) {
    container.appendChild(document.createTextNode(raw.slice(lastIndex)));
  }
}

class MarkdownTableWidget extends WidgetType {
  readonly headers: string[];
  readonly alignments: Array<'left' | 'center' | 'right'>;
  readonly rows: string[][];
  readonly wikilinkNotes?: readonly WikilinkNoteEntry[];

  constructor(
    headers: string[],
    alignments: Array<'left' | 'center' | 'right'>,
    rows: string[][],
    wikilinkNotes?: readonly WikilinkNoteEntry[],
  ) {
    super();
    this.headers = headers;
    this.alignments = alignments;
    this.rows = rows;
    this.wikilinkNotes = wikilinkNotes;
  }

  eq(other: MarkdownTableWidget): boolean {
    return (
      this.wikilinkNotes === other.wikilinkNotes &&
      this.headers.length === other.headers.length &&
      this.rows.length === other.rows.length &&
      this.headers.every((h, i) => h === other.headers[i]) &&
      this.rows.every(
        (r, ri) =>
          r.length === other.rows[ri].length &&
          r.every((c, ci) => c === other.rows[ri][ci]),
      )
    );
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'cm-md-table-wrap';
    const table = document.createElement('table');
    table.className = 'cm-md-table';

    const thead = document.createElement('thead');
    const headerTr = document.createElement('tr');
    this.headers.forEach((h, idx) => {
      const th = document.createElement('th');
      th.style.textAlign = this.alignments[idx] ?? 'left';
      appendFormattedCellContent(th, h, this.wikilinkNotes);
      headerTr.appendChild(th);
    });
    thead.appendChild(headerTr);
    table.appendChild(thead);

    if (this.rows.length > 0) {
      const tbody = document.createElement('tbody');
      for (const row of this.rows) {
        const tr = document.createElement('tr');
        for (let idx = 0; idx < this.headers.length; idx += 1) {
          const td = document.createElement('td');
          td.style.textAlign = this.alignments[idx] ?? 'left';
          appendFormattedCellContent(td, row[idx] ?? '', this.wikilinkNotes);
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
    }

    wrap.appendChild(table);
    return wrap;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

const livePreviewField = StateField.define<DecorationSet>({
  create(state) {
    return buildLivePreviewDecorations(state);
  },
  update(decorations, tr) {
    if (
      tr.docChanged ||
      tr.selection ||
      syntaxTree(tr.startState) !== syntaxTree(tr.state) ||
      tr.startState.facet(wikilinkNotesFacet) !==
        tr.state.facet(wikilinkNotesFacet)
    ) {
      return buildLivePreviewDecorations(tr.state);
    }
    return decorations;
  },
  provide(field) {
    return EditorView.decorations.from(field);
  },
});

const linkClickHandler = EditorView.domEventHandlers({
  click(event, view) {
    const target = event.target as HTMLElement | null;

    const wikiEl = target?.closest('[data-wikilink="true"]') as HTMLElement | null;
    if (wikiEl) {
      if (event.button !== 0 || event.shiftKey) return false;
      if (!view.state.selection.main.empty) return false;

      const isActive = wikiEl.getAttribute('data-wikilink-active') === 'true';
      if (isActive && !(event.metaKey || event.ctrlKey || event.altKey)) {
        return false;
      }

      const rawTarget = wikiEl.getAttribute('data-wikilink-target') ?? '';
      const section = wikiEl.getAttribute('data-wikilink-section');
      const alias = wikiEl.getAttribute('data-wikilink-alias');
      if (!rawTarget && !section) return false;

      event.preventDefault();
      wikiEl.dispatchEvent(
        new CustomEvent<OpenWikilinkDetail>('atrium:open-wikilink', {
          detail: {
            target: rawTarget,
            section: section || null,
            alias: alias || null,
            openInSplit: event.altKey,
          },
          bubbles: true,
        }),
      );
      return true;
    }

    const linkEl = target?.closest('.cm-md-citation') as HTMLElement | null;
    const href = linkEl?.getAttribute('data-href');
    if (!href) return false;

    const citation = parseNoteCitationUrl(href);
    if (!citation) return false;

    if (event.button !== 0 || event.shiftKey) return false;
    // Allow drag-selection over citations without hijacking the click
    if (!view.state.selection.main.empty) return false;

    const isActive = linkEl?.getAttribute('data-citation-active') === 'true';
    if (isActive && !(event.metaKey || event.ctrlKey)) {
      return false;
    }

    event.preventDefault();
    linkEl?.dispatchEvent(
      new CustomEvent('atrium:open-citation', {
        detail: citation,
        bubbles: true,
      }),
    );
    return true;
  },
  mousedown(event) {
    const target = event.target as HTMLElement | null;

    const wikiEl = target?.closest('[data-wikilink="true"]') as HTMLElement | null;
    if (wikiEl && event.button === 0 && !event.shiftKey) {
      const isActive = wikiEl.getAttribute('data-wikilink-active') === 'true';
      if (!isActive || event.metaKey || event.ctrlKey || event.altKey) {
        event.preventDefault();
        return true;
      }
    }

    if (!(event.metaKey || event.ctrlKey)) return false;

    const linkEl = target?.closest('.cm-md-link') as HTMLElement | null;
    const href = linkEl?.getAttribute('data-href');
    if (!href) return false;

    if (parseNoteCitationUrl(href)) return false;

    const safeHref = sanitizeMarkdownUrl(href, 'link');
    if (!safeHref) return false;

    event.preventDefault();
    window.open(safeHref, '_blank', 'noopener,noreferrer');
    return true;
  },
});

const frontmatterAtomicRanges = EditorView.atomicRanges.of((view) => {
  const fmRange = findFrontmatterRange(view.state.doc.toString());
  if (!fmRange || isRangeActive(view.state, fmRange.from, fmRange.to)) {
    return Decoration.none;
  }
  return Decoration.set([
    Decoration.replace({}).range(fmRange.from, fmRange.bodyStart),
  ]);
});

export const markdownLivePreviewExtension: Extension = [
  livePreviewField,
  frontmatterAtomicRanges,
  linkClickHandler,
];

export const atriumEditorTheme: Extension = EditorView.theme({
  '&': {
    backgroundColor: 'transparent',
    color: 'var(--text)',
    fontSize: '1rem',
    lineHeight: '1.75',
    height: '100%',
  },
  '&.cm-focused': {
    outline: 'none',
  },
  '.cm-scroller': {
    fontFamily: 'var(--font-body)',
    lineHeight: '1.75',
    overflow: 'auto',
  },
  '.cm-content': {
    padding: '8px 0 120px',
    caretColor: 'var(--accent)',
  },
  '.cm-line': {
    padding: '1px 2px',
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: 'var(--accent)',
    borderLeftWidth: '2px',
  },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
    {
      backgroundColor: 'var(--accent-soft)',
    },
  '.cm-activeLine': {
    backgroundColor: 'transparent',
  },
});

const highlightStyle = HighlightStyle.define([
  { tag: tags.heading1, fontWeight: '700' },
  { tag: tags.heading2, fontWeight: '700' },
  { tag: tags.heading3, fontWeight: '650' },
  { tag: tags.heading4, fontWeight: '650' },
  { tag: tags.heading5, fontWeight: '650' },
  { tag: tags.heading6, fontWeight: '600', color: 'var(--text-muted)' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.keyword, color: 'var(--syn-keyword)' },
  { tag: [tags.string, tags.special(tags.string)], color: 'var(--syn-string)' },
  { tag: tags.comment, color: 'var(--syn-comment)', fontStyle: 'italic' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: 'var(--syn-number)' },
  { tag: [tags.typeName, tags.className, tags.namespace], color: 'var(--syn-type)' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: 'var(--syn-func)' },
  { tag: [tags.propertyName, tags.attributeName], color: 'var(--syn-prop)' },
  { tag: [tags.operator, tags.punctuation], color: 'var(--syn-operator)' },
  {
    tag: tags.monospace,
    fontFamily: 'var(--font-mono)',
    fontSize: '0.88em',
    backgroundColor: 'var(--surface-muted)',
    borderRadius: '4px',
    padding: '0.1em 0.35em',
  },
  { tag: tags.quote, color: 'var(--text-muted)', fontStyle: 'italic' },
  { tag: tags.link, color: 'var(--accent)', textDecoration: 'underline' },
  { tag: tags.url, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', fontSize: '0.88em' },
  { tag: tags.processingInstruction, color: 'var(--text-faint)' },
  { tag: tags.meta, color: 'var(--text-faint)' },
]);

export const atriumMarkdownHighlight: Extension =
  syntaxHighlighting(highlightStyle);


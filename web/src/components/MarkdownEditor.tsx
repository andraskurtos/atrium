import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { syntaxTree } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import {
  Annotation,
  Compartment,
  EditorSelection,
  EditorState,
  Prec,
  type Range,
} from '@codemirror/state';
import {
  Decoration,
  EditorView,
  keymap,
  placeholder as cmPlaceholder,
  type Command,
} from '@codemirror/view';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { findFrontmatterRange } from '../lib/frontmatter';
import { markdownFormattingKeymap } from '../lib/markdownCommands';
import {
  atriumEditorTheme,
  atriumMarkdownHighlight,
  markdownLivePreviewExtension,
  wikilinkNotesFacet,
} from '../lib/markdownLivePreview';
import {
  detectWikilinkAutocompleteContext,
  findWikilinks,
  hasDuplicateWikilinkTitle,
  rankWikilinkSuggestions,
  type OpenWikilinkDetail,
  type WikilinkAutocompleteContext,
  type WikilinkNoteEntry,
} from '../lib/noteWikilinks';

export type EditorDisplayMode = 'live' | 'source';

export interface MarkdownEditorHandle {
  runCommand: (command: Command) => void;
  focus: () => void;
  scrollToMatch: (index: number) => void;
  scrollToHeading: (section: string) => boolean;
  replaceCurrentMatch: (replacement: string, index: number) => boolean;
  replaceAllMatches: (replacement: string) => number;
  insertImageMarkdown: (alt: string, url: string) => void;
  insertTextAtCursor: (text: string) => void;
}

interface MarkdownEditorProps {
  value: string;
  mode: EditorDisplayMode;
  highlightQuery?: string;
  caseSensitive?: boolean;
  activeMatchIndex?: number;
  onMatchCountChange?: (count: number) => void;
  onUploadInlineImage?: (
    file: File,
  ) => Promise<{ url: string; alt: string } | null>;
  wikilinkNotes?: readonly WikilinkNoteEntry[];
  onOpenWikilink?: (detail: OpenWikilinkDetail) => void;
  onWikilinkTrigger?: () => void;
  onChange: (nextValue: string) => void;
}

type WikilinkSuggestItem =
  | { kind: 'note'; entry: WikilinkNoteEntry }
  | { kind: 'create'; title: string };

interface ActiveWikilinkSuggestState {
  openPos: number;
  replaceToPos: number;
  ctx: WikilinkAutocompleteContext;
  items: WikilinkSuggestItem[];
  selectedIndex: number;
  coords: { left: number; top: number | null; bottom: number | null };
}

const externalSyncAnnotation = Annotation.define<boolean>();

function clampInitialCursorForMode(doc: string, mode: EditorDisplayMode): number {
  if (mode !== 'live') return 0;
  const fm = findFrontmatterRange(doc);
  return fm ? Math.min(fm.bodyStart, doc.length) : 0;
}

function isPosInCodeOrFrontmatter(state: EditorState, pos: number): boolean {
  if (state.doc.lines >= 2 && state.doc.line(1).text.trim() === '---') {
    const fm = findFrontmatterRange(state.doc.toString());
    if (fm && pos >= fm.from && pos < fm.bodyStart) {
      return true;
    }
  }
  let inCode = false;
  syntaxTree(state).iterate({
    from: pos,
    to: pos,
    enter({ name, from, to }) {
      if (
        (name === 'FencedCode' ||
          name === 'InlineCode' ||
          name === 'CodeBlock') &&
        pos > from &&
        pos < to
      ) {
        inCode = true;
      }
    },
  });
  return inCode;
}

function hasUnclosedWikilinkBeforeCol(lineText: string, col: number): boolean {
  for (let i = col - 2; i >= 0; i -= 1) {
    if (lineText[i] === ']' && lineText[i + 1] === ']' && i + 2 <= col) {
      return false;
    }
    if (lineText[i] === '[' && lineText[i + 1] === '[') {
      let backslashes = 0;
      for (let b = i - 1; b >= 0 && lineText[b] === '\\'; b -= 1) {
        backslashes += 1;
      }
      if (backslashes % 2 === 1) return false;
      if (i > 0 && lineText[i - 1] === '!') return false;
      return true;
    }
  }
  return false;
}

function normalizeHeadingSearchText(input: string): string {
  return input
    .replace(/[#*_`~\[\]]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function findHeadingPosInDoc(doc: string, section: string): number | null {
  const target = normalizeHeadingSearchText(section);
  if (!target) return null;

  const fm = findFrontmatterRange(doc);
  const startOffset = fm ? fm.bodyStart : 0;
  const lines = doc.split('\n');
  let offset = 0;
  let inCodeFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let partialMatch: number | null = null;

  for (const line of lines) {
    const lineStart = offset;
    offset += line.length + 1;
    if (lineStart < startOffset) continue;

    const trimmed = line.trim();
    const fence = trimmed.match(/^(`{3,}|~{3,})/);
    if (fence) {
      const ch = fence[1][0];
      const len = fence[1].length;
      if (!inCodeFence) {
        inCodeFence = true;
        fenceChar = ch;
        fenceLen = len;
      } else if (ch === fenceChar && len >= fenceLen) {
        inCodeFence = false;
      }
      continue;
    }
    if (inCodeFence) continue;

    const headingMatch = line.match(/^\s*#{1,6}\s+(.+?)\s*#*$/);
    if (!headingMatch) continue;
    const norm = normalizeHeadingSearchText(headingMatch[1]);
    if (norm === target) {
      return lineStart;
    }
    if (partialMatch === null && norm.includes(target)) {
      partialMatch = lineStart;
    }
  }

  return partialMatch;
}

function findMatchRanges(
  doc: string,
  query: string,
  mode: EditorDisplayMode,
  caseSensitive: boolean,
  maxMatches = 500,
): Array<{ from: number; to: number }> {
  if (!query) return [];

  const needle = caseSensitive ? query : query.toLowerCase();
  const startOffset =
    mode === 'live' ? (findFrontmatterRange(doc)?.bodyStart ?? 0) : 0;
  const haystack = caseSensitive ? doc : doc.toLowerCase();
  const matches: Array<{ from: number; to: number }> = [];
  let pos = startOffset;

  while (pos <= haystack.length - needle.length) {
    const found = haystack.indexOf(needle, pos);
    if (found === -1) break;
    matches.push({ from: found, to: found + needle.length });
    pos = found + needle.length;
    if (matches.length >= maxMatches) break;
  }

  return matches;
}

function buildFindHighlightExtension(
  matches: Array<{ from: number; to: number }>,
  activeIndex: number,
) {
  if (matches.length === 0) return [];
  const marks: Range<Decoration>[] = matches.map((m, idx) =>
    Decoration.mark({
      class: idx === activeIndex ? 'cm-find-match-active' : 'cm-find-match',
    }).range(m.from, m.to),
  );
  return EditorView.decorations.of(Decoration.set(marks, true));
}

export const MarkdownEditor = forwardRef<
  MarkdownEditorHandle,
  MarkdownEditorProps
>(function MarkdownEditor(
  {
    value,
    mode,
    highlightQuery = '',
    caseSensitive = false,
    activeMatchIndex = 0,
    onMatchCountChange,
    onUploadInlineImage,
    wikilinkNotes,
    onOpenWikilink,
    onWikilinkTrigger,
    onChange,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const liveCompartmentRef = useRef(new Compartment());
  const findCompartmentRef = useRef(new Compartment());
  const wikilinksCompartmentRef = useRef(new Compartment());
  const matchesRef = useRef<Array<{ from: number; to: number }>>([]);
  const onChangeRef = useRef(onChange);
  const onMatchCountChangeRef = useRef(onMatchCountChange);
  const onUploadInlineImageRef = useRef(onUploadInlineImage);
  const onOpenWikilinkRef = useRef(onOpenWikilink);
  const onWikilinkTriggerRef = useRef(onWikilinkTrigger);
  const wikilinkNotesRef = useRef(wikilinkNotes);
  const initialValueRef = useRef(value);
  const initialModeRef = useRef(mode);
  const modeRef = useRef(mode);
  const highlightQueryRef = useRef(highlightQuery);
  const caseSensitiveRef = useRef(caseSensitive);

  const [suggestState, setSuggestState] =
    useState<ActiveWikilinkSuggestState | null>(null);
  const suggestStateRef = useRef<ActiveWikilinkSuggestState | null>(null);
  const suggestListRef = useRef<HTMLDivElement | null>(null);
  const dismissedOpenPosRef = useRef<number | null>(null);

  onChangeRef.current = onChange;
  onMatchCountChangeRef.current = onMatchCountChange;
  onUploadInlineImageRef.current = onUploadInlineImage;
  onOpenWikilinkRef.current = onOpenWikilink;
  onWikilinkTriggerRef.current = onWikilinkTrigger;
  wikilinkNotesRef.current = wikilinkNotes;
  modeRef.current = mode;
  highlightQueryRef.current = highlightQuery;
  caseSensitiveRef.current = caseSensitive;
  suggestStateRef.current = suggestState;

  const closeSuggest = useCallback(() => {
    suggestStateRef.current = null;
    setSuggestState(null);
  }, []);

  const recomputeWikilinkSuggest = useCallback((view: EditorView) => {
    const notesList = wikilinkNotesRef.current;
    const hasAutocompleteSupport =
      notesList !== undefined || onWikilinkTriggerRef.current !== undefined;
    if (!hasAutocompleteSupport || !view.hasFocus) {
      if (suggestStateRef.current !== null) {
        closeSuggest();
      }
      return;
    }

    const sel = view.state.selection.main;
    if (!sel.empty || isPosInCodeOrFrontmatter(view.state, sel.head)) {
      dismissedOpenPosRef.current = null;
      if (suggestStateRef.current !== null) {
        closeSuggest();
      }
      return;
    }

    const line = view.state.doc.lineAt(sel.head);
    const ctx = detectWikilinkAutocompleteContext(
      line.text,
      sel.head - line.from,
    );
    if (!ctx) {
      dismissedOpenPosRef.current = null;
      if (suggestStateRef.current !== null) {
        closeSuggest();
      }
      return;
    }

    const openPos = line.from + ctx.openCol;
    if (dismissedOpenPosRef.current === openPos) {
      if (suggestStateRef.current !== null) {
        closeSuggest();
      }
      return;
    }

    onWikilinkTriggerRef.current?.();

    const entries = notesList ?? [];
    const matched = rankWikilinkSuggestions(ctx.query, entries, 8);
    const items: WikilinkSuggestItem[] = matched.map((entry) => ({
      kind: 'note',
      entry,
    }));

    const trimmedQuery = ctx.query.trim();
    if (trimmedQuery.length > 0) {
      const hasExact = entries.some(
        (e) =>
          e.title.toLowerCase() === trimmedQuery.toLowerCase() ||
          e.dailyDate === trimmedQuery,
      );
      if (!hasExact) {
        items.push({ kind: 'create', title: trimmedQuery });
      }
    }

    if (items.length === 0) {
      if (suggestStateRef.current !== null) {
        closeSuggest();
      }
      return;
    }

    const rawCoords = view.coordsAtPos(openPos);
    if (!rawCoords) {
      if (suggestStateRef.current !== null) {
        closeSuggest();
      }
      return;
    }

    const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const vh =
      typeof window !== 'undefined'
        ? (window.visualViewport?.height ?? window.innerHeight)
        : 768;
    const left = Math.max(12, Math.min(rawCoords.left, vw - 332));
    const flipAbove = rawCoords.bottom + 250 > vh && rawCoords.top > 250;

    const prev = suggestStateRef.current;
    const nextSelectedIndex =
      prev && prev.openPos === openPos && prev.ctx.query === ctx.query
        ? Math.min(prev.selectedIndex, items.length - 1)
        : 0;

    const nextState: ActiveWikilinkSuggestState = {
      openPos,
      replaceToPos: line.from + ctx.replaceToCol,
      ctx,
      items,
      selectedIndex: nextSelectedIndex,
      coords: flipAbove
        ? { left, top: null, bottom: Math.max(8, vh - rawCoords.top + 6) }
        : { left, top: rawCoords.bottom + 6, bottom: null },
    };
    suggestStateRef.current = nextState;
    setSuggestState(nextState);
  }, [closeSuggest]);

  const applyWikilinkSuggestion = useCallback(
    (item: WikilinkSuggestItem, withAlias: boolean) => {
      const view = viewRef.current;
      const current = suggestStateRef.current;
      if (!view || !current) return;

      const needsFolderDisambiguation =
        item.kind === 'note' &&
        Boolean(item.entry.folderPath) &&
        hasDuplicateWikilinkTitle(
          item.entry.title,
          wikilinkNotesRef.current ?? [],
        );
      const targetTitle =
        item.kind === 'note'
          ? needsFolderDisambiguation
            ? `${item.entry.folderPath}/${item.entry.title}`
            : item.entry.title
          : item.title;
      const from = current.openPos;
      const to = Math.min(current.replaceToPos, view.state.doc.length);
      const preserved = current.ctx.preserveAliasSuffix;

      let insert: string;
      let nextSelection: EditorSelection;

      if (withAlias) {
        if (preserved.startsWith('|') && preserved.length > 1) {
          insert = `[[${targetTitle}${preserved}]]`;
          const aliasStart = from + 2 + targetTitle.length + 1;
          const aliasEnd = from + insert.length - 2;
          nextSelection = EditorSelection.single(aliasStart, aliasEnd);
        } else {
          insert = `[[${targetTitle}|]]`;
          nextSelection = EditorSelection.single(
            from + 2 + targetTitle.length + 1,
          );
        }
      } else if (needsFolderDisambiguation && !preserved && item.kind === 'note') {
        insert = `[[${targetTitle}|${item.entry.title}]]`;
        nextSelection = EditorSelection.single(from + insert.length);
      } else {
        insert = `[[${targetTitle}${preserved}]]`;
        nextSelection = EditorSelection.single(from + insert.length);
      }

      closeSuggest();
      view.dispatch({
        changes: { from, to, insert },
        selection: nextSelection,
        scrollIntoView: true,
      });
      view.focus();
    },
    [closeSuggest],
  );

  const scrollToMatchAt = (index: number) => {
    const view = viewRef.current;
    const matches = matchesRef.current;
    if (!view || matches.length === 0) return;
    const clamped =
      ((index % matches.length) + matches.length) % matches.length;
    const target = matches[clamped];
    view.dispatch({
      effects: EditorView.scrollIntoView(target.from, { y: 'center' }),
    });
  };

  useImperativeHandle(
    ref,
    () => ({
      runCommand(command: Command) {
        const view = viewRef.current;
        if (!view) return;
        command(view);
      },
      focus() {
        viewRef.current?.focus();
      },
      scrollToMatch(index: number) {
        scrollToMatchAt(index);
      },
      scrollToHeading(section: string): boolean {
        const view = viewRef.current;
        if (!view || !section.trim()) return false;
        const pos = findHeadingPosInDoc(view.state.doc.toString(), section);
        if (pos === null) return false;
        const line = view.state.doc.lineAt(pos);
        view.dispatch({
          selection: EditorSelection.cursor(line.to),
          effects: EditorView.scrollIntoView(line.from, { y: 'center' }),
        });
        return true;
      },
      replaceCurrentMatch(replacement: string, index: number): boolean {
        const view = viewRef.current;
        const matches = matchesRef.current;
        if (!view || matches.length === 0) return false;
        const clamped =
          ((index % matches.length) + matches.length) % matches.length;
        const target = matches[clamped];
        view.dispatch({
          changes: { from: target.from, to: target.to, insert: replacement },
          selection: EditorSelection.cursor(target.from + replacement.length),
          effects: EditorView.scrollIntoView(target.from, { y: 'center' }),
        });
        return true;
      },
      replaceAllMatches(replacement: string): number {
        const view = viewRef.current;
        const query = highlightQueryRef.current;
        if (!view || !query) return 0;
        const doc = view.state.doc.toString();
        const allMatches = findMatchRanges(
          doc,
          query,
          modeRef.current,
          caseSensitiveRef.current,
          Number.POSITIVE_INFINITY,
        );
        if (allMatches.length === 0) return 0;
        view.dispatch({
          changes: allMatches.map((m) => ({
            from: m.from,
            to: m.to,
            insert: replacement,
          })),
        });
        return allMatches.length;
      },
      insertImageMarkdown(alt: string, url: string) {
        const view = viewRef.current;
        if (!view) return;
        const safeAlt = alt.replace(/[\[\]\r\n]/g, '').trim() || 'image';
        const snippet = `![${safeAlt}](${url})`;
        const { from, to } = view.state.selection.main;
        view.dispatch({
          changes: { from, to, insert: snippet },
          selection: EditorSelection.cursor(from + snippet.length),
          scrollIntoView: true,
        });
        view.focus();
      },
      insertTextAtCursor(text: string) {
        const view = viewRef.current;
        if (!view) return;
        const { from, to } = view.state.selection.main;
        view.dispatch({
          changes: { from, to, insert: text },
          selection: EditorSelection.cursor(from + text.length),
          scrollIntoView: true,
        });
        view.focus();
      },
    }),
    [],
  );

  // Mount CodeMirror once and preserve undo history / cursor across Live Preview <-> Source toggles
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const liveCompartment = liveCompartmentRef.current;
    const findCompartment = findCompartmentRef.current;
    const wikilinksCompartment = wikilinksCompartmentRef.current;
    const initialCursor = clampInitialCursorForMode(
      initialValueRef.current,
      initialModeRef.current,
    );

    const wikilinkSuggestKeymap = Prec.highest(
      keymap.of([
        {
          key: 'ArrowDown',
          run: () => {
            const cur = suggestStateRef.current;
            if (!cur || cur.items.length === 0) return false;
            const nextIdx = (cur.selectedIndex + 1) % cur.items.length;
            const updated = { ...cur, selectedIndex: nextIdx };
            suggestStateRef.current = updated;
            setSuggestState(updated);
            return true;
          },
        },
        {
          key: 'ArrowUp',
          run: () => {
            const cur = suggestStateRef.current;
            if (!cur || cur.items.length === 0) return false;
            const nextIdx =
              (cur.selectedIndex - 1 + cur.items.length) % cur.items.length;
            const updated = { ...cur, selectedIndex: nextIdx };
            suggestStateRef.current = updated;
            setSuggestState(updated);
            return true;
          },
        },
        {
          key: 'Enter',
          run: () => {
            const cur = suggestStateRef.current;
            if (!cur || cur.items.length === 0) return false;
            applyWikilinkSuggestion(cur.items[cur.selectedIndex], false);
            return true;
          },
        },
        {
          key: 'Tab',
          run: () => {
            const cur = suggestStateRef.current;
            if (!cur || cur.items.length === 0) return false;
            applyWikilinkSuggestion(cur.items[cur.selectedIndex], false);
            return true;
          },
        },
        {
          key: 'Shift-Enter',
          run: () => {
            const cur = suggestStateRef.current;
            if (!cur || cur.items.length === 0) return false;
            applyWikilinkSuggestion(cur.items[cur.selectedIndex], true);
            return true;
          },
        },
        {
          key: 'Escape',
          run: () => {
            const cur = suggestStateRef.current;
            if (!cur) return false;
            dismissedOpenPosRef.current = cur.openPos;
            closeSuggest();
            return true;
          },
        },
      ]),
    );

    const wikilinkBracketKeymap = keymap.of([
      {
        key: 'Backspace',
        run: (view) => {
          const sel = view.state.selection.main;
          if (!sel.empty) return false;
          const pos = sel.head;
          if (
            pos >= 2 &&
            pos + 2 <= view.state.doc.length &&
            view.state.doc.sliceString(pos - 2, pos + 2) === '[[]]'
          ) {
            view.dispatch({
              changes: { from: pos - 1, to: pos + 2, insert: '' },
              selection: EditorSelection.cursor(pos - 1),
              userEvent: 'delete.backward',
            });
            return true;
          }
          return false;
        },
      },
    ]);

    const wikilinkAutoCloseHandler = EditorView.inputHandler.of(
      (view, from, to, text) => {
        if (from !== to) return false;

        if (
          text === '[' &&
          from >= 1 &&
          view.state.doc.sliceString(from - 1, from) === '[' &&
          (from < 2 || view.state.doc.sliceString(from - 2, from - 1) !== '[') &&
          (from < 2 || view.state.doc.sliceString(from - 2, from - 1) !== '\\') &&
          (from < 2 || view.state.doc.sliceString(from - 2, from - 1) !== '!') &&
          view.state.doc.sliceString(from, from + 2) !== ']]' &&
          !isPosInCodeOrFrontmatter(view.state, from)
        ) {
          const nextChar = view.state.doc.sliceString(from, from + 1);
          if (!nextChar || /^[\s.,;:!?)}\]>-]$/.test(nextChar)) {
            view.dispatch({
              changes: { from, to, insert: '[]]' },
              selection: EditorSelection.cursor(from + 1),
              userEvent: 'input.type',
            });
            return true;
          }
        }

        if (text === ']' && view.state.doc.sliceString(from, from + 1) === ']') {
          const line = view.state.doc.lineAt(from);
          const col = from - line.from;
          const stepFirstClose =
            line.text[col + 1] === ']' &&
            hasUnclosedWikilinkBeforeCol(line.text, col);
          const stepSecondClose =
            col >= 1 &&
            line.text[col - 1] === ']' &&
            hasUnclosedWikilinkBeforeCol(line.text, col - 1);

          if (stepFirstClose || stepSecondClose) {
            view.dispatch({
              selection: EditorSelection.cursor(from + 1),
              userEvent: 'select',
            });
            return true;
          }
        }

        return false;
      },
    );

    const state = EditorState.create({
      doc: initialValueRef.current,
      selection: EditorSelection.cursor(initialCursor),
      extensions: [
        history(),
        wikilinkSuggestKeymap,
        wikilinkBracketKeymap,
        wikilinkAutoCloseHandler,
        markdownFormattingKeymap,
        keymap.of([...defaultKeymap, ...historyKeymap]),
        markdown({ codeLanguages: languages }),
        EditorView.lineWrapping,
        atriumEditorTheme,
        atriumMarkdownHighlight,
        cmPlaceholder('Start writing in Markdown…'),
        wikilinksCompartment.of(
          wikilinkNotesFacet.of(wikilinkNotesRef.current),
        ),
        liveCompartment.of(
          initialModeRef.current === 'live' ? markdownLivePreviewExtension : [],
        ),
        findCompartment.of([]),
        EditorView.domEventHandlers({
          blur() {
            closeSuggest();
            return false;
          },
          click(event, view) {
            if (modeRef.current !== 'source') return false;
            if (event.button !== 0 || event.shiftKey) return false;
            if (!(event.metaKey || event.ctrlKey || event.altKey)) return false;
            if (!onOpenWikilinkRef.current) return false;

            const pos = view.posAtCoords({
              x: event.clientX,
              y: event.clientY,
            });
            if (pos === null || isPosInCodeOrFrontmatter(view.state, pos)) {
              return false;
            }
            const line = view.state.doc.lineAt(pos);
            const col = pos - line.from;
            const found = findWikilinks(line.text).find(
              (w) => col >= w.from && col <= w.to,
            );
            if (!found) return false;

            event.preventDefault();
            onOpenWikilinkRef.current({
              target: found.target,
              section: found.section,
              alias: found.alias,
              openInSplit: event.altKey,
            });
            return true;
          },
          paste(event, view) {
            const uploader = onUploadInlineImageRef.current;
            if (!uploader) return false;
            const files = Array.from(event.clipboardData?.files ?? []).filter(
              (f) => /^image\/(png|jpeg|webp|gif)$/i.test(f.type),
            );
            if (files.length === 0) return false;
            event.preventDefault();
            const insertAt = view.state.selection.main.from;
            void (async () => {
              let offset = insertAt;
              for (const file of files) {
                const uploaded = await uploader(file);
                if (!uploaded) continue;
                const safeAlt =
                  uploaded.alt.replace(/[\[\]\r\n]/g, '').trim() || 'image';
                const snippet = `![${safeAlt}](${uploaded.url})\n`;
                const docLen = view.state.doc.length;
                const pos = Math.min(offset, docLen);
                view.dispatch({
                  changes: { from: pos, to: pos, insert: snippet },
                  selection: EditorSelection.cursor(pos + snippet.length),
                  scrollIntoView: true,
                });
                offset = pos + snippet.length;
              }
            })();
            return true;
          },
          drop(event, view) {
            const uploader = onUploadInlineImageRef.current;
            if (!uploader) return false;
            const files = Array.from(event.dataTransfer?.files ?? []).filter(
              (f) => /^image\/(png|jpeg|webp|gif)$/i.test(f.type),
            );
            if (files.length === 0) return false;
            event.preventDefault();
            const coords = view.posAtCoords({
              x: event.clientX,
              y: event.clientY,
            });
            const insertAt = coords ?? view.state.selection.main.from;
            void (async () => {
              let offset = insertAt;
              for (const file of files) {
                const uploaded = await uploader(file);
                if (!uploaded) continue;
                const safeAlt =
                  uploaded.alt.replace(/[\[\]\r\n]/g, '').trim() || 'image';
                const snippet = `![${safeAlt}](${uploaded.url})\n`;
                const docLen = view.state.doc.length;
                const pos = Math.min(offset, docLen);
                view.dispatch({
                  changes: { from: pos, to: pos, insert: snippet },
                  selection: EditorSelection.cursor(pos + snippet.length),
                  scrollIntoView: true,
                });
                offset = pos + snippet.length;
              }
            })();
            return true;
          },
        }),
        EditorView.updateListener.of((update) => {
          if (
            update.docChanged &&
            !update.transactions.every((tr) =>
              Boolean(tr.annotation(externalSyncAnnotation)),
            )
          ) {
            onChangeRef.current(update.state.doc.toString());
          }
          if (
            update.docChanged ||
            update.selectionSet ||
            update.focusChanged
          ) {
            recomputeWikilinkSuggest(update.view);
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: host });
    viewRef.current = view;

    const handleOpenWikilinkEvent = (event: Event) => {
      const handler = onOpenWikilinkRef.current;
      if (!handler) return;
      const custom = event as CustomEvent<OpenWikilinkDetail>;
      if (!custom.detail) return;
      event.stopPropagation();
      closeSuggest();
      handler(custom.detail);
    };
    host.addEventListener('atrium:open-wikilink', handleOpenWikilinkEvent);

    const scroller = view.scrollDOM;
    const handleViewportShift = () => {
      if (suggestStateRef.current !== null) {
        recomputeWikilinkSuggest(view);
      }
    };
    scroller.addEventListener('scroll', handleViewportShift, { passive: true });
    window.addEventListener('resize', handleViewportShift, { passive: true });

    return () => {
      scroller.removeEventListener('scroll', handleViewportShift);
      window.removeEventListener('resize', handleViewportShift);
      host.removeEventListener('atrium:open-wikilink', handleOpenWikilinkEvent);
      view.destroy();
      viewRef.current = null;
    };
  }, [applyWikilinkSuggestion, closeSuggest, recomputeWikilinkSuggest]);

  // Reconfigure wikilink vault index dynamically when notes are created/renamed/deleted
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: wikilinksCompartmentRef.current.reconfigure(
        wikilinkNotesFacet.of(wikilinkNotes),
      ),
    });
    if (view.hasFocus) {
      recomputeWikilinkSuggest(view);
    }
  }, [recomputeWikilinkSuggest, wikilinkNotes]);

  // Reconfigure Live Preview compartment dynamically on mode switch
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const doc = view.state.doc.toString();
    const minCursor = clampInitialCursorForMode(doc, mode);
    const currentHead = view.state.selection.main.head;
    const needsCursorClamp = mode === 'live' && currentHead < minCursor;

    view.dispatch({
      effects: liveCompartmentRef.current.reconfigure(
        mode === 'live' ? markdownLivePreviewExtension : [],
      ),
      selection: needsCursorClamp
        ? EditorSelection.cursor(minCursor)
        : undefined,
    });
  }, [mode]);

  // Sync external document replacements (e.g. Properties tag/title update, conflict reload)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (value !== current) {
      const oldFm = findFrontmatterRange(current);
      const newFm = findFrontmatterRange(value);
      const oldBodyStart = oldFm ? oldFm.bodyStart : 0;
      const newBodyStart = newFm ? newFm.bodyStart : 0;
      const oldHead = view.state.selection.main.head;
      const relativeInBody = Math.max(0, oldHead - oldBodyStart);
      const nextCursor =
        modeRef.current === 'live'
          ? Math.min(value.length, newBodyStart + relativeInBody)
          : Math.min(value.length, oldHead);

      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
        selection: EditorSelection.cursor(nextCursor),
        annotations: externalSyncAnnotation.of(true),
      });
    }
  }, [value]);

  // Recompute search highlights and scroll active match into view
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;

    const doc = view.state.doc.toString();
    const matches = findMatchRanges(doc, highlightQuery, mode, caseSensitive);
    matchesRef.current = matches;
    onMatchCountChangeRef.current?.(matches.length);

    const clampedIndex =
      matches.length > 0
        ? ((activeMatchIndex % matches.length) + matches.length) % matches.length
        : 0;

    view.dispatch({
      effects: [
        findCompartmentRef.current.reconfigure(
          buildFindHighlightExtension(matches, clampedIndex),
        ),
        ...(matches.length > 0
          ? [EditorView.scrollIntoView(matches[clampedIndex].from, { y: 'center' })]
          : []),
      ],
    });
  }, [activeMatchIndex, caseSensitive, highlightQuery, mode, value]);

  // Keep keyboard-selected autocomplete option visible inside scrollable popover
  useEffect(() => {
    if (!suggestState) return;
    const listEl = suggestListRef.current;
    if (!listEl) return;
    const selectedEl = listEl.querySelector<HTMLElement>(
      '.wikilink-suggest-row.is-selected',
    );
    selectedEl?.scrollIntoView({ block: 'nearest' });
  }, [suggestState?.selectedIndex, suggestState?.openPos]);

  return (
    <>
      <div
        ref={hostRef}
        className={`notes-cm-host is-${mode}`}
        aria-label="Markdown editor"
      />
      {suggestState &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="wikilink-suggest-popover"
            role="listbox"
            aria-label="Link to note"
            style={{
              left: `${suggestState.coords.left}px`,
              ...(suggestState.coords.top !== null
                ? { top: `${suggestState.coords.top}px` }
                : {}),
              ...(suggestState.coords.bottom !== null
                ? { bottom: `${suggestState.coords.bottom}px` }
                : {}),
            }}
          >
            <div ref={suggestListRef} className="wikilink-suggest-list">
              {suggestState.items.map((item, idx) => {
                const isSelected = idx === suggestState.selectedIndex;
                const key =
                  item.kind === 'note'
                    ? `note:${item.entry.id}`
                    : `create:${item.title}`;
                const label =
                  item.kind === 'note' ? item.entry.title : item.title;

                return (
                  <div
                    key={key}
                    role="option"
                    aria-selected={isSelected}
                    className={`wikilink-suggest-row ${isSelected ? 'is-selected' : ''} ${item.kind === 'create' ? 'is-create' : ''}`}
                    onMouseEnter={() => {
                      const cur = suggestStateRef.current;
                      if (!cur || cur.selectedIndex === idx) return;
                      const updated = { ...cur, selectedIndex: idx };
                      suggestStateRef.current = updated;
                      setSuggestState(updated);
                    }}
                  >
                    <button
                      type="button"
                      className="wikilink-suggest-main"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => applyWikilinkSuggestion(item, false)}
                    >
                      <span className="wikilink-suggest-title">
                        {item.kind === 'create'
                          ? `Create link to “${label}”`
                          : label}
                      </span>
                      {item.kind === 'note' && item.entry.contextLabel && (
                        <span className="wikilink-suggest-context">
                          {item.entry.contextLabel}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      className="wikilink-suggest-alias-btn"
                      title="Insert with custom display name [[note|display name]] (Shift+Enter)"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => applyWikilinkSuggestion(item, true)}
                    >
                      | text
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="wikilink-suggest-footer">
              <span>↵ link</span>
              <span>⇧↵ | display name</span>
              <span>Esc close</span>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
});

import type {
  EventNotesGroup,
  NoteFolder,
  NoteSummary,
  UniversitySemesterNotesTree,
} from '../../types/atrium.ts';

export interface ParsedWikilink {
  /** Raw full match including `[[` and `]]`, e.g. `[[note name|display name]]` */
  raw: string;
  /** Target note title or `Folder/Title` path (trimmed, `.md` stripped). Empty string for same-note `[[#Heading]]`. */
  target: string;
  /** Optional `#section` heading target (trimmed) */
  section: string | null;
  /** Optional explicit display name after `|` (trimmed), or `null` when omitted/empty */
  alias: string | null;
  /** Visible text rendered for the link */
  displayText: string;
  /** Start offset of `[[` in the source string */
  from: number;
  /** End offset after `]]` in the source string */
  to: number;
  /** Start offset of the visible label slice inside `[from, to]` */
  labelFrom: number;
  /** End offset of the visible label slice inside `[from, to]` */
  labelTo: number;
}

export interface WikilinkNoteEntry {
  id: string;
  title: string;
  folderPath?: string | null;
  contextLabel?: string | null;
  dailyDate?: string | null;
  updatedAt?: string;
}

export interface OpenWikilinkDetail {
  target: string;
  section: string | null;
  alias: string | null;
  openInSplit: boolean;
}

export interface ParsedWikilinkUrl {
  target: string;
  section: string | null;
  alias: string | null;
  rawUrl: string;
}

export interface WikilinkAutocompleteContext {
  openCol: number;
  replaceToCol: number;
  query: string;
  preserveAliasSuffix: string;
}

const WIKILINK_RE = /\[\[([^\[\]\r\n]+?)\]\]/g;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function hasOddLeadingBackslashes(text: string, index: number): boolean {
  let count = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i -= 1) {
    count += 1;
  }
  return count % 2 === 1;
}

function stripMdExtension(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length > 3 && trimmed.toLowerCase().endsWith('.md')) {
    return trimmed.slice(0, -3).trim();
  }
  return trimmed;
}

export function isIsoDateTarget(target: string): boolean {
  if (!ISO_DATE_RE.test(target.trim())) return false;
  const [y, m, d] = target
    .trim()
    .split('-')
    .map((part) => Number.parseInt(part, 10));
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Parses the interior of `[[...]]` into target note name, optional `#section`,
 * and optional `|display name` (including table-escaped `\|display name`).
 */
export function parseWikilinkInner(
  inner: string,
  matchFrom = 0,
): ParsedWikilink | null {
  if (!inner || /[\[\]\r\n]/.test(inner)) {
    return null;
  }

  const pipeIdx = inner.indexOf('|');
  let rawTargetPart: string;
  let alias: string | null = null;
  let labelFrom: number;
  let labelTo: number;

  if (pipeIdx !== -1) {
    rawTargetPart = inner.slice(0, pipeIdx);
    if (rawTargetPart.endsWith('\\')) {
      rawTargetPart = rawTargetPart.slice(0, -1);
    }
    const rawAliasPart = inner.slice(pipeIdx + 1);
    const trimmedAlias = rawAliasPart.trim();

    if (trimmedAlias.length > 0) {
      alias = trimmedAlias;
      const leadingWs = rawAliasPart.length - rawAliasPart.trimStart().length;
      const trailingWs = rawAliasPart.length - rawAliasPart.trimEnd().length;
      labelFrom = matchFrom + 2 + pipeIdx + 1 + leadingWs;
      labelTo = matchFrom + 2 + inner.length - trailingWs;
    } else {
      const leadingWs = rawTargetPart.length - rawTargetPart.trimStart().length;
      const trailingWs = rawTargetPart.length - rawTargetPart.trimEnd().length;
      labelFrom = matchFrom + 2 + leadingWs;
      labelTo = matchFrom + 2 + rawTargetPart.length - trailingWs;
    }
  } else {
    rawTargetPart = inner;
    const leadingWs = inner.length - inner.trimStart().length;
    const trailingWs = inner.length - inner.trimEnd().length;
    labelFrom = matchFrom + 2 + leadingWs;
    labelTo = matchFrom + 2 + inner.length - trailingWs;
  }

  const hashIdx = rawTargetPart.indexOf('#');
  const rawTargetSlice =
    hashIdx !== -1 ? rawTargetPart.slice(0, hashIdx) : rawTargetPart;
  const target = stripMdExtension(rawTargetSlice);
  const rawSection =
    hashIdx !== -1 ? rawTargetPart.slice(hashIdx + 1).trim() : '';
  const section = rawSection.length > 0 ? rawSection : null;

  if (!target && !section) {
    return null;
  }

  if (!target && section && alias === null) {
    const innerHashIdx = inner.indexOf('#');
    if (innerHashIdx !== -1) {
      const afterHash =
        pipeIdx !== -1
          ? inner.slice(innerHashIdx + 1, pipeIdx)
          : inner.slice(innerHashIdx + 1);
      const afterHashLeadingWs =
        afterHash.length - afterHash.trimStart().length;
      const afterHashTrailingWs =
        afterHash.length - afterHash.trimEnd().length;
      labelFrom = matchFrom + 2 + innerHashIdx + 1 + afterHashLeadingWs;
      labelTo =
        matchFrom +
        2 +
        (pipeIdx !== -1 ? pipeIdx : inner.length) -
        afterHashTrailingWs;
    }
  }

  if (labelTo <= labelFrom) {
    return null;
  }

  const displayText =
    alias ??
    (target ? (section ? `${target}#${section}` : target) : (section ?? ''));

  return {
    raw: `[[${inner}]]`,
    target,
    section,
    alias,
    displayText,
    from: matchFrom,
    to: matchFrom + inner.length + 4,
    labelFrom,
    labelTo,
  };
}

/**
 * Finds all valid Obsidian-style `[[Note name]]` and `[[note name|display name]]`
 * links in `text`, skipping escaped `\[[...]]`, embeds `![[...]]`, and `skipRanges`.
 */
export function findWikilinks(
  text: string,
  skipRanges?: ReadonlyArray<{ from: number; to: number }>,
): ParsedWikilink[] {
  if (!text.includes('[[')) return [];

  const results: ParsedWikilink[] = [];
  WIKILINK_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = WIKILINK_RE.exec(text)) !== null) {
    const mFrom = match.index;
    const mTo = mFrom + match[0].length;

    if (hasOddLeadingBackslashes(text, mFrom)) {
      continue;
    }
    if (
      mFrom > 0 &&
      text[mFrom - 1] === '!' &&
      !hasOddLeadingBackslashes(text, mFrom - 1)
    ) {
      continue;
    }
    if (skipRanges?.some((r) => mFrom < r.to && mTo > r.from)) {
      continue;
    }

    const parsed = parseWikilinkInner(match[1] ?? '', mFrom);
    if (parsed) {
      results.push(parsed);
    }
  }

  return results;
}

function findInlineCodeSpans(line: string): Array<{ from: number; to: number }> {
  const spans: Array<{ from: number; to: number }> = [];
  for (let i = 0; i < line.length; ) {
    if (line[i] === '`' && !hasOddLeadingBackslashes(line, i)) {
      let tickLen = 1;
      while (i + tickLen < line.length && line[i + tickLen] === '`') {
        tickLen += 1;
      }
      const ticks = '`'.repeat(tickLen);
      let searchPos = i + tickLen;
      let closeIdx = -1;
      while (searchPos < line.length) {
        const idx = line.indexOf(ticks, searchPos);
        if (idx === -1) break;
        const prevIsTick = idx > i + tickLen && line[idx - 1] === '`';
        const nextIsTick = line[idx + tickLen] === '`';
        if (!prevIsTick && !nextIsTick) {
          closeIdx = idx;
          break;
        }
        searchPos = idx;
        while (searchPos < line.length && line[searchPos] === '`') {
          searchPos += 1;
        }
      }
      if (closeIdx !== -1) {
        spans.push({ from: i, to: closeIdx + tickLen });
        i = closeIdx + tickLen;
        continue;
      }
      i += tickLen;
      continue;
    }
    i += 1;
  }
  return spans;
}

/**
 * Escapes unescaped `|` inside `[[note|alias]]` on GFM table lines (outside inline
 * code spans) so `remark-gfm` does not split table cells across wikilink pipes.
 */
export function escapeWikilinkPipesInTableLine(line: string): string {
  if (!line.includes('|') || !line.includes('[[')) {
    return line;
  }

  const inlineCodeSpans = findInlineCodeSpans(line);

  const wikilinks = findWikilinks(line, inlineCodeSpans);
  if (wikilinks.length === 0) {
    return line;
  }

  const isInsideCodeOrWikilink = (pos: number): boolean =>
    inlineCodeSpans.some((r) => pos >= r.from && pos < r.to) ||
    wikilinks.some((w) => pos >= w.from && pos < w.to);

  let hasOuterPipe = false;
  for (let i = 0; i < line.length; i += 1) {
    if (
      line[i] === '|' &&
      !hasOddLeadingBackslashes(line, i) &&
      !isInsideCodeOrWikilink(i)
    ) {
      hasOuterPipe = true;
      break;
    }
  }

  if (!hasOuterPipe) {
    return line;
  }

  let out = '';
  let cursor = 0;
  for (const wl of wikilinks) {
    out += line.slice(cursor, wl.from);
    const inner = line.slice(wl.from + 2, wl.to - 2);
    const escapedInner = inner.replace(/(?<!\\)\|/g, '\\|');
    out += `[[${escapedInner}]]`;
    cursor = wl.to;
  }
  out += line.slice(cursor);
  return out;
}

export function buildWikilinkUrl(
  link: Pick<ParsedWikilink, 'target' | 'section' | 'alias'>,
): string {
  const params = new URLSearchParams();
  if (link.target) params.set('target', link.target);
  if (link.section) params.set('section', link.section);
  if (link.alias) params.set('alias', link.alias);
  return `atrium://wikilink?${params.toString()}`;
}

export function parseWikilinkUrl(rawUrl: string): ParsedWikilinkUrl | null {
  let trimmed = rawUrl.trim();
  if (trimmed.startsWith('<') && trimmed.endsWith('>') && trimmed.length >= 2) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  if (!trimmed || !trimmed.toLowerCase().startsWith('atrium://wikilink')) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (
    parsed.protocol.toLowerCase() !== 'atrium:' ||
    parsed.hostname.toLowerCase() !== 'wikilink'
  ) {
    return null;
  }

  const target = stripMdExtension(
    parsed.searchParams.get('target') ?? '',
  ).slice(0, 200);
  const rawSection = (parsed.searchParams.get('section') ?? '').trim();
  const section = rawSection ? rawSection.slice(0, 200) : null;
  const rawAlias = (parsed.searchParams.get('alias') ?? '').trim();
  const alias = rawAlias ? rawAlias.slice(0, 200) : null;

  if (!target && !section) {
    return null;
  }

  return {
    target,
    section,
    alias,
    rawUrl: parsed.href,
  };
}

interface MdastNode {
  type: string;
  value?: string;
  url?: string;
  children?: MdastNode[];
}

const SKIP_MDAST_NODE_TYPES = new Set([
  'code',
  'inlineCode',
  'math',
  'inlineMath',
  'link',
  'linkReference',
  'image',
  'imageReference',
  'definition',
  'html',
]);

function transformMdastWikilinks(node: MdastNode): void {
  if (SKIP_MDAST_NODE_TYPES.has(node.type) || !Array.isArray(node.children)) {
    return;
  }

  const nextChildren: MdastNode[] = [];
  let mutated = false;

  for (const child of node.children) {
    if (child.type === 'text' && typeof child.value === 'string') {
      const matches = findWikilinks(child.value);
      if (matches.length > 0) {
        mutated = true;
        let lastIdx = 0;
        for (const m of matches) {
          if (m.from > lastIdx) {
            nextChildren.push({
              type: 'text',
              value: child.value.slice(lastIdx, m.from),
            });
          }
          nextChildren.push({
            type: 'link',
            url: buildWikilinkUrl(m),
            children: [{ type: 'text', value: m.displayText }],
          });
          lastIdx = m.to;
        }
        if (lastIdx < child.value.length) {
          nextChildren.push({
            type: 'text',
            value: child.value.slice(lastIdx),
          });
        }
        continue;
      }
    } else {
      transformMdastWikilinks(child);
    }
    nextChildren.push(child);
  }

  if (mutated) {
    node.children = nextChildren;
  }
}

/**
 * Remark AST plugin that converts `[[Note name]]` and `[[note name|display name]]`
 * inside Markdown text nodes into `atrium://wikilink` link nodes while leaving
 * code blocks, inline code, math, and standard Markdown links untouched.
 */
export function remarkWikilinks() {
  return (tree: MdastNode): void => {
    transformMdastWikilinks(tree);
  };
}

export function buildFolderPathsMap(
  folders: readonly NoteFolder[],
): Map<string, string> {
  const byId = new Map<string, NoteFolder>();
  for (const folder of folders) {
    byId.set(folder.id, folder);
  }

  const cache = new Map<string, string>();
  const resolvePath = (id: string, visited: Set<string>): string => {
    const cached = cache.get(id);
    if (cached !== undefined) return cached;
    const folder = byId.get(id);
    if (!folder || visited.has(id)) return '';
    visited.add(id);
    const parentPath = folder.parentFolderId
      ? resolvePath(folder.parentFolderId, visited)
      : '';
    const full = parentPath ? `${parentPath}/${folder.name}` : folder.name;
    cache.set(id, full);
    return full;
  };

  for (const folder of folders) {
    resolvePath(folder.id, new Set());
  }

  return cache;
}

export function buildWikilinkNoteEntries(params: {
  notes: readonly NoteSummary[];
  folders?: readonly NoteFolder[];
  university?: readonly UniversitySemesterNotesTree[];
  events?: readonly EventNotesGroup[];
  daily?: readonly NoteSummary[];
}): WikilinkNoteEntry[] {
  const folderPaths = buildFolderPathsMap(params.folders ?? []);
  const byId = new Map<string, WikilinkNoteEntry>();

  const addEntry = (entry: WikilinkNoteEntry) => {
    if (!byId.has(entry.id)) {
      byId.set(entry.id, entry);
    }
  };

  for (const n of params.notes) {
    const folderPath = n.folderId ? (folderPaths.get(n.folderId) ?? null) : null;
    addEntry({
      id: n.id,
      title: n.title,
      folderPath,
      contextLabel: folderPath,
      dailyDate: n.dailyDate ?? null,
      updatedAt: n.updatedAt,
    });
  }

  for (const sem of params.university ?? []) {
    for (const course of sem.courses) {
      const courseLabel = course.code ?? course.name;
      for (const n of course.notes) {
        addEntry({
          id: n.id,
          title: n.title,
          folderPath: courseLabel,
          contextLabel: courseLabel,
          updatedAt: n.updatedAt,
        });
      }
      for (const act of course.activities) {
        for (const item of act.items) {
          const itemNotes =
            item.notes && item.notes.length > 0
              ? item.notes
              : item.note
                ? [item.note]
                : [];
          for (const n of itemNotes) {
            addEntry({
              id: n.id,
              title: n.title,
              folderPath: `${courseLabel}/${item.title}`,
              contextLabel: `${courseLabel} › ${item.title}`,
              updatedAt: n.updatedAt,
            });
          }
        }
      }
    }
  }

  for (const evt of params.events ?? []) {
    if (evt.sharedNote) {
      addEntry({
        id: evt.sharedNote.id,
        title: evt.sharedNote.title,
        folderPath: null,
        contextLabel: 'Event',
        updatedAt: evt.sharedNote.updatedAt,
      });
    }
    for (const occ of evt.occurrences) {
      if (occ.note) {
        addEntry({
          id: occ.note.id,
          title: occ.note.title,
          folderPath: null,
          contextLabel: 'Event',
          updatedAt: occ.note.updatedAt,
        });
      }
    }
  }

  for (const n of params.daily ?? []) {
    addEntry({
      id: n.id,
      title: n.title,
      folderPath: null,
      contextLabel: n.dailyDate ? `Daily · ${n.dailyDate}` : 'Daily',
      dailyDate: n.dailyDate ?? null,
      updatedAt: n.updatedAt,
    });
  }

  return Array.from(byId.values());
}

function compareByUpdatedDesc(
  a: WikilinkNoteEntry,
  b: WikilinkNoteEntry,
): number {
  return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');
}

interface WikilinkLookupIndex {
  exactTitle: Map<string, WikilinkNoteEntry>;
  ciTitle: Map<string, WikilinkNoteEntry>;
  exactDailyDate: Map<string, WikilinkNoteEntry>;
  exactFullPath: Map<string, WikilinkNoteEntry>;
  ciFullPath: Map<string, WikilinkNoteEntry>;
  ciFullPathList: Array<{ lowerFullPath: string; entry: WikilinkNoteEntry }>;
  ciTitleCounts: Map<string, number>;
}

const wikilinkIndexCache = new WeakMap<
  readonly WikilinkNoteEntry[],
  WikilinkLookupIndex
>();

function getWikilinkLookupIndex(
  entries: readonly WikilinkNoteEntry[],
): WikilinkLookupIndex {
  const cached = wikilinkIndexCache.get(entries);
  if (cached) return cached;

  const sorted = [...entries].sort(compareByUpdatedDesc);
  const exactTitle = new Map<string, WikilinkNoteEntry>();
  const ciTitle = new Map<string, WikilinkNoteEntry>();
  const exactDailyDate = new Map<string, WikilinkNoteEntry>();
  const exactFullPath = new Map<string, WikilinkNoteEntry>();
  const ciFullPath = new Map<string, WikilinkNoteEntry>();
  const ciFullPathList: Array<{
    lowerFullPath: string;
    entry: WikilinkNoteEntry;
  }> = [];
  const ciTitleCounts = new Map<string, number>();

  for (const e of sorted) {
    if (!exactTitle.has(e.title)) exactTitle.set(e.title, e);
    const lowerTitle = e.title.toLowerCase();
    if (!ciTitle.has(lowerTitle)) ciTitle.set(lowerTitle, e);
    ciTitleCounts.set(lowerTitle, (ciTitleCounts.get(lowerTitle) ?? 0) + 1);

    if (e.dailyDate && !exactDailyDate.has(e.dailyDate)) {
      exactDailyDate.set(e.dailyDate, e);
    }
    if (e.folderPath) {
      const fullPath = `${e.folderPath}/${e.title}`;
      const lowerFullPath = fullPath.toLowerCase();
      if (!exactFullPath.has(fullPath)) exactFullPath.set(fullPath, e);
      if (!ciFullPath.has(lowerFullPath)) ciFullPath.set(lowerFullPath, e);
      ciFullPathList.push({ lowerFullPath, entry: e });
    }
  }

  const index: WikilinkLookupIndex = {
    exactTitle,
    ciTitle,
    exactDailyDate,
    exactFullPath,
    ciFullPath,
    ciFullPathList,
    ciTitleCounts,
  };
  wikilinkIndexCache.set(entries, index);
  return index;
}

/**
 * Returns true if multiple notes in `entries` share `title` (case-insensitively),
 * indicating that autocomplete should disambiguate with `folderPath/title`.
 */
export function hasDuplicateWikilinkTitle(
  title: string,
  entries: readonly WikilinkNoteEntry[],
): boolean {
  if (entries.length < 2) return false;
  const index = getWikilinkLookupIndex(entries);
  return (index.ciTitleCounts.get(title.toLowerCase()) ?? 0) > 1;
}

/**
 * Resolves a wikilink target name (case-insensitively, preferring exact case match,
 * supporting `Folder/Note` paths and `YYYY-MM-DD` daily note dates) against the vault.
 */
export function resolveWikilinkTarget(
  rawTarget: string,
  entries: readonly WikilinkNoteEntry[],
): WikilinkNoteEntry | null {
  const normalized = stripMdExtension(
    rawTarget.replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''),
  );
  if (!normalized || entries.length === 0) {
    return null;
  }

  const lower = normalized.toLowerCase();
  const index = getWikilinkLookupIndex(entries);

  if (normalized.includes('/')) {
    const exactFull = index.exactFullPath.get(normalized);
    if (exactFull) return exactFull;

    const exactLiteral = index.exactTitle.get(normalized);
    if (exactLiteral) return exactLiteral;

    const ciFull = index.ciFullPath.get(lower);
    if (ciFull) return ciFull;

    const suffix = `/${lower}`;
    const ciSuffix = index.ciFullPathList.find((item) =>
      item.lowerFullPath.endsWith(suffix),
    );
    if (ciSuffix) return ciSuffix.entry;

    return index.ciTitle.get(lower) ?? null;
  }

  return (
    index.exactTitle.get(normalized) ??
    index.exactDailyDate.get(normalized) ??
    index.ciTitle.get(lower) ??
    null
  );
}

/**
 * Extracts target folder (if a matching folder path exists) and clean title
 * when creating a new note from an unresolved `[[Folder/Note name]]` wikilink.
 */
export function resolveNewNoteDestination(
  rawTarget: string,
  folders: readonly NoteFolder[],
  fallbackFolderId: string | null,
): { title: string; folderId: string | null } {
  const normalized = stripMdExtension(
    rawTarget.replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''),
  );
  if (!normalized.includes('/')) {
    return {
      title: (normalized || 'Untitled').slice(0, 200),
      folderId: fallbackFolderId,
    };
  }

  const lastSlash = normalized.lastIndexOf('/');
  const folderQuery = normalized.slice(0, lastSlash).trim().toLowerCase();
  const rawTitle = normalized.slice(lastSlash + 1).trim();
  const folderPaths = buildFolderPathsMap(folders);

  for (const [folderId, path] of folderPaths.entries()) {
    if (path.toLowerCase() === folderQuery) {
      return {
        title: (rawTitle || normalized).slice(0, 200),
        folderId,
      };
    }
  }

  return {
    title: (rawTitle || normalized).slice(0, 200),
    folderId: fallbackFolderId,
  };
}

function isCursorInsideInlineCode(lineText: string, cursorCol: number): boolean {
  const spans = findInlineCodeSpans(lineText);
  return spans.some((span) => cursorCol > span.from && cursorCol < span.to);
}

/**
 * Detects if the cursor at `cursorCol` in `lineText` is actively typing the target
 * note name inside `[[...` (before any `|` or `#` or closing `]]`).
 */
export function detectWikilinkAutocompleteContext(
  lineText: string,
  cursorCol: number,
): WikilinkAutocompleteContext | null {
  if (
    cursorCol < 2 ||
    cursorCol > lineText.length ||
    isCursorInsideInlineCode(lineText, cursorCol)
  ) {
    return null;
  }

  for (let i = cursorCol - 2; i >= 0; i -= 1) {
    if (
      lineText[i] === ']' &&
      lineText[i + 1] === ']' &&
      i + 2 <= cursorCol
    ) {
      return null;
    }

    if (lineText[i] === '[' && lineText[i + 1] === '[') {
      if (hasOddLeadingBackslashes(lineText, i)) {
        return null;
      }
      if (
        i > 0 &&
        lineText[i - 1] === '!' &&
        !hasOddLeadingBackslashes(lineText, i - 1)
      ) {
        return null;
      }
      if (i > 0 && lineText[i - 1] === '[') {
        return null;
      }

      const beforeCursor = lineText.slice(i + 2, cursorCol);
      if (
        beforeCursor.includes('[') ||
        beforeCursor.includes(']') ||
        beforeCursor.includes('|') ||
        beforeCursor.includes('#')
      ) {
        return null;
      }

      const afterCursor = lineText.slice(cursorCol);
      const closingMatch = afterCursor.match(
        /^([^\[\]\r\n|]*?)(\|[^\[\]\r\n]*?)?\]\]/,
      );
      if (closingMatch) {
        return {
          openCol: i,
          replaceToCol: cursorCol + closingMatch[0].length,
          query: beforeCursor,
          preserveAliasSuffix: closingMatch[2] ?? '',
        };
      }

      return {
        openCol: i,
        replaceToCol: cursorCol,
        query: beforeCursor,
        preserveAliasSuffix: '',
      };
    }
  }

  return null;
}

function isFuzzySubsequence(needle: string, haystack: string): boolean {
  let ni = 0;
  for (let hi = 0; hi < haystack.length && ni < needle.length; hi += 1) {
    if (haystack[hi] === needle[ni]) {
      ni += 1;
    }
  }
  return ni === needle.length;
}

export function rankWikilinkSuggestions(
  rawQuery: string,
  entries: readonly WikilinkNoteEntry[],
  limit = 8,
): WikilinkNoteEntry[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) {
    return [...entries].sort(compareByUpdatedDesc).slice(0, limit);
  }

  const scored: Array<{ entry: WikilinkNoteEntry; tier: number }> = [];
  for (const entry of entries) {
    const titleLower = entry.title.toLowerCase();
    const fullPathLower = entry.folderPath
      ? `${entry.folderPath}/${entry.title}`.toLowerCase()
      : titleLower;
    const dailyLower = (entry.dailyDate ?? '').toLowerCase();

    let tier = -1;
    if (titleLower === q || dailyLower === q || fullPathLower === q) {
      tier = 0;
    } else if (titleLower.startsWith(q)) {
      tier = 1;
    } else if (
      titleLower.split(/[\s/_—–-]+/).some((word) => word.startsWith(q))
    ) {
      tier = 2;
    } else if (
      titleLower.includes(q) ||
      fullPathLower.includes(q) ||
      dailyLower.includes(q)
    ) {
      tier = 3;
    } else if (isFuzzySubsequence(q, titleLower)) {
      tier = 4;
    }

    if (tier !== -1) {
      scored.push({ entry, tier });
    }
  }

  scored.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    return compareByUpdatedDesc(a.entry, b.entry);
  });

  return scored.slice(0, limit).map((s) => s.entry);
}

const LINK_PROTOCOL_RE = /^(?:atrium:\/\/|https?:\/\/|mailto:|www\.)/i;
const QUOTED_TITLE_RE = /^(\S+)\s+(?:"[^"]*"|'[^']*')$/;

function hasOddLeadingBackslashes(text: string, index: number): boolean {
  let count = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i -= 1) {
    count += 1;
  }
  return count % 2 === 1;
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

function isInsideSpan(
  pos: number,
  spans: ReadonlyArray<{ from: number; to: number }>,
): boolean {
  for (const span of spans) {
    if (pos >= span.from && pos < span.to) return true;
  }
  return false;
}

/**
 * Finds the matching `)` for a Markdown link destination starting at `openParenIdx`,
 * supporting balanced nested parentheses inside URLs and query parameters.
 */
function findBalancedClosingParen(
  line: string,
  openParenIdx: number,
  codeSpans: ReadonlyArray<{ from: number; to: number }>,
): number {
  let depth = 1;
  for (let i = openParenIdx + 1; i < line.length; i += 1) {
    if (isInsideSpan(i, codeSpans)) continue;
    const ch = line[i];
    if (ch === '\\' && i + 1 < line.length) {
      i += 1;
      continue;
    }
    if (ch === '(') {
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    }
  }
  return -1;
}

/**
 * Finds the closing `]` (or `\]`) for a Markdown link label starting after `[`,
 * supporting balanced nested brackets (e.g. `[Source [1]]`).
 */
function findMatchingClosingBracket(
  line: string,
  openBracketIdx: number,
  codeSpans: ReadonlyArray<{ from: number; to: number }>,
): { closeStart: number; closeEnd: number } | null {
  let depth = 1;
  for (let i = openBracketIdx + 1; i < line.length; i += 1) {
    if (isInsideSpan(i, codeSpans)) continue;
    if (line[i] === '[' && !hasOddLeadingBackslashes(line, i)) {
      depth += 1;
      continue;
    }
    if (line[i] === ']') {
      const escaped = hasOddLeadingBackslashes(line, i);
      depth -= 1;
      if (depth === 0) {
        return {
          closeStart: escaped ? i - 1 : i,
          closeEnd: i + 1,
        };
      }
    }
  }
  return null;
}

function encodeLinkDestination(rawDest: string): string {
  const trimmed = rawDest.trim();
  if (!trimmed) return trimmed;

  // Angle-bracketed destination: <...>
  if (trimmed.startsWith('<') && trimmed.endsWith('>') && trimmed.length >= 2) {
    const inner = trimmed.slice(1, -1).trim();
    if (!LINK_PROTOCOL_RE.test(inner)) return trimmed;
    const encodedInner = inner
      .replace(/ /g, '%20')
      .replace(/\(/g, '%28')
      .replace(/\)/g, '%29');
    return encodedInner;
  }

  // Standard http(s) link with optional quoted title: `https://asd.com "Title"`
  if (!trimmed.toLowerCase().startsWith('atrium://')) {
    const titledMatch = QUOTED_TITLE_RE.exec(trimmed);
    if (titledMatch) {
      return trimmed;
    }
  }

  return trimmed
    .replace(/ /g, '%20')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29');
}

/**
 * Normalizes common LLM-generated Markdown link defects on a single non-code line
 * (outside inline code spans):
 * - Escaped brackets before a valid URL: `\[label\](https://...)` -> `[label](https://...)`
 * - Stray whitespace between `]` and `(`: `[label] (https://...)` -> `[label](https://...)`
 * - Unencoded spaces or inner parentheses in `atrium://` or `http(s)://` destinations
 */
export function normalizeMarkdownLinksLine(line: string): string {
  if (!line.includes('[') || !line.includes('(')) {
    return line;
  }

  const codeSpans = findInlineCodeSpans(line);
  let out = '';
  let cursor = 0;

  for (let i = 0; i < line.length; ) {
    if (isInsideSpan(i, codeSpans)) {
      i += 1;
      continue;
    }

    if (line[i] !== '[') {
      i += 1;
      continue;
    }

    // Leave image syntax `![alt](url)` untouched
    const escapedOpen = hasOddLeadingBackslashes(line, i);
    const openTokenStart = escapedOpen ? i - 1 : i;
    if (openTokenStart > 0 && line[openTokenStart - 1] === '!' && !hasOddLeadingBackslashes(line, openTokenStart - 1)) {
      i += 1;
      continue;
    }

    // Skip `[[wikilink]]` when immediately followed by another `[` unless it is `[[1]](url)`
    const closing = findMatchingClosingBracket(line, i, codeSpans);
    if (!closing) {
      i += 1;
      continue;
    }

    // Look for optional horizontal whitespace + `(` after closing bracket
    let p = closing.closeEnd;
    let sawSpaceBeforeParen = false;
    while (p < line.length && (line[p] === ' ' || line[p] === '\t')) {
      sawSpaceBeforeParen = true;
      p += 1;
    }

    if (p >= line.length || line[p] !== '(' || isInsideSpan(p, codeSpans)) {
      i += 1;
      continue;
    }

    const closeParenIdx = findBalancedClosingParen(line, p, codeSpans);
    if (closeParenIdx === -1) {
      i += 1;
      continue;
    }

    const rawLabel = line.slice(i + 1, closing.closeStart);
    const rawDest = line.slice(p + 1, closeParenIdx);
    const trimmedDest = rawDest.trim();
    const destForProtoCheck =
      trimmedDest.startsWith('<') && trimmedDest.endsWith('>') && trimmedDest.length >= 2
        ? trimmedDest.slice(1, -1).trim()
        : trimmedDest;

    if (!rawLabel.trim() || !LINK_PROTOCOL_RE.test(destForProtoCheck)) {
      i += 1;
      continue;
    }

    const isAtrium = destForProtoCheck.toLowerCase().startsWith('atrium://');
    const normalizedDest = encodeLinkDestination(rawDest);
    const hasEscapedClose = closing.closeEnd - closing.closeStart === 2;
    const needsRepair =
      escapedOpen ||
      hasEscapedClose ||
      sawSpaceBeforeParen ||
      (isAtrium && normalizedDest !== rawDest) ||
      (!isAtrium && rawDest !== normalizedDest && !QUOTED_TITLE_RE.test(trimmedDest) && /\s/.test(trimmedDest));

    if (!needsRepair) {
      i = closeParenIdx + 1;
      continue;
    }

    out += line.slice(cursor, openTokenStart);
    out += `[${rawLabel}](${normalizedDest})`;
    cursor = closeParenIdx + 1;
    i = closeParenIdx + 1;
  }

  if (cursor === 0) {
    return line;
  }

  out += line.slice(cursor);
  return out;
}

/**
 * Normalizes broken Markdown links across an entire document while skipping fenced
 * and inline code blocks.
 */
export function normalizeMarkdownLinks(markdown: string): string {
  if (!markdown || (!markdown.includes('[') && !markdown.includes('('))) {
    return markdown;
  }

  const lines = markdown.split('\n');
  let inCodeFence = false;
  let codeFenceChar = '';
  let codeFenceLen = 0;

  return lines
    .map((line) => {
      const trimmed = line.trim();
      const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
      if (fenceMatch) {
        const ch = fenceMatch[1][0];
        const len = fenceMatch[1].length;
        if (!inCodeFence) {
          inCodeFence = true;
          codeFenceChar = ch;
          codeFenceLen = len;
        } else if (ch === codeFenceChar && len >= codeFenceLen) {
          inCodeFence = false;
        }
        return line;
      }

      if (inCodeFence) return line;
      return normalizeMarkdownLinksLine(line);
    })
    .join('\n');
}

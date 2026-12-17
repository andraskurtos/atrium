export interface InlineCodeSpan {
  from: number;
  to: number;
}

/**
 * Returns true when `index` in `text` is immediately preceded by an odd number
 * of backslashes (i.e. the character at `index` is escaped).
 */
export function hasOddLeadingBackslashes(
  text: string,
  index: number,
): boolean {
  let count = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i -= 1) {
    count += 1;
  }
  return count % 2 === 1;
}

/**
 * Finds inline Markdown code spans (single or multi-backtick runs) on a line,
 * skipping backtick runs escaped by an odd number of backslashes.
 */
export function findInlineCodeSpans(line: string): InlineCodeSpan[] {
  const spans: InlineCodeSpan[] = [];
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

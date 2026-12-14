import katex from 'katex';

export const EXPLAINER_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none';";

/**
 * Renders $$...$$ and $...$ math expressions to native MathML using KaTeX,
 * skipping raw content inside script, style, code, pre, textarea, and svg blocks.
 */
export function renderMathInHtmlFragment(html: string): string {
  const protectedTagRe =
    /(<(script|style|code|pre|textarea|svg)\b[^>]*>[\s\S]*?<\/\2>)/gi;
  const parts = html.split(protectedTagRe);
  // split with 2 capturing groups yields: [text, fullTag, tagName, text, fullTag, tagName, ...]
  let out = '';
  for (let i = 0; i < parts.length; i += 3) {
    const segment = parts[i] ?? '';
    out += renderMathInTextSegment(segment);
    if (i + 1 < parts.length) {
      out += parts[i + 1] ?? '';
    }
  }
  return out;
}

function renderMathInTextSegment(segment: string): string {
  if (!segment.includes('$')) return segment;

  // Split around HTML tags so we never touch attribute values (e.g. data-x="$1")
  const tokens = segment.split(/(<[^>]+>)/g);
  return tokens
    .map((tok, idx) => {
      if (idx % 2 === 1) return tok; // HTML tag
      if (!tok.includes('$')) return tok;

      // Display math: $$...$$
      const withDisplay = tok.replace(
        /\$\$([\s\S]+?)\$\$/g,
        (_m, expr: string) => {
          const trimmed = expr.trim();
          if (!trimmed) return _m;
          try {
            const rendered = katex.renderToString(trimmed, {
              displayMode: true,
              throwOnError: false,
              output: 'mathml',
            });
            return `<span class="math-display">${rendered}</span>`;
          } catch {
            return _m;
          }
        },
      );

      // Inline math: $...$ (avoid currency like $100 or $50-$100 and empty $$)
      return withDisplay.replace(
        /(?<!\\)\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)/g,
        (match, expr: string) => {
          if (/^\d+(?:[.,]\d+)?$/.test(expr.trim())) return match;
          try {
            return katex.renderToString(expr.trim(), {
              displayMode: false,
              throwOnError: false,
              output: 'mathml',
            });
          } catch {
            return match;
          }
        },
      );
    })
    .join('');
}

/**
 * Strips full-document wrappers if the model accidentally emitted <!doctype>/<html>/<body>.
 */
export function normalizeFragment(rawHtml: string): string {
  const trimmed = rawHtml.trim();
  if (!/^(?:<!doctype\b|<html\b)/i.test(trimmed)) {
    return trimmed;
  }
  const bodyMatch = trimmed.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  if (!bodyMatch) return trimmed;

  const headStyles: string[] = [];
  const headMatch = trimmed.match(/<head[^>]*>([\s\S]*?)<\/head>/i);
  if (headMatch) {
    const styleMatches = headMatch[1].match(/<style[^>]*>[\s\S]*?<\/style>/gi);
    if (styleMatches) headStyles.push(...styleMatches);
  }
  return `${headStyles.join('\n')}\n${bodyMatch[1]}`;
}


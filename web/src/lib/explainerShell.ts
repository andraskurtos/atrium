import katex from 'katex';
import tokensCss from '../styles/tokens.css?raw';
import type { ThemePreference } from '../types/atrium';

const ATELIER_SHELL_CSS = `
*, *::before, *::after { box-sizing: border-box; }
html {
  background: var(--bg);
  color: var(--text);
  font-family: var(--font-body);
  font-size: 16px;
  line-height: 1.65;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}
body {
  margin: 0;
  padding: clamp(1rem, 3vw, 2.25rem) clamp(0.875rem, 3vw, 2rem) 3rem;
  background: var(--bg);
  color: var(--text);
  overflow-x: hidden;
}
main, .explainer-root {
  max-width: 920px;
  margin: 0 auto;
}
h1, h2, h3, h4 {
  font-family: var(--font-display);
  color: var(--text);
  line-height: 1.25;
  letter-spacing: -0.01em;
  margin: 1.5em 0 0.5em;
}
h1 { font-size: clamp(1.65rem, 3.6vw, 2.35rem); margin-top: 0; }
h2 { font-size: clamp(1.25rem, 2.6vw, 1.6rem); padding-bottom: 0.35rem; border-bottom: 1px solid var(--border); }
h3 { font-size: 1.12rem; }
p { margin: 0 0 1em; color: var(--text); }
small, .muted, .meta { color: var(--text-muted); font-size: 0.875rem; }
code, pre, .mono { font-family: var(--font-mono); }
code {
  background: var(--surface-muted);
  border: 1px solid var(--border);
  border-radius: 5px;
  padding: 0.1em 0.38em;
  font-size: 0.88em;
}
pre {
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 0.9rem 1rem;
  overflow-x: auto;
  font-size: 0.86rem;
  line-height: 1.55;
}
pre code { background: transparent; border: 0; padding: 0; font-size: inherit; }

/* Atelier utility primitives available to AI explainers */
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  padding: clamp(1rem, 2.5vw, 1.5rem);
  box-shadow: var(--shadow-card);
  margin: 1.1rem 0;
}
.card-subtle {
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 0.9rem 1.1rem;
  margin: 0.9rem 0;
}
.callout {
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  border-left: 3px solid var(--accent);
  border-radius: var(--radius-md);
  padding: 0.85rem 1.05rem;
  margin: 1rem 0;
}
.callout.ok { border-left-color: var(--ok); }
.callout.warn { border-left-color: var(--warn); }
.callout.danger { border-left-color: var(--danger); }

.grid-2 {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 1rem;
}
.controls {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem 1.1rem;
  align-items: center;
  margin: 0.75rem 0;
}
.control-group {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  min-width: 150px;
  flex: 1 1 180px;
}
.control-group label {
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--text-muted);
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
}
button, .btn {
  font-family: var(--font-body);
  font-size: 0.88rem;
  font-weight: 500;
  padding: 0.48rem 0.9rem;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--text);
  cursor: pointer;
  transition: background 120ms ease, border-color 120ms ease, color 120ms ease;
}
button:hover:not(:disabled), .btn:hover:not(:disabled) {
  background: var(--surface-muted);
}
button:disabled, .btn:disabled { opacity: 0.45; cursor: not-allowed; }
button.primary, .btn-primary, button.active, .btn.active {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-fg);
}
button.primary:hover:not(:disabled), .btn-primary:hover:not(:disabled) {
  background: var(--accent-hover);
  border-color: var(--accent-hover);
}
input[type="range"] {
  width: 100%;
  accent-color: var(--accent);
  cursor: pointer;
}
input[type="number"], input[type="text"], select {
  font-family: var(--font-body);
  font-size: 0.9rem;
  padding: 0.42rem 0.6rem;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--text);
}
.pill {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  font-size: 0.78rem;
  font-weight: 600;
  padding: 0.2rem 0.6rem;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-soft-text);
}
.tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
  border-bottom: 1px solid var(--border);
  padding-bottom: 0.55rem;
  margin-bottom: 1rem;
}
table {
  width: 100%;
  border-collapse: collapse;
  margin: 1rem 0;
  font-size: 0.92rem;
}
th, td {
  text-align: left;
  padding: 0.55rem 0.75rem;
  border-bottom: 1px solid var(--border);
}
th {
  font-weight: 600;
  color: var(--text-muted);
  background: var(--surface-subtle);
}
svg, canvas {
  max-width: 100%;
  height: auto;
  display: block;
}
.math-display {
  display: block;
  overflow-x: auto;
  padding: 0.4rem 0;
  text-align: center;
}
math {
  font-size: 1.04em;
}
`;

const SHELL_BRIDGE_SCRIPT = `
(function () {
  function applyTheme(theme) {
    var root = document.documentElement;
    if (!theme || theme === 'system') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', theme);
    }
    window.dispatchEvent(new CustomEvent('atrium:themechange', { detail: { theme: theme || 'system' } }));
  }

  window.atrium = {
    getCssVar: function (name) {
      return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    },
    onThemeChange: function (fn) {
      window.addEventListener('atrium:themechange', function (ev) { fn(ev.detail.theme); });
    }
  };

  window.addEventListener('message', function (ev) {
    var data = ev && ev.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'atrium:theme') {
      applyTheme(data.theme);
    }
  });

  function reportError(message, line) {
    try {
      window.parent.postMessage({
        type: 'atrium:explainer-error',
        message: String(message || 'Unknown script error'),
        line: typeof line === 'number' ? line : null
      }, '*');
    } catch (_) {}
  }

  window.addEventListener('error', function (ev) {
    reportError(ev.message || (ev.error && ev.error.message) || 'Runtime error', ev.lineno);
  });

  window.addEventListener('unhandledrejection', function (ev) {
    var reason = ev.reason;
    reportError(reason && reason.message ? reason.message : String(reason || 'Unhandled promise rejection'), null);
  });

  function postHeight() {
    try {
      var root = document.querySelector('.explainer-root');
      var h = root
        ? Math.ceil(root.getBoundingClientRect().height + 24)
        : Math.ceil(document.documentElement.scrollHeight);
      if (h > 0) {
        window.parent.postMessage({ type: 'atrium:explainer-height', height: h }, '*');
      }
    } catch (_) {}
  }

  window.addEventListener('load', function () {
    postHeight();
    setTimeout(postHeight, 120);
    if (typeof ResizeObserver !== 'undefined') {
      var ro = new ResizeObserver(function () { postHeight(); });
      ro.observe(document.body);
    }
  });
})();
`;

const COMPACT_SHELL_CSS = `
html { font-size: 14px; line-height: 1.5; }
body { padding: 0.75rem 0.85rem 0.9rem; background: var(--surface); }
.explainer-root { max-width: 100%; }
h1 { font-size: 1.2rem; margin: 0 0 0.45rem; }
h2 { font-size: 1.02rem; margin: 0.9rem 0 0.4rem; }
h3 { font-size: 0.94rem; margin: 0.7rem 0 0.3rem; }
.card { padding: 0.75rem 0.85rem; margin: 0.55rem 0; box-shadow: none; }
.card-subtle, .callout { padding: 0.65rem 0.8rem; margin: 0.55rem 0; }
`;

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

      // Inline math: $...$ (avoid currency like $100 or empty $$)
      return withDisplay.replace(
        /(?<!\\)\$(?!\s)([^$\n]+?)(?<!\s)\$/g,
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
function normalizeFragment(rawHtml: string): string {
  const trimmed = rawHtml.trim();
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

export function buildExplainerSrcDoc(
  rawHtml: string,
  theme: ThemePreference,
  options?: { compact?: boolean },
): string {
  const fragment = renderMathInHtmlFragment(normalizeFragment(rawHtml));
  const themeAttr =
    theme === 'light' || theme === 'dark' ? ` data-theme="${theme}"` : '';
  const compactStyle = options?.compact
    ? `\n<style>${COMPACT_SHELL_CSS}</style>`
    : '';

  return `<!doctype html>
<html lang="en"${themeAttr}>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:;" />
<style>${tokensCss}</style>
<style>${ATELIER_SHELL_CSS}</style>${compactStyle}
<script>${SHELL_BRIDGE_SCRIPT}</script>
</head>
<body>
<div class="explainer-root">
${fragment}
</div>
</body>
</html>`;
}

export function prepareTextForSpeech(markdown: string): string {
  if (!markdown || !markdown.trim()) {
    return '';
  }

  let text = markdown.replace(/\r\n?/g, '\n');

  // Remove fenced code/explainer/svg blocks cleanly
  text = text.replace(/```([a-zA-Z0-9_-]*)[^\n]*\n[\s\S]*?```/g, (_match, lang: string) => {
    const lower = (lang || '').toLowerCase();
    if (lower === 'explainer' || lower === 'svg' || lower === 'mermaid') {
      return ' ';
    }
    return ' ';
  });

  // Remove Markdown images ![alt](url)
  text = text.replace(/!\[[^\]]*]\([^)]*\)/g, ' ');

  // Convert Markdown links [label](url) -> label
  text = text.replace(/\[([^\]]+)]\([^)]*\)/g, '$1');

  // Convert wikilinks [[Note|Alias]] -> Alias and [[Note]] -> Note
  text = text.replace(/\[\[([^\]|]+)\|([^\]]+)]]/g, '$2');
  text = text.replace(/\[\[([^\]]+)]]/g, '$1');

  // Strip HTML tags
  text = text.replace(/<\/?[a-zA-Z][^>]*>/g, ' ');

  // Clean display and inline LaTeX blocks
  text = text.replace(/\$\$([\s\S]*?)\$\$/g, (_m, expr: string) => ` ${cleanLatexExpression(expr)} `);
  text = text.replace(/(?<!\\)\$([^$\n]+?)\$/g, (_m, expr: string) => cleanLatexExpression(expr));

  // Remove Markdown table separator rows (e.g., | --- | :---: |)
  text = text.replace(/^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*$/gm, ' ');

  // Replace table pipes with commas/spaces for natural pauses
  text = text.replace(/\|/g, ', ');

  // Strip headings (#), blockquotes (>), horizontal rules, and list markers
  text = text.replace(/^\s*#{1,6}\s+/gm, '');
  text = text.replace(/^\s*>\s?/gm, '');
  text = text.replace(/^\s*(?:[-*_]\s*){3,}$/gm, ' ');
  text = text.replace(/^\s*[-*+]\s+/gm, '');

  // Strip inline code backticks and bold/italic/strikethrough markers
  text = text.replace(/`([^`]+)`/g, '$1');
  text = text.replace(/(\*\*|__)(.*?)\1/g, '$2');
  text = text.replace(/\*([^*]+)\*/g, '$1');
  text = text.replace(/(?<!\w)_([^_]+)_(?!\w)/g, '$1');
  text = text.replace(/~~(.*?)~~/g, '$1');

  // Clean up leftover punctuation noise from tables / stripping
  text = text.replace(/\s*,\s*(?:,\s*)+/g, ', ');
  text = text.replace(/^\s*,\s*/gm, '');
  text = text.replace(/\s*,\s*$/gm, '');

  // Collapse whitespace
  return text.replace(/\s+/g, ' ').trim();
}

function cleanLatexExpression(expr: string): string {
  let cleaned = expr;
  // Convert \frac{a}{b} -> a over b
  cleaned = cleaned.replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '$1 over $2');
  // Unwrap \text{...}, \mathrm{...}, \mathbf{...}, \sqrt{...}
  cleaned = cleaned.replace(/\\sqrt\s*\{([^{}]+)\}/g, 'square root of $1');
  cleaned = cleaned.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname|left|right)\s*\{([^{}]+)\}/g, '$1');
  // Replace common LaTeX symbols with spoken equivalents
  const replacements: Array<[RegExp, string]> = [
    [/\\times/g, ' times '],
    [/\\cdot/g, ' times '],
    [/\\pm/g, ' plus or minus '],
    [/\\leq?/g, ' less than or equal to '],
    [/\\geq?/g, ' greater than or equal to '],
    [/\\neq/g, ' not equal to '],
    [/\\approx/g, ' approximately '],
    [/\\infty/g, ' infinity '],
    [/\\pi/g, ' pi '],
    [/\\alpha/g, ' alpha '],
    [/\\beta/g, ' beta '],
    [/\\gamma/g, ' gamma '],
    [/\\delta/g, ' delta '],
    [/\\theta/g, ' theta '],
    [/\\lambda/g, ' lambda '],
    [/\\sigma/g, ' sigma '],
    [/\\omega/g, ' omega '],
    [/\\sum/g, ' sum '],
    [/\\int/g, ' integral '],
    [/\\to|\\rightarrow/g, ' to '],
  ];
  for (const [pattern, value] of replacements) {
    cleaned = cleaned.replace(pattern, value);
  }
  // Strip remaining LaTeX commands and braces
  cleaned = cleaned.replace(/\\[a-zA-Z]+/g, ' ');
  cleaned = cleaned.replace(/[{}^_]/g, ' ');
  return cleaned.replace(/\s+/g, ' ').trim();
}

export function chunkTextForSpeech(text: string, maxChunkChars = 220): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return [];
  }

  const limit = Math.max(40, Math.floor(maxChunkChars));
  if (normalized.length <= limit) {
    return [normalized];
  }

  // Split into sentence-like segments first
  const rawSegments = normalized
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = '';

  const flushCurrent = () => {
    if (current.trim()) {
      chunks.push(current.trim());
      current = '';
    }
  };

  for (const segment of rawSegments) {
    if (segment.length > limit) {
      flushCurrent();
      // Split oversized sentence on word boundaries
      const words = segment.split(/\s+/);
      let line = '';
      for (const word of words) {
        if (!word) continue;
        if (!line) {
          if (word.length > limit) {
            for (let i = 0; i < word.length; i += limit) {
              chunks.push(word.slice(i, i + limit));
            }
          } else {
            line = word;
          }
        } else if (line.length + 1 + word.length <= limit) {
          line = `${line} ${word}`;
        } else {
          chunks.push(line);
          if (word.length > limit) {
            for (let i = 0; i < word.length; i += limit) {
              chunks.push(word.slice(i, i + limit));
            }
            line = '';
          } else {
            line = word;
          }
        }
      }
      if (line) {
        chunks.push(line);
      }
      continue;
    }

    if (!current) {
      current = segment;
    } else if (current.length + 1 + segment.length <= limit) {
      current = `${current} ${segment}`;
    } else {
      flushCurrent();
      current = segment;
    }
  }

  flushCurrent();
  return chunks;
}

export function isBrowserSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.speechSynthesis !== 'undefined' &&
    typeof window.SpeechSynthesisUtterance !== 'undefined'
  );
}

export function isBrowserSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const win = window as unknown as Record<string, unknown>;
  return (
    typeof win.SpeechRecognition === 'function' ||
    typeof win.webkitSpeechRecognition === 'function'
  );
}

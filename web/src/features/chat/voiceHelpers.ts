function stripYamlFrontmatter(text: string): string {
  if (!text.startsWith('---\n') && !text.startsWith('---\r\n')) {
    return text;
  }
  const match = text.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/);
  return match ? text.slice(match[0].length) : text;
}

function stripBalancedMarkdownLinks(text: string): string {
  // Handle both images `![alt](url)` and links `[label](url)` with balanced parentheses in URLs
  let out = '';
  let i = 0;
  while (i < text.length) {
    const isImage = text[i] === '!' && i + 1 < text.length && text[i + 1] === '[';
    const isLink = text[i] === '[' && text[i + 1] !== '[';
    if (!isImage && !isLink) {
      out += text[i];
      i += 1;
      continue;
    }

    const bracketStart = isImage ? i + 1 : i;
    // Find matching ]
    let bDepth = 1;
    let bEnd = -1;
    for (let j = bracketStart + 1; j < text.length; j += 1) {
      if (text[j] === '\\' && j + 1 < text.length) {
        j += 1;
        continue;
      }
      if (text[j] === '[') bDepth += 1;
      else if (text[j] === ']') {
        bDepth -= 1;
        if (bDepth === 0) {
          bEnd = j;
          break;
        }
      }
    }

    if (bEnd !== -1 && text[bEnd + 1] === '(') {
      let pDepth = 1;
      let pEnd = -1;
      for (let j = bEnd + 2; j < text.length; j += 1) {
        if (text[j] === '\\' && j + 1 < text.length) {
          j += 1;
          continue;
        }
        if (text[j] === '(') pDepth += 1;
        else if (text[j] === ')') {
          pDepth -= 1;
          if (pDepth === 0) {
            pEnd = j;
            break;
          }
        }
      }

      if (pEnd !== -1) {
        const label = text.slice(bracketStart + 1, bEnd).trim();
        const dest = text.slice(bEnd + 2, pEnd).trim();
        if (isImage) {
          if (label) {
            const cleanAlt = label.replace(/[.!?]+$/, '');
            out += ` Figure: ${cleanAlt}. `;
          } else {
            out += ' ';
          }
        } else if (dest.toLowerCase().startsWith('atrium://')) {
          // Drop inline citation markers cleanly so narration stays natural
          out += ' ';
        } else {
          out += label;
        }
        i = pEnd + 1;
        continue;
      }
    }

    out += text[i];
    i += 1;
  }
  return out;
}

function readBalancedGroup(
  text: string,
  startIdx: number,
): { content: string; endIdx: number } | null {
  let idx = startIdx;
  while (idx < text.length && text[idx] === ' ') idx += 1;
  if (idx >= text.length) return null;
  if (text[idx] !== '{') {
    // Single token argument (e.g., \hat f or ^2 or \vec v or \infty)
    if (text[idx] === '\\') {
      const cmdMatch = text.slice(idx).match(/^\\(?:[a-zA-Z]+|[^a-zA-Z\s])/);
      if (cmdMatch) {
        return { content: cmdMatch[0], endIdx: idx + cmdMatch[0].length };
      }
    }
    return { content: text[idx], endIdx: idx + 1 };
  }
  let depth = 1;
  for (let i = idx + 1; i < text.length; i += 1) {
    if (text[i] === '\\' && i + 1 < text.length) {
      i += 1;
      continue;
    }
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return { content: text.slice(idx + 1, i), endIdx: i + 1 };
      }
    }
  }
  return null;
}

function replaceLatexCommand2(
  expr: string,
  command: string,
  format: (a: string, b: string) => string,
): string {
  let result = '';
  let i = 0;
  while (i < expr.length) {
    const idx = expr.indexOf(command, i);
    if (idx === -1) {
      result += expr.slice(i);
      break;
    }
    const afterCmd = idx + command.length;
    if (afterCmd < expr.length && /[a-zA-Z]/.test(expr[afterCmd])) {
      result += expr.slice(i, afterCmd);
      i = afterCmd;
      continue;
    }
    const first = readBalancedGroup(expr, afterCmd);
    const second = first ? readBalancedGroup(expr, first.endIdx) : null;
    if (first && second) {
      result += expr.slice(i, idx);
      result += format(
        cleanLatexExpression(first.content),
        cleanLatexExpression(second.content),
      );
      i = second.endIdx;
    } else {
      result += expr.slice(i, afterCmd);
      i = afterCmd;
    }
  }
  return result;
}

function replaceLatexCommand1(
  expr: string,
  command: string,
  format: (a: string) => string,
): string {
  let result = '';
  let i = 0;
  while (i < expr.length) {
    const idx = expr.indexOf(command, i);
    if (idx === -1) {
      result += expr.slice(i);
      break;
    }
    const afterCmd = idx + command.length;
    if (afterCmd < expr.length && /[a-zA-Z]/.test(expr[afterCmd])) {
      result += expr.slice(i, afterCmd);
      i = afterCmd;
      continue;
    }
    const arg = readBalancedGroup(expr, afterCmd);
    if (arg) {
      result += expr.slice(i, idx);
      result += format(cleanLatexExpression(arg.content));
      i = arg.endIdx;
    } else {
      result += expr.slice(i, afterCmd);
      i = afterCmd;
    }
  }
  return result;
}

function replaceLatexOperatorBounds(
  expr: string,
  command: string,
  spokenName: string,
): string {
  let result = '';
  let i = 0;
  while (i < expr.length) {
    const idx = expr.indexOf(command, i);
    if (idx === -1) {
      result += expr.slice(i);
      break;
    }
    const afterCmd = idx + command.length;
    if (afterCmd < expr.length && /[a-zA-Z]/.test(expr[afterCmd])) {
      result += expr.slice(i, afterCmd);
      i = afterCmd;
      continue;
    }

    let pos = afterCmd;
    let lower: string | null = null;
    let upper: string | null = null;

    for (let pass = 0; pass < 2; pass += 1) {
      while (pos < expr.length && expr[pos] === ' ') pos += 1;
      if (expr[pos] === '_' && lower === null) {
        const g = readBalancedGroup(expr, pos + 1);
        if (g) {
          lower = cleanLatexExpression(g.content);
          pos = g.endIdx;
          continue;
        }
      }
      if (expr[pos] === '^' && upper === null) {
        const g = readBalancedGroup(expr, pos + 1);
        if (g) {
          upper = cleanLatexExpression(g.content);
          pos = g.endIdx;
          continue;
        }
      }
      break;
    }

    result += expr.slice(i, idx);
    if (lower && upper) {
      result += ` ${spokenName} from ${lower} to ${upper} of `;
    } else if (lower) {
      result += ` ${spokenName} over ${lower} of `;
    } else {
      result += ` ${spokenName} `;
    }
    i = pos;
  }
  return result;
}

function replaceLatexPowersAndSubscripts(expr: string): string {
  let result = '';
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (ch === '^') {
      const arg = readBalancedGroup(expr, i + 1);
      if (arg) {
        const inner = cleanLatexExpression(arg.content);
        if (inner === '2') {
          result += ' squared ';
        } else if (inner === '3') {
          result += ' cubed ';
        } else if (inner === '-1') {
          result += ' inverse ';
        } else if (inner) {
          result += ` to the power of ${inner} `;
        }
        i = arg.endIdx;
        continue;
      }
    }
    if (ch === '_') {
      const arg = readBalancedGroup(expr, i + 1);
      if (arg) {
        const inner = cleanLatexExpression(arg.content);
        if (inner) {
          result += ` sub ${inner} `;
        }
        i = arg.endIdx;
        continue;
      }
    }
    result += ch;
    i += 1;
  }
  return result;
}

export function cleanLatexExpression(expr: string): string {
  if (!expr || !expr.trim()) return '';
  let cleaned = expr.replace(/\r\n?/g, ' ').trim();

  // Strip LaTeX environments like \begin{aligned} ... \end{aligned}
  cleaned = cleaned.replace(/\\(?:begin|end)\s*\{[^}]*\}/g, ' ');
  cleaned = cleaned.replace(/\\\\/g, ', ');

  // Remove sizing/spacing delimiters first
  cleaned = cleaned.replace(/\\(?:left|right|big|Big|bigg|Bigg)\b/g, ' ');
  cleaned = cleaned.replace(/\\(?:,|;|:|!|quad|qquad|enspace|thinspace|space)/g, ' ');

  // Operators with optional lower/upper limits
  cleaned = replaceLatexOperatorBounds(cleaned, '\\int', 'integral');
  cleaned = replaceLatexOperatorBounds(cleaned, '\\iint', 'double integral');
  cleaned = replaceLatexOperatorBounds(cleaned, '\\oint', 'contour integral');
  cleaned = replaceLatexOperatorBounds(cleaned, '\\sum', 'sum');
  cleaned = replaceLatexOperatorBounds(cleaned, '\\prod', 'product');
  cleaned = replaceLatexOperatorBounds(cleaned, '\\lim', 'limit');

  // Nested 2-arg and 1-arg commands
  cleaned = replaceLatexCommand2(cleaned, '\\frac', (a, b) => ` ${a} over ${b} `);
  cleaned = replaceLatexCommand2(cleaned, '\\dfrac', (a, b) => ` ${a} over ${b} `);
  cleaned = replaceLatexCommand2(cleaned, '\\tfrac', (a, b) => ` ${a} over ${b} `);
  cleaned = replaceLatexCommand2(cleaned, '\\binom', (a, b) => ` ${a} choose ${b} `);

  cleaned = replaceLatexCommand1(cleaned, '\\sqrt', (a) => ` square root of ${a} `);
  cleaned = replaceLatexCommand1(cleaned, '\\hat', (a) => ` ${a} hat `);
  cleaned = replaceLatexCommand1(cleaned, '\\widehat', (a) => ` ${a} hat `);
  cleaned = replaceLatexCommand1(cleaned, '\\bar', (a) => ` ${a} bar `);
  cleaned = replaceLatexCommand1(cleaned, '\\overline', (a) => ` ${a} bar `);
  cleaned = replaceLatexCommand1(cleaned, '\\vec', (a) => ` vector ${a} `);
  cleaned = replaceLatexCommand1(cleaned, '\\tilde', (a) => ` ${a} tilde `);
  cleaned = replaceLatexCommand1(cleaned, '\\dot', (a) => ` ${a} dot `);
  cleaned = replaceLatexCommand1(cleaned, '\\text', (a) => ` ${a} `);
  cleaned = replaceLatexCommand1(cleaned, '\\mathrm', (a) => ` ${a} `);
  cleaned = replaceLatexCommand1(cleaned, '\\mathbf', (a) => ` ${a} `);
  cleaned = replaceLatexCommand1(cleaned, '\\mathit', (a) => ` ${a} `);
  cleaned = replaceLatexCommand1(cleaned, '\\mathbb', (a) => ` ${a} `);
  cleaned = replaceLatexCommand1(cleaned, '\\mathcal', (a) => ` ${a} `);
  cleaned = replaceLatexCommand1(cleaned, '\\operatorname', (a) => ` ${a} `);

  // Powers and subscripts
  cleaned = replaceLatexPowersAndSubscripts(cleaned);

  // Common LaTeX symbols, functions, and Greek letters
  const replacements: Array<[RegExp, string]> = [
    [/\\times\b/g, ' times '],
    [/\\cdot\b/g, ' times '],
    [/\\div\b/g, ' divided by '],
    [/\\pm\b/g, ' plus or minus '],
    [/\\mp\b/g, ' minus or plus '],
    [/\\leq?\b/g, ' less than or equal to '],
    [/\\geq?\b/g, ' greater than or equal to '],
    [/\\neq?\b/g, ' not equal to '],
    [/\\approx\b/g, ' approximately '],
    [/\\equiv\b/g, ' equivalent to '],
    [/\\propto\b/g, ' proportional to '],
    [/\\sim\b/g, ' distributed as '],
    [/\\infty\b/g, ' infinity '],
    [/\\partial\b/g, ' partial '],
    [/\\nabla\b/g, ' nabla '],
    [/\\forall\b/g, ' for all '],
    [/\\exists\b/g, ' there exists '],
    [/\\notin\b/g, ' not in '],
    [/\\in\b/g, ' in '],
    [/\\subseteq\b/g, ' subset or equal to '],
    [/\\subset\b/g, ' subset of '],
    [/\\cup\b/g, ' union '],
    [/\\cap\b/g, ' intersection '],
    [/\\iff\b|\\Longleftrightarrow\b/g, ' if and only if '],
    [/\\implies\b|\\Rightarrow\b/g, ' implies '],
    [/\\to\b|\\rightarrow\b|\\longrightarrow\b/g, ' to '],
    [/\\leftarrow\b/g, ' from '],
    [/\\mapsto\b/g, ' maps to '],
    [/\\sin\b/g, ' sine '],
    [/\\cos\b/g, ' cosine '],
    [/\\tan\b/g, ' tangent '],
    [/\\log\b/g, ' log '],
    [/\\ln\b/g, ' natural log '],
    [/\\exp\b/g, ' exponential '],
    [/\\max\b/g, ' max '],
    [/\\min\b/g, ' min '],
    [/\\arg\b/g, ' arg '],
    [/\\alpha\b/g, ' alpha '],
    [/\\beta\b/g, ' beta '],
    [/\\gamma\b/g, ' gamma '],
    [/\\Gamma\b/g, ' Gamma '],
    [/\\delta\b/g, ' delta '],
    [/\\Delta\b/g, ' Delta '],
    [/\\varepsilon\b|\\epsilon\b/g, ' epsilon '],
    [/\\zeta\b/g, ' zeta '],
    [/\\eta\b/g, ' eta '],
    [/\\vartheta\b|\\theta\b/g, ' theta '],
    [/\\Theta\b/g, ' Theta '],
    [/\\kappa\b/g, ' kappa '],
    [/\\lambda\b/g, ' lambda '],
    [/\\Lambda\b/g, ' Lambda '],
    [/\\mu\b/g, ' mu '],
    [/\\nu\b/g, ' nu '],
    [/\\xi\b/g, ' xi '],
    [/\\Xi\b/g, ' Xi '],
    [/\\pi\b/g, ' pi '],
    [/\\Pi\b/g, ' Pi '],
    [/\\rho\b/g, ' rho '],
    [/\\sigma\b/g, ' sigma '],
    [/\\Sigma\b/g, ' Sigma '],
    [/\\tau\b/g, ' tau '],
    [/\\varphi\b|\\phi\b/g, ' phi '],
    [/\\Phi\b/g, ' Phi '],
    [/\\chi\b/g, ' chi '],
    [/\\psi\b/g, ' psi '],
    [/\\Psi\b/g, ' Psi '],
    [/\\omega\b/g, ' omega '],
    [/\\Omega\b/g, ' Omega '],
    [/\\dots\b|\\ldots\b|\\cdots\b/g, ' and so on '],
  ];
  for (const [pattern, value] of replacements) {
    cleaned = cleaned.replace(pattern, value);
  }

  // Strip any remaining LaTeX commands, escape punctuation, and structural symbols
  cleaned = cleaned.replace(/\\[a-zA-Z]+/g, ' ');
  cleaned = cleaned.replace(/\\([^a-zA-Z\s])/g, '$1');
  cleaned = cleaned.replace(/[{}^_&\\$]/g, ' ');
  return cleaned.replace(/\s+/g, ' ').trim();
}

export function prepareTextForSpeech(markdown: string): string {
  if (!markdown || !markdown.trim()) {
    return '';
  }

  let text = markdown.replace(/\r\n?/g, '\n');

  // Remove YAML frontmatter & HTML comments
  text = stripYamlFrontmatter(text);
  text = text.replace(/<!--[\s\S]*?-->/g, ' ');

  // Remove fenced code/explainer/svg blocks cleanly; announce SVG <title> if available
  text = text.replace(
    /```([a-zA-Z0-9_-]*)[^\n]*\n([\s\S]*?)```|~~~([a-zA-Z0-9_-]*)[^\n]*\n([\s\S]*?)~~~/g,
    (_match, lang1: string, body1: string, lang2: string, body2: string) => {
      const lower = (lang1 || lang2 || '').toLowerCase();
      const body = body1 || body2 || '';
      if (lower === 'svg') {
        const titleMatch = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        const svgTitle = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';
        if (svgTitle) {
          return ` Diagram: ${svgTitle.replace(/[.!?]+$/, '')}. `;
        }
      }
      return ' ';
    },
  );

  // Convert display & inline LaTeX blocks ($$...$$, \[...\], \(...\), $...$)
  text = text.replace(/\$\$([\s\S]*?)\$\$/g, (_m, expr: string) => ` ${cleanLatexExpression(expr)} `);
  text = text.replace(/\\\[([\s\S]*?)\\\]/g, (_m, expr: string) => ` ${cleanLatexExpression(expr)} `);
  text = text.replace(/\\\(([\s\S]*?)\\\)/g, (_m, expr: string) => ` ${cleanLatexExpression(expr)} `);
  text = text.replace(/(?<!\\)\$([^$\n]+?)\$/g, (_m, expr: string) => cleanLatexExpression(expr));

  // Convert images to spoken figure descriptions and links to labels (supports balanced parens)
  text = stripBalancedMarkdownLinks(text);

  // Convert wikilinks [[Note|Alias]] -> Alias and [[Note]] -> Note
  text = text.replace(/\[\[([^\]|]+)\|([^\]]+)]]/g, '$2');
  text = text.replace(/\[\[([^\]]+)]]/g, '$1');

  // Strip HTML tags
  text = text.replace(/<\/?[a-zA-Z][^>]*>/g, ' ');

  // Strip raw http(s) / atrium:// URLs so TTS never spells out web addresses
  text = text.replace(/\b(?:https?|atrium):\/\/[^\s<>)]+/gi, ' ');

  // Convert Obsidian callout headers (> [!tip] Title -> Tip: Title.)
  text = text.replace(
    /^\s*(?:>\s*)*\[!([a-zA-Z0-9_-]+)\][+-]?(?:[ \t]+([^\n]*))?$/gm,
    (_m, rawType: string, customTitle?: string) => {
      const label =
        rawType.charAt(0).toUpperCase() + rawType.slice(1).toLowerCase();
      const title = (customTitle ?? '').trim().replace(/[.!?]+$/, '');
      return title ? `${label}: ${title}.` : `${label}.`;
    },
  );

  // Remove Markdown table separator rows (e.g., | --- | :---: |)
  text = text.replace(/^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*$/gm, ' ');

  // Replace table pipes with commas/spaces for natural pauses
  text = text.replace(/\|/g, ', ');

  // Strip headings (#), including inline heading markers (e.g. "Title. ## Heading")
  text = text.replace(/^\s*#{1,6}\s*/gm, '');
  text = text.replace(/(?:^|\s)#{1,6}\s+/g, ' ');

  // Strip blockquotes (>), horizontal rules, task checkboxes, and list markers
  text = text.replace(/^\s*(?:>\s*)+/gm, '');
  text = text.replace(/^\s*(?:[-*_]\s*){3,}$/gm, ' ');
  text = text.replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, '');
  text = text.replace(/^\s*[-*+]\s+/gm, '');

  // Strip inline code backticks and bold/italic/strikethrough markers
  text = text.replace(/`([^`]+)`/g, '$1');
  text = text.replace(/(\*\*|__)([\s\S]*?)\1/g, '$2');
  text = text.replace(/\*([^*\n]+)\*/g, '$1');
  text = text.replace(/(?<!\w)_([^_\n]+)_(?!\w)/g, '$1');
  text = text.replace(/~~([\s\S]*?)~~/g, '$1');

  // Unescape markdown backslash escapes (e.g. \[ -> [, \* -> *)
  text = text.replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, '$1');

  // Remove any remaining stray markdown syntax tokens (#, **, *, `, ~, ^)
  text = text.replace(/[*`~^]/g, '');
  text = text.replace(/(^|\s)#+(?=\s|$)/g, '$1');

  // Clean up leftover punctuation noise from tables / stripping
  text = text.replace(/\s*,\s*(?:,\s*)+/g, ', ');
  text = text.replace(/^\s*,\s*/gm, '');
  text = text.replace(/\s*,\s*$/gm, '');
  text = text.replace(/\s+([.,!?;:])/g, '$1');

  // Collapse whitespace
  return text.replace(/\s+/g, ' ').trim();
}

export function resolveReadAloudText(input: {
  title?: string | null;
  markdownContent?: string | null;
  readAloudScript?: string | null;
}): string {
  const script = input.readAloudScript?.trim() ?? '';
  if (script.length > 0) {
    return prepareTextForSpeech(script);
  }
  const title = input.title?.trim() ?? '';
  const body = input.markdownContent?.trim() ?? '';
  const combined =
    title && body ? `${title}.\n\n${body}` : title || body;
  return prepareTextForSpeech(combined);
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

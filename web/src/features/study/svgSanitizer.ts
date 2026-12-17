const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';

const ALLOWED_SVG_TAGS = new Map<string, string>([
  ['svg', 'svg'],
  ['g', 'g'],
  ['defs', 'defs'],
  ['symbol', 'symbol'],
  ['use', 'use'],
  ['title', 'title'],
  ['desc', 'desc'],
  ['path', 'path'],
  ['rect', 'rect'],
  ['circle', 'circle'],
  ['ellipse', 'ellipse'],
  ['line', 'line'],
  ['polyline', 'polyline'],
  ['polygon', 'polygon'],
  ['text', 'text'],
  ['tspan', 'tspan'],
  ['textpath', 'textPath'],
  ['lineargradient', 'linearGradient'],
  ['radialgradient', 'radialGradient'],
  ['stop', 'stop'],
  ['pattern', 'pattern'],
  ['marker', 'marker'],
  ['clippath', 'clipPath'],
  ['mask', 'mask'],
  ['filter', 'filter'],
  ['feblend', 'feBlend'],
  ['fecolormatrix', 'feColorMatrix'],
  ['fecomponenttransfer', 'feComponentTransfer'],
  ['fefuncr', 'feFuncR'],
  ['fefuncg', 'feFuncG'],
  ['fefuncb', 'feFuncB'],
  ['fefunca', 'feFuncA'],
  ['fecomposite', 'feComposite'],
  ['fedropshadow', 'feDropShadow'],
  ['feflood', 'feFlood'],
  ['fegaussianblur', 'feGaussianBlur'],
  ['femerge', 'feMerge'],
  ['femergenode', 'feMergeNode'],
  ['femorphology', 'feMorphology'],
  ['feoffset', 'feOffset'],
  ['feturbulence', 'feTurbulence'],
  ['fedisplacementmap', 'feDisplacementMap'],
]);

const ALLOWED_SVG_ATTRS = new Map<string, string>([
  ['id', 'id'],
  ['class', 'class'],
  ['role', 'role'],
  ['aria-label', 'aria-label'],
  ['aria-labelledby', 'aria-labelledby'],
  ['aria-describedby', 'aria-describedby'],
  ['aria-hidden', 'aria-hidden'],
  ['width', 'width'],
  ['height', 'height'],
  ['x', 'x'],
  ['y', 'y'],
  ['x1', 'x1'],
  ['y1', 'y1'],
  ['x2', 'x2'],
  ['y2', 'y2'],
  ['cx', 'cx'],
  ['cy', 'cy'],
  ['r', 'r'],
  ['rx', 'rx'],
  ['ry', 'ry'],
  ['dx', 'dx'],
  ['dy', 'dy'],
  ['d', 'd'],
  ['points', 'points'],
  ['viewbox', 'viewBox'],
  ['preserveaspectratio', 'preserveAspectRatio'],
  ['transform', 'transform'],
  ['transform-origin', 'transform-origin'],
  ['fill', 'fill'],
  ['fill-opacity', 'fill-opacity'],
  ['fill-rule', 'fill-rule'],
  ['stroke', 'stroke'],
  ['stroke-width', 'stroke-width'],
  ['stroke-opacity', 'stroke-opacity'],
  ['stroke-linecap', 'stroke-linecap'],
  ['stroke-linejoin', 'stroke-linejoin'],
  ['stroke-dasharray', 'stroke-dasharray'],
  ['stroke-dashoffset', 'stroke-dashoffset'],
  ['stroke-miterlimit', 'stroke-miterlimit'],
  ['opacity', 'opacity'],
  ['color', 'color'],
  ['visibility', 'visibility'],
  ['display', 'display'],
  ['overflow', 'overflow'],
  ['paint-order', 'paint-order'],
  ['vector-effect', 'vector-effect'],
  ['shape-rendering', 'shape-rendering'],
  ['text-rendering', 'text-rendering'],
  ['image-rendering', 'image-rendering'],
  ['font-family', 'font-family'],
  ['font-size', 'font-size'],
  ['font-weight', 'font-weight'],
  ['font-style', 'font-style'],
  ['font-variant', 'font-variant'],
  ['letter-spacing', 'letter-spacing'],
  ['word-spacing', 'word-spacing'],
  ['text-anchor', 'text-anchor'],
  ['dominant-baseline', 'dominant-baseline'],
  ['alignment-baseline', 'alignment-baseline'],
  ['baseline-shift', 'baseline-shift'],
  ['text-decoration', 'text-decoration'],
  ['direction', 'direction'],
  ['unicode-bidi', 'unicode-bidi'],
  ['writing-mode', 'writing-mode'],
  ['offset', 'offset'],
  ['stop-color', 'stop-color'],
  ['stop-opacity', 'stop-opacity'],
  ['fx', 'fx'],
  ['fy', 'fy'],
  ['fr', 'fr'],
  ['gradientunits', 'gradientUnits'],
  ['gradienttransform', 'gradientTransform'],
  ['spreadmethod', 'spreadMethod'],
  ['marker-start', 'marker-start'],
  ['marker-mid', 'marker-mid'],
  ['marker-end', 'marker-end'],
  ['markerwidth', 'markerWidth'],
  ['markerheight', 'markerHeight'],
  ['markerunits', 'markerUnits'],
  ['refx', 'refX'],
  ['refy', 'refY'],
  ['orient', 'orient'],
  ['clip-path', 'clip-path'],
  ['clip-rule', 'clip-rule'],
  ['clippathunits', 'clipPathUnits'],
  ['mask', 'mask'],
  ['maskunits', 'maskUnits'],
  ['maskcontentunits', 'maskContentUnits'],
  ['filter', 'filter'],
  ['filterunits', 'filterUnits'],
  ['primitiveunits', 'primitiveUnits'],
  ['patternunits', 'patternUnits'],
  ['patterncontentunits', 'patternContentUnits'],
  ['patterntransform', 'patternTransform'],
  ['stddeviation', 'stdDeviation'],
  ['in', 'in'],
  ['in2', 'in2'],
  ['result', 'result'],
  ['mode', 'mode'],
  ['operator', 'operator'],
  ['k1', 'k1'],
  ['k2', 'k2'],
  ['k3', 'k3'],
  ['k4', 'k4'],
  ['values', 'values'],
  ['type', 'type'],
  ['flood-color', 'flood-color'],
  ['flood-opacity', 'flood-opacity'],
  ['edgemode', 'edgeMode'],
  ['radius', 'radius'],
  ['scale', 'scale'],
  ['seed', 'seed'],
  ['basefrequency', 'baseFrequency'],
  ['numoctaves', 'numOctaves'],
  ['stitchtiles', 'stitchTiles'],
  ['xchannelselector', 'xChannelSelector'],
  ['ychannelselector', 'yChannelSelector'],
  ['color-interpolation-filters', 'color-interpolation-filters'],
  ['textlength', 'textLength'],
  ['lengthadjust', 'lengthAdjust'],
  ['startoffset', 'startOffset'],
  ['pathlength', 'pathLength'],
  ['method', 'method'],
  ['spacing', 'spacing'],
  ['side', 'side'],
  ['href', 'href'],
  ['style', 'style'],
  ['space', 'xml:space'],
]);

const ALLOWED_HREF_TAGS = new Set([
  'use',
  'textPath',
  'linearGradient',
  'radialGradient',
  'pattern',
]);

const URL_REF_ATTRS = new Set([
  'fill',
  'stroke',
  'clip-path',
  'mask',
  'filter',
  'marker-start',
  'marker-mid',
  'marker-end',
]);

const ALLOWED_STYLE_PROPS = new Set([
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-miterlimit',
  'opacity',
  'color',
  'display',
  'visibility',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'font-variant',
  'letter-spacing',
  'word-spacing',
  'text-anchor',
  'dominant-baseline',
  'alignment-baseline',
  'text-decoration',
  'transform',
  'transform-origin',
  'paint-order',
  'vector-effect',
  'mix-blend-mode',
  'clip-path',
  'mask',
  'filter',
  'marker-start',
  'marker-mid',
  'marker-end',
  'stop-color',
  'stop-opacity',
]);

const LOCAL_ID_RE = /^[A-Za-z_][\w.-]*$/;
const LOCAL_FRAGMENT_RE = /^#[A-Za-z_][\w.-]*$/;
const SAFE_LOCAL_URL_RE = /^url\(\s*#[A-Za-z_][\w.-]*\s*\)$/i;

function hasForbiddenCssTokens(value: string): boolean {
  if (
    value.includes('\\') ||
    value.includes('/*') ||
    value.includes('*/') ||
    value.includes('@') ||
    value.includes('<') ||
    value.includes('>')
  ) {
    return true;
  }
  // eslint-disable-next-line no-control-regex -- Justification: must strip control characters before detecting protocol smuggling
  const compact = value.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
  if (
    compact.includes('javascript:') ||
    compact.includes('vbscript:') ||
    compact.includes('data:') ||
    compact.includes('expression(') ||
    compact.includes('behavior:') ||
    compact.includes('-moz-binding') ||
    compact.includes('image-set(')
  ) {
    return true;
  }
  const urlMatches = value.match(/url\s*\([^)]*\)/gi);
  if (urlMatches) {
    for (const token of urlMatches) {
      if (!SAFE_LOCAL_URL_RE.test(token)) {
        return true;
      }
    }
  }
  // Reject malformed unclosed url(
  if (/\burl\s*\(/i.test(value) && (!urlMatches || urlMatches.length === 0)) {
    return true;
  }
  return false;
}

/**
 * Sanitizes an inline SVG `style="..."` attribute declaration-by-declaration
 * using a strict presentation-property allowlist.
 */
export function sanitizeSvgStyleAttribute(rawStyle: string): string | null {
  const safeDecls: string[] = [];
  for (const part of rawStyle.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) continue;
    const prop = trimmed.slice(0, colonIdx).trim().toLowerCase();
    const val = trimmed.slice(colonIdx + 1).trim();
    if (!prop || !val) continue;
    if (!ALLOWED_STYLE_PROPS.has(prop)) continue;
    if (hasForbiddenCssTokens(val)) continue;
    safeDecls.push(`${prop}: ${val}`);
  }
  return safeDecls.length > 0 ? safeDecls.join('; ') : null;
}

function copySafeAttributes(
  src: Element,
  dest: Element,
  canonicalTag: string,
  collectedIds: Set<string>,
): void {
  for (const attr of Array.from(src.attributes)) {
    // Reject all xmlns declarations and unknown namespaces
    if (
      attr.name === 'xmlns' ||
      attr.name.startsWith('xmlns:') ||
      attr.namespaceURI === 'http://www.w3.org/2000/xmlns/'
    ) {
      continue;
    }

    const ns = attr.namespaceURI;
    const localLower = attr.localName.toLowerCase();

    if (ns && ns !== XML_NS && !(ns === XLINK_NS && localLower === 'href')) {
      continue;
    }
    if (ns === XML_NS && localLower !== 'space') {
      continue;
    }

    const canonicalAttr = ALLOWED_SVG_ATTRS.get(localLower);
    if (!canonicalAttr) continue;

    const val = attr.value.trim();
    if (!val) continue;

    if (canonicalAttr === 'href') {
      if (!ALLOWED_HREF_TAGS.has(canonicalTag)) continue;
      if (!LOCAL_FRAGMENT_RE.test(val)) continue;
      dest.setAttribute('href', val);
      continue;
    }

    if (canonicalAttr === 'style') {
      const cleaned = sanitizeSvgStyleAttribute(val);
      if (cleaned) dest.setAttribute('style', cleaned);
      continue;
    }

    if (canonicalAttr === 'id') {
      if (!LOCAL_ID_RE.test(val)) continue;
      collectedIds.add(val);
      dest.setAttribute('id', val);
      continue;
    }

    if (canonicalAttr === 'xml:space') {
      if (val === 'preserve' || val === 'default') {
        dest.setAttributeNS(XML_NS, 'xml:space', val);
      }
      continue;
    }

    if (URL_REF_ATTRS.has(canonicalAttr)) {
      if (hasForbiddenCssTokens(val)) continue;
      dest.setAttribute(canonicalAttr, val);
      continue;
    }

    // Reject control-character/script protocol smuggling in any remaining attribute
    // eslint-disable-next-line no-control-regex -- Justification: must strip control characters before detecting protocol smuggling
    const compact = val.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
    if (
      compact.includes('javascript:') ||
      compact.includes('vbscript:') ||
      compact.includes('data:text/html') ||
      compact.includes('data:image/svg')
    ) {
      continue;
    }

    dest.setAttribute(canonicalAttr, val);
  }
}

function rebuildSafeSvgTree(
  src: Element,
  cleanDoc: XMLDocument,
  dest: Element,
  canonicalTag: string,
  collectedIds: Set<string>,
): void {
  copySafeAttributes(src, dest, canonicalTag, collectedIds);

  for (const child of Array.from(src.childNodes)) {
    // Only copy Element nodes (1) and plain Text nodes (3).
    // CDATASection (4), Comment (8), and ProcessingInstruction (7) are dropped
    // to eliminate XML-to-HTML mXSS differentials.
    if (child.nodeType === 3) {
      const text = child.nodeValue;
      if (text) {
        dest.appendChild(cleanDoc.createTextNode(text));
      }
      continue;
    }

    if (child.nodeType !== 1) continue;

    const childEl = child as Element;
    if (childEl.namespaceURI !== null && childEl.namespaceURI !== SVG_NS) {
      continue;
    }

    const childTag = ALLOWED_SVG_TAGS.get(childEl.localName.toLowerCase());
    if (!childTag) continue;

    const cleanChild = cleanDoc.createElementNS(SVG_NS, childTag);
    rebuildSafeSvgTree(childEl, cleanDoc, cleanChild, childTag, collectedIds);
    dest.appendChild(cleanChild);
  }
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Prefixes local SVG `id` attributes and `#id` / `url(#id)` references so
 * multiple inline SVGs on the same page cannot collide.
 */
export function scopeSvgIds(
  svg: string,
  ids: readonly string[],
  idPrefix: string,
): string {
  const cleanPrefix = idPrefix.replace(/[^A-Za-z0-9_-]/g, '');
  if (!cleanPrefix || ids.length === 0) return svg;

  const idSet = new Set(ids);
  const pattern = Array.from(idSet)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join('|');
  if (!pattern) return svg;

  const idAttrRe = new RegExp(`\\bid="(${pattern})"`, 'g');
  const hrefRe = new RegExp(`\\bhref="#(${pattern})"`, 'g');
  const urlRe = new RegExp(`url\\(\\s*#(${pattern})\\s*\\)`, 'g');
  const ariaRefRe = /\b(aria-labelledby|aria-describedby)="([^"]+)"/g;

  return svg
    .replace(idAttrRe, (_m, id: string) => `id="${cleanPrefix}${id}"`)
    .replace(hrefRe, (_m, id: string) => `href="#${cleanPrefix}${id}"`)
    .replace(urlRe, (_m, id: string) => `url(#${cleanPrefix}${id})`)
    .replace(ariaRefRe, (_m, attr: string, list: string) => {
      const rewritten = list
        .split(/\s+/)
        .map((tok) => (idSet.has(tok) ? `${cleanPrefix}${tok}` : tok))
        .join(' ');
      return `${attr}="${rewritten}"`;
    });
}

/**
 * Resolves `var(--token[, fallback])` references in SVG markup against live
 * computed theme tokens so downloaded `.svg` files render properly outside Atrium.
 */
export function resolveSvgCssVarsForExport(
  svg: string,
  getVar?: (name: string) => string,
): string {
  const lookup =
    getVar ??
    ((name: string) => {
      if (typeof document === 'undefined' || typeof getComputedStyle === 'undefined') {
        return '';
      }
      return getComputedStyle(document.documentElement)
        .getPropertyValue(name)
        .trim();
    });

  return svg.replace(
    /var\(\s*(--[A-Za-z0-9_-]+)\s*(?:,\s*([^)]+?)\s*)?\)/g,
    (match, token: string, fallback?: string) => {
      const resolved = lookup(token).trim();
      if (resolved) return resolved;
      if (fallback && fallback.trim()) return fallback.trim();
      return match;
    },
  );
}

interface CachedSanitizedSvg {
  svg: string;
  ids: string[];
}

const MAX_CACHE_ENTRIES = 64;
const sanitizeCache = new Map<string, CachedSanitizedSvg | null>();

function getCached(key: string): CachedSanitizedSvg | null | undefined {
  if (!sanitizeCache.has(key)) return undefined;
  const val = sanitizeCache.get(key) ?? null;
  // Refresh LRU recency
  sanitizeCache.delete(key);
  sanitizeCache.set(key, val);
  return val;
}

function setCached(key: string, value: CachedSanitizedSvg | null): void {
  if (sanitizeCache.has(key)) {
    sanitizeCache.delete(key);
  } else if (sanitizeCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = sanitizeCache.keys().next().value;
    if (oldestKey !== undefined) {
      sanitizeCache.delete(oldestKey);
    }
  }
  sanitizeCache.set(key, value);
}

export interface SanitizedSvgResult {
  valid: boolean;
  svg: string | null;
}

export interface SanitizeSvgOptions {
  idPrefix?: string;
}

/**
 * Strictly sanitizes raw SVG markup for safe inline rendering with CSS token inheritance.
 * Uses an element/attribute allowlist and rebuilds a fresh SVG DOM without scripts,
 * `<style>` blocks, CDATA/comments, event handlers, or external URLs.
 */
export function sanitizeSvgMarkup(
  raw: string,
  options?: SanitizeSvgOptions,
): SanitizedSvgResult {
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.toLowerCase().includes('<svg')) {
    return { valid: false, svg: null };
  }

  if (typeof DOMParser === 'undefined' || typeof XMLSerializer === 'undefined') {
    return { valid: false, svg: null };
  }

  // Extract from first <svg to last </svg> in case of surrounding comments/prose
  const startIdx = trimmed.search(/<svg\b/i);
  const endIdx = trimmed.toLowerCase().lastIndexOf('</svg>');
  if (startIdx < 0 || endIdx < 0 || endIdx <= startIdx) {
    return { valid: false, svg: null };
  }

  const candidate = trimmed.slice(startIdx, endIdx + 6);
  let cached = getCached(candidate);

  if (cached === undefined) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(candidate, 'image/svg+xml');
    if (doc.querySelector('parsererror')) {
      setCached(candidate, null);
      return { valid: false, svg: null };
    }

    const root = doc.documentElement;
    if (
      !root ||
      root.localName.toLowerCase() !== 'svg' ||
      (root.namespaceURI !== null && root.namespaceURI !== SVG_NS)
    ) {
      setCached(candidate, null);
      return { valid: false, svg: null };
    }

    const cleanDoc = doc.implementation.createDocument(SVG_NS, 'svg', null);
    const cleanRoot = cleanDoc.documentElement;
    const collectedIds = new Set<string>();

    rebuildSafeSvgTree(root, cleanDoc, cleanRoot, 'svg', collectedIds);
    cleanRoot.setAttributeNS('http://www.w3.org/2000/xmlns/', 'xmlns', SVG_NS);

    const serializer = new XMLSerializer();
    cached = {
      svg: serializer.serializeToString(cleanRoot),
      ids: Array.from(collectedIds),
    };
    setCached(candidate, cached);
  }

  if (!cached) {
    return { valid: false, svg: null };
  }

  const output = options?.idPrefix
    ? scopeSvgIds(cached.svg, cached.ids, options.idPrefix)
    : cached.svg;

  return { valid: true, svg: output };
}

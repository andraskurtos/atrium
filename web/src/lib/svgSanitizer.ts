const DISALLOWED_SVG_TAGS = new Set([
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'link',
  'meta',
  'base',
  'form',
  'input',
  'textarea',
  'button',
  'select',
  'audio',
  'video',
  'animate',
  'animatemotion',
  'animatetransform',
  'set',
]);

const URL_ATTRS = new Set(['href', 'xlink:href', 'src', 'action', 'formaction']);

function isUnsafeStyleValue(value: string): boolean {
  const lower = value.toLowerCase();
  return (
    lower.includes('javascript:') ||
    lower.includes('expression(') ||
    lower.includes('@import') ||
    /url\s*\(\s*['"]?\s*(?!#)/i.test(value)
  );
}

function sanitizeElementTree(el: Element): void {
  const children = Array.from(el.children);
  for (const child of children) {
    const tag = child.localName.toLowerCase();
    if (DISALLOWED_SVG_TAGS.has(tag)) {
      child.remove();
      continue;
    }

    // Strip dangerous <style> content (e.g. external @import / url(http...))
    if (tag === 'style' && isUnsafeStyleValue(child.textContent ?? '')) {
      child.remove();
      continue;
    }

    for (const attr of Array.from(child.attributes)) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim();

      if (name.startsWith('on')) {
        child.removeAttribute(attr.name);
        continue;
      }

      if (URL_ATTRS.has(name)) {
        // Only allow local #fragment references (e.g. gradients/markers/clips)
        if (!val.startsWith('#')) {
          child.removeAttribute(attr.name);
        }
        continue;
      }

      if (name === 'style' && isUnsafeStyleValue(val)) {
        child.removeAttribute(attr.name);
        continue;
      }

      if (val.toLowerCase().includes('javascript:')) {
        child.removeAttribute(attr.name);
      }
    }

    sanitizeElementTree(child);
  }
}

export interface SanitizedSvgResult {
  valid: boolean;
  svg: string | null;
}

/**
 * Strictly sanitizes raw SVG markup for safe inline rendering with CSS token inheritance.
 * Removes scriptable elements, event handlers, and any external URLs.
 */
export function sanitizeSvgMarkup(raw: string): SanitizedSvgResult {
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
  const parser = new DOMParser();
  const doc = parser.parseFromString(candidate, 'image/svg+xml');
  if (doc.querySelector('parsererror')) {
    return { valid: false, svg: null };
  }

  const root = doc.documentElement;
  if (!root || root.localName.toLowerCase() !== 'svg') {
    return { valid: false, svg: null };
  }

  for (const attr of Array.from(root.attributes)) {
    const name = attr.name.toLowerCase();
    if (
      name.startsWith('on') ||
      (name === 'style' && isUnsafeStyleValue(attr.value)) ||
      attr.value.toLowerCase().includes('javascript:')
    ) {
      root.removeAttribute(attr.name);
    }
  }

  sanitizeElementTree(root);

  if (!root.getAttribute('xmlns')) {
    root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  }

  const serializer = new XMLSerializer();
  return { valid: true, svg: serializer.serializeToString(root) };
}

export type ParsedNoteCitation =
  | {
      kind: 'pdf';
      id: string;
      page: number | null;
      quote: string | null;
      rawUrl: string;
    }
  | {
      kind: 'note';
      id: string;
      section: string | null;
      quote: string | null;
      rawUrl: string;
    };

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Parses Atrium internal note citation URLs:
 * - atrium://pdf/<uuid>?page=12&quote=...
 * - atrium://artifact/<uuid>?page=12&quote=...
 * - atrium://note/<uuid>?section=...&quote=...
 */
export function parseNoteCitationUrl(rawUrl: string): ParsedNoteCitation | null {
  let trimmed = rawUrl.trim();
  if (trimmed.startsWith('<') && trimmed.endsWith('>') && trimmed.length >= 2) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  if (!trimmed || !trimmed.toLowerCase().startsWith('atrium://')) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol.toLowerCase() !== 'atrium:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const id = parsed.pathname.replace(/^\/+|\/+$/g, '');
  if (!UUID_RE.test(id)) {
    return null;
  }

  const quoteRaw = parsed.searchParams.get('quote')?.trim() ?? '';
  const quote = quoteRaw ? quoteRaw.slice(0, 240) : null;

  if (host === 'pdf' || host === 'artifact') {
    const pageRaw = parsed.searchParams.get('page')?.trim() ?? '';
    let page: number | null = null;
    if (/^\d+$/.test(pageRaw)) {
      const n = Number.parseInt(pageRaw, 10);
      if (Number.isFinite(n) && n >= 1 && n <= 100_000) {
        page = n;
      }
    }
    return {
      kind: 'pdf',
      id: id.toLowerCase(),
      page,
      quote,
      rawUrl: parsed.href,
    };
  }

  if (host === 'note') {
    let hashSection = parsed.hash.replace(/^#/, '').trim();
    if (hashSection) {
      try {
        hashSection = decodeURIComponent(hashSection).trim();
      } catch {
        // Keep raw hash if malformed percent-encoding
      }
    }
    const sectionRaw =
      parsed.searchParams.get('section')?.trim() || hashSection;
    const section = sectionRaw ? sectionRaw.slice(0, 200) : null;
    return {
      kind: 'note',
      id: id.toLowerCase(),
      section,
      quote,
      rawUrl: parsed.href,
    };
  }

  return null;
}

export function formatCitationHoverMeta(citation: ParsedNoteCitation): {
  kindLabel: string;
  locationBadge: string | null;
  quote: string | null;
  tooltip: string;
} {
  if (citation.kind === 'pdf') {
    const locationBadge =
      citation.page !== null ? `Page ${citation.page}` : 'PDF';
    const parts = [
      citation.page !== null ? `PDF · Page ${citation.page}` : 'PDF Document',
    ];
    if (citation.quote) {
      parts.push(`“${citation.quote}”`);
    }
    parts.push('Click to open in split view');
    return {
      kindLabel: 'PDF',
      locationBadge,
      quote: citation.quote,
      tooltip: parts.join(' — '),
    };
  }

  const locationBadge = citation.section ? `§ ${citation.section}` : 'Note';
  const parts = [
    citation.section ? `Note · § ${citation.section}` : 'Referenced Note',
  ];
  if (citation.quote) {
    parts.push(`“${citation.quote}”`);
  }
  parts.push('Click to open in split view');
  return {
    kindLabel: 'Note',
    locationBadge,
    quote: citation.quote,
    tooltip: parts.join(' — '),
  };
}

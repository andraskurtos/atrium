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
    }
  | {
      kind: 'web';
      url: string;
      site: string;
      title: string | null;
      quote: string | null;
      rawUrl: string;
    };

export interface IndexedNoteCitation {
  index: number;
  key: string;
  label: string;
  citation: ParsedNoteCitation;
}

export interface NoteCitationIndex {
  items: IndexedNoteCitation[];
  byKey: Map<string, IndexedNoteCitation>;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Parses Atrium internal note citation URLs:
 * - atrium://pdf/<uuid>?page=12&quote=...
 * - atrium://artifact/<uuid>?page=12&quote=...
 * - atrium://note/<uuid>?section=...&quote=...
 * - atrium://web?url=https%3A%2F%2F...&title=...&quote=...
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
  const quoteRaw = parsed.searchParams.get('quote')?.trim() ?? '';
  const quote = quoteRaw ? quoteRaw.slice(0, 240) : null;

  if (host === 'web') {
    const targetRaw = parsed.searchParams.get('url')?.trim() ?? '';
    if (!targetRaw) return null;
    let targetUrl: URL;
    try {
      targetUrl = new URL(targetRaw);
    } catch {
      return null;
    }
    const proto = targetUrl.protocol.toLowerCase();
    if (proto !== 'http:' && proto !== 'https:') {
      return null;
    }
    const site = targetUrl.hostname.replace(/^www\./i, '');
    const titleRaw = parsed.searchParams.get('title')?.trim() ?? '';
    const title = titleRaw ? titleRaw.slice(0, 200) : null;
    return {
      kind: 'web',
      url: targetUrl.href,
      site,
      title,
      quote,
      rawUrl: parsed.href,
    };
  }

  const id = parsed.pathname.replace(/^\/+|\/+$/g, '');
  if (!UUID_RE.test(id)) {
    return null;
  }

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

export function getCitationKey(citation: ParsedNoteCitation): string {
  if (citation.kind === 'pdf') {
    return `pdf:${citation.id}:${citation.page ?? ''}`;
  }
  if (citation.kind === 'note') {
    return `note:${citation.id}:${(citation.section ?? '').toLowerCase()}`;
  }
  return `web:${citation.url}`;
}

import { normalizeMarkdownLinks } from './markdownLinks.ts';

const MARKDOWN_CITATION_LINK_RE = /\[([^\]]+)\]\((<atrium:\/\/[^>]+>|atrium:\/\/[^)\s]+)\)/g;

/**
 * Extracts all unique Atrium citations from a Markdown document in order of first
 * appearance and assigns each a stable 1-based reference number.
 */
export function extractNoteCitations(markdown: string): NoteCitationIndex {
  const items: IndexedNoteCitation[] = [];
  const byKey = new Map<string, IndexedNoteCitation>();

  // Skip fenced code blocks so literal examples aren't indexed as citations
  const stripped = normalizeMarkdownLinks(
    markdown.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, ''),
  );

  for (const match of stripped.matchAll(MARKDOWN_CITATION_LINK_RE)) {
    const label = (match[1] ?? '').trim();
    const rawUrl = match[2] ?? '';
    const citation = parseNoteCitationUrl(rawUrl);
    if (!citation) continue;

    const key = getCitationKey(citation);
    if (byKey.has(key)) continue;

    const entry: IndexedNoteCitation = {
      index: items.length + 1,
      key,
      label:
        label ||
        (citation.kind === 'web'
          ? citation.title || citation.site
          : citation.kind === 'pdf'
            ? citation.page !== null
              ? `PDF Page ${citation.page}`
              : 'PDF Document'
            : citation.section || 'Referenced Note'),
      citation,
    };
    items.push(entry);
    byKey.set(key, entry);
  }

  return { items, byKey };
}

export function formatCitationHoverMeta(citation: ParsedNoteCitation): {
  kindLabel: string;
  headerLabel: string;
  locationBadge: string | null;
  actionLabel: string;
  quote: string | null;
  tooltip: string;
} {
  if (citation.kind === 'pdf') {
    const locationBadge =
      citation.page !== null ? `Page ${citation.page}` : 'PDF';
    const headerLabel =
      citation.page !== null ? `PDF · Page ${citation.page}` : 'PDF Source';
    const parts = [headerLabel];
    if (citation.quote) {
      parts.push(`“${citation.quote}”`);
    }
    parts.push('Click to open in split view');
    return {
      kindLabel: 'PDF',
      headerLabel,
      locationBadge,
      actionLabel: 'Open in split view →',
      quote: citation.quote,
      tooltip: parts.join(' — '),
    };
  }

  if (citation.kind === 'web') {
    const locationBadge = citation.site;
    const headerLabel = citation.title
      ? `${citation.site} · ${citation.title}`
      : `Web · ${citation.site}`;
    const parts = [headerLabel];
    if (citation.quote) {
      parts.push(`“${citation.quote}”`);
    }
    parts.push('Click to open website');
    return {
      kindLabel: 'Web',
      headerLabel,
      locationBadge,
      actionLabel: 'Open website ↗',
      quote: citation.quote,
      tooltip: parts.join(' — '),
    };
  }

  const locationBadge = citation.section ? `§ ${citation.section}` : 'Note';
  const headerLabel = citation.section
    ? `Note · § ${citation.section}`
    : 'Referenced Note';
  const parts = [headerLabel];
  if (citation.quote) {
    parts.push(`“${citation.quote}”`);
  }
  parts.push('Click to open in split view');
  return {
    kindLabel: 'Note',
    headerLabel,
    locationBadge,
    actionLabel: 'Open in split view →',
    quote: citation.quote,
    tooltip: parts.join(' — '),
  };
}

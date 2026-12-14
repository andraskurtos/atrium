import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractNoteCitations,
  formatCitationHoverMeta,
  parseNoteCitationUrl,
} from '../src/features/notes/noteCitations.ts';
import { sanitizeMarkdownUrl } from '../src/features/notes/markdownUtils.ts';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = resolve(__dirname, '..');
const VALID_ID = '11111111-2222-3333-4444-555555555555';

test('parseNoteCitationUrl parses PDF citations with page and quote', () => {
  const url = `atrium://pdf/${VALID_ID}?page=12&quote=Dijkstra%20shortest%20path`;
  const parsed = parseNoteCitationUrl(url);
  assert.deepEqual(parsed, {
    kind: 'pdf',
    id: VALID_ID,
    page: 12,
    quote: 'Dijkstra shortest path',
    rawUrl: url,
  });
  const meta = formatCitationHoverMeta(parsed);
  assert.equal(meta.kindLabel, 'PDF');
  assert.equal(meta.locationBadge, 'Page 12');
  assert.equal(meta.quote, 'Dijkstra shortest path');
  assert.match(meta.tooltip, /PDF · Page 12/);
  assert.match(meta.tooltip, /Dijkstra shortest path/);
});

test('parseNoteCitationUrl supports artifact alias, angle brackets, and URL-decoded #section hashes', () => {
  const artifact = parseNoteCitationUrl(`<atrium://artifact/${VALID_ID}?page=3>`);
  assert.equal(artifact?.kind, 'pdf');
  assert.equal(artifact?.page, 3);

  const noteHash = parseNoteCitationUrl(
    `atrium://note/${VALID_ID}#Dynamic%20Programming`,
  );
  assert.equal(noteHash?.kind, 'note');
  assert.equal(noteHash?.section, 'Dynamic Programming');

  const noteUrl = `atrium://note/${VALID_ID}?section=Dynamic%20Programming&quote=overlapping%20subproblems`;
  const note = parseNoteCitationUrl(noteUrl);
  assert.deepEqual(note, {
    kind: 'note',
    id: VALID_ID,
    section: 'Dynamic Programming',
    quote: 'overlapping subproblems',
    rawUrl: noteUrl,
  });
  const meta = formatCitationHoverMeta(note);
  assert.equal(meta.kindLabel, 'Note');
  assert.equal(meta.locationBadge, '§ Dynamic Programming');
  assert.equal(meta.quote, 'overlapping subproblems');
  assert.match(meta.tooltip, /Note · § Dynamic Programming/);
});

test('parseNoteCitationUrl parses atrium://web citations and rejects unsafe inner URLs', () => {
  const webUrl =
    'atrium://web?url=https%3A%2F%2Fwww.wikipedia.org%2Fwiki%2FHNSW&title=HNSW%20Algorithm&quote=hierarchical%20navigable%20small%20world';
  const parsed = parseNoteCitationUrl(webUrl);
  assert.equal(parsed?.kind, 'web');
  if (parsed?.kind === 'web') {
    assert.equal(parsed.url, 'https://www.wikipedia.org/wiki/HNSW');
    assert.equal(parsed.site, 'wikipedia.org');
    assert.equal(parsed.title, 'HNSW Algorithm');
    assert.equal(parsed.quote, 'hierarchical navigable small world');
    const meta = formatCitationHoverMeta(parsed);
    assert.equal(meta.kindLabel, 'Web');
    assert.equal(meta.locationBadge, 'wikipedia.org');
    assert.match(meta.headerLabel, /wikipedia\.org · HNSW Algorithm/);
    assert.equal(meta.actionLabel, 'Open website ↗');
  }

  assert.equal(
    parseNoteCitationUrl('atrium://web?url=javascript%3Aalert(1)'),
    null,
  );
  assert.equal(
    parseNoteCitationUrl('atrium://web?url=data%3Atext%2Fhtml%2Cevil'),
    null,
  );
  assert.equal(parseNoteCitationUrl('atrium://web'), null);
});

test('extractNoteCitations numbers unique citations in order of appearance and ignores fenced code', () => {
  const md = [
    '```md',
    `[Ignored](atrium://pdf/${VALID_ID}?page=99)`,
    '```',
    `- Dense vectors [Slide 12](atrium://pdf/${VALID_ID}?page=12&quote=dense%20vectors).`,
    `- ANN search [Slide 12](atrium://pdf/${VALID_ID}?page=12&quote=ANN).`,
    `- Next topic [Slide 14](atrium://pdf/${VALID_ID}?page=14).`,
    '- External [Wikipedia](atrium://web?url=https%3A%2F%2Fen.wikipedia.org%2Fwiki%2FVector_database&title=Vector%20database).',
  ].join('\n');

  const index = extractNoteCitations(md);
  assert.equal(index.items.length, 3);
  assert.equal(index.items[0].index, 1);
  assert.equal(index.items[0].citation.kind, 'pdf');
  assert.equal(index.items[1].index, 2);
  assert.equal(index.items[1].citation.kind, 'pdf');
  assert.equal(index.items[2].index, 3);
  assert.equal(index.items[2].citation.kind, 'web');
});

test('parseNoteCitationUrl enforces strict integer pages, bounds, and truncation', () => {
  assert.equal(parseNoteCitationUrl('https://example.com'), null);
  assert.equal(parseNoteCitationUrl('atrium://pdf/not-a-uuid?page=2'), null);
  assert.equal(parseNoteCitationUrl(`atrium://unknown/${VALID_ID}`), null);

  assert.equal(parseNoteCitationUrl(`atrium://pdf/${VALID_ID}?page=0`)?.page, null);
  assert.equal(parseNoteCitationUrl(`atrium://pdf/${VALID_ID}?page=12abc`)?.page, null);
  assert.equal(parseNoteCitationUrl(`atrium://pdf/${VALID_ID}?page=100001`)?.page, null);

  const longQuote = 'a'.repeat(300);
  const longSection = 'b'.repeat(260);
  const truncated = parseNoteCitationUrl(
    `atrium://note/${VALID_ID}?section=${longSection}&quote=${longQuote}`,
  );
  assert.equal(truncated?.section?.length, 200);
  assert.equal(truncated?.quote?.length, 240);
});

test('sanitizeMarkdownUrl allows valid atrium:// citation links and rejects malformed ones', () => {
  const validPdf = `atrium://pdf/${VALID_ID}?page=7&quote=hello`;
  assert.equal(sanitizeMarkdownUrl(validPdf, 'link'), validPdf);

  const validNote = `atrium://note/${VALID_ID}?section=Intro`;
  assert.equal(sanitizeMarkdownUrl(validNote, 'link'), validNote);

  const validWeb = 'atrium://web?url=https%3A%2F%2Fexample.com%2Fdocs';
  assert.equal(sanitizeMarkdownUrl(validWeb, 'link'), validWeb);

  assert.equal(sanitizeMarkdownUrl('atrium://pdf/bad-id', 'link'), null);
  assert.equal(sanitizeMarkdownUrl('atrium://web?url=javascript%3A1', 'link'), null);
  assert.equal(sanitizeMarkdownUrl(validPdf, 'image'), null);
  assert.equal(sanitizeMarkdownUrl('javascript:alert(1)', 'link'), null);
});

test('ReactMarkdown Reading View and NoteReadPane pass readingUrlTransform so atrium:// links are not stripped', () => {
  const notesPage = readFileSync(resolve(WEB_ROOT, 'src/features/notes/NotesPage.tsx'), 'utf8');
  const splitPanes = readFileSync(resolve(WEB_ROOT, 'src/features/notes/SplitPanes.tsx'), 'utf8');
  assert.match(notesPage, /urlTransform=\{readingUrlTransform\}/);
  assert.match(splitPanes, /urlTransform=\{readingUrlTransform\}/);
});

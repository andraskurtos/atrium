import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCitationHoverMeta,
  parseNoteCitationUrl,
} from '../src/lib/noteCitations.ts';
import { sanitizeMarkdownUrl } from '../src/lib/markdownUtils.ts';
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

  assert.equal(sanitizeMarkdownUrl('atrium://pdf/bad-id', 'link'), null);
  assert.equal(sanitizeMarkdownUrl(validPdf, 'image'), null);
  assert.equal(sanitizeMarkdownUrl('javascript:alert(1)', 'link'), null);
});

test('ReactMarkdown Reading View and NoteReadPane pass readingUrlTransform so atrium:// links are not stripped', () => {
  const notesPage = readFileSync(resolve(WEB_ROOT, 'src/components/NotesPage.tsx'), 'utf8');
  const splitPanes = readFileSync(resolve(WEB_ROOT, 'src/components/SplitPanes.tsx'), 'utf8');
  assert.match(notesPage, /urlTransform=\{readingUrlTransform\}/);
  assert.match(splitPanes, /urlTransform=\{readingUrlTransform\}/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findInlineCodeSpans,
  hasOddLeadingBackslashes,
} from '../src/features/notes/markdownScanning.ts';
import { describeWikilink } from '../src/features/notes/noteWikilinks.ts';

test('hasOddLeadingBackslashes counts consecutive backslashes before an index', () => {
  assert.equal(hasOddLeadingBackslashes('\\[x]', 1), true);
  assert.equal(hasOddLeadingBackslashes('\\\\[x]', 2), false);
  assert.equal(hasOddLeadingBackslashes('\\\\\\[x]', 3), true);

  // No leading backslash at index 0 or after a normal character
  assert.equal(hasOddLeadingBackslashes('[x]', 0), false);
  assert.equal(hasOddLeadingBackslashes('abc[x]', 3), false);
  assert.equal(hasOddLeadingBackslashes('', 0), false);
});

test('findInlineCodeSpans finds single and multi-backtick spans while skipping escaped ticks', () => {
  assert.deepEqual(findInlineCodeSpans('plain text'), []);
  assert.deepEqual(findInlineCodeSpans('hello `code` world'), [
    { from: 6, to: 12 },
  ]);
  assert.deepEqual(findInlineCodeSpans('`a` and ``b ` c``'), [
    { from: 0, to: 3 },
    { from: 8, to: 17 },
  ]);
  assert.deepEqual(findInlineCodeSpans('``a`b``'), [{ from: 0, to: 7 }]);

  // Escaped ticks are literal and do not open or close a span
  assert.deepEqual(findInlineCodeSpans('\\`not code\\`'), []);
  assert.deepEqual(findInlineCodeSpans('`code` \\`literal\\`'), [
    { from: 0, to: 6 },
  ]);

  // Unclosed and mismatched runs terminate without a span
  assert.deepEqual(findInlineCodeSpans('a `unclosed'), []);
  assert.deepEqual(findInlineCodeSpans('`foo `` bar'), []);
});

test('describeWikilink resolves targets and builds shared tooltips for reading view and live preview', () => {
  const vault = [
    { id: 'n-1', title: 'Note name', updatedAt: '2026-12-04T00:00:00Z' },
    { id: 'n-2', title: 'Graph Theory', updatedAt: '2026-12-03T00:00:00Z' },
  ];

  const sameNoteSection = describeWikilink(
    { target: '', section: 'Overview' },
    vault,
  );
  assert.equal(sameNoteSection.isSameNoteSection, true);
  assert.equal(sameNoteSection.resolvedNote, null);
  assert.equal(sameNoteSection.isResolved, true);
  assert.equal(sameNoteSection.tooltip, 'Jump to section “Overview”');

  const resolved = describeWikilink({ target: 'note name', section: null }, vault);
  assert.equal(resolved.isSameNoteSection, false);
  assert.equal(resolved.resolvedNote?.id, 'n-1');
  assert.equal(resolved.isResolved, true);
  assert.equal(resolved.tooltip, 'Open note “Note name”');

  const resolvedSection = describeWikilink(
    { target: 'Graph Theory', section: 'Shortest Paths' },
    vault,
  );
  assert.equal(resolvedSection.resolvedNote?.id, 'n-2');
  assert.equal(resolvedSection.isResolved, true);
  assert.equal(
    resolvedSection.tooltip,
    'Open note “Graph Theory” › § Shortest Paths',
  );

  const unresolved = describeWikilink({ target: 'Future Idea', section: null }, vault);
  assert.equal(unresolved.resolvedNote, null);
  assert.equal(unresolved.isResolved, false);
  assert.equal(unresolved.tooltip, 'Create & open note “Future Idea”');

  // Without a vault index every non-section link is optimistically resolved
  const noVault = describeWikilink({ target: 'Brand New', section: null });
  assert.equal(noVault.isResolved, true);
  assert.equal(noVault.resolvedNote, null);
  assert.equal(noVault.tooltip, 'Open note “Brand New”');
});

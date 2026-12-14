import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import { markdown } from '@codemirror/lang-markdown';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  buildWikilinkNoteEntries,
  detectWikilinkAutocompleteContext,
  escapeWikilinkPipesInTableLine,
  findWikilinks,
  hasDuplicateWikilinkTitle,
  isIsoDateTarget,
  parseWikilinkInner,
  parseWikilinkUrl,
  rankWikilinkSuggestions,
  resolveNewNoteDestination,
  resolveWikilinkTarget,
} from '../src/features/notes/noteWikilinks.ts';
import {
  createReadingMarkdownComponents,
  readingRehypePlugins,
  readingRemarkPlugins,
  readingUrlTransform,
} from '../src/features/notes/markdownReading.ts';
import {
  markdownLivePreviewExtension,
  wikilinkNotesFacet,
} from '../src/features/notes/markdownLivePreview.ts';
import { normalizeBlockMathFences } from '../src/features/notes/markdownUtils.ts';
import { insertWikilink } from '../src/features/notes/markdownCommands.ts';

function renderReadingHtml(md, wikilinkNotes) {
  const components = createReadingMarkdownComponents({ wikilinkNotes });
  return renderToStaticMarkup(
    createElement(
      ReactMarkdown,
      {
        remarkPlugins: readingRemarkPlugins,
        rehypePlugins: readingRehypePlugins,
        components,
        urlTransform: readingUrlTransform,
      },
      normalizeBlockMathFences(md),
    ),
  );
}

function collectLivePreviewDecorations(doc, cursorPos = doc.length, wikilinkNotes = undefined) {
  const extensions = [markdown(), markdownLivePreviewExtension];
  if (wikilinkNotes !== undefined) {
    extensions.push(wikilinkNotesFacet.of(wikilinkNotes));
  }
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursorPos),
    extensions,
  });
  const providers = state.facet(EditorView.decorations);
  const items = [];
  for (const provider of providers) {
    const decoSet = typeof provider === 'function' ? provider(null) : provider;
    const iter = decoSet.iter();
    while (iter.value) {
      items.push({
        from: iter.from,
        to: iter.to,
        value: iter.value,
        spec: iter.value.spec,
      });
      iter.next();
    }
  }
  return { state, items };
}

function runEditorCommand(doc, from, to, command) {
  let state = EditorState.create({
    doc,
    selection: EditorSelection.range(from, to),
  });
  const fakeView = {
    get state() {
      return state;
    },
    dispatch(spec) {
      state = state.update(spec).state;
    },
    focus() {},
  };
  command(fakeView);
  return {
    doc: state.doc.toString(),
    from: state.selection.main.from,
    to: state.selection.main.to,
  };
}

test('parseWikilinkInner and findWikilinks parse [[Note name]] and [[note name|display name]] variants', () => {
  const basic = parseWikilinkInner('Note name', 0);
  assert.equal(basic?.target, 'Note name');
  assert.equal(basic?.alias, null);
  assert.equal(basic?.section, null);
  assert.equal(basic?.displayText, 'Note name');
  assert.equal(basic?.labelFrom, 2);
  assert.equal(basic?.labelTo, 11);

  const aliased = parseWikilinkInner('note name|display name', 4);
  assert.equal(aliased?.target, 'note name');
  assert.equal(aliased?.alias, 'display name');
  assert.equal(aliased?.displayText, 'display name');
  assert.equal(
    'See [[note name|display name]]!'.slice(aliased.labelFrom, aliased.labelTo),
    'display name',
  );

  const spaced = parseWikilinkInner(' note name | display name ', 0);
  assert.equal(spaced?.target, 'note name');
  assert.equal(spaced?.alias, 'display name');
  assert.equal(
    '[[ note name | display name ]]'.slice(spaced.labelFrom, spaced.labelTo),
    'display name',
  );

  const tableEscaped = parseWikilinkInner('note name\\|display name', 0);
  assert.equal(tableEscaped?.target, 'note name');
  assert.equal(tableEscaped?.alias, 'display name');
  assert.equal(tableEscaped?.displayText, 'display name');

  const sectioned = parseWikilinkInner('Graph Theory#Shortest Paths|Dijkstra', 0);
  assert.equal(sectioned?.target, 'Graph Theory');
  assert.equal(sectioned?.section, 'Shortest Paths');
  assert.equal(sectioned?.alias, 'Dijkstra');
  assert.equal(sectioned?.displayText, 'Dijkstra');

  const sameNoteHeading = parseWikilinkInner('#Overview', 0);
  assert.equal(sameNoteHeading?.target, '');
  assert.equal(sameNoteHeading?.section, 'Overview');
  assert.equal(sameNoteHeading?.displayText, 'Overview');
  assert.equal(
    '[[#Overview]]'.slice(sameNoteHeading.labelFrom, sameNoteHeading.labelTo),
    'Overview',
  );

  const mdExt = parseWikilinkInner('Project Plan.md|the plan', 0);
  assert.equal(mdExt?.target, 'Project Plan');
  assert.equal(mdExt?.displayText, 'the plan');

  assert.equal(parseWikilinkInner('', 0), null);
  assert.equal(parseWikilinkInner('   ', 0), null);
  assert.equal(parseWikilinkInner('|only alias', 0), null);
  assert.equal(parseWikilinkInner('#', 0), null);

  const text =
    'Link [[First Note]], aliased [[second note|Second Label]], escaped \\[[Ignored]], embed ![[image.png]].';
  const found = findWikilinks(text);
  assert.equal(found.length, 2);
  assert.equal(found[0].target, 'First Note');
  assert.equal(found[0].displayText, 'First Note');
  assert.equal(found[1].target, 'second note');
  assert.equal(found[1].displayText, 'Second Label');
});

test('resolveWikilinkTarget matches case-insensitively, disambiguates folder paths, and supports daily dates', () => {
  const folders = [
    { id: 'f-cs', parentFolderId: null, name: 'CS' },
    { id: 'f-math', parentFolderId: null, name: 'Math' },
  ];
  const entries = buildWikilinkNoteEntries({
    folders,
    notes: [
      {
        id: 'n-1',
        folderId: null,
        title: 'Note name',
        updatedAt: '2026-12-01T10:00:00Z',
      },
      {
        id: 'n-cs-trees',
        folderId: 'f-cs',
        title: 'Trees',
        updatedAt: '2026-12-02T10:00:00Z',
      },
      {
        id: 'n-math-trees',
        folderId: 'f-math',
        title: 'Trees',
        updatedAt: '2026-12-03T10:00:00Z',
      },
    ],
    daily: [
      {
        id: 'n-daily',
        folderId: null,
        title: 'Dec 4, 2026',
        dailyDate: '2026-12-04',
        updatedAt: '2026-12-04T08:00:00Z',
      },
    ],
  });

  // Case-insensitive resolution for [[note name|display name]] -> "Note name"
  assert.equal(resolveWikilinkTarget('note name', entries)?.id, 'n-1');
  assert.equal(resolveWikilinkTarget('NOTE NAME.md', entries)?.id, 'n-1');

  // Folder path disambiguation
  assert.equal(resolveWikilinkTarget('CS/Trees', entries)?.id, 'n-cs-trees');
  assert.equal(resolveWikilinkTarget('cs/trees', entries)?.id, 'n-cs-trees');
  assert.equal(resolveWikilinkTarget('Math/Trees', entries)?.id, 'n-math-trees');

  // Daily note ISO date resolution
  assert.equal(resolveWikilinkTarget('2026-12-04', entries)?.id, 'n-daily');
  assert.equal(isIsoDateTarget('2026-12-04'), true);
  assert.equal(isIsoDateTarget('2026-02-30'), false);

  // Unresolved note destination folder extraction
  assert.deepEqual(resolveNewNoteDestination('CS/Hash Tables', folders, null), {
    title: 'Hash Tables',
    folderId: 'f-cs',
  });
  assert.deepEqual(resolveNewNoteDestination('Brand New Note', folders, 'f-math'), {
    title: 'Brand New Note',
    folderId: 'f-math',
  });
});

test('detectWikilinkAutocompleteContext and rankWikilinkSuggestions support [[ auto-close and | display name workflows', () => {
  // Auto-closed [[|]] with cursor at index 2
  const emptyAutoClosed = detectWikilinkAutocompleteContext('[[]]', 2);
  assert.deepEqual(emptyAutoClosed, {
    openCol: 0,
    replaceToCol: 4,
    query: '',
    preserveAliasSuffix: '',
  });

  // Typing query inside auto-closed [[alg|]]
  const queryAutoClosed = detectWikilinkAutocompleteContext('See [[alg]] now', 9);
  assert.deepEqual(queryAutoClosed, {
    openCol: 4,
    replaceToCol: 11,
    query: 'alg',
    preserveAliasSuffix: '',
  });

  // Editing target of an existing aliased wikilink [[Old|custom label]] preserves |custom label
  const preserveAlias = detectWikilinkAutocompleteContext(
    '[[Old|custom label]]',
    5,
  );
  assert.deepEqual(preserveAlias, {
    openCol: 0,
    replaceToCol: 20,
    query: 'Old',
    preserveAliasSuffix: '|custom label',
  });

  // Once '|' is typed, autocomplete closes so user can type display name freely
  assert.equal(
    detectWikilinkAutocompleteContext('[[Note name|display', 19),
    null,
  );
  // Inside inline backticks is ignored
  assert.equal(detectWikilinkAutocompleteContext('`[[code`', 7), null);

  const ranked = rankWikilinkSuggestions('alg', [
    { id: '1', title: ' Matrix Algebra', updatedAt: '2026-12-04T00:00:00Z' },
    { id: '2', title: 'Algorithms', updatedAt: '2026-12-01T00:00:00Z' },
    { id: '3', title: 'Graph Traversal', updatedAt: '2026-12-04T00:00:00Z' },
  ]);
  assert.equal(ranked[0].id, '2');
  assert.equal(ranked[1].id, '1');
  assert.equal(ranked.length, 2);
});

test('Reading mode renders [[Note name]], [[note name|display name]], GFM table wikilinks, and skips code', () => {
  const vault = [
    { id: 'n-1', title: 'Note name', updatedAt: '2026-12-04T00:00:00Z' },
  ];

  const html = renderReadingHtml(
    [
      'Read [[Note name]] and [[note name|display name]] or create [[Future Idea|future]].',
      '',
      '`[[Ignored Inline]]`',
      '',
      '```md',
      '[[Ignored Block|nope]]',
      '```',
      '',
      '| Topic | Link |',
      '| --- | --- |',
      '| Obsidian | [[note name|table display]] |',
    ].join('\n'),
    vault,
  );

  // Resolved [[Note name]]
  assert.match(
    html,
    /<a [^>]*class="notes-reading-wikilink is-resolved"[^>]*data-wikilink-target="Note name"[^>]*>Note name<\/a>/,
  );
  // Resolved [[note name|display name]] shows display name
  assert.match(
    html,
    /<a [^>]*class="notes-reading-wikilink is-resolved"[^>]*data-wikilink-target="note name"[^>]*>display name<\/a>/,
  );
  // Unresolved [[Future Idea|future]] gets is-unresolved class and shows display name
  assert.match(
    html,
    /<a [^>]*class="notes-reading-wikilink is-unresolved"[^>]*data-wikilink-target="Future Idea"[^>]*>future<\/a>/,
  );
  // Table cell with unescaped pipe inside [[note name|table display]] stays intact in 2nd column
  assert.match(
    html,
    /<td><a [^>]*class="notes-reading-wikilink is-resolved"[^>]*data-wikilink-target="note name"[^>]*>table display<\/a><\/td>/,
  );
  // Inline and fenced code remain literal
  assert.match(html, /<code>\[\[Ignored Inline\]\]<\/code>/);
  assert.match(html, /\[\[Ignored Block\|nope\]\]/);

  // Malformed atrium://wikilink URLs are rejected
  assert.equal(parseWikilinkUrl('atrium://wikilink'), null);
});

test('Live Preview collapses [[note name|display name]] to display name when inactive and reveals raw syntax when active', () => {
  const vault = [
    { id: '1', title: 'Note name', updatedAt: '2026-12-04T00:00:00Z' },
    { id: '2', title: 'my_snake_note_v2', updatedAt: '2026-12-04T00:00:00Z' },
  ];
  const doc =
    'See [[note name|display name]], [[Missing Note]], **[[my_snake_note_v2|Bold Snake]]**.\n\nCursor line';

  // 1. Cursor on last line (all wikilinks inactive)
  const { items: inactiveItems } = collectLivePreviewDecorations(
    doc,
    doc.length,
    vault,
  );

  const wikiMarks = inactiveItems.filter(
    (d) =>
      d.spec.attributes && d.spec.attributes['data-wikilink'] === 'true',
  );
  assert.equal(wikiMarks.length, 3);

  // First wikilink marks strictly "display name" as resolved
  assert.equal(doc.slice(wikiMarks[0].from, wikiMarks[0].to), 'display name');
  assert.match(wikiMarks[0].spec.class, /\bis-resolved\b/);
  assert.equal(wikiMarks[0].spec.attributes['data-wikilink-target'], 'note name');

  // Second wikilink marks "Missing Note" as unresolved
  assert.equal(doc.slice(wikiMarks[1].from, wikiMarks[1].to), 'Missing Note');
  assert.match(wikiMarks[1].spec.class, /\bis-unresolved\b/);

  // Third wikilink inside **...** with snake_case target marks "Bold Snake" with zero overlapping replace ranges
  assert.equal(doc.slice(wikiMarks[2].from, wikiMarks[2].to), 'Bold Snake');
  assert.match(wikiMarks[2].spec.class, /\bis-resolved\b/);

  const replaceRanges = inactiveItems.filter(
    (d) => d.from < d.to && !d.spec.class && !d.spec.attributes,
  );
  for (let i = 1; i < replaceRanges.length; i += 1) {
    assert.ok(
      replaceRanges[i - 1].to <= replaceRanges[i].from,
      `Expected non-overlapping replace ranges, got [${replaceRanges[i - 1].from}, ${replaceRanges[i - 1].to}] and [${replaceRanges[i].from}, ${replaceRanges[i].to}]`,
    );
  }

  // 2. Cursor inside [[note name|display name]] (active editing)
  const { items: activeItems } = collectLivePreviewDecorations(doc, 8, vault);
  const firstLinkFrom = doc.indexOf('[[note name|display name]]');
  const firstLinkTo = firstLinkFrom + '[[note name|display name]]'.length;
  const hiddenInsideActive = activeItems.filter(
    (d) =>
      d.from < d.to &&
      !d.spec.class &&
      !d.spec.attributes &&
      d.from < firstLinkTo &&
      d.to > firstLinkFrom,
  );
  assert.equal(hiddenInsideActive.length, 0);
});

test('insertWikilink command wraps, positions cursor, and toggles [[...]] cleanly', () => {
  const emptyRes = runEditorCommand('Hello ', 6, 6, insertWikilink);
  assert.equal(emptyRes.doc, 'Hello [[]]');
  assert.equal(emptyRes.from, 8);
  assert.equal(emptyRes.to, 8);

  const wrapRes = runEditorCommand('See Graph Theory now', 4, 16, insertWikilink);
  assert.equal(wrapRes.doc, 'See [[Graph Theory]] now');
  assert.equal(wrapRes.doc.slice(wrapRes.from, wrapRes.to), 'Graph Theory');

  const unwrapRes = runEditorCommand(
    wrapRes.doc,
    wrapRes.from,
    wrapRes.to,
    insertWikilink,
  );
  assert.equal(unwrapRes.doc, 'See Graph Theory now');
});

test('inline code scanning terminates on mismatched backtick runs and detects duplicate titles', () => {
  // Regression: single backtick followed by double backticks must not infinite-loop
  const trickyTableLine = '| `foo `` bar | [[A|B]] |';
  assert.equal(
    escapeWikilinkPipesInTableLine(trickyTableLine),
    '| `foo `` bar | [[A\\|B]] |',
  );

  const trickyLine = '`foo `` bar [[No';
  const ctx = detectWikilinkAutocompleteContext(trickyLine, trickyLine.length);
  assert.ok(ctx);
  assert.equal(ctx.query, 'No');

  const vault = [
    { id: '1', title: 'Syllabus', folderPath: 'CS101', updatedAt: '2026-12-01T10:00:00Z' },
    { id: '2', title: 'syllabus', folderPath: 'MATH201', updatedAt: '2026-12-02T10:00:00Z' },
    { id: '3', title: 'Unique Note', folderPath: 'CS101', updatedAt: '2026-12-02T10:00:00Z' },
  ];
  assert.equal(hasDuplicateWikilinkTitle('Syllabus', vault), true);
  assert.equal(hasDuplicateWikilinkTitle('Unique Note', vault), false);
});

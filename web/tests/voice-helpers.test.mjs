import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkTextForSpeech,
  isBrowserSpeechRecognitionSupported,
  isBrowserSpeechSynthesisSupported,
  prepareTextForSpeech,
} from '../src/features/chat/voiceHelpers.ts';

test('prepareTextForSpeech strips markdown formatting, links, images, and wikilinks', () => {
  const input = [
    '# Heading One',
    '',
    'See [Atrium Docs](https://example.com) and ![diagram](/api/attachments/1).',
    'Review [[Linear Algebra|Eigenvalues]] and [[Calculus]].',
    'Use **bold**, *italic*, and `inlineCode` cleanly.',
  ].join('\n');

  const out = prepareTextForSpeech(input);
  assert.ok(!out.includes('#'));
  assert.ok(!out.includes('https://example.com'));
  assert.ok(!out.includes('diagram'));
  assert.ok(out.includes('Heading One'));
  assert.ok(out.includes('Atrium Docs'));
  assert.ok(out.includes('Eigenvalues'));
  assert.ok(out.includes('Calculus'));
  assert.ok(!out.includes('Linear Algebra'));
  assert.ok(!out.includes('**'));
  assert.ok(!out.includes('`'));
});

test('prepareTextForSpeech preserves snake_case identifiers while stripping underscore italics', () => {
  const out = prepareTextForSpeech('Call `foo_bar_baz` for _emphasized_ words and some_var_name.');
  assert.ok(out.includes('foo_bar_baz'));
  assert.ok(out.includes('some_var_name'));
  assert.ok(out.includes('emphasized'));
  assert.ok(!out.includes('_emphasized_'));
});

test('prepareTextForSpeech strips fenced code, explainer, and svg blocks', () => {
  const input = [
    'Before block.',
    '```explainer',
    '<div>interactive</div>',
    '```',
    '```svg',
    '<svg><circle r="5" /></svg>',
    '```',
    '```ts',
    'const x = 42;',
    '```',
    'After block.',
  ].join('\n');

  const out = prepareTextForSpeech(input);
  assert.equal(out, 'Before block. After block.');
});

test('prepareTextForSpeech cleans LaTeX expressions and Markdown tables', () => {
  const input = [
    'Energy is $E = mc^2$ and ratio is $\\frac{a}{b} \\approx \\pi$.',
    '',
    '| Term | Value |',
    '| --- | :---: |',
    '| Alpha | 1 |',
  ].join('\n');

  const out = prepareTextForSpeech(input);
  assert.ok(!out.includes('\\frac'));
  assert.ok(!out.includes('\\approx'));
  assert.ok(!out.includes('$'));
  assert.ok(out.includes('a over b'));
  assert.ok(out.includes('approximately'));
  assert.ok(out.includes('pi'));
  assert.ok(!out.includes('|'));
  assert.ok(!out.includes('---'));
  assert.ok(out.includes('Alpha'));
});

test('chunkTextForSpeech splits at sentence boundaries and word boundaries for long sentences', () => {
  assert.deepEqual(chunkTextForSpeech(''), []);
  assert.deepEqual(chunkTextForSpeech('   '), []);

  const short = 'Hello world.';
  assert.deepEqual(chunkTextForSpeech(short, 220), ['Hello world.']);

  const sentences =
    'First sentence is clear. Second sentence is also quite clear! Third sentence asks a question? Fourth sentence wraps up.';
  const chunks = chunkTextForSpeech(sentences, 60);
  assert.ok(chunks.length >= 2);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 60, `Expected chunk <= 60 chars, got ${chunk.length}: ${chunk}`);
  }
  assert.equal(chunks.join(' '), sentences);

  const longSentence = Array.from({ length: 30 }, (_, i) => `word${i}`).join(' ');
  const wordChunks = chunkTextForSpeech(longSentence, 50);
  assert.ok(wordChunks.length >= 3);
  for (const chunk of wordChunks) {
    assert.ok(chunk.length <= 50, `Expected word chunk <= 50 chars, got ${chunk.length}`);
  }
  assert.equal(wordChunks.join(' '), longSentence);
});

test('browser capability helpers return false safely in Node environment', () => {
  assert.equal(isBrowserSpeechSynthesisSupported(), false);
  assert.equal(isBrowserSpeechRecognitionSupported(), false);
});

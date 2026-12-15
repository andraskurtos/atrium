import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkTextForSpeech,
  isBrowserSpeechRecognitionSupported,
  isBrowserSpeechSynthesisSupported,
  prepareTextForSpeech,
  resolveReadAloudText,
} from '../src/features/chat/voiceHelpers.ts';

test('prepareTextForSpeech strips markdown formatting, links, wikilinks, and reads image alt descriptions', () => {
  const input = [
    '---',
    'title: Study Note',
    'tags: [math, physics]',
    '---',
    '# Heading One',
    '',
    'See [Atrium Docs](https://example.com) and ![diagram of Fourier spectrum](/api/attachments/1).',
    'Review [[Linear Algebra|Eigenvalues]] and [[Calculus]].',
    'Use **bold**, *italic*, and `inlineCode` cleanly.',
    '<!-- internal comment -->',
  ].join('\n');

  const out = prepareTextForSpeech(input);
  assert.ok(!out.includes('#'));
  assert.ok(!out.includes('tags:'));
  assert.ok(!out.includes('internal comment'));
  assert.ok(!out.includes('https://example.com'));
  assert.ok(out.includes('Figure: diagram of Fourier spectrum.'));
  assert.ok(out.includes('Heading One'));
  assert.ok(out.includes('Atrium Docs'));
  assert.ok(out.includes('Eigenvalues'));
  assert.ok(out.includes('Calculus'));
  assert.ok(!out.includes('Linear Algebra'));
  assert.ok(!out.includes('**'));
  assert.ok(!out.includes('`'));
});

test('prepareTextForSpeech strips callout syntax, inline heading hashes, and raw URLs', () => {
  const input = [
    'From Time Domain to Frequency Domain. ## Core Intuition',
    '',
    '> [!tip] Key Intuition',
    '> Think of the integral as winding around the circle. Visit https://example.com/docs for more.',
  ].join('\n');

  const out = prepareTextForSpeech(input);
  assert.ok(!out.includes('#'));
  assert.ok(!out.includes('[!tip]'));
  assert.ok(!out.includes('https://'));
  assert.ok(out.includes('Core Intuition'));
  assert.ok(out.includes('Tip: Key Intuition'));
  assert.ok(out.includes('winding around the circle'));
});

test('prepareTextForSpeech preserves snake_case identifiers while stripping underscore italics', () => {
  const out = prepareTextForSpeech('Call `foo_bar_baz` for _emphasized_ words and some_var_name.');
  assert.ok(out.includes('foo_bar_baz'));
  assert.ok(out.includes('some_var_name'));
  assert.ok(out.includes('emphasized'));
  assert.ok(!out.includes('_emphasized_'));
});

test('prepareTextForSpeech strips fenced code/explainer blocks and announces titled SVG diagrams', () => {
  const input = [
    'Before block.',
    '```explainer',
    '<div>interactive</div>',
    '```',
    '```svg',
    '<svg><title>Unit Circle Projection</title><circle r="5" /></svg>',
    '```',
    '```ts',
    'const x = 42;',
    '```',
    'After block.',
  ].join('\n');

  const out = prepareTextForSpeech(input);
  assert.equal(out, 'Before block. Diagram: Unit Circle Projection. After block.');
});

test('prepareTextForSpeech reads complex LaTeX expressions, nested fractions, integrals, accents, and tables cleanly', () => {
  const input = [
    'Energy is $E = mc^2$ and ratio is $\\frac{x^2 + 1}{\\sqrt{n}} \\approx \\pi$.',
    '$$',
    '\\hat{f}(\\xi) = \\int_{-\\infty}^{\\infty} f(t) e^{-2\\pi i t \\xi} \\, dt',
    '$$',
    'Inline delimiters \\(a^3 + \\vec{v}\\) and \\[\\sum_{i=1}^{n} x_i\\].',
    '',
    '| Term | Value |',
    '| --- | :---: |',
    '| Alpha | 1 |',
  ].join('\n');

  const out = prepareTextForSpeech(input);
  assert.ok(!out.includes('\\'));
  assert.ok(!out.includes('$'));
  assert.ok(!out.includes('{'));
  assert.ok(!out.includes('}'));
  assert.ok(!out.includes('^'));
  assert.ok(out.includes('squared'));
  assert.ok(out.includes('cubed'));
  assert.ok(out.includes('over square root of n'));
  assert.ok(out.includes('approximately'));
  assert.ok(out.includes('pi'));
  assert.ok(out.includes('xi'));
  assert.ok(out.includes('f hat'));
  assert.ok(out.includes('vector v'));
  assert.ok(out.includes('integral from'));
  assert.ok(out.includes('sum from'));
  assert.ok(!out.includes('|'));
  assert.ok(!out.includes('---'));
  assert.ok(out.includes('Alpha'));
});

test('resolveReadAloudText prefers explicit readAloudScript and falls back to title + markdown', () => {
  const withScript = resolveReadAloudText({
    title: 'Fourier Transform',
    markdownContent: '## Heading\n\n$E=mc^2$',
    readAloudScript: 'Welcome to the Fourier Transform lesson. Energy equals m c squared.',
  });
  assert.equal(
    withScript,
    'Welcome to the Fourier Transform lesson. Energy equals m c squared.',
  );

  const fallback = resolveReadAloudText({
    title: 'Fourier Transform',
    markdownContent: '## Core Intuition\n\n![Wave plot](https://example.com/p.png)',
    readAloudScript: null,
  });
  assert.ok(!fallback.includes('#'));
  assert.ok(fallback.includes('Fourier Transform'));
  assert.ok(fallback.includes('Core Intuition'));
  assert.ok(fallback.includes('Figure: Wave plot.'));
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


import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const webRoot = path.resolve(import.meta.dirname, '..');

function readSrc(rel) {
  return fs.readFileSync(path.join(webRoot, 'src', rel), 'utf8');
}

const SHARED_MODAL = 'features/study/StudyGeneratorModal.tsx';

test('StudyGeneratorModal owns the shared dialog, form scaffold, prompt tables and aggregate-scope rule', () => {
  const src = readSrc(SHARED_MODAL);
  assert.match(src, /export function StudyGeneratorModal/);
  assert.match(src, /useNativeDialog\(/);
  assert.match(src, /<DialogHeader\b/);
  assert.match(src, /<FormGrid\b/);
  assert.match(src, /<FormField\b/);
  assert.match(src, /<FormFooter\b/);
  assert.match(src, /className="settings-form"/);
  assert.match(src, /quiz-gen-locked-note/);
  assert.match(src, /scopeKind === 'course' \|\| scopeKind === 'curriculum'/);
  assert.match(src, /<dialog\b/);
});

test('StudyGeneratorModal keeps every per-kind default instruction, title, locked note and submit label', () => {
  const src = readSrc(SHARED_MODAL);
  const expectedFragments = [
    // quiz defaults
    'Test deep understanding of the key concepts, definitions, formulas, and practical examples from this lecture. Include plausible distractors and clear explanations for every answer.',
    'Create a comprehensive exam-prep quiz spanning all major lectures, topics, and concepts in this course. Balance conceptual understanding, comparisons, and applied problem-solving.',
    'Test deep understanding of the key concepts, definitions, formulas, and practical examples from this topic. Include plausible distractors and clear explanations for every answer.',
    'Create a comprehensive quiz spanning the modules and topics in this learning curriculum. Balance conceptual understanding, comparisons, and applied problem-solving.',
    // flashcard defaults
    'Extract the most important concepts, glossary terms, definitions, formulas, and key distinctions from this lecture. Keep fronts concise and backs clear and memorable, with helpful hints where useful.',
    'Build a comprehensive study deck of key concepts, glossary terminology, theorems, formulas, and comparisons spanning the entire course so I can drill and memorize everything for the exam.',
    'Extract the most important concepts, glossary terms, definitions, formulas, and key distinctions from this topic. Keep fronts concise and backs clear and memorable, with helpful hints where useful.',
    'Build a comprehensive study deck of key concepts, glossary terminology, theorems, formulas, and comparisons spanning this curriculum so I can retain and review everything cleanly.',
    // explainer defaults
    'Build an immersive, interactive visual explainer of the core concepts from this session. Start with intuition, include at least one hands-on interactive visualization (SVG/Canvas simulation, step-by-step algorithm tracer, or parameter slider), render formulas cleanly with LaTeX, and finish with a quick interactive self-check.',
    'Build a high-level interactive explainer connecting the major concepts, mental models, and tradeoffs across this course. Include an interactive visual explorer or comparison playground and quick sanity checks.',
    'Build a high-level interactive explainer connecting the major concepts, mental models, and tradeoffs across this learning curriculum. Include an interactive visual explorer or comparison playground and quick sanity checks.',
    // locked-scope copy
    'Structured multiple-choice JSON schema, answer explanations, and source reading tools are locked automatically so the quiz is always playable.',
    'Structured front/back cards with Markdown & LaTeX math, optional hints, and category tags are locked automatically so the deck is always playable.',
    "Atrium's Atelier Shell (theme tokens, offline KaTeX math, sandbox isolation, and source reading tools) is configured automatically. You can iterate on the result anytime in chat.",
    // submit labels and scope titles
    'Generate Quiz',
    'Generate Flashcards',
    'Generate Explainer',
    'Interactive',
    'Lecture',
    'Course',
    'Curriculum',
    'Topic',
  ];
  for (const fragment of expectedFragments) {
    assert.ok(src.includes(fragment), `StudyGeneratorModal missing: ${fragment}`);
  }
});

test('generator modal wrappers stay source-compatible and delegate to StudyGeneratorModal', () => {
  const wrappers = [
    {
      file: 'features/study/QuizGeneratorModal.tsx',
      component: 'QuizGeneratorModal',
      options: 'QuizGenerateOptions',
    },
    {
      file: 'features/study/FlashcardGeneratorModal.tsx',
      component: 'FlashcardGeneratorModal',
      options: 'FlashcardGenerateOptions',
    },
    {
      file: 'features/study/ExplainerGeneratorModal.tsx',
      component: 'ExplainerGeneratorModal',
      options: 'ExplainerGenerateOptions',
    },
  ];

  for (const { file, component, options } of wrappers) {
    const src = readSrc(file);
    assert.match(src, new RegExp(`export function ${component}\\(`), `${file} must export ${component}`);
    assert.match(src, new RegExp(`interface ${component}Props`), `${file} must keep its props interface`);
    assert.match(src, /isOpen: boolean;/);
    assert.match(src, /targetLabel: string;/);
    assert.match(src, /scopeKind: 'lecture' \| 'course' \| 'topic' \| 'curriculum';/);
    assert.match(src, /onClose: \(\) => void;/);
    assert.match(src, new RegExp(`onSubmit: \\(options: ${options}\\) => void;`));
    assert.match(src, /<StudyGeneratorModal\b/);
    assert.doesNotMatch(src, /useNativeDialog\(/, `${file} must not own the dialog lifecycle`);
    assert.doesNotMatch(src, /<DialogHeader\b/, `${file} must not render the shared header`);
    assert.doesNotMatch(src, /<dialog\b/, `${file} must not render its own dialog`);
    assert.doesNotMatch(src, /className="settings-form"/, `${file} must not hand-write the form scaffold`);
    assert.doesNotMatch(src, /className="form-field"/, `${file} must not hand-write form fields`);
    assert.doesNotMatch(src, /className="form-grid-2"/, `${file} must not hand-write the form grid`);
    assert.doesNotMatch(src, /className="form-footer"/, `${file} must not hand-write the form footer`);
  }
});

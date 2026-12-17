import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const webRoot = path.resolve(import.meta.dirname, '..');

function readSrc(rel) {
  return fs.readFileSync(path.join(webRoot, 'src', rel), 'utf8');
}

const FORM_MODALS = [
  'features/university/CourseFormModal.tsx',
  'features/university/ActivityFormModal.tsx',
  'features/university/ItemFormModal.tsx',
  'features/university/GenerateSeriesModal.tsx',
  'features/learning/CurriculumFormModal.tsx',
  'features/learning/ModuleFormModal.tsx',
  'features/learning/TopicFormModal.tsx',
];

test('seven sibling form modal modules exist and own their dialog, form shell and save lifecycle', () => {
  for (const rel of FORM_MODALS) {
    const fullPath = path.join(webRoot, 'src', rel);
    assert.ok(fs.existsSync(fullPath), `missing modal module ${rel}`);
    const src = readSrc(rel);
    assert.match(src, /useNativeDialog\(/, `${rel} must own its dialog lifecycle`);
    assert.match(src, /<dialog\b/, `${rel} must render a native dialog`);
    assert.match(src, /<DialogHeader\b/, `${rel} must render DialogHeader`);
    assert.match(src, /<FormField\b/, `${rel} must render FormField`);
    assert.match(src, /<FormFooter\b/, `${rel} must render FormFooter`);
    assert.match(src, /useSubmitAction\(/, `${rel} must own saving/error state`);
    assert.match(src, /onSaved/, `${rel} must expose an onSaved callback`);
    assert.match(src, /onClose/, `${rel} must expose an onClose callback`);
  }
});

test('UniversityPage delegates its four form modals and keeps only open-target state', () => {
  const page = readSrc('features/university/UniversityPage.tsx');
  for (const component of [
    'CourseFormModal',
    'ActivityFormModal',
    'ItemFormModal',
    'GenerateSeriesModal',
  ]) {
    assert.match(page, new RegExp(`<${component}\\b`), `page must render ${component}`);
  }
  for (const legacy of [
    'handleSubmitCourse',
    'handleSubmitActivity',
    'handleSubmitItem',
    'handleSubmitSeries',
    'const [courseName,',
    'const [actTitle,',
    'const [itemTitle,',
    'const [seriesPrefix,',
    'useNativeDialog(',
    '<DialogHeader',
    'useSubmitAction(',
  ]) {
    assert.ok(!page.includes(legacy), `UniversityPage should no longer contain ${legacy}`);
  }
});

test('LearningPage delegates its three form modals and keeps only open-target state', () => {
  const page = readSrc('features/learning/LearningPage.tsx');
  for (const component of [
    'CurriculumFormModal',
    'ModuleFormModal',
    'TopicFormModal',
  ]) {
    assert.match(page, new RegExp(`<${component}\\b`), `page must render ${component}`);
  }
  for (const legacy of [
    'handleSubmitCurriculum',
    'handleSubmitModule',
    'handleSubmitTopic',
    'const [currTitle,',
    'const [modTitle,',
    'const [topicTitle,',
    'useNativeDialog(',
    '<DialogHeader',
    'useSubmitAction(',
  ]) {
    assert.ok(!page.includes(legacy), `LearningPage should no longer contain ${legacy}`);
  }
});

test('extracted modals keep wrapping label field-group fields and bare field-group groups', () => {
  for (const rel of FORM_MODALS) {
    const src = readSrc(rel);
    const htmlForCount = (src.match(/\bhtmlFor=/g) ?? []).length;
    const rootAsLabelCount = (src.match(/rootAs="label"/g) ?? []).length;
    assert.equal(
      rootAsLabelCount,
      htmlForCount,
      `${rel} must render every htmlFor FormField as a wrapping label field`,
    );
    const labelAsSpanCount = (src.match(/labelAs="span"/g) ?? []).length;
    const bareCount = (src.match(/\bbare\b/g) ?? []).length;
    assert.equal(
      bareCount,
      labelAsSpanCount,
      `${rel} must keep span-labeled groups bare so they render div.field-group without form-field`,
    );
  }
});

test('extracted modals preserve the existing validation messages', () => {
  const expectations = {
    'features/university/CourseFormModal.tsx': [
      'Course name is required.',
      'Credits must be a number between 0 and 100.',
      'Target mastery must be a whole percentage from 0 to 100.',
      'Could not save course.',
    ],
    'features/university/ActivityFormModal.tsx': [
      'Minimum attendance count must be 0–1000.',
      'Minimum attendance percentage must be 0–100.',
      'Planned total must be 1–1000.',
      'Default passing grade must be 0–100%.',
      'Could not save activity.',
    ],
    'features/university/ItemFormModal.tsx': [
      'Title is required.',
      'Number must be 0–10000.',
      'Grade percentage must be 0–1000.',
      'Enter valid score (0–999999.99) and max score (> 0, ≤ 999999.99).',
      'Passing grade must be 0–100%.',
      'End time must be on or after start time.',
      'Could not save item.',
    ],
    'features/university/GenerateSeriesModal.tsx': [
      'Session count must be between 1 and 52.',
      'Repeat interval must be between 1 and 8 weeks.',
      'End time must be on or after start time.',
      'Could not generate series.',
    ],
    'features/learning/CurriculumFormModal.tsx': [
      'Curriculum title is required.',
      'Could not save curriculum.',
    ],
    'features/learning/ModuleFormModal.tsx': [
      'Module title is required.',
      'Order must be an integer between 0 and 10000.',
      'Could not save module.',
    ],
    'features/learning/TopicFormModal.tsx': [
      'Topic title is required.',
      'Order must be an integer between 0 and 10000.',
      'Target mastery must be between 0 and 100%.',
      'External links must use a valid http:// or https:// URL.',
      'Could not save topic.',
    ],
  };
  for (const [rel, messages] of Object.entries(expectations)) {
    const src = readSrc(rel);
    for (const message of messages) {
      assert.ok(src.includes(message), `${rel} must preserve validation message ${message}`);
    }
  }
});

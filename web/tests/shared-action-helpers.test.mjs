import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const webRoot = path.resolve(import.meta.dirname, '..');

function readSrc(rel) {
  return fs.readFileSync(path.join(webRoot, 'src', rel), 'utf8');
}

test('useSubmitAction owns saving/error state around an async submit', () => {
  const src = readSrc('shared/hooks/useSubmitAction.ts');
  assert.match(src, /export function useSubmitAction/);
  assert.match(src, /errorMessage\(/);
  assert.match(src, /saving/);
  assert.match(src, /setError/);
  assert.match(src, /finally\s*\{[\s\S]*setSaving\(false\)/);
  assert.match(src, /run:/);
});

test('useBusyIds owns per-id in-flight guards with isBusy and run', () => {
  const src = readSrc('shared/hooks/useBusyIds.ts');
  assert.match(src, /export function useBusyIds/);
  assert.match(src, /isBusy/);
  assert.match(src, /run:/);
  assert.match(src, /finally\s*\{[\s\S]*setBusy\(id, false\)/);
});

test('save/delete handlers migrate onto the shared action hooks', () => {
  const university = readSrc('features/university/UniversityPage.tsx');
  const learning = readSrc('features/learning/LearningPage.tsx');
  for (const src of [university, learning]) {
    assert.match(src, /useBusyIds\(/);
    assert.doesNotMatch(src, /busyActionIds\[|busyId ===|setBusyId\(/);
  }
  for (const rel of [
    'features/university/ActivityFormModal.tsx',
    'features/university/CourseFormModal.tsx',
    'features/university/CourseGradingModal.tsx',
    'features/university/GenerateSeriesModal.tsx',
    'features/university/ItemFormModal.tsx',
    'features/university/ItemGradeModal.tsx',
    'features/learning/CurriculumFormModal.tsx',
    'features/learning/ModuleFormModal.tsx',
    'features/learning/TopicFormModal.tsx',
  ]) {
    const src = readSrc(rel);
    assert.match(src, /useSubmitAction\(/);
    assert.doesNotMatch(src, /err instanceof Error/);
  }
});

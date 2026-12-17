import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const webRoot = path.resolve(import.meta.dirname, '..');
const { readStoredBoolean, writeStoredBoolean } = await import(
  '../src/features/notes/persistedBoolean.ts'
);
const { isFileDrag } = await import('../src/features/notes/fileDrop.ts');

function readSrc(rel) {
  return fs.readFileSync(path.join(webRoot, 'src', rel), 'utf8');
}

function makeStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, value);
    },
  };
}

test('readStoredBoolean reads stored booleans with fallback', () => {
  const storage = makeStorage({
    yes: 'true',
    no: 'false',
    odd: 'TRUE',
  });

  assert.equal(readStoredBoolean(storage, 'yes', false), true);
  assert.equal(readStoredBoolean(storage, 'no', true), false);
  assert.equal(readStoredBoolean(storage, 'odd', true), false);
  assert.equal(readStoredBoolean(storage, 'missing', true), true);
  assert.equal(readStoredBoolean(storage, 'missing', false), false);
});

test('readStoredBoolean tolerates unavailable or failing storage', () => {
  assert.equal(readStoredBoolean(null, 'key', true), true);
  assert.equal(readStoredBoolean(undefined, 'key', false), false);
  assert.equal(
    readStoredBoolean(
      {
        getItem() {
          throw new Error('denied');
        },
      },
      'key',
      true,
    ),
    true,
  );
});

test('writeStoredBoolean persists boolean strings and swallows storage errors', () => {
  const storage = makeStorage();
  writeStoredBoolean(storage, 'shown', true);
  assert.equal(storage.values.get('shown'), 'true');
  writeStoredBoolean(storage, 'shown', false);
  assert.equal(storage.values.get('shown'), 'false');

  assert.doesNotThrow(() => writeStoredBoolean(null, 'key', true));
  assert.doesNotThrow(() =>
    writeStoredBoolean(
      {
        setItem() {
          throw new Error('denied');
        },
      },
      'key',
      true,
    ),
  );
});

test('isFileDrag detects Files drag payloads only', () => {
  assert.equal(isFileDrag(['Files']), true);
  assert.equal(isFileDrag(['text/plain', 'Files']), true);
  assert.equal(isFileDrag(['text/plain']), false);
  assert.equal(isFileDrag([]), false);
});

test('usePersistedBoolean owns persisted boolean read/write and toggle', () => {
  const hookSrc = readSrc('features/notes/usePersistedBoolean.ts');
  assert.match(hookSrc, /export function usePersistedBoolean/);
  assert.match(hookSrc, /readStoredBoolean/);
  assert.match(hookSrc, /writeStoredBoolean/);
  assert.match(hookSrc, /useState/);
  assert.match(hookSrc, /initialValue/);
});

test('useScopedLoad wires cancellation guards around success, error and settlement', () => {
  const hookSrc = readSrc('shared/hooks/useScopedLoad.ts');
  assert.match(hookSrc, /export function useScopedLoad/);
  assert.match(hookSrc, /let active = true/);
  assert.match(hookSrc, /active = false/);
  assert.match(hookSrc, /if \(!active\) return/);
  assert.match(hookSrc, /onSuccess/);
  assert.match(hookSrc, /onError/);
  assert.match(hookSrc, /onSettled/);
});

test('useFileDropUpload owns drag detection and dropped file upload handling', () => {
  const hookSrc = readSrc('features/notes/useFileDropUpload.ts');
  assert.match(hookSrc, /export function useFileDropUpload/);
  assert.match(hookSrc, /isFileDrag/);
  assert.match(hookSrc, /data-file-drop/);
  assert.match(hookSrc, /onDragOver/);
  assert.match(hookSrc, /onDragLeave/);
  assert.match(hookSrc, /onDrop/);
  assert.match(hookSrc, /dropEffect = 'copy'/);
});

test('notes sidebar and notes page use the shared preference and file-drop hooks', () => {
  const sidebarSrc = readSrc('features/notes/NotesSidebar.tsx');
  const pageSrc = readSrc('features/notes/NotesPage.tsx');

  assert.match(sidebarSrc, /import \{ usePersistedBoolean \}/);
  assert.match(sidebarSrc, /usePersistedBoolean\(/);
  assert.doesNotMatch(sidebarSrc, /readBoolPref/);
  assert.doesNotMatch(sidebarSrc, /localStorage/);
  assert.match(sidebarSrc, /import \{ useFileDropUpload \}/);
  assert.match(sidebarSrc, /useFileDropUpload\(/);

  assert.match(pageSrc, /import \{ usePersistedBoolean \}/);
  assert.match(pageSrc, /usePersistedBoolean\(/);
  assert.doesNotMatch(pageSrc, /readInitialSidebarOpen/);
  assert.doesNotMatch(pageSrc, /localStorage/);
  assert.match(pageSrc, /import \{ useFileDropUpload \}/);
  assert.match(pageSrc, /useFileDropUpload\(/);
});

test('university, learning and load-on-open dialog effects use useScopedLoad', () => {
  const sites = [
    'features/university/UniversityPage.tsx',
    'features/university/ExamScopeModal.tsx',
    'features/learning/LearningPage.tsx',
    'features/learning/LearnSourcePickerModal.tsx',
  ];

  for (const rel of sites) {
    const src = readSrc(rel);
    assert.match(src, /import \{ useScopedLoad \}/, `${rel} should import useScopedLoad`);
    assert.match(src, /useScopedLoad\(/, `${rel} should call useScopedLoad`);
    assert.doesNotMatch(src, /let active = true/, `${rel} should not hand-roll active flags`);
    assert.doesNotMatch(
      src,
      /let cancelled = false/,
      `${rel} should not hand-roll cancelled flags`,
    );
  }
});

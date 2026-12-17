import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const webRoot = path.resolve(import.meta.dirname, '..');

function readSrc(rel) {
  return fs.readFileSync(path.join(webRoot, 'src', rel), 'utf8');
}

const INLINE_CONFIRM_SITES = [
  'features/university/UniversityPage.tsx',
  'features/learning/LearningPage.tsx',
  'features/learning/KnowledgeMapView.tsx',
  'features/study/QuizPlayerModal.tsx',
  'features/study/FlashcardPlayerModal.tsx',
  'features/study/ExplainerViewerModal.tsx',
  'features/calendar/CalendarCard.tsx',
  'features/notes/NotesPage.tsx',
  'features/notes/NotesSidebar.tsx',
];

const LEGACY_PENDING_STATE = [
  'pendingDeleteCourseId',
  'pendingDeleteActivityId',
  'pendingDeleteItemId',
  'pendingDeleteKey',
  'pendingDeleteCalendarId',
  'confirmDeleteCurriculumId',
  'confirmDeleteModuleId',
  'confirmDeleteTopicId',
  'confirmDeleteSessionId',
  'confirmDeleteFolderId',
  'confirmDeleteNote',
];

test('InlineConfirm exists as a shared controlled component with className passthrough', () => {
  const src = readSrc('shared/components/InlineConfirm.tsx');
  assert.match(src, /export function InlineConfirm\b/);
  assert.match(src, /confirmLabel:/);
  assert.match(src, /busy\?:/);
  assert.match(src, /onConfirm:/);
  assert.match(src, /onCancel\??:/);
  assert.match(src, /className\?: string/);
  assert.doesNotMatch(src, /useState/, 'InlineConfirm holds no internal pending state');
  assert.doesNotMatch(src, /setTimeout/, 'InlineConfirm holds no internal timer state');
});

test('useConfirmTarget exists in shared hooks and owns pending-target state', () => {
  const src = readSrc('shared/hooks/useConfirmTarget.ts');
  assert.match(src, /export function useConfirmTarget/);
  assert.match(src, /useState/);
  assert.match(src, /isConfirming/);
  assert.match(src, /cancel/);
});

test('every inline delete confirmation site uses InlineConfirm and useConfirmTarget with no per-row pending state', () => {
  for (const rel of INLINE_CONFIRM_SITES) {
    const src = readSrc(rel);
    assert.match(src, /import \{ InlineConfirm \}/, `${rel} should import InlineConfirm`);
    assert.match(src, /import \{ useConfirmTarget \}/, `${rel} should import useConfirmTarget`);
    assert.match(src, /<InlineConfirm\b/, `${rel} should render InlineConfirm`);
    assert.match(src, /useConfirmTarget</, `${rel} should use useConfirmTarget`);
    for (const legacy of LEGACY_PENDING_STATE) {
      assert.doesNotMatch(
        src,
        new RegExp(`\\b${legacy}\\b`),
        `${rel} should not keep legacy pending-delete state ${legacy}`,
      );
    }
    assert.doesNotMatch(
      src,
      /const \[confirmDelete,\s*setConfirmDelete\]/,
      `${rel} should collapse boolean confirmDelete state into useConfirmTarget`,
    );
  }
});

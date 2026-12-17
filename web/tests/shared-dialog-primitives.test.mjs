import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const webRoot = path.resolve(import.meta.dirname, '..');

function readSrc(rel) {
  return fs.readFileSync(path.join(webRoot, 'src', rel), 'utf8');
}

const DIALOG_LIFECYCLE_SITES = [
  'features/calendar/CalendarCard.tsx',
  'features/dashboard/VaultCard.tsx',
  'features/learning/KnowledgeMapView.tsx',
  'features/learning/LearningPage.tsx',
  'features/learning/LearnSourcePickerModal.tsx',
  'features/learning/LearnWorkspace.tsx',
  'features/notes/NotesPage.tsx',
  'features/study/ExplainerGeneratorModal.tsx',
  'features/study/ExplainerViewerModal.tsx',
  'features/study/FlashcardGeneratorModal.tsx',
  'features/study/FlashcardPlayerModal.tsx',
  'features/study/InlineExplainerFrame.tsx',
  'features/study/QuizGeneratorModal.tsx',
  'features/study/QuizPlayerModal.tsx',
  'features/study/staticSvgFigure.ts',
  'features/university/CourseGradingModal.tsx',
  'features/university/ItemGradeModal.tsx',
  'features/university/UniversityCalendarCard.tsx',
  'features/university/UniversityPage.tsx',
  'shared/components/CommandPalette.tsx',
  'shared/components/MobileActionSheet.tsx',
];

const CANONICAL_HEADER_SITES = [
  'features/dashboard/VaultCard.tsx',
  'features/learning/KnowledgeMapView.tsx',
  'features/learning/LearningPage.tsx',
  'features/study/ExplainerGeneratorModal.tsx',
  'features/study/FlashcardGeneratorModal.tsx',
  'features/study/QuizGeneratorModal.tsx',
  'features/university/CourseGradingModal.tsx',
  'features/university/ItemGradeModal.tsx',
  'features/university/UniversityPage.tsx',
];

test('useNativeDialog owns showModal/close sync, closedby, cancel handling, close sync and closed-by fallback', () => {
  const hookSrc = readSrc('shared/hooks/useNativeDialog.ts');
  assert.match(hookSrc, /attachClosedByFallback/);
  assert.match(hookSrc, /dialog\.showModal\(\)/);
  assert.match(hookSrc, /dialog\.close\(\)/);
  assert.match(hookSrc, /closedby:\s*'any'/);
  assert.match(hookSrc, /event\.preventDefault\(\)/);
  assert.match(hookSrc, /onCancel/);
  assert.match(hookSrc, /onClose/);
});

test('every dialog lifecycle site uses useNativeDialog and no site hand-writes showModal or attachClosedByFallback except ExamScopeModal', () => {
  for (const rel of DIALOG_LIFECYCLE_SITES) {
    const src = readSrc(rel);
    assert.match(src, /useNativeDialog\(/, `${rel} should call useNativeDialog`);
    assert.match(
      src,
      /createElement\(\s*'dialog'|<dialog\b/,
      `${rel} should keep a native dialog element`,
    );
    assert.doesNotMatch(
      src,
      /attachClosedByFallback/,
      `${rel} should not hand-wire attachClosedByFallback`,
    );
    assert.doesNotMatch(
      src,
      /\.showModal\(/,
      `${rel} should not hand-write showModal`,
    );
    assert.doesNotMatch(
      src,
      /closedby:\s*'any'/,
      `${rel} should get closedby from the hook props`,
    );
  }

  const examScopeSrc = readSrc('features/university/ExamScopeModal.tsx');
  assert.match(examScopeSrc, /attachClosedByFallback/);
});

test('DialogHeader renders the canonical kicker/title/close header with owned title id and close icon', () => {
  const headerSrc = readSrc('shared/components/DialogHeader.tsx');
  assert.match(headerSrc, /export function DialogHeader/);
  assert.match(headerSrc, /dialog-header/);
  assert.match(headerSrc, /kicker/);
  assert.match(headerSrc, /<h2 id=\{titleId\}/);
  assert.match(headerSrc, /CloseIcon/);
  assert.match(headerSrc, /aria-label=\{closeLabel\}/);
  assert.match(headerSrc, /onClick=\{onClose\}/);
});

test('canonical dialog headers render through DialogHeader', () => {
  for (const rel of CANONICAL_HEADER_SITES) {
    const src = readSrc(rel);
    assert.match(src, /import \{ DialogHeader \}/, `${rel} should import DialogHeader`);
    assert.match(src, /<DialogHeader\b/, `${rel} should render DialogHeader`);
  }
});

test('custom-header dialogs keep their own header markup', () => {
  const customSites = [
    'features/calendar/CalendarCard.tsx',
    'features/university/UniversityCalendarCard.tsx',
    'features/learning/LearnSourcePickerModal.tsx',
    'shared/components/CommandPalette.tsx',
    'shared/components/MobileActionSheet.tsx',
  ];
  for (const rel of customSites) {
    const src = readSrc(rel);
    assert.doesNotMatch(src, /<DialogHeader\b/, `${rel} keeps its custom header`);
  }
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const webRoot = path.resolve(import.meta.dirname, '..');
const srcRoot = path.join(webRoot, 'src');

function collectSourceFiles(dir = srcRoot, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(full, out);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function relPath(file) {
  return path.relative(srcRoot, file).split(path.sep).join('/');
}

const SOURCE_FILES = collectSourceFiles().map((file) => ({
  rel: relPath(file),
  content: fs.readFileSync(file, 'utf8'),
}));

const LEGACY_CLASS_TOKENS = new Set([
  'modal-dialog',
  'modal-header',
  'modal-title',
  'modal-body',
  'modal-footer',
  'text-input',
]);

test('only useNativeDialog calls showModal()', () => {
  const violations = [];
  for (const { rel, content } of SOURCE_FILES) {
    if (rel === 'shared/hooks/useNativeDialog.ts') continue;
    if (/\.showModal\s*\(/.test(content)) violations.push(rel);
  }
  assert.deepEqual(violations, [], 'hand-written showModal() calls are forbidden');
});

test('errorMessage owns the instanceof Error message fallback', () => {
  const violations = [];
  for (const { rel, content } of SOURCE_FILES) {
    if (rel === 'shared/lib/errorMessage.ts') continue;
    if (rel === 'features/chat/useVoice.ts') continue;
    if (/instanceof\s+Error\s*\?[\s\S]{0,120}?\.message\b/.test(content)) {
      violations.push(rel);
    }
  }
  assert.deepEqual(
    violations,
    [],
    'use shared errorMessage(err, fallback) instead of instanceof Error ? err.message ternaries',
  );
});

test('no legacy undefined dialog or form class names are used in className strings', () => {
  const violations = [];
  const classNameRe =
    /className\s*[:=]\s*(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/g;
  for (const { rel, content } of SOURCE_FILES) {
    for (const match of content.matchAll(classNameRe)) {
      const value = match[1] ?? match[2] ?? match[3] ?? '';
      for (const token of value.split(/\s+/)) {
        if (LEGACY_CLASS_TOKENS.has(token)) {
          violations.push(`${rel}: ${value}`);
        }
      }
    }
  }
  assert.deepEqual(
    violations,
    [],
    'legacy undefined dialog/form classes must not be reintroduced',
  );
});

test('attachClosedByFallback is owned by dialogDismiss and used only by useNativeDialog', () => {
  const files = SOURCE_FILES.filter(({ content }) =>
    /attachClosedByFallback/.test(content),
  ).map(({ rel }) => rel);
  assert.deepEqual(files.sort(), [
    'shared/hooks/useNativeDialog.ts',
    'shared/lib/dialogDismiss.ts',
  ]);
});

test('single-domain modules stay in their owning feature folder', () => {
  const expectedMoved = [
    'features/account/PasswordRules.tsx',
    'features/account/passwordRules.ts',
    'features/notes/usePersistedBoolean.ts',
    'features/notes/persistedBoolean.ts',
    'features/notes/useFileDropUpload.ts',
    'features/notes/fileDrop.ts',
  ];
  for (const rel of expectedMoved) {
    assert.ok(
      fs.existsSync(path.join(srcRoot, rel)),
      `expected owning-feature module ${rel}`,
    );
  }
  for (const removed of [
    'shared/components/PasswordRules.tsx',
    'shared/lib/passwordRules.ts',
    'shared/hooks/usePersistedBoolean.ts',
    'shared/lib/persistedBoolean.ts',
    'shared/hooks/useFileDropUpload.ts',
    'shared/lib/fileDrop.ts',
  ]) {
    assert.ok(
      !fs.existsSync(path.join(srcRoot, removed)),
      `${removed} should not remain in shared/`,
    );
  }
});

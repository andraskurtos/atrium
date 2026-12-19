import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const webRoot = path.resolve(import.meta.dirname, '..');
const read = (rel) => fs.readFileSync(path.join(webRoot, rel), 'utf8');

const dialog = read('src/features/offline/ConflictResolutionDialog.tsx');
const notesPage = read('src/features/notes/NotesPage.tsx');
const notesSidebar = read('src/features/notes/NotesSidebar.tsx');
const offlineCss = read('src/styles/offline.css');
const conflictHook = read('src/features/offline/useConflictResolutionDialog.ts');
const syncBadge = read('src/features/offline/SyncStatusBadge.tsx');
const calendarCard = read('src/features/calendar/CalendarCard.tsx');

function collectSourceFiles(relDir, out = []) {
  const dir = path.join(webRoot, relDir);
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(path.relative(webRoot, full), out);
    } else if (/\.(ts|tsx|css)$/.test(entry.name)) {
      out.push({ rel: path.relative(webRoot, full).split(path.sep).join('/'), content: fs.readFileSync(full, 'utf8') });
    }
  }
  return out;
}

test('conflict resolution dialog uses shared native dialog and header primitives', () => {
  assert.match(dialog, /from '\.\.\/\.\.\/shared\/hooks\/useNativeDialog'/);
  assert.match(dialog, /from '\.\.\/\.\.\/shared\/components\/DialogHeader'/);
  assert.match(dialog, /useNativeDialog\(/);
  assert.match(dialog, /<DialogHeader/);
  assert.doesNotMatch(dialog, /\.showModal\s*\(/);
  assert.doesNotMatch(dialog, /attachClosedByFallback/);
  assert.doesNotMatch(dialog, /role="dialog"|aria-modal/);
  assert.doesNotMatch(dialog, /\bbtn-sm\b/);
});

test('conflict resolution dialog offers only state-machine choices (keep-both hidden for delete-vs-edit)', () => {
  assert.match(dialog, /availableConflictChoices\(conflict\)/);
  assert.match(dialog, /conflictChoiceLabel\(conflict, choice\)/);
  assert.match(dialog, /isDeleteVsEditConflict\(conflict\)/);
  assert.match(dialog, /resolveConflict\(conflict\.entityType, conflict\.entityId, choice\)/);
});

test('notes page and sidebar present the conflict dialog from note, editor and folder badges', () => {
  assert.match(notesPage, /import \{ ConflictResolutionDialog \} from '\.\.\/offline\/ConflictResolutionDialog'/);
  assert.match(notesPage, /<ConflictResolutionDialog/);
  assert.match(notesPage, /useConflictResolutionDialog\(/);
  assert.match(conflictHook, /getActiveConflict\(entityType, entityId\)/);
  assert.match(notesPage, /Sync conflict · your local copy is kept until resolved/);
  assert.match(notesPage, /Resolve conflict…/);
  assert.match(notesPage, /onResolveConflict=/);
  assert.match(notesSidebar, /onResolveConflict\?\.\('note', note\.id\)/);
  assert.match(notesSidebar, /onResolveConflict\?\.\('noteFolder', folder\.id\)/);
  assert.match(syncBadge, /Sync conflict — click to resolve/);
  assert.match(calendarCard, /<SyncStatusBadge/);
});

test('offline sync badge styles use neutral offline-sync classes and botanical tokens only', () => {
  assert.match(offlineCss, /\.offline-sync-badge\b/);
  assert.match(offlineCss, /\.conflict-dialog\b/);
  assert.match(offlineCss, /\.conflict-choice\b/);
  assert.doesNotMatch(offlineCss, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(offlineCss, /rgba?\(/);
  assert.doesNotMatch(offlineCss, /hsla?\(/);
});

test('offline UI files do not use forbidden btn-sm or notes-prefixed sync classes', () => {
  const files = [
    ...collectSourceFiles('src/features/offline'),
    ...collectSourceFiles('src/styles'),
    ...collectSourceFiles('src/features/notes'),
    ...collectSourceFiles('src/features/calendar'),
  ];
  const btnSm = files.filter((file) => /\bbtn-sm\b/.test(file.content)).map((file) => file.rel);
  const notesSync = files
    .filter((file) => /notes-sync-/.test(file.content))
    .map((file) => file.rel);
  assert.deepEqual(btnSm, [], 'btn-sm is undefined; use btn-xs or btn-compact');
  assert.deepEqual(notesSync, [], 'use neutral offline-sync-* classes, not notes-sync-*');
});

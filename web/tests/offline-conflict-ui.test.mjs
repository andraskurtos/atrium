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

test('conflict resolution dialog uses shared native dialog and header primitives', () => {
  assert.match(dialog, /from '\.\.\/\.\.\/shared\/hooks\/useNativeDialog'/);
  assert.match(dialog, /from '\.\.\/\.\.\/shared\/components\/DialogHeader'/);
  assert.match(dialog, /useNativeDialog\(/);
  assert.match(dialog, /<DialogHeader/);
  assert.doesNotMatch(dialog, /\.showModal\s*\(/);
  assert.doesNotMatch(dialog, /attachClosedByFallback/);
  assert.doesNotMatch(dialog, /role="dialog"|aria-modal/);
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
  assert.match(notesPage, /getActiveConflict\(entityType, entityId\)/);
  assert.match(notesPage, /Sync conflict · your local copy is kept until resolved/);
  assert.match(notesPage, /Resolve conflict…/);
  assert.match(notesPage, /onResolveConflict=/);
  assert.match(notesSidebar, /onResolveConflict\?\.\('note', note\.id\)/);
  assert.match(notesSidebar, /onResolveConflict\?\.\('noteFolder', folder\.id\)/);
  assert.match(notesSidebar, /Sync conflict — click to resolve/);
});

test('conflict dialog styles use botanical tokens only', () => {
  assert.match(offlineCss, /\.conflict-dialog\b/);
  assert.match(offlineCss, /\.conflict-choice\b/);
  assert.doesNotMatch(offlineCss, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(offlineCss, /rgba?\(/);
  assert.doesNotMatch(offlineCss, /hsla?\(/);
});

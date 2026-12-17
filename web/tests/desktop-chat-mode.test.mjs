import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_DESKTOP_CHAT_MODE,
  DESKTOP_CHAT_MODE_STORAGE_KEY,
  applyDesktopChatShortcut,
  loadDesktopChatMode,
  resolveDesktopChatShortcut,
  saveDesktopChatMode,
  toggleStudioMode,
} from '../src/features/chat/chatModeHelpers.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_DIR = resolve(__dirname, '..');

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
  };
}

test('loadDesktopChatMode defaults to sidecar when empty or invalid and restores valid persisted modes', () => {
  assert.equal(DEFAULT_DESKTOP_CHAT_MODE, 'sidecar');
  assert.equal(loadDesktopChatMode(createMemoryStorage()), 'sidecar');
  assert.equal(
    loadDesktopChatMode(
      createMemoryStorage({ [DESKTOP_CHAT_MODE_STORAGE_KEY]: 'invalid-mode' }),
    ),
    'sidecar',
  );

  for (const mode of ['spotlight', 'sidecar', 'studio']) {
    const storage = createMemoryStorage();
    saveDesktopChatMode(mode, storage);
    assert.equal(loadDesktopChatMode(storage), mode);
  }
});

test('loadDesktopChatMode and saveDesktopChatMode handle throwing or missing storage safely', () => {
  const throwingStorage = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('quota');
    },
  };
  assert.equal(loadDesktopChatMode(null), 'sidecar');
  assert.equal(loadDesktopChatMode(throwingStorage), 'sidecar');
  assert.doesNotThrow(() => saveDesktopChatMode('spotlight', null));
  assert.doesNotThrow(() => saveDesktopChatMode('spotlight', throwingStorage));
});

test('resolveDesktopChatShortcut maps Cmd/Ctrl+J, +Shift+J, and +Alt+J to sidecar, spotlight, and studio', () => {
  assert.equal(
    resolveDesktopChatShortcut({
      key: 'j',
      metaKey: true,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
    }),
    'sidecar',
  );
  assert.equal(
    resolveDesktopChatShortcut({
      key: 'J',
      metaKey: false,
      ctrlKey: true,
      shiftKey: true,
      altKey: false,
    }),
    'spotlight',
  );
  assert.equal(
    resolveDesktopChatShortcut({
      key: 'j',
      metaKey: true,
      ctrlKey: false,
      shiftKey: false,
      altKey: true,
    }),
    'studio',
  );
  // Plain J or unrelated modifier combos do not trigger
  assert.equal(
    resolveDesktopChatShortcut({
      key: 'j',
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
    }),
    null,
  );
  assert.equal(
    resolveDesktopChatShortcut({
      key: 'j',
      metaKey: true,
      ctrlKey: false,
      shiftKey: true,
      altKey: true,
    }),
    null,
  );
  assert.equal(
    resolveDesktopChatShortcut({
      key: 'k',
      metaKey: true,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
    }),
    null,
  );
});

test('chat mode labels, tooltips, and Learn spotlight hint reflect the swapped shortcut mapping', () => {
  const sidebar = readFileSync(
    resolve(WEB_DIR, 'src/features/chat/ChatSidebar.tsx'),
    'utf8',
  );
  assert.match(sidebar, /Spotlight · ⌘⇧J/);
  assert.match(sidebar, /Floating Spotlight \(⌘⇧J \/ Ctrl\+Shift\+J\)/);
  assert.match(sidebar, /Split Sidecar \(⌘J \/ Ctrl\+J\)/);
  assert.match(sidebar, /Full-Focus Studio \(⌘⌥J \/ Ctrl\+Alt\+J\)/);
  assert.doesNotMatch(sidebar, /Floating Spotlight \(⌘J \/ Ctrl\+J\)/);
  assert.doesNotMatch(sidebar, /Split Sidecar \(⌘⇧J \/ Ctrl\+Shift\+J\)/);

  const learnWs = readFileSync(
    resolve(WEB_DIR, 'src/features/learning/LearnWorkspace.tsx'),
    'utf8',
  );
  assert.doesNotMatch(learnWs, /Toggle Tutor Q&A panel \(⌘J\)/);
  assert.doesNotMatch(learnWs, /<kbd className="mono-num">⌘J<\/kbd>/);
  assert.match(learnWs, /resolveDesktopChatShortcut/);
});

test('applyDesktopChatShortcut opens target mode, switches modes when open, and closes when pressing active mode shortcut again', () => {
  // Closed -> open in spotlight
  assert.deepEqual(
    applyDesktopChatShortcut({ isOpen: false, mode: 'sidecar' }, 'spotlight'),
    { isOpen: true, mode: 'spotlight' },
  );
  // Open in spotlight -> switch to sidecar
  assert.deepEqual(
    applyDesktopChatShortcut({ isOpen: true, mode: 'spotlight' }, 'sidecar'),
    { isOpen: true, mode: 'sidecar' },
  );
  // Open in sidecar -> press sidecar shortcut again -> close while keeping mode
  assert.deepEqual(
    applyDesktopChatShortcut({ isOpen: true, mode: 'sidecar' }, 'sidecar'),
    { isOpen: false, mode: 'sidecar' },
  );
  // Open in sidecar -> switch to studio
  assert.deepEqual(
    applyDesktopChatShortcut({ isOpen: true, mode: 'sidecar' }, 'studio'),
    { isOpen: true, mode: 'studio' },
  );
});

test('toggleStudioMode expands to studio and restores previous non-studio mode', () => {
  assert.equal(toggleStudioMode('sidecar'), 'studio');
  assert.equal(toggleStudioMode('spotlight'), 'studio');
  assert.equal(toggleStudioMode('studio', 'spotlight'), 'spotlight');
  assert.equal(toggleStudioMode('studio', 'sidecar'), 'sidecar');
  assert.equal(toggleStudioMode('studio', 'studio'), 'sidecar');
  assert.equal(toggleStudioMode('studio'), 'sidecar');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DESKTOP_CHAT_MODE,
  DESKTOP_CHAT_MODE_STORAGE_KEY,
  applyDesktopChatShortcut,
  loadDesktopChatMode,
  resolveDesktopChatShortcut,
  saveDesktopChatMode,
  toggleStudioMode,
} from '../src/features/chat/chatModeHelpers.ts';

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

test('resolveDesktopChatShortcut maps Cmd/Ctrl+J, +Shift+J, and +Alt+J to spotlight, sidecar, and studio', () => {
  assert.equal(
    resolveDesktopChatShortcut({
      key: 'j',
      metaKey: true,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
    }),
    'spotlight',
  );
  assert.equal(
    resolveDesktopChatShortcut({
      key: 'J',
      metaKey: false,
      ctrlKey: true,
      shiftKey: true,
      altKey: false,
    }),
    'sidecar',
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

import type { DesktopChatMode } from '../../types/ai';

export const DESKTOP_CHAT_MODE_STORAGE_KEY = 'atrium.desktopChatMode';
export const DEFAULT_DESKTOP_CHAT_MODE: DesktopChatMode = 'sidecar';

export type ChatModeShortcutTarget = 'sidecar' | 'spotlight' | 'studio';

/**
 * Single source for chat-mode shortcut display labels. UI code should format
 * titles/tooltips through `formatChatModeShortcut` instead of hardcoding keys.
 */
export const CHAT_MODE_SHORTCUT_LABELS: Readonly<
  Record<
    ChatModeShortcutTarget,
    {
      readonly compact: string;
      readonly full: string;
      readonly pc: string;
    }
  >
> = {
  sidecar: { compact: '⌘J', full: '⌘J / Ctrl+J', pc: 'Ctrl+J' },
  spotlight: { compact: '⌘⇧J', full: '⌘⇧J / Ctrl+Shift+J', pc: 'Ctrl+Shift+J' },
  studio: { compact: '⌘⌥J', full: '⌘⌥J / Ctrl+Alt+J', pc: 'Ctrl+Alt+J' },
};

export function formatChatModeShortcut(
  mode: ChatModeShortcutTarget,
  variant: 'compact' | 'full' = 'compact',
): string {
  return CHAT_MODE_SHORTCUT_LABELS[mode][variant];
}

export function isDesktopChatMode(value: unknown): value is DesktopChatMode {
  return value === 'spotlight' || value === 'sidecar' || value === 'studio';
}

export function loadDesktopChatMode(
  storage?: Pick<Storage, 'getItem'> | null,
): DesktopChatMode {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return DEFAULT_DESKTOP_CHAT_MODE;
  try {
    const raw = target.getItem(DESKTOP_CHAT_MODE_STORAGE_KEY);
    return isDesktopChatMode(raw) ? raw : DEFAULT_DESKTOP_CHAT_MODE;
  } catch {
    return DEFAULT_DESKTOP_CHAT_MODE;
  }
}

export function saveDesktopChatMode(
  mode: DesktopChatMode,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return;
  try {
    target.setItem(DESKTOP_CHAT_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

export interface ChatShortcutKeyEvent {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

export function resolveDesktopChatShortcut(
  event: ChatShortcutKeyEvent,
): DesktopChatMode | null {
  if (!(event.metaKey || event.ctrlKey)) return null;
  if (event.key.toLowerCase() !== 'j') return null;

  if (!event.shiftKey && !event.altKey) return 'sidecar';
  if (event.shiftKey && !event.altKey) return 'spotlight';
  if (!event.shiftKey && event.altKey) return 'studio';
  return null;
}

/**
 * Mobile has a single chat presentation: Sidecar. The persisted desktop mode
 * is preserved as-is for desktop viewports; mobile resolves its effective mode
 * to sidecar regardless of that stored preference.
 */
export function resolveEffectiveDesktopChatMode(
  mode: DesktopChatMode,
  isMobile: boolean,
): DesktopChatMode {
  return isMobile ? 'sidecar' : mode;
}

/**
 * Resolve a chat shortcut for the active viewport. On mobile, spotlight and
 * studio shortcuts are coerced to sidecar so float/full-focus chat can never
 * be opened there.
 */
export function resolveChatShortcutForViewport(
  event: ChatShortcutKeyEvent,
  isMobile: boolean,
): DesktopChatMode | null {
  const mode = resolveDesktopChatShortcut(event);
  if (!mode) return null;
  return resolveEffectiveDesktopChatMode(mode, isMobile);
}

export interface DesktopChatViewState {
  isOpen: boolean;
  mode: DesktopChatMode;
}

export function applyDesktopChatShortcut(
  state: DesktopChatViewState,
  targetMode: DesktopChatMode,
): DesktopChatViewState {
  if (state.isOpen && state.mode === targetMode) {
    return { isOpen: false, mode: targetMode };
  }
  return { isOpen: true, mode: targetMode };
}

export function toggleStudioMode(
  mode: DesktopChatMode,
  previousNonStudioMode?: DesktopChatMode,
): DesktopChatMode {
  if (mode === 'studio') {
    return previousNonStudioMode && previousNonStudioMode !== 'studio'
      ? previousNonStudioMode
      : DEFAULT_DESKTOP_CHAT_MODE;
  }
  return 'studio';
}

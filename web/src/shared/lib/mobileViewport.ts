export const KEYBOARD_HEIGHT_THRESHOLD_PX = 120;

/** Shared mobile breakpoint used by hooks and CSS (`max-width: 767px`). */
export const MOBILE_VIEWPORT_MEDIA_QUERY = '(max-width: 767px)';

export interface EditableElementLike {
  tagName?: string;
  isContentEditable?: boolean;
}

export interface VisualViewportInput {
  layoutHeight: number;
  visualHeight: number;
  isMobile: boolean;
  activeElementEditable: boolean;
}

export interface VisualViewportState {
  appHeightPx: number | null;
  isKeyboardOpen: boolean;
}

export function isEditableElement(
  el: EditableElementLike | null | undefined,
): boolean {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName?.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export function computeVisualViewportState({
  layoutHeight,
  visualHeight,
  isMobile,
  activeElementEditable,
}: VisualViewportInput): VisualViewportState {
  if (!isMobile || !Number.isFinite(visualHeight) || visualHeight <= 0) {
    return { appHeightPx: null, isKeyboardOpen: false };
  }

  const roundedVisual = Math.round(visualHeight);
  const delta = layoutHeight - roundedVisual;
  const isKeyboardOpen =
    activeElementEditable && delta > KEYBOARD_HEIGHT_THRESHOLD_PX;

  return {
    appHeightPx: roundedVisual,
    isKeyboardOpen,
  };
}


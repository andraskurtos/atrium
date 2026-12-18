export type MobileDepthPageId =
  | 'calendar'
  | 'today'
  | 'email'
  | 'notes'
  | 'uni'
  | 'learning'
  | 'ai';

export interface MobileDepthPageDef {
  id: MobileDepthPageId;
  label: string;
  shortLabel: string;
}

export const MOBILE_DEPTH_PAGES: readonly MobileDepthPageDef[] = [
  { id: 'calendar', label: 'Calendar', shortLabel: 'Cal' },
  { id: 'today', label: 'Today', shortLabel: 'Today' },
  { id: 'email', label: 'Email', shortLabel: 'Email' },
  { id: 'notes', label: 'Notes', shortLabel: 'Notes' },
  { id: 'uni', label: 'University', shortLabel: 'Uni' },
  { id: 'learning', label: 'Learning', shortLabel: 'Learn' },
  { id: 'ai', label: 'AI Assistant', shortLabel: 'AI' },
] as const;

export const DEFAULT_MOBILE_PAGE_INDEX = 1;

export function isUpwardBottomEdgeSwipe(
  deltaX: number,
  deltaY: number,
  startedNearBottom: boolean,
  thresholdPx = 30,
): boolean {
  return startedNearBottom && deltaY < -thresholdPx && Math.abs(deltaY) > Math.abs(deltaX);
}

export function clampMobilePageIndex(index: number): number {
  if (!Number.isFinite(index)) return DEFAULT_MOBILE_PAGE_INDEX;
  const rounded = Math.trunc(index);
  if (rounded < 0) return 0;
  if (rounded >= MOBILE_DEPTH_PAGES.length) return MOBILE_DEPTH_PAGES.length - 1;
  return rounded;
}

export function getMobilePageIndexById(id: MobileDepthPageId): number {
  const idx = MOBILE_DEPTH_PAGES.findIndex((p) => p.id === id);
  return idx >= 0 ? idx : DEFAULT_MOBILE_PAGE_INDEX;
}

export function createInitialVisitedIndices(): Record<number, boolean> {
  return { 0: true, 1: true, 2: true };
}

export function markPageVisited(
  visited: Record<number, boolean>,
  index: number,
): Record<number, boolean> {
  const clamped = clampMobilePageIndex(index);
  if (visited[clamped]) return visited;
  return { ...visited, [clamped]: true };
}

export function shouldMountMobileSlide(
  visited: Record<number, boolean>,
  index: number,
): boolean {
  return Boolean(visited[clampMobilePageIndex(index)]);
}

interface ClosestCapable {
  closest?: (selector: string) => unknown;
  parentElement?: ClosestCapable | null;
}

export function shouldIgnoreSwipeTarget(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false;
  const node = target as ClosestCapable;
  if (typeof node.closest === 'function') {
    return Boolean(node.closest('[data-no-swipe]'));
  }
  if (node.parentElement && typeof node.parentElement.closest === 'function') {
    return Boolean(node.parentElement.closest('[data-no-swipe]'));
  }
  return false;
}

export function resolveSwipeNavigation(
  deltaX: number,
  deltaY: number,
  currentIndex: number,
  thresholdPx = 45,
): number {
  if (Math.abs(deltaY) > Math.abs(deltaX)) {
    return clampMobilePageIndex(currentIndex);
  }
  if (deltaX < -thresholdPx) {
    return clampMobilePageIndex(currentIndex + 1);
  }
  if (deltaX > thresholdPx) {
    return clampMobilePageIndex(currentIndex - 1);
  }
  return clampMobilePageIndex(currentIndex);
}

export interface DepthCardStyle {
  offset: number;
  scale: number;
  opacity: number;
  translateXPercent: number;
  zIndex: number;
  isInteractive: boolean;
}

export function computeDepthCardStyle(
  slideIndex: number,
  activeIndex: number,
): DepthCardStyle {
  const offset = slideIndex - activeIndex;
  const absOffset = Math.abs(offset);
  const isActive = offset === 0;
  return {
    offset,
    scale: isActive ? 1 : absOffset === 1 ? 0.94 : 0.88,
    opacity: isActive ? 1 : absOffset === 1 ? 0.35 : 0,
    translateXPercent: offset * 104,
    zIndex: isActive ? 2 : absOffset === 1 ? 1 : 0,
    isInteractive: isActive,
  };
}

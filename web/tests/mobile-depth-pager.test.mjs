import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MOBILE_DEPTH_PAGES,
  DEFAULT_MOBILE_PAGE_INDEX,
  clampMobilePageIndex,
  getMobilePageIndexById,
  isUpwardBottomEdgeSwipe,
  createInitialVisitedIndices,
  markPageVisited,
  shouldMountMobileSlide,
  shouldIgnoreSwipeTarget,
  resolveSwipeNavigation,
  computeDepthCardStyle,
} from '../src/shared/lib/mobileDepthPager.ts';

test('MOBILE_DEPTH_PAGES defines the 7 pages in canonical order landing on today (index 1)', () => {
  assert.deepEqual(
    MOBILE_DEPTH_PAGES.map((p) => p.id),
    ['calendar', 'today', 'email', 'notes', 'uni', 'learning', 'ai'],
  );
  assert.equal(DEFAULT_MOBILE_PAGE_INDEX, 1);
  assert.equal(MOBILE_DEPTH_PAGES[DEFAULT_MOBILE_PAGE_INDEX].id, 'today');
  assert.equal(getMobilePageIndexById('email'), 2);
  assert.equal(getMobilePageIndexById('notes'), 3);
  assert.equal(getMobilePageIndexById('ai'), 6);
});

test('isUpwardBottomEdgeSwipe only opens the page pill on an upward swipe from the bottom edge', () => {
  assert.equal(isUpwardBottomEdgeSwipe(5, -40, true), true);
  assert.equal(isUpwardBottomEdgeSwipe(5, -40, false), false);
  assert.equal(isUpwardBottomEdgeSwipe(5, 40, true), false);
  assert.equal(isUpwardBottomEdgeSwipe(-60, -40, true), false);
  assert.equal(isUpwardBottomEdgeSwipe(0, -10, true), false);
});

test('clampMobilePageIndex clamps out-of-range and non-finite indices to [0, 6]', () => {
  assert.equal(clampMobilePageIndex(-5), 0);
  assert.equal(clampMobilePageIndex(0), 0);
  assert.equal(clampMobilePageIndex(3), 3);
  assert.equal(clampMobilePageIndex(6), 6);
  assert.equal(clampMobilePageIndex(99), 6);
  assert.equal(clampMobilePageIndex(Number.NaN), DEFAULT_MOBILE_PAGE_INDEX);
});

test('visitedIndices eagerly mounts slides 0-2 and lazy-mounts slides 3-6 on first visit', () => {
  const initial = createInitialVisitedIndices();
  assert.equal(shouldMountMobileSlide(initial, 0), true);
  assert.equal(shouldMountMobileSlide(initial, 1), true);
  assert.equal(shouldMountMobileSlide(initial, 2), true);
  assert.equal(shouldMountMobileSlide(initial, 3), false);
  assert.equal(shouldMountMobileSlide(initial, 4), false);
  assert.equal(shouldMountMobileSlide(initial, 5), false);
  assert.equal(shouldMountMobileSlide(initial, 6), false);

  // Visiting already-visited index returns same object reference
  const same = markPageVisited(initial, 1);
  assert.equal(same, initial);

  // Visiting slide 3 (Notes) marks it mounted and keeps it alive
  const afterNotes = markPageVisited(initial, 3);
  assert.notEqual(afterNotes, initial);
  assert.equal(shouldMountMobileSlide(afterNotes, 3), true);
  assert.equal(shouldMountMobileSlide(afterNotes, 4), false);

  // Out-of-bounds index is clamped before marking
  const afterClamped = markPageVisited(afterNotes, 42);
  assert.equal(shouldMountMobileSlide(afterClamped, 6), true);
});

test('shouldIgnoreSwipeTarget guards touches inside [data-no-swipe] elements', () => {
  assert.equal(shouldIgnoreSwipeTarget(null), false);
  assert.equal(shouldIgnoreSwipeTarget(undefined), false);

  // Element with closest() returning a matching ancestor
  const insideNoSwipe = {
    closest(selector) {
      return selector === '[data-no-swipe]' ? { tagName: 'DIV' } : null;
    },
  };
  assert.equal(shouldIgnoreSwipeTarget(insideNoSwipe), true);

  // Element with closest() returning null
  const outsideNoSwipe = {
    closest() {
      return null;
    },
  };
  assert.equal(shouldIgnoreSwipeTarget(outsideNoSwipe), false);

  // Text node (no closest) whose parentElement has closest()
  const textNodeInside = {
    parentElement: insideNoSwipe,
  };
  assert.equal(shouldIgnoreSwipeTarget(textNodeInside), true);

  const textNodeOutside = {
    parentElement: outsideNoSwipe,
  };
  assert.equal(shouldIgnoreSwipeTarget(textNodeOutside), false);
});

test('resolveSwipeNavigation advances/retreats on horizontal swipes and ignores vertical scrolls', () => {
  // Left swipe advances
  assert.equal(resolveSwipeNavigation(-60, 10, 1), 2);
  // Right swipe retreats
  assert.equal(resolveSwipeNavigation(60, -12, 1), 0);
  // Clamps at edges
  assert.equal(resolveSwipeNavigation(80, 0, 0), 0);
  assert.equal(resolveSwipeNavigation(-80, 0, 6), 6);
  // Below threshold does not move
  assert.equal(resolveSwipeNavigation(-30, 0, 1), 1);
  // Vertical scroll gesture does not trigger horizontal swipe
  assert.equal(resolveSwipeNavigation(-60, 90, 1), 1);
});

test('computeDepthCardStyle scales active card to 1 and dims/scales neighbor cards', () => {
  const active = computeDepthCardStyle(1, 1);
  assert.equal(active.offset, 0);
  assert.equal(active.scale, 1);
  assert.equal(active.opacity, 1);
  assert.equal(active.translateXPercent, 0);
  assert.equal(active.isInteractive, true);

  const next = computeDepthCardStyle(2, 1);
  assert.equal(next.offset, 1);
  assert.ok(next.scale < 1);
  assert.ok(next.translateXPercent > 0);
  assert.equal(next.isInteractive, false);

  const far = computeDepthCardStyle(5, 1);
  assert.equal(far.opacity, 0);
  assert.equal(far.isInteractive, false);
});

import { useEffect, useRef, type ReactNode, type TouchEvent } from 'react';
import {
  MOBILE_DEPTH_PAGES,
  clampMobilePageIndex,
  computeDepthCardStyle,
  resolveSwipeNavigation,
  shouldIgnoreSwipeTarget,
  shouldMountMobileSlide,
  type MobileDepthPageId,
} from '../lib/mobileDepthPager';

export interface MobileDepthPagerProps {
  activeIndex: number;
  visitedIndices: Record<number, boolean>;
  userInitials: string;
  userDisplayName: string;
  isAccountOpen: boolean;
  onSelectIndex: (index: number) => void;
  onOpenAccount: () => void;
  onCloseAccount: () => void;
  accountOverlay: ReactNode;
  slides: Record<MobileDepthPageId, ReactNode>;
}

export function MobileDepthPager({
  activeIndex,
  visitedIndices,
  userInitials,
  userDisplayName,
  isAccountOpen,
  onSelectIndex,
  onOpenAccount,
  onCloseAccount,
  accountOverlay,
  slides,
}: MobileDepthPagerProps) {
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const clampedActive = clampMobilePageIndex(activeIndex);
  const activePage = MOBILE_DEPTH_PAGES[clampedActive];

  useEffect(() => {
    if (!isAccountOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseAccount();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAccountOpen, onCloseAccount]);

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    if (shouldIgnoreSwipeTarget(event.target)) {
      touchStartRef.current = null;
      return;
    }
    const touch = event.touches[0];
    if (!touch) {
      touchStartRef.current = null;
      return;
    }
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const nextIndex = resolveSwipeNavigation(dx, dy, clampedActive);
    if (nextIndex !== clampedActive) {
      onSelectIndex(nextIndex);
    }
  };

  const handleTouchCancel = () => {
    touchStartRef.current = null;
  };

  if (isAccountOpen) {
    return (
      <div className="mobile-account-overlay" role="region" aria-label="Account">
        <header className="mobile-account-topbar">
          <button
            type="button"
            className="btn btn-ghost btn-compact mobile-account-back-btn"
            onClick={onCloseAccount}
          >
            ← Back
          </button>
          <span className="mobile-topbar-label">Account</span>
          <span className="mobile-account-topbar-spacer" aria-hidden="true" />
        </header>
        <div className="mobile-account-body">{accountOverlay}</div>
      </div>
    );
  }

  return (
    <div className="mobile-pager-shell">
      <header className="mobile-topbar" aria-label="Mobile navigation">
        <div className="mobile-topbar-pill">
          <nav className="mobile-topbar-dots" aria-label="Pages">
            {MOBILE_DEPTH_PAGES.map((page, index) => {
              const isActive = index === clampedActive;
              return (
                <button
                  key={page.id}
                  type="button"
                  className={`mobile-topbar-dot ${isActive ? 'is-active' : ''}`}
                  aria-label={page.label}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => onSelectIndex(index)}
                />
              );
            })}
          </nav>
          <span className="mobile-topbar-label">{activePage.label}</span>
        </div>

        <button
          type="button"
          className="mobile-topbar-avatar"
          aria-label={`Open Account for ${userDisplayName}`}
          title="Account"
          onClick={onOpenAccount}
        >
          {userInitials}
        </button>
      </header>

      <div
        className="mobile-depth-stage"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
      >
        {MOBILE_DEPTH_PAGES.map((page, index) => {
          const isMounted = shouldMountMobileSlide(visitedIndices, index);
          const card = computeDepthCardStyle(index, clampedActive);
          const isFullPage = index >= 3;

          return (
            <section
              key={page.id}
              data-mobile-page={page.id}
              className={`mobile-depth-card ${isFullPage ? 'is-fullpage' : ''} ${card.isInteractive ? 'is-active' : ''}`}
              aria-label={page.label}
              aria-hidden={!card.isInteractive}
              style={{
                transform: `translate3d(${card.translateXPercent}%, 0, 0) scale(${card.scale})`,
                opacity: card.opacity,
                zIndex: card.zIndex,
                pointerEvents: card.isInteractive ? 'auto' : 'none',
              }}
            >
              {isMounted ? slides[page.id] : null}
            </section>
          );
        })}
      </div>
    </div>
  );
}

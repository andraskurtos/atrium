import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type SVGProps,
  type TouchEvent,
} from 'react';
import {
  MOBILE_DEPTH_PAGES,
  DEFAULT_MOBILE_PAGE_INDEX,
  clampMobilePageIndex,
  computeDepthCardStyle,
  isUpwardBottomEdgeSwipe,
  resolveSwipeNavigation,
  shouldIgnoreSwipeTarget,
  shouldMountMobileSlide,
  type MobileDepthPageId,
} from '../lib/mobileDepthPager';
import { useI18n, type TranslationKey } from '../i18n';
import {
  CalendarIcon,
  ChatIcon,
  GraduationCapIcon,
  LearningIcon,
  MailIcon,
  NoteIcon,
  StreamIcon,
} from './Icons';

const PAGE_ICONS: Record<MobileDepthPageId, (props: SVGProps<SVGSVGElement>) => ReactNode> = {
  calendar: CalendarIcon,
  today: StreamIcon,
  email: MailIcon,
  notes: NoteIcon,
  uni: GraduationCapIcon,
  learning: LearningIcon,
  ai: ChatIcon,
};

const PAGE_LABEL_KEYS: Record<MobileDepthPageId, TranslationKey> = {
  calendar: 'nav.calendar',
  today: 'nav.today',
  email: 'nav.email',
  notes: 'nav.notes',
  uni: 'nav.university',
  learning: 'nav.learning',
  ai: 'nav.ai',
};

const BOTTOM_EDGE_ZONE_PX = 76;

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
  const touchStartRef = useRef<{ x: number; y: number; nearBottom: boolean } | null>(null);
  const pillTouchStartYRef = useRef<number | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [isPagePillOpen, setIsPagePillOpen] = useState(false);
  const clampedActive = clampMobilePageIndex(activeIndex);
  const { t } = useI18n();
  const activePageId = MOBILE_DEPTH_PAGES[clampedActive]?.id ?? 'today';
  const activePageLabel = t(PAGE_LABEL_KEYS[activePageId]);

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
    const rect = stageRef.current?.getBoundingClientRect();
    const nearBottom = rect
      ? touch.clientY >= rect.bottom - BOTTOM_EDGE_ZONE_PX
      : false;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY, nearBottom };
  };

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (isUpwardBottomEdgeSwipe(dx, dy, start.nearBottom)) {
      setIsPagePillOpen(true);
      return;
    }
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
        <button
          type="button"
          className="mobile-topbar-brand"
          onClick={() => onSelectIndex(DEFAULT_MOBILE_PAGE_INDEX)}
          title="Go to Today"
          aria-label="Atrium — go to Today"
        >
          <img src="/icon.svg" alt="" width={24} height={24} className="brand-mark" />
          <span className="brand-name">Atrium</span>
        </button>

        <button
          type="button"
          className="mobile-topbar-pager-trigger"
          aria-label={t('nav.openPageSwitcher', { page: activePageLabel })}
          aria-expanded={isPagePillOpen}
          onClick={() => setIsPagePillOpen((open) => !open)}
        >
          <span className="mobile-topbar-label">{activePageLabel}</span>
          <span className="mobile-topbar-dots" aria-hidden="true">
            {MOBILE_DEPTH_PAGES.map((page, index) => (
              <span
                key={page.id}
                className={`mobile-topbar-dot ${index === clampedActive ? 'is-active' : ''}`}
              />
            ))}
          </span>
        </button>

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
        ref={stageRef}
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

      <nav
        className={`mobile-page-pill ${isPagePillOpen ? 'is-open' : ''}`}
        aria-label="Jump to page"
        aria-hidden={!isPagePillOpen}
        onTouchStart={(event) => {
          if (!isPagePillOpen) return;
          const touch = event.touches[0];
          pillTouchStartYRef.current = touch ? touch.clientY : null;
        }}
        onTouchEnd={(event) => {
          if (!isPagePillOpen) return;
          const startY = pillTouchStartYRef.current;
          pillTouchStartYRef.current = null;
          const touch = event.changedTouches[0];
          if (startY !== null && touch && touch.clientY - startY > 30) {
            setIsPagePillOpen(false);
          }
        }}
        onTouchCancel={() => {
          pillTouchStartYRef.current = null;
        }}
      >
        {MOBILE_DEPTH_PAGES.map((page, index) => {
          const Icon = PAGE_ICONS[page.id];
          const isActive = index === clampedActive;
          return (
            <button
              key={page.id}
              type="button"
              className={`mobile-page-pill-item ${isActive ? 'is-active' : ''}`}
              aria-label={page.label}
              aria-current={isActive ? 'page' : undefined}
              title={page.label}
              tabIndex={isPagePillOpen ? 0 : -1}
              onClick={() => onSelectIndex(index)}
            >
              <Icon width={21} height={21} />
            </button>
          );
        })}
      </nav>
    </div>
  );
}

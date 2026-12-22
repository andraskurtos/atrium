import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getInitials } from '../../data/mockData';
import { shouldShowUniLearnSwitcher } from '../../features/learning/learningHelpers';
import { formatChatModeShortcut } from '../../features/chat/chatModeHelpers';
import type { AppView, ThemePreference, UserProfile } from '../../types/atrium';
import { useI18n } from '../i18n';
import {
  ArrowLeftIcon,
  ChatIcon,
  GraduationCapIcon,
  LearningIcon,
  LogOutIcon,
  MailIcon,
  MoonIcon,
  NoteIcon,
  SearchIcon,
  SunIcon,
  SystemThemeIcon,
} from './Icons';

interface TopBarProps {
  activeView: AppView;
  profile: UserProfile;
  theme: ThemePreference;
  mobileTitle?: string;
  showMobileBack?: boolean;
  onMobileBack?: () => void;
  isChatOpen?: boolean;
  onToggleChat?: () => void;
  onCycleTheme: () => void;
  onOpenCommandPalette: () => void;
  onNavigate: (view: AppView) => void;
  onSignOut: () => void;
}

export function TopBar({
  activeView,
  profile,
  theme,
  mobileTitle,
  showMobileBack = false,
  onMobileBack,
  isChatOpen = false,
  onToggleChat,
  onCycleTheme,
  onOpenCommandPalette,
  onNavigate,
  onSignOut,
}: TopBarProps) {
  const ThemeIcon =
    theme === 'light' ? SunIcon : theme === 'dark' ? MoonIcon : SystemThemeIcon;
  const themeLabel =
    theme === 'light' ? 'Light' : theme === 'dark' ? 'Dark' : 'System';

  const initials = getInitials(profile.displayName, profile.username);
  const { t } = useI18n();
  const breadcrumbLabel =
    activeView === 'account'
      ? t('nav.account')
      : activeView === 'university'
        ? t('nav.university')
        : activeView === 'learning'
          ? t('nav.learning')
          : activeView === 'notes'
            ? t('nav.notes')
            : activeView === 'email'
              ? t('nav.email')
              : 'Today';
  const resolvedMobileTitle = mobileTitle ?? breadcrumbLabel;
  const showUniLearnSwitcher = shouldShowUniLearnSwitcher(activeView);

  const navRailRef = useRef<HTMLElement | null>(null);
  const tabRefs = useRef<Partial<Record<AppView, HTMLButtonElement | null>>>({});
  const prevNavViewRef = useRef<AppView>(activeView);
  const [thumbRect, setThumbRect] = useState<{ left: number; width: number } | null>(null);
  const [thumbSquashing, setThumbSquashing] = useState(false);

  const measureThumb = () => {
    const activeBtn = tabRefs.current[activeView];
    if (!activeBtn) {
      setThumbRect(null);
      return;
    }
    setThumbRect({ left: activeBtn.offsetLeft, width: activeBtn.offsetWidth });
  };

  useLayoutEffect(() => {
    measureThumb();
    if (
      prevNavViewRef.current !== activeView &&
      tabRefs.current[activeView] &&
      tabRefs.current[prevNavViewRef.current]
    ) {
      setThumbSquashing(true);
      const timer = window.setTimeout(() => setThumbSquashing(false), 300);
      prevNavViewRef.current = activeView;
      return () => window.clearTimeout(timer);
    }
    prevNavViewRef.current = activeView;
    return undefined;
  }, [activeView]);

  useEffect(() => {
    const rail = navRailRef.current;
    if (!rail || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measureThumb());
    ro.observe(rail);
    return () => ro.disconnect();
  }, [activeView]);

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="topbar-left">
          {showMobileBack && onMobileBack && (
            <button
              type="button"
              className="btn btn-ghost btn-icon topbar-mobile-back"
              onClick={onMobileBack}
              aria-label="Back to Today"
              title="Back to Today"
            >
              <ArrowLeftIcon />
            </button>
          )}
          <button
            id="topbar-brand-btn"
            type="button"
            className="brand-button"
            onClick={() => onNavigate('dashboard')}
            title="Go to Today's Dashboard"
          >
            <img
              src="/icon.svg"
              alt=""
              width={22}
              height={22}
              className="brand-mark"
            />
            <span className="brand-name">Atrium</span>
          </button>
          <span
            className={`topbar-mobile-title ${
              showUniLearnSwitcher ? 'is-hidden-for-switcher' : ''
            }`}
          >
            {resolvedMobileTitle}
          </span>
          {showUniLearnSwitcher && (
            <div
              className="topbar-uni-learn-switcher"
              role="group"
              aria-label="Switch between University and Structured Learning"
            >
              <button
                id="topbar-mobile-uni-switch"
                type="button"
                className={`topbar-uni-learn-btn ${
                  activeView === 'university' ? 'is-active' : ''
                }`}
                aria-pressed={activeView === 'university'}
                onClick={() => onNavigate('university')}
              >
                Uni
              </button>
              <button
                id="topbar-mobile-learn-switch"
                type="button"
                className={`topbar-uni-learn-btn ${
                  activeView === 'learning' ? 'is-active' : ''
                }`}
                aria-pressed={activeView === 'learning'}
                onClick={() => onNavigate('learning')}
              >
                Learn
              </button>
            </div>
          )}
        </div>

        <nav
          ref={navRailRef}
          className="topbar-nav-rail"
          aria-label="Primary navigation"
        >
          {thumbRect && (
            <span
              className={`topbar-rail-thumb ${thumbSquashing ? 'is-squashing' : ''}`}
              style={{
                transform: `translateX(${thumbRect.left}px)`,
                width: `${thumbRect.width}px`,
              }}
              aria-hidden="true"
            />
          )}
          <button
            ref={(el) => {
              tabRefs.current.dashboard = el;
            }}
            id="topbar-today-btn"
            type="button"
            className={`topbar-rail-pill ${
              activeView === 'dashboard' ? 'is-active' : ''
            }`}
            onClick={() => onNavigate('dashboard')}
            aria-current={activeView === 'dashboard' ? 'page' : undefined}
            title="Today's Dashboard"
          >
            <span className="topbar-nav-pill-label">{t('nav.today')}</span>
          </button>

          <button
            ref={(el) => {
              tabRefs.current.university = el;
            }}
            id="topbar-university-btn"
            type="button"
            className={`topbar-rail-pill ${
              activeView === 'university' ? 'is-active' : ''
            }`}
            onClick={() => onNavigate('university')}
            aria-current={activeView === 'university' ? 'page' : undefined}
            title="University Courses & Calendar"
          >
            <GraduationCapIcon />
            <span className="topbar-nav-pill-label">{t('nav.university')}</span>
          </button>

          <button
            ref={(el) => {
              tabRefs.current.learning = el;
            }}
            id="topbar-learning-btn"
            type="button"
            className={`topbar-rail-pill ${
              activeView === 'learning' ? 'is-active' : ''
            }`}
            onClick={() => onNavigate('learning')}
            aria-current={activeView === 'learning' ? 'page' : undefined}
            title="Structured Learning & Review Queue"
          >
            <LearningIcon />
            <span className="topbar-nav-pill-label">{t('nav.learning')}</span>
          </button>

          <button
            ref={(el) => {
              tabRefs.current.notes = el;
            }}
            id="topbar-notes-btn"
            type="button"
            className={`topbar-rail-pill ${
              activeView === 'notes' ? 'is-active' : ''
            }`}
            onClick={() => onNavigate('notes')}
            aria-current={activeView === 'notes' ? 'page' : undefined}
            title="Markdown Notes Editor"
          >
            <NoteIcon />
            <span className="topbar-nav-pill-label">{t('nav.notes')}</span>
          </button>

          <button
            ref={(el) => {
              tabRefs.current.email = el;
            }}
            id="topbar-email-btn"
            type="button"
            className={`topbar-rail-pill ${
              activeView === 'email' ? 'is-active' : ''
            }`}
            onClick={() => onNavigate('email')}
            aria-current={activeView === 'email' ? 'page' : undefined}
            title="Email summaries"
          >
            <MailIcon />
            <span className="topbar-nav-pill-label">{t('nav.email')}</span>
          </button>
        </nav>

        <nav className="topbar-actions" aria-label="Global actions">
          {onToggleChat && (
            <button
              id="topbar-chat-btn"
              type="button"
              className={`btn btn-compact topbar-chat-btn ${
                isChatOpen ? 'is-active' : 'btn-secondary'
              }`}
              onClick={onToggleChat}
              aria-pressed={isChatOpen}
              aria-label="Toggle AI Assistant"
              title={`Toggle AI Assistant (${formatChatModeShortcut('sidecar')} Sidecar / ${formatChatModeShortcut('spotlight')} Spotlight)`}
            >
              <span className="topbar-ai-spark" aria-hidden="true">
                <ChatIcon width={15} height={15} />
              </span>
              <span className="topbar-chat-label">AI</span>
            </button>
          )}

          <button
            id="topbar-command-btn"
            type="button"
            className="btn btn-secondary btn-compact command-trigger"
            onClick={onOpenCommandPalette}
            aria-label="Open command palette"
            title="Command palette (⌘K)"
          >
            <SearchIcon />
            <kbd className="kbd mono-num">⌘K</kbd>
          </button>

          <button
            id="topbar-theme-btn"
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onCycleTheme}
            aria-label={`Theme: ${themeLabel}. Switch theme.`}
            title={`Theme: ${themeLabel}`}
          >
            <ThemeIcon />
          </button>

          <button
            id="topbar-account-btn"
            type="button"
            className={`account-pill-btn ${
              activeView === 'account' ? 'is-active' : ''
            }`}
            onClick={() =>
              onNavigate(activeView === 'account' ? 'dashboard' : 'account')
            }
            aria-current={activeView === 'account' ? 'page' : undefined}
            aria-label={
              activeView === 'account'
                ? 'Back to Today dashboard'
                : 'Open Account & Settings'
            }
            title="Account & Settings"
          >
            <span className="avatar-sm" aria-hidden="true">
              {profile.avatarDataUrl ? (
                <img src={profile.avatarDataUrl} alt="" className="avatar-img" />
              ) : (
                <span className="avatar-initials">{initials}</span>
              )}
            </span>
            <span className="account-pill-label">Account</span>
          </button>

          <button
            id="topbar-signout-btn"
            type="button"
            className="btn btn-ghost btn-icon topbar-signout-btn"
            onClick={onSignOut}
            aria-label="Sign out of Atrium"
            title="Sign out of Atrium"
          >
            <LogOutIcon width={16} height={16} />
          </button>
        </nav>
      </div>
    </header>
  );
}

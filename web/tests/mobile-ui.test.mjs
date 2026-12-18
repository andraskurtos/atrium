import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeVisualViewportState,
  isEditableElement,
} from '../src/shared/lib/mobileViewport.ts';
import { isPointOutsideRect } from '../src/shared/lib/dialogDismiss.ts';
import { readCombinedStyles } from './helpers/readStyles.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = resolve(__dirname, '..');

function readWebFile(relPath) {
  if (relPath === 'src/styles.css') {
    return readCombinedStyles(resolve(WEB_ROOT, relPath));
  }
  return readFileSync(resolve(WEB_ROOT, relPath), 'utf8');
}

test('Task 1: isEditableElement identifies form fields and contentEditable nodes only', () => {
  assert.equal(isEditableElement({ tagName: 'INPUT' }), true);
  assert.equal(isEditableElement({ tagName: 'textarea' }), true);
  assert.equal(isEditableElement({ tagName: 'SELECT' }), true);
  assert.equal(
    isEditableElement({ tagName: 'DIV', isContentEditable: true }),
    true,
  );
  assert.equal(isEditableElement({ tagName: 'BUTTON' }), false);
  assert.equal(isEditableElement({ tagName: 'DIV', isContentEditable: false }), false);
  assert.equal(isEditableElement(null), false);
  assert.equal(isEditableElement(undefined), false);
});

test('Task 1: computeVisualViewportState handles desktop, URL bar collapse, and virtual keyboard', () => {
  assert.deepEqual(
    computeVisualViewportState({
      layoutHeight: 900,
      visualHeight: 900,
      isMobile: false,
      activeElementEditable: true,
    }),
    { appHeightPx: null, isKeyboardOpen: false },
  );

  // Normal mobile URL-bar collapse (delta <= 120, not editable)
  assert.deepEqual(
    computeVisualViewportState({
      layoutHeight: 844,
      visualHeight: 790,
      isMobile: true,
      activeElementEditable: false,
    }),
    { appHeightPx: 790, isKeyboardOpen: false },
  );

  // Virtual keyboard open (delta > 120 and editable element focused)
  assert.deepEqual(
    computeVisualViewportState({
      layoutHeight: 844,
      visualHeight: 510,
      isMobile: true,
      activeElementEditable: true,
    }),
    { appHeightPx: 510, isKeyboardOpen: true },
  );

  // Viewport shrink without focused editable element must not falsely report keyboard open
  assert.deepEqual(
    computeVisualViewportState({
      layoutHeight: 844,
      visualHeight: 600,
      isMobile: true,
      activeElementEditable: false,
    }),
    { appHeightPx: 600, isKeyboardOpen: false },
  );
});

test('Task 1: web/index.html configures non-zooming PWA viewport and standalone meta tags', () => {
  const html = readWebFile('index.html');
  assert.match(html, /maximum-scale=1\.0/);
  assert.match(html, /user-scalable=no/);
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /interactive-widget=resizes-content/);
  assert.match(html, /name="apple-mobile-web-app-capable"\s+content="yes"/);
  assert.match(html, /name="mobile-web-app-capable"\s+content="yes"/);
});

test('Task 1: styles.css enforces anti-zoom, overscroll containment, and locked mobile app-frame', () => {
  const css = readWebFile('src/styles.css');
  assert.match(css, /--app-height:\s*100dvh/);
  assert.match(css, /touch-action:\s*manipulation/);
  assert.match(css, /overscroll-behavior:\s*none/);
  assert.match(
    css,
    /dialog:modal\s*\{[^}]*overscroll-behavior:\s*contain/s,
  );
  assert.match(
    css,
    /dialog::backdrop\s*\{[^}]*overflow:\s*hidden[^}]*overscroll-behavior:\s*contain/s,
  );
  assert.match(
    css,
    /@media\s*\(max-width:\s*767px\)[\s\S]*?font-size:\s*16px/s,
  );
  assert.match(css, /\.app-view-pane/);
  assert.match(css, /data-keyboard-open='true'/);
});

test('Task 2: isPointOutsideRect distinguishes inside/edge clicks from backdrop clicks', () => {
  const rect = { left: 20, right: 320, top: 100, bottom: 500 };
  // Inside and on exact border edges must NOT count as outside
  assert.equal(isPointOutsideRect(150, 250, rect), false);
  assert.equal(isPointOutsideRect(20, 100, rect), false);
  assert.equal(isPointOutsideRect(320, 500, rect), false);
  // Outside each side
  assert.equal(isPointOutsideRect(19, 250, rect), true);
  assert.equal(isPointOutsideRect(321, 250, rect), true);
  assert.equal(isPointOutsideRect(150, 99, rect), true);
  assert.equal(isPointOutsideRect(150, 501, rect), true);
});

test('Task 2: MobileActionSheet and Quiz modals use native <dialog> with closedby="any" and no manual role="dialog"', () => {
  const hookSrc = readWebFile('src/shared/hooks/useNativeDialog.ts');
  assert.match(hookSrc, /showModal\(\)/);
  assert.match(hookSrc, /closedby:\s*'any'/);
  assert.match(hookSrc, /attachClosedByFallback/);

  const sheetSrc = readWebFile('src/shared/components/MobileActionSheet.tsx');
  assert.match(sheetSrc, /<dialog\b/);
  assert.match(sheetSrc, /useNativeDialog\(/);
  assert.doesNotMatch(sheetSrc, /role="dialog"|aria-modal/);
  assert.match(sheetSrc, /confirmLabel/);

  const genSrc = readWebFile('src/features/study/StudyGeneratorModal.tsx');
  assert.match(genSrc, /<dialog\b/);
  assert.match(genSrc, /useNativeDialog\(/);
  assert.doesNotMatch(genSrc, /className="modal-backdrop"|role="dialog"|aria-modal/);

  const playerSrc = readWebFile('src/features/study/QuizPlayerModal.tsx');
  assert.match(playerSrc, /<dialog\b/);
  assert.match(playerSrc, /useNativeDialog\(/);
  assert.doesNotMatch(playerSrc, /className="modal-backdrop"|role="dialog"|aria-modal/);
});

test('Task 2: styles.css uses valid Atelier tokens in modals/quizzes with zero undefined fallback vars', () => {
  const css = readWebFile('src/styles.css');
  assert.doesNotMatch(css, /--surface-elevated/);
  assert.doesNotMatch(css, /--surface-card/);
  assert.doesNotMatch(css, /--surface-soft\b/);
  assert.doesNotMatch(css, /--text-primary/);
  assert.doesNotMatch(css, /--border-subtle/);
  assert.doesNotMatch(css, /#18181b/i);
  assert.match(css, /\.mobile-action-sheet\[open\]/);
});

test('Task 3: MobileTabBar uses 5-column non-scrolling grid with concise labels and nullable activeTab for Account', () => {
  const tabBarSrc = readWebFile('src/shared/components/MobileTabBar.tsx');
  assert.match(tabBarSrc, /activeTab:\s*MobileTab\s*\|\s*null/);
  assert.match(tabBarSrc, /label:\s*'Uni'/);
  assert.match(tabBarSrc, /aria-label=\{tab\.ariaLabel\s*\?\?\s*tab\.label\}|aria-label="AI Assistant"/);

  const css = readWebFile('src/styles.css');
  assert.match(css, /\.mobile-tabbar\s*\{[^}]*grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(css, /\.topbar\s+\.kbd|\.command-trigger\s+\.kbd/);
  assert.match(css, /\.topbar-chat-btn\s*\{[^}]*display:\s*none/s);
});

test('Task 3: App shell wires useVisualViewport, persistent MobileTabBar across views, mobile TopBar, and Dashboard UniversityTileCard', () => {
  const appSrc = readWebFile('src/App.tsx');
  assert.match(appSrc, /useVisualViewport\(\)/);
  assert.match(appSrc, /data-keyboard-open=/);
  assert.match(appSrc, /className=\{`app-view-pane/);
  assert.match(appSrc, /dashboard-mobile-uni-tile/);

  const topBarSrc = readWebFile('src/shared/components/TopBar.tsx');
  assert.match(topBarSrc, /mobileTitle\?:/);
  assert.match(topBarSrc, /showMobileBack\?:/);
  assert.match(topBarSrc, /topbar-mobile-title/);

  const dailyNoteSrc = readWebFile('src/features/dashboard/DailyNoteCard.tsx');
  assert.match(dailyNoteSrc, /daily-note-open-btn/);
});

test('Task 4: UniversityPage provides mobile Courses/Schedule sub-tabs and MobileActionSheet for course, activity, and item actions', () => {
  const uniSrc = readWebFile('src/features/university/UniversityPage.tsx');
  assert.match(uniSrc, /data-uni-mobile-tab=/);
  assert.match(uniSrc, /uni-mobile-subtabs/);
  assert.match(uniSrc, /<MobileActionSheet/);
  assert.match(uniSrc, /uni-item-mobile-bar/);
  assert.match(uniSrc, /confirmLabel:/);

  const css = readWebFile('src/styles.css');
  assert.match(
    css,
    /\.university-page-container\[data-uni-mobile-tab='courses'\]\s+\.context-rail/,
  );
  assert.match(
    css,
    /\.university-page-container\[data-uni-mobile-tab='schedule'\]\s+\.university-main/,
  );
  assert.match(css, /\.uni-course-notes-list\s+\.btn[^}]*max-width:\s*100%/s);
});

test('Task 5: NotesPage and SplitPanes provide non-overflowing mobile toolbar, action sheet, and full-pane reference overlay', () => {
  const notesSrc = readWebFile('src/features/notes/NotesPage.tsx');
  assert.match(notesSrc, /<MobileActionSheet/);
  assert.match(notesSrc, /notes-mobile-format-row/);
  assert.match(notesSrc, /confirmLabel:/);

  const splitSrc = readWebFile('src/features/notes/SplitPanes.tsx');
  assert.match(splitSrc, /SplitPane/);
  const sharedSplitSrc = readWebFile('src/shared/components/SplitView.ts');
  assert.match(sharedSplitSrc, /split-pane-mobile-back/);
  assert.match(sharedSplitSrc, /Back/);

  const css = readWebFile('src/styles.css');
  assert.doesNotMatch(css, /100dvh\s*-\s*53px\s*-\s*58px/);
  assert.doesNotMatch(css, /top:\s*53px;\s*\n\s*bottom:\s*58px;/);
  assert.match(
    css,
    /@media\s*\(max-width:\s*767px\)[\s\S]*?\.notes-sidebar\s*\{[^}]*position:\s*absolute[^}]*inset-block:\s*0/s,
  );
  assert.match(
    css,
    /@media\s*\(max-width:\s*767px\)[\s\S]*?\.split-pane\s*\{[^}]*position:\s*absolute[^}]*inset:\s*0/s,
  );
});

test('Task 6: ChatSidebar, CalendarCard, AccountPage, and CSS enforce mobile viewport, collapsible strips, and zero 100vw', () => {
  const chatSrc = readWebFile('src/features/chat/ChatSidebar.tsx');
  assert.match(chatSrc, /chat-history-mobile-toggle/);
  assert.match(chatSrc, /isStudio\s*\|\|\s*mobileHistoryOpen/);
  assert.match(chatSrc, /chat-fullscreen-toggle/);

  const calSrc = readWebFile('src/features/calendar/CalendarCard.tsx');
  assert.match(calSrc, /cal-mobile-toggle/);
  assert.match(calSrc, /useNativeDialog\(/);

  const accSrc = readWebFile('src/features/account/AccountPage.tsx');
  assert.match(accSrc, /seg-label-mobile/);
  assert.match(accSrc, /id="pref-week-start"/);
  assert.match(accSrc, /id="pref-time-format"/);

  const css = readWebFile('src/styles.css');
  assert.doesNotMatch(css, /width:\s*100vw/);
  assert.match(css, /\.chat-sidebar-drawer\s*\{[^}]*height:\s*var\(--app-height\)/s);
  assert.match(
    css,
    /@media\s*\(max-width:\s*767px\)[\s\S]*?\.segmented-group\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/s,
  );
  assert.match(css, /overflow-wrap:\s*anywhere/);
});

test('Review Fix #1: trailing mobile @media ensures all select/input overrides stay 16px after component rules', () => {
  const css = readWebFile('src/styles.css');
  const lastSelectDecl = Math.max(
    css.indexOf('.uni-status-select {'),
    css.indexOf('.uni-filter-select {'),
    css.indexOf('.notes-folder-select {'),
    css.indexOf('.chat-model-picker {'),
  );
  const trailingBlockIdx = css.indexOf('/* Final Mobile Anti-Zoom Cascade Guard');
  assert.ok(
    trailingBlockIdx > lastSelectDecl,
    'Trailing mobile 16px guard must appear after all component select declarations',
  );
  const trailingSlice = css.slice(trailingBlockIdx);
  assert.match(trailingSlice, /\.uni-status-select/);
  assert.match(trailingSlice, /\.uni-filter-select/);
  assert.match(trailingSlice, /\.notes-folder-select/);
  assert.match(trailingSlice, /\.chat-model-picker/);
  assert.match(trailingSlice, /font-size:\s*16px/);
});

test('Review Fix #2: NotesPage closes mobile sidebar drawer on note creation and PDF/reference opens', () => {
  const notesSrc = readWebFile('src/features/notes/NotesPage.tsx');
  assert.match(
    notesSrc,
    /handleCreateNote[\s\S]{0,900}closeMobileSidebar\(\)/,
  );
  assert.match(
    notesSrc,
    /handleCreateUniversityItemNote[\s\S]{0,950}closeMobileSidebar\(\)/,
  );
  assert.match(
    notesSrc,
    /handleViewPdf[\s\S]{0,300}closeMobileSidebar\(\)/,
  );
  assert.match(
    notesSrc,
    /handleOpenNoteSplit[\s\S]{0,300}closeMobileSidebar\(\)/,
  );
});

test('Review Fix #3: 360px Calendar dialog header, University schedule filters, and Notes toolbar/find-bar prevent clipping and overflow', () => {
  const css = readWebFile('src/styles.css');
  assert.match(
    css,
    /\.uni-calendar-filters\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/s,
  );
  assert.match(
    css,
    /\.calendar-dialog\s+\.dialog-header\s*\{[^}]*flex-wrap:\s*wrap/s,
  );
  assert.match(
    css,
    /\.notes-find-row\s*\{[^}]*flex-wrap:\s*wrap/s,
  );
  assert.match(
    css,
    /\.notes-toolbar-right\s*\{[^}]*min-width:\s*0/s,
  );
});

test('Task 90: mobile chat presentation is Sidecar-only and never persists float/studio modes', () => {
  const appSrc = readWebFile('src/App.tsx');
  assert.match(
    appSrc,
    /resolveEffectiveDesktopChatMode\(\s*desktopChatMode,\s*isMobileViewport,?\s*\)/,
  );
  assert.match(
    appSrc,
    /resolveChatShortcutForViewport\(\s*event,\s*isMobileViewport,?\s*\)/,
  );
  assert.match(
    appSrc,
    /const handleSelectDesktopChatMode = useCallback\([\s\S]{0,180}?if \(isMobileViewport\) return;/,
  );
  assert.match(
    appSrc,
    /const handleToggleChatStudio = useCallback\(\(\) => \{[\s\S]{0,120}?if \(isMobileViewport\) return;/,
  );
  assert.match(appSrc, /if \(isMobileViewport \|\| !profile\) return;/);
  assert.match(
    appSrc,
    /<ChatSidebar\s+isOpen=\{true\}[\s\S]{0,900}?mode="sidecar"[\s\S]{0,900}?isMobile/,
  );
  assert.match(appSrc, /mode=\{effectiveDesktopChatMode\}/);
  assert.match(appSrc, /isFullscreen=\{effectiveDesktopChatMode === 'studio'\}/);
  assert.match(
    appSrc,
    /<LearnWorkspace[\s\S]*?desktopChatMode=\{effectiveDesktopChatMode\}/,
  );

  const sidebarSrc = readWebFile('src/features/chat/ChatSidebar.tsx');
  assert.match(sidebarSrc, /isMobile\?: boolean;/);
  assert.match(sidebarSrc, /resolveEffectiveDesktopChatMode\(/);
  assert.match(sidebarSrc, /\{onSelectMode && !isMobile && \(/);
  assert.match(sidebarSrc, /\{!onSelectMode && !isMobile && \(/);
});

test('Task 90: full-screen mobile chat drawer fills the pager card with visual-viewport flex sizing and safe-area padding', () => {
  const pagerSrc = readWebFile('src/shared/components/MobileDepthPager.tsx');
  assert.match(pagerSrc, /data-mobile-page=\{page\.id\}/);

  const css = readWebFile('src/styles.css');
  assert.match(
    css,
    /\.mobile-depth-card\.is-fullpage\[data-mobile-page='ai'\]\s*\{[^}]*overflow:\s*hidden/s,
  );
  assert.match(
    css,
    /\.mobile-depth-card\.is-fullpage \.chat-sidebar-drawer\s*\{[^}]*position:\s*static[^}]*width:\s*100%[^}]*height:\s*100%[^}]*min-height:\s*0/s,
  );
  assert.match(
    css,
    /\.chat-sidebar-header\s*\{[^}]*flex-shrink:\s*0/s,
  );
  assert.match(
    css,
    /@media\s*\(max-width:\s*767px\)[\s\S]*?\.chat-sidebar-composer\s*\{[^}]*flex-shrink:\s*0[^}]*padding:[^;]*env\(safe-area-inset-bottom\)/s,
  );
  assert.match(
    css,
    /@media\s*\(max-width:\s*767px\)[\s\S]*?\.chat-sidebar-drawer\s*\{[^}]*height:\s*var\(--app-height\)/s,
  );
  assert.doesNotMatch(css, /width:\s*100vw/);
  assert.doesNotMatch(css, /\.chat-sidebar-drawer\s*\{[^}]*height:\s*\d+px/s);
  assert.doesNotMatch(
    css,
    /\.chat-sidebar-drawer\s*\{[^}]*height:\s*calc\([^)]*\d+px/s,
  );

  const chatCss = readWebFile('src/styles/chat.css');
  const pagerCss = readWebFile('src/styles/mobile-pager.css');
  assert.doesNotMatch(chatCss, /100dvh\s*-\s*\d+px/);
  assert.doesNotMatch(pagerCss, /100dvh\s*-\s*\d+px/);
  assert.doesNotMatch(chatCss, /width:\s*100vw/);
  assert.doesNotMatch(pagerCss, /width:\s*100vw/);
});

test('Mobile depth pager opens a swipe-up page pill with icon shortcuts for all 7 pages', () => {
  const pagerSrc = readWebFile('src/shared/components/MobileDepthPager.tsx');
  assert.match(pagerSrc, /mobile-page-pill/);
  assert.match(pagerSrc, /MOBILE_DEPTH_PAGES\.map\(\(page, index\)/);
  assert.match(pagerSrc, /setIsPagePillOpen\(true\)/);
  assert.match(pagerSrc, /isUpwardBottomEdgeSwipe/);
  assert.match(pagerSrc, /setIsPagePillOpen\(false\)/);
});

test('Task 90: mobile chat overflow regression guard rejects stale chat-sidebar pager selector', () => {
  const pagerCss = readWebFile('src/styles/mobile-pager.css');
  assert.doesNotMatch(pagerCss, /\.mobile-depth-card\.is-fullpage \.chat-sidebar\s*\{/);
  assert.match(pagerCss, /\.mobile-depth-card\.is-fullpage \.chat-sidebar-drawer\s*\{/);
});

test('Review Fix #4: App closes mobile ChatSidebar when opening a cited note on narrow viewports', () => {
  const appSrc = readWebFile('src/App.tsx');
  assert.match(
    appSrc,
    /onOpenNote=\{\(noteId\)\s*=>\s*\{[\s\S]{0,220}window\.innerWidth\s*<\s*768[\s\S]{0,80}setIsChatOpen\(false\)/,
  );
});

test('Review Fix #5: long titles, quiz chips, session metadata, calendar manager items, and Account URLs wrap or ellipsize safely', () => {
  const css = readWebFile('src/styles.css');
  assert.match(
    css,
    /\.uni-course-title-block\s*>\s*div\s*\{[^}]*min-width:\s*0[^}]*overflow-wrap:\s*anywhere/s,
  );
  assert.match(
    css,
    /\.quiz-chip\s*>\s*span:first-child\s*\{[^}]*min-width:\s*0[^}]*text-overflow:\s*ellipsis/s,
  );
  assert.match(
    css,
    /\.mcp-connect-url[\s\S]{0,160}overflow-wrap:\s*anywhere/s,
  );
  assert.match(
    css,
    /\.calendar-manager-item\s*\{[^}]*max-width:\s*100%/s,
  );
});

test('Review Fix #6: useVisualViewport resets baseline on orientationchange and mobile dialogs use var(--app-height)', () => {
  const hookSrc = readWebFile('src/shared/hooks/useVisualViewport.ts');
  assert.match(hookSrc, /orientationchange/);
  assert.match(hookSrc, /Math\.abs\(window\.innerHeight\s*-\s*currentVisualHeight\)\s*<=\s*20/);

  const css = readWebFile('src/styles.css');
  assert.match(
    css,
    /\.atrium-dialog\s*\{[^}]*max-height:\s*calc\(var\(--app-height\)\s*\*\s*0\.9\)/s,
  );
  assert.match(
    css,
    /\.mobile-action-sheet\s*\{[^}]*max-height:\s*calc\(var\(--app-height\)\s*\*\s*0\.85\)/s,
  );
});

test('Review Fix #7: attachClosedByFallback uses pointerdown + click and ref-stabilized close handler to avoid iOS ghost clicks', () => {
  const dismissSrc = readWebFile('src/shared/lib/dialogDismiss.ts');
  assert.match(dismissSrc, /addEventListener\('click'/);
  assert.doesNotMatch(dismissSrc, /addEventListener\('pointerup'/);
  assert.match(dismissSrc, /event\.target\s*!==\s*dialog/);

  const dialogHookSrc = readWebFile('src/shared/hooks/useNativeDialog.ts');
  assert.match(dialogHookSrc, /onCloseRef/);
  const sheetSrc = readWebFile('src/shared/components/MobileActionSheet.tsx');
  assert.match(sheetSrc, /useNativeDialog\(/);
});

test('Review Fix #8: Notes formatting buttons prevent mousedown focus steal so mobile keyboard stays open', () => {
  const notesSrc = readWebFile('src/features/notes/NotesPage.tsx');
  assert.match(notesSrc, /notes-fmt-btn[\s\S]{0,200}onMouseDown=\{\(e\)\s*=>\s*e\.preventDefault\(\)\}/);
});

test('Polish: University course description wraps long URLs and mobile lecture items have generous vertical spacing and line-height', () => {
  const css = readWebFile('src/styles.css');
  assert.match(
    css,
    /\.uni-detail-description\s*\{[^}]*overflow-wrap:\s*anywhere[^}]*word-break:\s*break-word/s,
  );
  assert.match(
    css,
    /@media\s*\(max-width:\s*767px\)[\s\S]*?\.uni-item-row\s*\{[^}]*padding:\s*var\(--space-5\)\s+0[^}]*gap:\s*var\(--space-4\)/s,
  );
  assert.match(
    css,
    /@media\s*\(max-width:\s*767px\)[\s\S]*?\.uni-item-main\s*\{[^}]*gap:\s*var\(--space-3\)/s,
  );
  assert.match(
    css,
    /@media\s*\(max-width:\s*767px\)[\s\S]*?\.uni-item-theme[\s\S]*?line-height:\s*1\.65/s,
  );
});

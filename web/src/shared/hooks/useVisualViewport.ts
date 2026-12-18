import { useEffect, useState } from 'react';
import {
  MOBILE_VIEWPORT_MEDIA_QUERY,
  computeVisualViewportState,
  isEditableElement,
} from '../lib/mobileViewport';

const MOBILE_QUERY = MOBILE_VIEWPORT_MEDIA_QUERY;

export function useVisualViewport(): { isKeyboardOpen: boolean } {
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    const mq = window.matchMedia(MOBILE_QUERY);
    const vv = window.visualViewport;
    let baselineHeight = Math.max(window.innerHeight, vv?.height ?? 0);

    const sync = () => {
      const isMobile = mq.matches;
      if (!isMobile) {
        document.documentElement.style.removeProperty('--app-height');
        setIsKeyboardOpen(false);
        return;
      }

      const active = document.activeElement as HTMLElement | null;
      const activeEditable = isEditableElement(active);
      const currentVisualHeight = vv?.height ?? window.innerHeight;

      if (
        !activeEditable &&
        Math.abs(window.innerHeight - currentVisualHeight) <= 20
      ) {
        baselineHeight = Math.max(window.innerHeight, currentVisualHeight);
      } else if (!activeEditable && currentVisualHeight > baselineHeight) {
        baselineHeight = currentVisualHeight;
      }

      const layoutHeight = Math.max(window.innerHeight, baselineHeight);
      const next = computeVisualViewportState({
        layoutHeight,
        visualHeight: currentVisualHeight,
        isMobile,
        activeElementEditable: activeEditable,
      });

      if (next.appHeightPx !== null) {
        document.documentElement.style.setProperty(
          '--app-height',
          `${next.appHeightPx}px`,
        );
      } else {
        document.documentElement.style.removeProperty('--app-height');
      }

      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }

      setIsKeyboardOpen(next.isKeyboardOpen);
    };

    const handleOrientationOrResize = () => {
      const currentVisualHeight =
        window.visualViewport?.height ?? window.innerHeight;
      if (
        !isEditableElement(document.activeElement) ||
        Math.abs(window.innerHeight - currentVisualHeight) <= 20
      ) {
        baselineHeight = Math.max(window.innerHeight, currentVisualHeight);
      }
      sync();
    };

    sync();

    mq.addEventListener('change', handleOrientationOrResize);
    window.addEventListener('resize', handleOrientationOrResize);
    window.addEventListener('orientationchange', handleOrientationOrResize);
    window.addEventListener('focusin', sync);
    window.addEventListener('focusout', sync);
    vv?.addEventListener('resize', sync);
    vv?.addEventListener('scroll', sync);

    return () => {
      mq.removeEventListener('change', handleOrientationOrResize);
      window.removeEventListener('resize', handleOrientationOrResize);
      window.removeEventListener('orientationchange', handleOrientationOrResize);
      window.removeEventListener('focusin', sync);
      window.removeEventListener('focusout', sync);
      vv?.removeEventListener('resize', sync);
      vv?.removeEventListener('scroll', sync);
      document.documentElement.style.removeProperty('--app-height');
    };
  }, []);

  return { isKeyboardOpen };
}

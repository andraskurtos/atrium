import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';

const ANIMATION_MS = 380;

interface NotesToolbarCollapseProps {
  collapsed: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * Width/height collapse for notes-toolbar groups.
 *
 * The inner content is measured and its layout size is locked for the duration
 * of the transition, so flex wrapping into multiple rows never reflows
 * mid-animation (which caused flashing / height jumps).
 */
export function NotesToolbarCollapse({
  collapsed,
  className,
  children,
}: NotesToolbarCollapseProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const prevCollapsedRef = useRef<boolean | null>(null);
  const timerRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const inner = innerRef.current;
    if (!wrap || !inner) return;

    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const finish = (hidden: boolean) => {
      clearTimer();
      wrap.classList.remove('is-animating', 'is-measuring');
      wrap.style.maxWidth = '';
      wrap.style.maxHeight = '';
      inner.style.width = '';
      inner.style.height = '';
      wrap.classList.toggle('is-hidden', hidden);
      wrap.classList.toggle('is-gone', hidden);
    };

    if (prevCollapsedRef.current === null) {
      prevCollapsedRef.current = collapsed;
      wrap.classList.toggle('is-hidden', collapsed);
      wrap.classList.toggle('is-gone', collapsed);
      return;
    }

    if (prevCollapsedRef.current === collapsed) return;
    prevCollapsedRef.current = collapsed;
    clearTimer();
    wrap.classList.remove('is-animating', 'is-measuring');

    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reduced) {
      finish(collapsed);
      return;
    }

    if (collapsed) {
      const rect = inner.getBoundingClientRect();
      if (!rect.width && !rect.height) {
        finish(true);
        return;
      }
      inner.style.width = `${rect.width}px`;
      inner.style.height = `${rect.height}px`;
      wrap.style.maxWidth = `${rect.width}px`;
      wrap.style.maxHeight = `${rect.height}px`;
      wrap.classList.remove('is-gone', 'is-hidden');
      void wrap.offsetWidth;
      wrap.classList.add('is-animating');
      wrap.style.maxWidth = '0px';
      wrap.style.maxHeight = '0px';
      wrap.classList.add('is-hidden');
      timerRef.current = window.setTimeout(() => finish(true), ANIMATION_MS + 40);
    } else {
      // Measure the natural expanded size, then animate from zero to it.
      wrap.classList.remove('is-gone', 'is-hidden', 'is-animating');
      wrap.classList.add('is-measuring');
      wrap.style.maxWidth = '';
      wrap.style.maxHeight = '';
      inner.style.width = '';
      inner.style.height = '';
      const rect = inner.getBoundingClientRect();
      wrap.classList.remove('is-measuring');

      wrap.style.maxWidth = '0px';
      wrap.style.maxHeight = '0px';
      wrap.classList.add('is-hidden');
      inner.style.width = `${rect.width}px`;
      inner.style.height = `${rect.height}px`;
      void wrap.offsetWidth;
      wrap.classList.add('is-animating');
      wrap.style.maxWidth = `${rect.width}px`;
      wrap.style.maxHeight = `${rect.height}px`;
      wrap.classList.remove('is-hidden');
      timerRef.current = window.setTimeout(() => finish(false), ANIMATION_MS + 40);
    }
  }, [collapsed]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  return (
    <div
      ref={wrapRef}
      className={`notes-toolbar-collapse${className ? ` ${className}` : ''}`}
    >
      <div ref={innerRef} className="notes-toolbar-collapse-inner">
        {children}
      </div>
    </div>
  );
}

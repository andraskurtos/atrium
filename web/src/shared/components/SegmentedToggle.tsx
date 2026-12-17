import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';

export interface SegmentedToggleOption<T extends string> {
  id: T;
  label: ReactNode;
  domId?: string;
  title?: string;
  disabled?: boolean;
  tone?: string;
}

interface SegmentedToggleProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: readonly SegmentedToggleOption<T>[];
  ariaLabel: string;
  className?: string;
  columns?: number;
  groupRole?: 'group' | 'radiogroup' | 'tablist';
  optionRole?: 'button' | 'radio' | 'tab';
}

interface ThumbRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Shared Botanical Paper segmented toggle: a rail pill with a measured sliding
 * thumb and a tactile squash on change. Used for every segmented control so
 * the motion and look stay consistent across the app.
 */
export function SegmentedToggle<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
  className,
  columns,
  groupRole = 'group',
  optionRole = 'button',
}: SegmentedToggleProps<T>) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Partial<Record<T, HTMLButtonElement | null>>>({});
  const valueRef = useRef(value);
  valueRef.current = value;
  const measureRef = useRef<() => void>(() => {});
  const prevValueRef = useRef<T>(value);
  const [thumb, setThumb] = useState<ThumbRect | null>(null);
  const [squashing, setSquashing] = useState(false);

  measureRef.current = () => {
    const root = rootRef.current;
    const activeBtn = btnRefs.current[valueRef.current];
    if (!root || !activeBtn) {
      setThumb(null);
      return;
    }
    const next: ThumbRect = {
      left: activeBtn.offsetLeft,
      top: activeBtn.offsetTop,
      width: activeBtn.offsetWidth,
      height: activeBtn.offsetHeight,
    };
    setThumb((prev) => {
      if (
        prev &&
        prev.left === next.left &&
        prev.top === next.top &&
        prev.width === next.width &&
        prev.height === next.height
      ) {
        return prev;
      }
      return next;
    });
  };

  useLayoutEffect(() => {
    measureRef.current();
    if (prevValueRef.current !== value && btnRefs.current[value]) {
      prevValueRef.current = value;
      setSquashing(true);
      const timer = window.setTimeout(() => setSquashing(false), 300);
      return () => window.clearTimeout(timer);
    }
    prevValueRef.current = value;
    return undefined;
  }, [value]);

  useEffect(() => {
    measureRef.current();
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measureRef.current());
    ro.observe(root);
    for (const option of options) {
      const btn = btnRefs.current[option.id];
      if (btn) ro.observe(btn);
    }
    const onResize = () => measureRef.current();
    window.addEventListener('resize', onResize);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [options.length]);

  const activeOption = options.find((option) => option.id === value);
  const rootClass = `seg-toggle${columns ? ' seg-toggle--block' : ''}${className ? ` ${className}` : ''}`;
  const rootStyle = columns
    ? ({ '--seg-cols': columns } as CSSProperties)
    : undefined;

  return (
    <div
      ref={rootRef}
      className={rootClass}
      style={rootStyle}
      role={groupRole}
      aria-label={ariaLabel}
    >
      {thumb && (
        <span
          className={`seg-toggle-thumb${activeOption?.tone ? ` is-${activeOption.tone}` : ''}${squashing ? ' is-squashing' : ''}`}
          style={{
            transform: `translate(${thumb.left}px, ${thumb.top}px)`,
            width: `${thumb.width}px`,
            height: `${thumb.height}px`,
          }}
          aria-hidden="true"
        />
      )}
      {options.map((option) => {
        const active = option.id === value;
        return (
          <button
            key={option.id}
            ref={(el) => {
              btnRefs.current[option.id] = el;
            }}
            id={option.domId}
            type="button"
            role={optionRole === 'button' ? undefined : optionRole}
            aria-pressed={optionRole === 'button' ? active : undefined}
            aria-checked={optionRole === 'radio' ? active : undefined}
            aria-selected={optionRole === 'tab' ? active : undefined}
            title={option.title}
            disabled={option.disabled}
            className={`seg-toggle-btn${active ? ' is-active' : ''}${option.tone ? ` is-${option.tone}` : ''}`}
            onClick={() => {
              if (!option.disabled && option.id !== value) onChange(option.id);
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

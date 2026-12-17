import { useEffect, useRef, type DependencyList } from 'react';

export type ScopedLoadCallback<T> = (value: T) => void;

export interface UseScopedLoadOptions<T> {
  /** Runs when the effect starts (before the promise starts). */
  onStart?: () => void;
  /** Loads the scoped resource. Ignored while `enabled` is false. */
  load: () => Promise<T>;
  /** Called with the resolved value while the effect is still active. */
  onSuccess: ScopedLoadCallback<T>;
  /** Called with the rejection reason while the effect is still active. */
  onError?: (error: unknown) => void;
  /** Called after success or error, only while the effect is still active. */
  onSettled?: () => void;
  /** Called whenever the effect runs with `enabled` false. */
  onDisabled?: () => void;
  /** Whether the load should run for the current dependency values. */
  enabled?: boolean;
  /** Effect dependencies; changing them reloads and cancels the previous load. */
  deps: DependencyList;
}

/**
 * Cancellation-aware load effect: ignores late resolutions/rejections after the
 * dependencies change or the component unmounts.
 */
export function useScopedLoad<T>({
  onStart,
  load,
  onSuccess,
  onError,
  onSettled,
  onDisabled,
  enabled = true,
  deps,
}: UseScopedLoadOptions<T>): void {
  const onStartRef = useRef(onStart);
  onStartRef.current = onStart;
  const loadRef = useRef(load);
  loadRef.current = load;
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;
  const onDisabledRef = useRef(onDisabled);
  onDisabledRef.current = onDisabled;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  useEffect(() => {
    if (!enabledRef.current) {
      onDisabledRef.current?.();
      return;
    }
    let active = true;
    onStartRef.current?.();
    void loadRef.current()
      .then((value) => {
        if (!active) return;
        onSuccessRef.current(value);
      })
      .catch((error: unknown) => {
        if (!active) return;
        onErrorRef.current?.(error);
      })
      .finally(() => {
        if (!active) return;
        onSettledRef.current?.();
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Justification: callers supply the dependency list dynamically through the deps prop, so it cannot be enumerated statically inside the hook; remove once callers inline their load effects or pass a statically known key/callback contract.
  }, [...deps]);
}

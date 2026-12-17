import { useCallback, useState } from 'react';

export interface UseConfirmTargetResult<T> {
  target: T | null;
  isConfirming: (candidate: T) => boolean;
  request: (candidate: T) => void;
  cancel: () => void;
  toggle: (candidate: T) => void;
}

/**
 * Owns the single pending confirm target shared by inline confirmations or
 * per-row delete flows, replacing per-list pending-delete state.
 */
export function useConfirmTarget<T>(): UseConfirmTargetResult<T> {
  const [target, setTarget] = useState<T | null>(null);

  const isConfirming = useCallback(
    (candidate: T) => Object.is(target, candidate),
    [target],
  );
  const request = useCallback((candidate: T) => setTarget(candidate), []);
  const cancel = useCallback(() => setTarget(null), []);
  const toggle = useCallback(
    (candidate: T) =>
      setTarget((prev) => (Object.is(prev, candidate) ? null : candidate)),
    [],
  );

  return { target, isConfirming, request, cancel, toggle };
}

import { useCallback, useRef, useState } from 'react';

export interface UseBusyIdsResult {
  isBusy: (id: string) => boolean;
  run: <T>(
    id: string,
    action: () => Promise<T>,
  ) => Promise<T | undefined>;
}

/**
 * Owns per-id in-flight guards for save and delete handlers. Re-entrant calls
 * for an id that is already running are ignored; the busy flag is cleared when
 * the action settles either way.
 */
export function useBusyIds(): UseBusyIdsResult {
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});
  const busyIdsRef = useRef<Record<string, boolean>>({});

  const setBusy = useCallback((id: string, busy: boolean) => {
    if (busy) {
      busyIdsRef.current = { ...busyIdsRef.current, [id]: true };
      setBusyIds((prev) => ({ ...prev, [id]: true }));
      return;
    }
    const nextRef = { ...busyIdsRef.current };
    delete nextRef[id];
    busyIdsRef.current = nextRef;
    setBusyIds((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const isBusy = useCallback(
    (id: string) => Boolean(busyIds[id]),
    [busyIds],
  );

  const run = useCallback(
    async <T,>(id: string, action: () => Promise<T>): Promise<T | undefined> => {
      if (busyIdsRef.current[id]) return undefined;
      setBusy(id, true);
      try {
        return await action();
      } finally {
        setBusy(id, false);
      }
    },
    [setBusy],
  );

  return { isBusy, run };
}

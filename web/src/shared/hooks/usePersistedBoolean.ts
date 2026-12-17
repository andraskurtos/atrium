import { useCallback, useState } from 'react';
import {
  readStoredBoolean,
  writeStoredBoolean,
  type BooleanStorage,
} from '../lib/persistedBoolean.ts';

export interface UsePersistedBooleanOptions {
  /** Skip reading the stored value on mount; toggles still persist. */
  ignoreStoredValue?: boolean;
}

function getBrowserStorage(): BooleanStorage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function resolveInitialValue(initialValue: boolean | (() => boolean)): boolean {
  return typeof initialValue === 'function' ? initialValue() : initialValue;
}

/**
 * Boolean state persisted to localStorage under a key.
 * Returns `[value, toggle, setValue]`; `toggle` writes the new value to storage,
 * while `setValue` updates state only (for transient UI close paths).
 */
export function usePersistedBoolean(
  storageKey: string,
  initialValue: boolean | (() => boolean),
  options: UsePersistedBooleanOptions = {},
): [boolean, () => void, (next: boolean) => void] {
  const [value, setValue] = useState<boolean>(() => {
    const fallback = resolveInitialValue(initialValue);
    if (options.ignoreStoredValue) return fallback;
    return readStoredBoolean(getBrowserStorage(), storageKey, fallback);
  });

  const toggle = useCallback(() => {
    setValue((prev) => {
      const next = !prev;
      writeStoredBoolean(getBrowserStorage(), storageKey, next);
      return next;
    });
  }, [storageKey]);

  return [value, toggle, setValue];
}

export interface BooleanStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Read a boolean preference stored as the string `'true'`/`'false'`. */
export function readStoredBoolean(
  storage: BooleanStorage | null | undefined,
  key: string,
  fallback: boolean,
): boolean {
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    return raw === null ? fallback : raw === 'true';
  } catch {
    return fallback;
  }
}

/** Persist a boolean preference, ignoring storage errors in restricted contexts. */
export function writeStoredBoolean(
  storage: BooleanStorage | null | undefined,
  key: string,
  value: boolean,
): void {
  if (!storage) return;
  try {
    storage.setItem(key, String(value));
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

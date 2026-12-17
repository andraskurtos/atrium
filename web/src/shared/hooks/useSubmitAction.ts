import { useCallback, useState, type Dispatch, type SetStateAction } from 'react';
import { errorMessage } from '../lib/errorMessage';

export interface UseSubmitActionResult {
  saving: boolean;
  error: string | null;
  setError: Dispatch<SetStateAction<string | null>>;
  clearError: () => void;
  run: <T>(
    action: () => Promise<T>,
    fallback: string,
  ) => Promise<T | undefined>;
}

/**
 * Owns saving/error state around an async submit action. Clears the error and
 * sets saving while the action runs, stores the normalized error message when
 * the action rejects, and always clears saving afterwards.
 */
export function useSubmitAction(): UseSubmitActionResult {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clearError = useCallback(() => setError(null), []);

  const run = useCallback(
    async <T,>(
      action: () => Promise<T>,
      fallback: string,
    ): Promise<T | undefined> => {
      setError(null);
      setSaving(true);
      try {
        return await action();
      } catch (err) {
        setError(errorMessage(err, fallback));
        return undefined;
      } finally {
        setSaving(false);
      }
    },
    [],
  );

  return { saving, error, setError, clearError, run };
}

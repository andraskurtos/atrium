/**
 * Normalizes an unknown thrown value to a user-facing message, falling back to
 * the caller-provided string when the thrown value is not an Error.
 */
export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function errorStatus(err: unknown): number | null {
  if (err && typeof err === 'object' && 'status' in err) {
    const status = err.status;
    if (typeof status === 'number') return status;
  }
  return null;
}

/**
 * True when a failed request should fall back to the local mirror: network
 * failures (no HTTP status) and auth/upstream-unavailable statuses.
 */
export function isOfflineFallbackError(err: unknown): boolean {
  const status = errorStatus(err);
  if (status === null) return true;
  return status === 401 || status === 502 || status === 503 || status === 504;
}

export interface ReadThroughInput<T> {
  fetchOnline: () => Promise<T>;
  readMirror: () => Promise<T>;
  saveMirror?: (value: T) => Promise<void>;
  preferMirror?: boolean;
  shouldFallback?: (err: unknown) => boolean;
}

/**
 * Reads fresh server data while online, persisting it to the mirror; falls
 * back to the mirror when the server is unreachable or auth cannot refresh.
 */
export async function readThroughMirror<T>(input: ReadThroughInput<T>): Promise<T> {
  if (input.preferMirror) {
    return input.readMirror();
  }
  try {
    const fresh = await input.fetchOnline();
    if (input.saveMirror) {
      try {
        await input.saveMirror(fresh);
      } catch {
        // Mirror persistence is best-effort and must never break online reads.
      }
    }
    return fresh;
  } catch (err) {
    const shouldFallback = input.shouldFallback ?? isOfflineFallbackError;
    if (!shouldFallback(err)) throw err;
    return input.readMirror();
  }
}

export interface PopulateNoteDetailsInput<TDetail> {
  summaries: Array<{ id: string }>;
  fetchNote: (id: string) => Promise<TDetail>;
  saveNote: (detail: TDetail) => Promise<void>;
  concurrency?: number;
}

export interface PopulateNoteDetailsResult {
  saved: number;
  failed: number;
}

/**
 * Fetches full note details for mirrored summaries with bounded concurrency so
 * content is readable offline. Individual failures are skipped.
 */
export async function populateNoteDetails<TDetail>(
  input: PopulateNoteDetailsInput<TDetail>,
): Promise<PopulateNoteDetailsResult> {
  const summaries = input.summaries;
  if (summaries.length === 0) return { saved: 0, failed: 0 };
  const concurrency = Math.max(1, Math.min(input.concurrency ?? 4, summaries.length));
  let nextIndex = 0;
  let saved = 0;
  let failed = 0;

  async function worker(): Promise<void> {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= summaries.length) return;
      const summary = summaries[index];
      try {
        const detail = await input.fetchNote(summary.id);
        await input.saveNote(detail);
        saved += 1;
      } catch {
        failed += 1;
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return { saved, failed };
}

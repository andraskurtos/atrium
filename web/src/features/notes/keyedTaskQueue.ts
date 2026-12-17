export interface KeyedTaskQueue {
  /**
   * Chains `task` after any pending task for `key`. A failed predecessor does
   * not prevent `task` from running, and the returned promise rejects only if
   * `task` itself fails.
   */
  enqueue(key: string, task: () => Promise<void>): Promise<void>;
  /** Resolves once the current task for `key` settles, swallowing failures. */
  waitFor(key: string): Promise<void>;
  hasPending(key: string): boolean;
  pendingCount(): number;
}

export function createKeyedTaskQueue(): KeyedTaskQueue {
  const pending = new Map<string, Promise<void>>();

  const enqueue = (key: string, task: () => Promise<void>): Promise<void> => {
    const previous = pending.get(key) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(task);
    pending.set(key, next);

    const settle = () => {
      if (pending.get(key) === next) {
        pending.delete(key);
      }
    };
    return next.then(
      () => {
        settle();
      },
      (err: unknown) => {
        settle();
        throw err;
      },
    );
  };

  const waitFor = (key: string): Promise<void> => {
    const current = pending.get(key);
    return current ? current.catch(() => undefined) : Promise.resolve();
  };

  return {
    enqueue,
    waitFor,
    hasPending: (key) => pending.has(key),
    pendingCount: () => pending.size,
  };
}

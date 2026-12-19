import {
  OFFLINE_STORE_NAMES,
  type OfflineStorageAdapter,
  type OfflineStorageFactory,
  type OfflineStoreName,
} from './types.ts';

type StoreBuckets = Map<string, unknown>;

function createBuckets(): Record<OfflineStoreName, StoreBuckets> {
  return {
    notes: new Map(),
    noteFolders: new Map(),
    calendars: new Map(),
    calendarEvents: new Map(),
    metadata: new Map(),
    outbox: new Map(),
  };
}

function cloneValue<T>(value: T): T {
  return structuredClone(value);
}

/**
 * In-memory storage factory mirroring the per-user partitioning contract of
 * the IndexedDB adapter. Used by Node tests (and as a non-persistent fallback
 * when IndexedDB is unavailable).
 */
export function createInMemoryStorageFactory(): OfflineStorageFactory {
  const partitions = new Map<string, Record<OfflineStoreName, StoreBuckets>>();

  const open = (userId: string): OfflineStorageAdapter => {
    let stores = partitions.get(userId);
    if (!stores) {
      stores = createBuckets();
      partitions.set(userId, stores);
    }
    const partition = stores;

    return {
      getAll<T>(store: OfflineStoreName): Promise<T[]> {
        return Promise.resolve(
          Array.from(partition[store].values()).map((value) => cloneValue(value as T)),
        );
      },
      get<T>(store: OfflineStoreName, key: string): Promise<T | null> {
        if (!partition[store].has(key)) return Promise.resolve(null);
        return Promise.resolve(cloneValue(partition[store].get(key) as T));
      },
      put<T>(store: OfflineStoreName, key: string, value: T): Promise<void> {
        partition[store].set(key, cloneValue(value));
        return Promise.resolve();
      },
      delete(store: OfflineStoreName, key: string): Promise<void> {
        partition[store].delete(key);
        return Promise.resolve();
      },
      clearStore(store: OfflineStoreName): Promise<void> {
        partition[store].clear();
        return Promise.resolve();
      },
      clear(): Promise<void> {
        for (const name of OFFLINE_STORE_NAMES) {
          partition[name].clear();
        }
        return Promise.resolve();
      },
    };
  };

  return { open };
}

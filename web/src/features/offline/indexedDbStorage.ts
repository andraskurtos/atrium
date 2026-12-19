import {
  OFFLINE_STORE_NAMES,
  type OfflineStorageAdapter,
  type OfflineStorageFactory,
  type OfflineStoreName,
} from './types.ts';

const DB_PREFIX = 'atrium-offline:';
const DB_VERSION = 1;

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

/**
 * Thin IndexedDB adapter: one database per user id (`atrium-offline:<userId>`)
 * with object stores mirroring OFFLINE_STORE_NAMES. No branching logic lives
 * here; all behaviour is in repository.ts and the pure sync modules.
 */
export function createIndexedDbStorageFactory(idb: IDBFactory): OfflineStorageFactory {
  return {
    open(userId: string): OfflineStorageAdapter {
      let dbPromise: Promise<IDBDatabase> | null = null;

      function openDb(): Promise<IDBDatabase> {
        if (dbPromise) return dbPromise;
        dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
          const request = idb.open(`${DB_PREFIX}${userId}`, DB_VERSION);
          request.onupgradeneeded = () => {
            const db = request.result;
            for (const storeName of OFFLINE_STORE_NAMES) {
              if (!db.objectStoreNames.contains(storeName)) {
                db.createObjectStore(storeName);
              }
            }
          };
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => {
            dbPromise = null;
            reject(request.error ?? new Error('Could not open offline database'));
          };
        });
        return dbPromise;
      }

      async function withStore<T>(
        storeName: OfflineStoreName,
        mode: IDBTransactionMode,
        action: (store: IDBObjectStore) => IDBRequest<T> | void,
      ): Promise<T | undefined> {
        const db = await openDb();
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const request = action(store);
        const result = request ? await requestToPromise(request) : undefined;
        await transactionDone(tx);
        return result;
      }

      return {
        async getAll<T>(store: OfflineStoreName): Promise<T[]> {
          const result = await withStore<T[]>(store, 'readonly', (objectStore) =>
            objectStore.getAll(),
          );
          return result ?? [];
        },
        async get<T>(store: OfflineStoreName, key: string): Promise<T | null> {
          const result = await withStore<T | undefined>(store, 'readonly', (objectStore) =>
            objectStore.get(key) as IDBRequest<T | undefined>,
          );
          return result ?? null;
        },
        async put<T>(store: OfflineStoreName, key: string, value: T): Promise<void> {
          await withStore(store, 'readwrite', (objectStore) => {
            objectStore.put(value, key);
          });
        },
        async delete(store: OfflineStoreName, key: string): Promise<void> {
          await withStore(store, 'readwrite', (objectStore) => {
            objectStore.delete(key);
          });
        },
        async clearStore(store: OfflineStoreName): Promise<void> {
          await withStore(store, 'readwrite', (objectStore) => {
            objectStore.clear();
          });
        },
        async clear(): Promise<void> {
          const db = await openDb();
          const tx = db.transaction([...OFFLINE_STORE_NAMES], 'readwrite');
          for (const storeName of OFFLINE_STORE_NAMES) {
            tx.objectStore(storeName).clear();
          }
          await transactionDone(tx);
        },
      };
    },
  };
}

import { useSyncExternalStore } from 'react';
import {
  getOfflineSyncStatusSnapshot,
  subscribeOfflineSyncStatus,
  type OfflineSyncStatus,
} from './runtime.ts';

/** Reactive view of pending/conflict/last-synced state from the offline runtime. */
export function useOfflineSyncStatus(): OfflineSyncStatus {
  return useSyncExternalStore(
    subscribeOfflineSyncStatus,
    getOfflineSyncStatusSnapshot,
    getOfflineSyncStatusSnapshot,
  );
}

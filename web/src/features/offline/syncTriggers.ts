export type SyncTriggerReason =
  | 'boot'
  | 'online'
  | 'visibility'
  | 'mutation'
  | 'manual';

export interface SyncTriggerOptions {
  runSync: (reason: SyncTriggerReason) => unknown;
  isOnline: () => boolean;
}

export interface SyncTriggerController {
  trigger(reason: SyncTriggerReason): Promise<boolean>;
  handleOnline(): Promise<boolean>;
  handleVisibilityChange(
    nextVisibilityState: string,
    previousVisibilityState: string | null,
  ): Promise<boolean>;
  handleLocalMutation(): Promise<boolean>;
  syncNow(): Promise<boolean>;
  lastReason(): SyncTriggerReason | null;
}

export function createSyncTriggerController(
  options: SyncTriggerOptions,
): SyncTriggerController {
  let lastTriggeredReason: SyncTriggerReason | null = null;

  async function trigger(reason: SyncTriggerReason): Promise<boolean> {
    if (reason !== 'manual' && !options.isOnline()) {
      return false;
    }
    lastTriggeredReason = reason;
    try {
      await options.runSync(reason);
    } catch {
      // Sync failures are owned by the engine's retry/backoff state.
    }
    return true;
  }

  return {
    trigger,
    handleOnline: () => trigger('online'),
    handleVisibilityChange(next, previous) {
      if (next === 'visible' && previous !== 'visible') {
        return trigger('visibility');
      }
      return Promise.resolve(false);
    },
    handleLocalMutation: () => trigger('mutation'),
    syncNow: () => trigger('manual'),
    lastReason: () => lastTriggeredReason,
  };
}

interface ListenerTarget {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

export interface SyncTriggerEnvironment {
  windowTarget: ListenerTarget;
  documentTarget: ListenerTarget & { readonly visibilityState: string };
}

/**
 * Thin DOM binding for the pure trigger controller: browser online events and
 * document visibility changing to visible. Returns an unsubscribe function.
 */
export function bindSyncTriggers(
  controller: SyncTriggerController,
  environment: SyncTriggerEnvironment,
): () => void {
  let previousVisibility = environment.documentTarget.visibilityState;
  const onOnline = () => {
    void controller.handleOnline();
  };
  const onVisibilityChange = () => {
    const next = environment.documentTarget.visibilityState;
    const previous = previousVisibility;
    previousVisibility = next;
    void controller.handleVisibilityChange(next, previous);
  };

  environment.windowTarget.addEventListener('online', onOnline);
  environment.documentTarget.addEventListener('visibilitychange', onVisibilityChange);

  return () => {
    environment.windowTarget.removeEventListener('online', onOnline);
    environment.documentTarget.removeEventListener(
      'visibilitychange',
      onVisibilityChange,
    );
  };
}

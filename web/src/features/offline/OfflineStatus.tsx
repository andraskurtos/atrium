import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { ApiState } from '../../types/atrium';
import {
  canUseOnlineFeature,
  featureAvailability,
  isOfflineForScope,
  type OfflineFeatureAvailability,
  type OfflineGatedFeature,
} from './offlineScope.ts';
import { isOfflineMirrorSession } from './runtime.ts';

export interface OfflineStatusValue {
  apiState: ApiState;
  offlineSession: boolean;
  isOffline: boolean;
  browserOnline: boolean;
  availability: (feature: OfflineGatedFeature) => OfflineFeatureAvailability;
  canUse: (feature: OfflineGatedFeature) => boolean;
}

const OfflineStatusContext = createContext<OfflineStatusValue | null>(null);

export interface OfflineStatusProviderProps {
  apiState: ApiState;
  offlineSession: boolean;
  children: ReactNode;
}

/**
 * Publishes the app's effective connectivity/offline scope so feature
 * components can gate online-only actions consistently and re-enable them
 * when health recovers (no reload needed).
 */
export function OfflineStatusProvider({
  apiState,
  offlineSession,
  children,
}: OfflineStatusProviderProps) {
  const [browserOnline, setBrowserOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  );

  useEffect(() => {
    const handleOnline = () => setBrowserOnline(true);
    const handleOffline = () => setBrowserOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const value = useMemo<OfflineStatusValue>(() => {
    const isOffline = isOfflineForScope(apiState, offlineSession, browserOnline);
    return {
      apiState,
      offlineSession,
      isOffline,
      browserOnline,
      availability: (feature) => featureAvailability(feature, isOffline),
      canUse: (feature) => canUseOnlineFeature(feature, isOffline),
    };
  }, [apiState, offlineSession, browserOnline]);

  return (
    <OfflineStatusContext.Provider value={value}>
      {children}
    </OfflineStatusContext.Provider>
  );
}

/** Reads the effective offline scope; falls back to runtime/browser hints. */
export function useOfflineStatus(): OfflineStatusValue {
  const context = useContext(OfflineStatusContext);
  if (context) return context;
  const offlineSession =
    typeof navigator !== 'undefined'
      ? isOfflineMirrorSession() || navigator.onLine === false
      : isOfflineMirrorSession();
  return {
    apiState: offlineSession ? 'offline' : 'ok',
    offlineSession,
    isOffline: offlineSession,
    browserOnline: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
    availability: (feature) => featureAvailability(feature, offlineSession),
    canUse: (feature) => canUseOnlineFeature(feature, offlineSession),
  };
}

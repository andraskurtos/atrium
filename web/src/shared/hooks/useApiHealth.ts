import { useCallback, useEffect, useState } from 'react';
import type { ApiState } from '../../types/atrium';
import { resolveApiPath } from '../apiBase';

interface HealthPayload {
  status?: string;
  database?: string;
}

const RETRY_INTERVAL_MS = 15_000;

function formatCheckedAt(): string {
  return new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date());
}

export const API_STATUS_LABELS: Record<ApiState, string> = {
  checking: 'Checking local API…',
  ok: 'API & Postgres connected',
  degraded: 'API online · Postgres unreachable',
  offline: 'API offline · Local preview mode',
};

export function useApiHealth() {
  const [apiState, setApiState] = useState<ApiState>('checking');
  const [lastChecked, setLastChecked] = useState<string>('--:--');

  const checkHealth = useCallback(
    (signal?: AbortSignal, options?: { showChecking?: boolean }) => {
      if (options?.showChecking !== false) {
        setApiState('checking');
      }

      fetch(resolveApiPath('/api/health'), { signal })
        .then(async (res) => {
          const data = (await res.json().catch(() => ({}))) as HealthPayload;
          if (res.ok && data.status === 'ok') {
            setApiState('ok');
          } else if (res.status === 503 && data.status === 'degraded') {
            setApiState('degraded');
          } else {
            setApiState('offline');
          }
          setLastChecked(formatCheckedAt());
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setApiState('offline');
          setLastChecked(formatCheckedAt());
        });
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    checkHealth(controller.signal);
    return () => controller.abort();
  }, [checkHealth]);

  useEffect(() => {
    const handleOnline = () => checkHealth(undefined, { showChecking: false });
    const handleOffline = () => {
      setApiState('offline');
      setLastChecked(formatCheckedAt());
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkHealth(undefined, { showChecking: false });
      }
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [checkHealth]);

  // While unhealthy (offline/degraded), retry in the background so gated
  // actions re-enable automatically when the server returns (without a reload
  // or online event). Healthy and initial `checking` states do not poll.
  useEffect(() => {
    if (apiState !== 'offline' && apiState !== 'degraded') return;
    const id = window.setInterval(() => {
      checkHealth(undefined, { showChecking: false });
    }, RETRY_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [apiState, checkHealth]);

  return {
    apiState,
    label: API_STATUS_LABELS[apiState],
    lastChecked,
    refresh: () => checkHealth(),
  };
}

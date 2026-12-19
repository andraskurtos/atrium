import type { AccountPreferences, UserProfile } from '../../types/atrium';

export interface AuthSessionLike {
  accessToken: string;
  refreshToken?: string;
  expiresAt: string;
  user: UserProfile;
  preferences: AccountPreferences;
}

export type AuthRefreshOutcome = 'refreshed' | 'rejected' | 'unreachable';

export interface AuthTokenStrategy {
  getAccessToken(): string | null;
  setAccessToken(token: string | null): void;
  refresh(): Promise<boolean>;
  /**
   * Detailed refresh result so callers can distinguish a definite session
   * rejection from an unreachable server without changing `refresh()` call sites.
   */
  refreshWithOutcome?(): Promise<AuthRefreshOutcome>;
  logout(): Promise<void>;
  /** Optional sign-in endpoint override (native clients use /api/auth/native/login). */
  loginPath?: string;
  /** Optional post-login hook (native clients persist the rotating refresh token). */
  onSessionEstablished?(session: AuthSessionLike): Promise<void> | void;
}

export function isAuthRejectionStatus(status: number): boolean {
  return status === 401 || status === 403;
}

export type AuthFetchFn = (input: string, init?: RequestInit) => Promise<Response>;

// Web cookie strategy: access token is held in module memory only (never
// localStorage); refresh relies on the HttpOnly refresh cookie plus CSRF header.
export function createWebCookieAuthStrategy(
  fetchImpl: AuthFetchFn = (input, init) => fetch(input, init),
): AuthTokenStrategy {
  let accessToken: string | null = null;

  async function refreshWithOutcome(): Promise<AuthRefreshOutcome> {
    let res: Response;
    try {
      res = await fetchImpl('/api/auth/refresh', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'X-Atrium-CSRF': '1',
        },
      });
    } catch {
      // Offline/unreachable: keep the in-memory token for a later retry.
      return 'unreachable';
    }
    if (!res.ok) {
      if (isAuthRejectionStatus(res.status)) {
        accessToken = null;
        return 'rejected';
      }
      return 'unreachable';
    }
    try {
      const data = (await res.json()) as { accessToken?: unknown };
      if (typeof data.accessToken !== 'string' || !data.accessToken) {
        accessToken = null;
        return 'rejected';
      }
      accessToken = data.accessToken;
      return 'refreshed';
    } catch {
      return 'unreachable';
    }
  }

  return {
    getAccessToken() {
      return accessToken;
    },
    setAccessToken(token) {
      accessToken = token;
    },
    async refresh() {
      return (await refreshWithOutcome()) === 'refreshed';
    },
    refreshWithOutcome,
    async logout() {
      try {
        await fetchImpl('/api/auth/logout', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'X-Atrium-CSRF': '1',
          },
        });
      } finally {
        accessToken = null;
      }
    },
  };
}

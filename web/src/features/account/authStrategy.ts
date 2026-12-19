import type { AccountPreferences, UserProfile } from '../../types/atrium';

export interface AuthSessionLike {
  accessToken: string;
  refreshToken?: string;
  expiresAt: string;
  user: UserProfile;
  preferences: AccountPreferences;
}

export interface AuthTokenStrategy {
  getAccessToken(): string | null;
  setAccessToken(token: string | null): void;
  refresh(): Promise<boolean>;
  logout(): Promise<void>;
  /** Optional sign-in endpoint override (native clients use /api/auth/native/login). */
  loginPath?: string;
  /** Optional post-login hook (native clients persist the rotating refresh token). */
  onSessionEstablished?(session: AuthSessionLike): Promise<void> | void;
}

export type AuthFetchFn = (input: string, init?: RequestInit) => Promise<Response>;

// Web cookie strategy: access token is held in module memory only (never
// localStorage); refresh relies on the HttpOnly refresh cookie plus CSRF header.
export function createWebCookieAuthStrategy(
  fetchImpl: AuthFetchFn = (input, init) => fetch(input, init),
): AuthTokenStrategy {
  let accessToken: string | null = null;

  return {
    getAccessToken() {
      return accessToken;
    },
    setAccessToken(token) {
      accessToken = token;
    },
    async refresh() {
      try {
        const res = await fetchImpl('/api/auth/refresh', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'X-Atrium-CSRF': '1',
          },
        });
        if (!res.ok) {
          accessToken = null;
          return false;
        }
        const data = (await res.json()) as { accessToken: string };
        accessToken = data.accessToken;
        return true;
      } catch {
        return false;
      }
    },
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

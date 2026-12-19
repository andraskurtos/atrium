import { resolveApiPath } from '../../shared/apiBase.ts';
import type {
  AuthFetchFn,
  AuthRefreshOutcome,
  AuthSessionLike,
  AuthTokenStrategy,
} from './authStrategy.ts';
import { isAuthRejectionStatus } from './authStrategy.ts';

export type TauriInvoke = (
  command: string,
  args?: Record<string, unknown>,
) => Promise<unknown>;

export interface NativeTokenStore {
  getRefreshToken(): Promise<string | null>;
  setRefreshToken(token: string): Promise<void>;
  deleteRefreshToken(): Promise<void>;
}

export interface NativeAuthStrategyOptions {
  tokenStore: NativeTokenStore;
  fetchImpl?: AuthFetchFn;
}

const KEYCHAIN_GET_COMMAND = 'keychain_get_refresh_token';
const KEYCHAIN_SET_COMMAND = 'keychain_set_refresh_token';
const KEYCHAIN_DELETE_COMMAND = 'keychain_delete_refresh_token';

/** Detects a Tauri v2 (or v1-marked) webview without depending on Tauri npm packages. */
export function isTauriRuntime(scope: unknown = globalThis): boolean {
  if (!scope || typeof scope !== 'object') return false;
  const record = scope as Record<string, unknown>;
  if (record.__TAURI_INTERNALS__ && typeof record.__TAURI_INTERNALS__ === 'object') {
    return true;
  }
  return record.isTauri === true;
}

/** Resolves the Tauri invoke bridge from the injected runtime internals, if present. */
export function getTauriInvoke(scope: unknown = globalThis): TauriInvoke | null {
  if (!scope || typeof scope !== 'object') return null;
  const internals = (scope as Record<string, unknown>).__TAURI_INTERNALS__;
  if (!internals || typeof internals !== 'object') return null;
  const invoke = (internals as { invoke?: unknown }).invoke;
  if (typeof invoke !== 'function') return null;
  const context = internals as Record<string, unknown>;
  return (command, args) => (invoke as TauriInvoke).call(context, command, args);
}

/** Keychain-backed refresh-token store backed by the Rust `keyring` commands. */
export function createTauriKeychainTokenStore(invoke: TauriInvoke): NativeTokenStore {
  return {
    async getRefreshToken() {
      const value = await invoke(KEYCHAIN_GET_COMMAND);
      return typeof value === 'string' && value.length > 0 ? value : null;
    },
    async setRefreshToken(token) {
      await invoke(KEYCHAIN_SET_COMMAND, { token });
    },
    async deleteRefreshToken() {
      await invoke(KEYCHAIN_DELETE_COMMAND);
    },
  };
}

/**
 * Native (desktop/mobile Tauri) auth strategy: the access token stays in module
 * memory only, while the rotating refresh token lives in the OS keychain.
 * Login, refresh, and logout use the native auth endpoints that carry the
 * refresh token/body instead of cookies.
 */
export function createNativeKeychainAuthStrategy(
  options: NativeAuthStrategyOptions,
): AuthTokenStrategy {
  const { tokenStore } = options;
  const fetchImpl: AuthFetchFn =
    options.fetchImpl ?? ((input, init) => fetch(input, init));
  let accessToken: string | null = null;

  async function refreshWithOutcome(): Promise<AuthRefreshOutcome> {
    let refreshToken: string | null = null;
    try {
      refreshToken = await tokenStore.getRefreshToken();
    } catch {
      // Unreadable keychain entry behaves like no stored session.
    }
    if (!refreshToken) {
      accessToken = null;
      return 'rejected';
    }

    let response: Response;
    try {
      response = await fetchImpl(resolveApiPath('/api/auth/native/refresh'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
    } catch {
      // Offline/unreachable: keep the stored refresh token for a later retry.
      return 'unreachable';
    }

    if (!response.ok) {
      if (!isAuthRejectionStatus(response.status)) {
        // Server/rate-limit error: keep the refresh token for a later retry.
        return 'unreachable';
      }
      accessToken = null;
      try {
        await tokenStore.deleteRefreshToken();
      } catch {
        // Best-effort cleanup when the session is rejected.
      }
      return 'rejected';
    }

    try {
      const data = (await response.json()) as {
        accessToken?: unknown;
        refreshToken?: unknown;
      };
      if (typeof data.accessToken !== 'string' || !data.accessToken) {
        accessToken = null;
        return 'rejected';
      }
      accessToken = data.accessToken;
      if (typeof data.refreshToken === 'string' && data.refreshToken) {
        await tokenStore.setRefreshToken(data.refreshToken);
      }
      return 'refreshed';
    } catch {
      accessToken = null;
      return 'unreachable';
    }
  }

  return {
    loginPath: '/api/auth/native/login',
    getAccessToken() {
      return accessToken;
    },
    setAccessToken(token) {
      accessToken = token;
    },
    async onSessionEstablished(session: AuthSessionLike) {
      if (typeof session.refreshToken === 'string' && session.refreshToken.length > 0) {
        await tokenStore.setRefreshToken(session.refreshToken);
      }
    },
    async refresh() {
      return (await refreshWithOutcome()) === 'refreshed';
    },
    refreshWithOutcome,
    async logout() {
      let refreshToken: string | null = null;
      try {
        refreshToken = await tokenStore.getRefreshToken();
      } catch {
        // Unreadable keychain entry behaves like no stored session.
      }
      try {
        await fetchImpl(resolveApiPath('/api/auth/native/logout'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        });
      } finally {
        accessToken = null;
        await tokenStore.deleteRefreshToken();
      }
    },
  };
}

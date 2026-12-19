import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  apiFetch,
  login,
  logout,
  resetAuthStrategy,
  setAuthStrategy,
} from '../src/features/account/authClient.ts';
import {
  createNativeKeychainAuthStrategy,
  createTauriKeychainTokenStore,
  getTauriInvoke,
  isTauriRuntime,
} from '../src/features/account/nativeAuthStrategy.ts';
import {
  configureApiBaseUrl,
  getApiBaseUrl,
  resolveApiPath,
} from '../src/shared/apiBase.ts';

const originalFetch = globalThis.fetch;

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createMemoryTokenStore(initial = null) {
  const state = {
    token: initial,
    reads: 0,
    writes: [],
    deletes: 0,
  };
  return {
    state,
    async getRefreshToken() {
      state.reads += 1;
      return state.token;
    },
    async setRefreshToken(token) {
      state.token = token;
      state.writes.push(token);
    },
    async deleteRefreshToken() {
      state.token = null;
      state.deletes += 1;
    },
  };
}

beforeEach(() => {
  resetAuthStrategy();
  configureApiBaseUrl('');
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  resetAuthStrategy();
  configureApiBaseUrl('');
});

test('isTauriRuntime detects Tauri v2 internals without matching plain browsers', () => {
  assert.equal(isTauriRuntime(null), false);
  assert.equal(isTauriRuntime({}), false);
  assert.equal(isTauriRuntime({ window: { document: {} } }), false);
  assert.equal(isTauriRuntime({ __TAURI_INTERNALS__: { invoke: async () => null } }), true);
  assert.equal(isTauriRuntime({ isTauri: true }), true);
});

test('getTauriInvoke binds __TAURI_INTERNALS__.invoke and the keychain store maps commands', async () => {
  const calls = [];
  const internals = {
    marker: 'bound',
    async invoke(cmd, args) {
      assert.equal(this.marker, 'bound');
      calls.push({ cmd, args });
      if (cmd === 'keychain_get_refresh_token') return 'refresh-1';
      if (cmd === 'keychain_get_refresh_token_missing') return null;
      return null;
    },
  };

  const invoke = getTauriInvoke({ __TAURI_INTERNALS__: internals });
  assert.equal(typeof invoke, 'function');
  assert.equal(getTauriInvoke({}), null);

  const store = createTauriKeychainTokenStore(invoke);
  assert.equal(await store.getRefreshToken(), 'refresh-1');
  await store.setRefreshToken('refresh-2');
  await store.deleteRefreshToken();

  assert.deepEqual(calls, [
    { cmd: 'keychain_get_refresh_token', args: undefined },
    { cmd: 'keychain_set_refresh_token', args: { token: 'refresh-2' } },
    { cmd: 'keychain_delete_refresh_token', args: undefined },
  ]);

  const missingInvoke = async (cmd) => {
    assert.equal(cmd, 'keychain_get_refresh_token');
    return null;
  };
  const emptyStore = createTauriKeychainTokenStore(missingInvoke);
  assert.equal(await emptyStore.getRefreshToken(), null);
});

test('native strategy signs in through native/login, stores the refresh token in the keychain, and holds the access token in memory', async () => {
  const tokenStore = createMemoryTokenStore();
  const calls = [];
  globalThis.fetch = async (input, init) => {
    calls.push({ input, init });
    if (input === '/api/auth/native/login') {
      return jsonResponse(200, {
        accessToken: 'access-1',
        expiresAt: '2030-01-01T00:00:00Z',
        refreshToken: 'refresh-1',
        refreshTokenExpiresAt: '2030-02-01T00:00:00Z',
        user: {},
        preferences: {},
      });
    }
    throw new Error(`unexpected request: ${input}`);
  };
  const strategy = createNativeKeychainAuthStrategy({ tokenStore });
  setAuthStrategy(strategy);

  const session = await login({ identifier: 'ada', password: 'secret' });

  assert.equal(session.accessToken, 'access-1');
  assert.equal(strategy.getAccessToken(), 'access-1');
  assert.equal(tokenStore.state.token, 'refresh-1');
  assert.deepEqual(tokenStore.state.writes, ['refresh-1']);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].input, '/api/auth/native/login');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(new Headers(calls[0].init.headers).get('Content-Type'), 'application/json');
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    identifier: 'ada',
    password: 'secret',
  });
});

test('native strategy refreshes via native/refresh with the body token and rotates the stored refresh token', async () => {
  const tokenStore = createMemoryTokenStore('refresh-1');
  const calls = [];
  const strategy = createNativeKeychainAuthStrategy({
    tokenStore,
    fetchImpl: async (input, init) => {
      calls.push({ input, init });
      if (input === '/api/auth/native/refresh') {
        return jsonResponse(200, {
          accessToken: 'access-2',
          expiresAt: '2030-01-01T00:00:00Z',
          refreshToken: 'refresh-2',
          refreshTokenExpiresAt: '2030-02-01T00:00:00Z',
        });
      }
      throw new Error(`unexpected request: ${input}`);
    },
  });

  assert.equal(await strategy.refresh(), true);
  assert.equal(strategy.getAccessToken(), 'access-2');
  assert.equal(tokenStore.state.token, 'refresh-2');
  assert.deepEqual(tokenStore.state.writes, ['refresh-2']);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].input, '/api/auth/native/refresh');
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].init.body), { refreshToken: 'refresh-1' });
});

test('native strategy clears access and keychain tokens on rejected refresh, but preserves them on network failure', async () => {
  const rejectedStore = createMemoryTokenStore('refresh-1');
  const rejected = createNativeKeychainAuthStrategy({
    tokenStore: rejectedStore,
    fetchImpl: async () => jsonResponse(401, { error: 'revoked' }),
  });
  rejected.setAccessToken('access-1');
  assert.equal(await rejected.refresh(), false);
  assert.equal(rejected.getAccessToken(), null);
  assert.equal(rejectedStore.state.token, null);
  assert.equal(rejectedStore.state.deletes, 1);

  const offlineStore = createMemoryTokenStore('refresh-1');
  const offline = createNativeKeychainAuthStrategy({
    tokenStore: offlineStore,
    fetchImpl: async () => {
      throw new TypeError('Failed to fetch');
    },
  });
  offline.setAccessToken('access-1');
  assert.equal(await offline.refresh(), false);
  assert.equal(offline.getAccessToken(), 'access-1');
  assert.equal(offlineStore.state.token, 'refresh-1');
  assert.equal(offlineStore.state.deletes, 0);

  let fetched = 0;
  const emptyStore = createMemoryTokenStore(null);
  const empty = createNativeKeychainAuthStrategy({
    tokenStore: emptyStore,
    fetchImpl: async () => {
      fetched += 1;
      return jsonResponse(200, {});
    },
  });
  empty.setAccessToken('access-1');
  assert.equal(await empty.refresh(), false);
  assert.equal(empty.getAccessToken(), null);
  assert.equal(fetched, 0);
});

test('native strategy reports refresh outcomes for rejected, unreachable, and successful refreshes', async () => {
  const rejectedStore = createMemoryTokenStore('refresh-1');
  const rejected = createNativeKeychainAuthStrategy({
    tokenStore: rejectedStore,
    fetchImpl: async () => jsonResponse(401, { error: 'revoked' }),
  });
  assert.equal(await rejected.refreshWithOutcome(), 'rejected');
  assert.equal(rejectedStore.state.token, null);

  const serverErrorStore = createMemoryTokenStore('refresh-1');
  const serverError = createNativeKeychainAuthStrategy({
    tokenStore: serverErrorStore,
    fetchImpl: async () => jsonResponse(503, { error: 'down' }),
  });
  assert.equal(await serverError.refreshWithOutcome(), 'unreachable');
  assert.equal(serverErrorStore.state.token, 'refresh-1');

  const offlineStore = createMemoryTokenStore('refresh-1');
  const offline = createNativeKeychainAuthStrategy({
    tokenStore: offlineStore,
    fetchImpl: async () => {
      throw new TypeError('Failed to fetch');
    },
  });
  assert.equal(await offline.refreshWithOutcome(), 'unreachable');
  assert.equal(offlineStore.state.token, 'refresh-1');

  const okStore = createMemoryTokenStore('refresh-1');
  const ok = createNativeKeychainAuthStrategy({
    tokenStore: okStore,
    fetchImpl: async () =>
      jsonResponse(200, { accessToken: 'access-2', refreshToken: 'refresh-2' }),
  });
  assert.equal(await ok.refreshWithOutcome(), 'refreshed');
  assert.equal(ok.getAccessToken(), 'access-2');
  assert.equal(okStore.state.token, 'refresh-2');
});

test('native strategy logs out via native/logout with the token in the body and clears the keychain token even when the request fails', async () => {
  const tokenStore = createMemoryTokenStore('refresh-1');
  const calls = [];
  const strategy = createNativeKeychainAuthStrategy({
    tokenStore,
    fetchImpl: async (input, init) => {
      calls.push({ input, init });
      if (input === '/api/auth/native/logout') {
        return new Response(null, { status: 204 });
      }
      throw new Error(`unexpected request: ${input}`);
    },
  });
  setAuthStrategy(strategy);
  strategy.setAccessToken('access-1');

  await logout();
  assert.equal(strategy.getAccessToken(), null);
  assert.equal(tokenStore.state.token, null);
  assert.equal(tokenStore.state.deletes, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].input, '/api/auth/native/logout');
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].init.body), { refreshToken: 'refresh-1' });

  const offlineStore = createMemoryTokenStore('refresh-2');
  const offline = createNativeKeychainAuthStrategy({
    tokenStore: offlineStore,
    fetchImpl: async () => {
      throw new Error('offline');
    },
  });
  offline.setAccessToken('access-2');
  await assert.rejects(() => offline.logout(), /offline/);
  assert.equal(offline.getAccessToken(), null);
  assert.equal(offlineStore.state.token, null);
  assert.equal(offlineStore.state.deletes, 1);
});

test('a native strategy injected into authClient refreshes on 401 and retries once with the rotated bearer token', async () => {
  const tokenStore = createMemoryTokenStore('refresh-1');
  const seen = [];
  globalThis.fetch = async (input, init) => {
    const authorization = new Headers(init?.headers).get('Authorization');
    seen.push({ input, authorization });
    if (input === '/api/notes' && authorization === 'Bearer access-1') {
      return jsonResponse(401, { error: 'expired' });
    }
    if (input === '/api/notes' && authorization === 'Bearer access-2') {
      return jsonResponse(200, { ok: true });
    }
    if (input === '/api/auth/native/refresh') {
      return jsonResponse(200, {
        accessToken: 'access-2',
        expiresAt: '2030-01-01T00:00:00Z',
        refreshToken: 'refresh-2',
        refreshTokenExpiresAt: '2030-02-01T00:00:00Z',
      });
    }
    throw new Error(`unexpected request: ${input}`);
  };
  const strategy = createNativeKeychainAuthStrategy({ tokenStore });
  setAuthStrategy(strategy);
  strategy.setAccessToken('access-1');

  const result = await apiFetch('/api/notes');

  assert.deepEqual(result, { ok: true });
  assert.equal(tokenStore.state.token, 'refresh-2');
  assert.deepEqual(seen, [
    { input: '/api/notes', authorization: 'Bearer access-1' },
    { input: '/api/auth/native/refresh', authorization: null },
    { input: '/api/notes', authorization: 'Bearer access-2' },
  ]);
});

test('api base configuration prefixes API paths only', () => {
  configureApiBaseUrl('https://atrium.example.com/');
  assert.equal(getApiBaseUrl(), 'https://atrium.example.com');
  assert.equal(resolveApiPath('/api/notes'), 'https://atrium.example.com/api/notes');
  assert.equal(resolveApiPath('/mcp'), 'https://atrium.example.com/mcp');
  assert.equal(resolveApiPath('/icon.svg'), '/icon.svg');
  assert.equal(resolveApiPath('https://other.example/x'), 'https://other.example/x');

  configureApiBaseUrl('ftp://not-allowed.example');
  assert.equal(getApiBaseUrl(), '');
  assert.equal(resolveApiPath('/api/notes'), '/api/notes');

  configureApiBaseUrl('http://127.0.0.1:5000');
  assert.equal(resolveApiPath('/api/health'), 'http://127.0.0.1:5000/api/health');
  configureApiBaseUrl('');
  assert.equal(resolveApiPath('/api/health'), '/api/health');
});

test('apiFetch uses the configured server base for cross-origin desktop requests', async () => {
  configureApiBaseUrl('http://127.0.0.1:5000');
  const seen = [];
  globalThis.fetch = async (input) => {
    seen.push(input);
    return jsonResponse(200, { initialized: true });
  };

  const result = await apiFetch(
    '/api/auth/status',
    { method: 'GET' },
    { authenticated: false },
  );

  assert.deepEqual(result, { initialized: true });
  assert.deepEqual(seen, ['http://127.0.0.1:5000/api/auth/status']);
});

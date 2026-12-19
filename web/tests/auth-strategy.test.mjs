import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ApiError,
  apiFetch,
  authenticatedRawFetch,
  clearAccessToken,
  getLastRefreshOutcome,
  login,
  logout,
  refreshAccessTokenWithOutcome,
  resetAuthStrategy,
  setAuthStrategy,
  setUnauthorizedHandler,
} from '../src/features/account/authClient.ts';
import { createWebCookieAuthStrategy } from '../src/features/account/authStrategy.ts';

const originalFetch = globalThis.fetch;

beforeEach(() => {
  resetAuthStrategy();
  setUnauthorizedHandler(null);
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  resetAuthStrategy();
  setUnauthorizedHandler(null);
});

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createMemoryStrategy({ token = null, onRefresh = null } = {}) {
  const state = {
    accessToken: token,
    refreshCalls: 0,
    logoutCalls: 0,
  };
  const strategy = {
    getAccessToken() {
      return state.accessToken;
    },
    setAccessToken(next) {
      state.accessToken = next;
    },
    async refresh() {
      state.refreshCalls += 1;
      if (!onRefresh) return false;
      return await onRefresh(state);
    },
    async logout() {
      state.logoutCalls += 1;
      state.accessToken = null;
    },
  };
  return { strategy, state };
}

test('web cookie strategy stores the access token in memory and refreshes with cookie + CSRF header', async () => {
  const calls = [];
  const strategy = createWebCookieAuthStrategy(async (input, init) => {
    calls.push({ input, init });
    return jsonResponse(200, { accessToken: 'fresh-token' });
  });

  assert.equal(strategy.getAccessToken(), null);
  strategy.setAccessToken('initial-token');
  assert.equal(strategy.getAccessToken(), 'initial-token');

  const refreshed = await strategy.refresh();
  assert.equal(refreshed, true);
  assert.equal(strategy.getAccessToken(), 'fresh-token');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].input, '/api/auth/refresh');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.equal(calls[0].init.headers['X-Atrium-CSRF'], '1');
});

test('web cookie strategy clears the token on non-ok refresh and returns false on network error', async () => {
  const rejected = createWebCookieAuthStrategy(async () =>
    jsonResponse(401, { error: 'nope' }),
  );
  rejected.setAccessToken('stale');
  assert.equal(await rejected.refresh(), false);
  assert.equal(rejected.getAccessToken(), null);

  const failing = createWebCookieAuthStrategy(async () => {
    throw new Error('offline');
  });
  failing.setAccessToken('stale');
  assert.equal(await failing.refresh(), false);
  assert.equal(failing.getAccessToken(), 'stale');
});

test('web cookie strategy reports refresh outcomes so network failures differ from rejections', async () => {
  const refreshed = createWebCookieAuthStrategy(async () =>
    jsonResponse(200, { accessToken: 'fresh' }),
  );
  assert.equal(await refreshed.refreshWithOutcome(), 'refreshed');
  assert.equal(refreshed.getAccessToken(), 'fresh');

  const rejected = createWebCookieAuthStrategy(async () =>
    jsonResponse(401, { error: 'expired' }),
  );
  rejected.setAccessToken('stale');
  assert.equal(await rejected.refreshWithOutcome(), 'rejected');
  assert.equal(rejected.getAccessToken(), null);

  const serverError = createWebCookieAuthStrategy(async () =>
    jsonResponse(503, { error: 'down' }),
  );
  serverError.setAccessToken('stale');
  assert.equal(await serverError.refreshWithOutcome(), 'unreachable');
  assert.equal(serverError.getAccessToken(), 'stale');

  const network = createWebCookieAuthStrategy(async () => {
    throw new TypeError('offline');
  });
  network.setAccessToken('stale');
  assert.equal(await network.refreshWithOutcome(), 'unreachable');
  assert.equal(network.getAccessToken(), 'stale');
});

test('web cookie strategy posts logout with CSRF and clears the token', async () => {
  const calls = [];
  const strategy = createWebCookieAuthStrategy(async (input, init) => {
    calls.push({ input, init });
    return new Response(null, { status: 204 });
  });
  strategy.setAccessToken('tok');

  await strategy.logout();

  assert.equal(strategy.getAccessToken(), null);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].input, '/api/auth/logout');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.equal(calls[0].init.headers['X-Atrium-CSRF'], '1');
});

test('web cookie strategy clears the token even when logout fails', async () => {
  const strategy = createWebCookieAuthStrategy(async () => {
    throw new Error('offline');
  });
  strategy.setAccessToken('tok');

  await assert.rejects(() => strategy.logout(), /offline/);
  assert.equal(strategy.getAccessToken(), null);
});

test('injected strategy supplies the access token to authenticated requests without changing call sites', async () => {
  const { strategy } = createMemoryStrategy({ token: 'memory-token' });
  setAuthStrategy(strategy);
  const seen = [];
  globalThis.fetch = async (input, init) => {
    const headers = new Headers(init.headers);
    seen.push({
      input,
      authorization: headers.get('Authorization'),
      credentials: init.credentials,
    });
    return jsonResponse(200, { ok: true });
  };

  const result = await apiFetch('/api/account/me');
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(seen, [
    {
      input: '/api/account/me',
      authorization: 'Bearer memory-token',
      credentials: 'same-origin',
    },
  ]);
});

test('a 401 refreshes through the injected strategy and retries once with the new token', async () => {
  const { strategy, state } = createMemoryStrategy({
    token: 'old-token',
    onRefresh: async (inner) => {
      inner.accessToken = 'new-token';
      return true;
    },
  });
  setAuthStrategy(strategy);
  const seen = [];
  globalThis.fetch = async (input, init) => {
    const headers = new Headers(init.headers);
    const authorization = headers.get('Authorization');
    seen.push({ input, authorization });
    if (authorization === 'Bearer old-token') {
      return jsonResponse(401, { error: 'expired' });
    }
    return jsonResponse(200, { ok: true });
  };

  const result = await apiFetch('/api/notes');
  assert.deepEqual(result, { ok: true });
  assert.equal(state.refreshCalls, 1);
  assert.deepEqual(seen, [
    { input: '/api/notes', authorization: 'Bearer old-token' },
    { input: '/api/notes', authorization: 'Bearer new-token' },
  ]);
});

test('concurrent 401s trigger a single refresh attempt and retry with the refreshed token', async () => {
  let releaseRefresh;
  const refreshGate = new Promise((resolve) => {
    releaseRefresh = resolve;
  });
  const { strategy, state } = createMemoryStrategy({
    token: 'stale-token',
    onRefresh: async (inner) => {
      await refreshGate;
      inner.accessToken = 'fresh-token';
      return true;
    },
  });
  setAuthStrategy(strategy);
  const retried = [];
  globalThis.fetch = async (input, init) => {
    const headers = new Headers(init.headers);
    const authorization = headers.get('Authorization');
    if (authorization === 'Bearer stale-token') {
      return jsonResponse(401, { error: 'expired' });
    }
    retried.push({ input, authorization });
    return jsonResponse(200, { path: input });
  };

  const first = apiFetch('/api/one');
  const second = apiFetch('/api/two');
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(state.refreshCalls, 1);

  releaseRefresh();
  const [one, two] = await Promise.all([first, second]);
  assert.deepEqual(one, { path: '/api/one' });
  assert.deepEqual(two, { path: '/api/two' });
  assert.equal(state.refreshCalls, 1);
  assert.deepEqual(
    retried.sort((a, b) => a.input.localeCompare(b.input)),
    [
      { input: '/api/one', authorization: 'Bearer fresh-token' },
      { input: '/api/two', authorization: 'Bearer fresh-token' },
    ],
  );
});

test('a failed refresh invokes the unauthorized handler and surfaces the 401 as ApiError', async () => {
  const { strategy, state } = createMemoryStrategy({
    token: 'stale-token',
    onRefresh: async () => false,
  });
  setAuthStrategy(strategy);
  globalThis.fetch = async () => jsonResponse(401, { error: 'session expired' });
  let unauthorizedCalls = 0;
  setUnauthorizedHandler(() => {
    unauthorizedCalls += 1;
  });

  await assert.rejects(
    () => authenticatedRawFetch('/api/notes'),
    (error) =>
      error instanceof ApiError &&
      error.status === 401 &&
      error.message === 'session expired',
  );
  assert.equal(unauthorizedCalls, 1);
  assert.equal(state.refreshCalls, 1);
});

test('a 401 whose refresh is unreachable keeps session state and skips the unauthorized handler', async () => {
  const strategy = {
    getAccessToken: () => 'stale-token',
    setAccessToken: () => {},
    refresh: async () => false,
    refreshWithOutcome: async () => 'unreachable',
    logout: async () => {},
  };
  setAuthStrategy(strategy);
  globalThis.fetch = async () => jsonResponse(401, { error: 'session expired' });
  let unauthorizedCalls = 0;
  setUnauthorizedHandler(() => {
    unauthorizedCalls += 1;
  });

  await assert.rejects(
    () => authenticatedRawFetch('/api/notes'),
    (error) => error instanceof ApiError && error.status === 401,
  );
  assert.equal(unauthorizedCalls, 0);
  assert.equal(getLastRefreshOutcome(), 'unreachable');

  const outcome = await refreshAccessTokenWithOutcome();
  assert.equal(outcome, 'unreachable');
});

test('a 401 whose refresh is definitely rejected invokes the unauthorized handler', async () => {
  const strategy = {
    getAccessToken: () => 'stale-token',
    setAccessToken: () => {},
    refresh: async () => false,
    refreshWithOutcome: async () => 'rejected',
    logout: async () => {},
  };
  setAuthStrategy(strategy);
  globalThis.fetch = async () => jsonResponse(401, { error: 'session expired' });
  let unauthorizedCalls = 0;
  setUnauthorizedHandler(() => {
    unauthorizedCalls += 1;
  });

  await assert.rejects(
    () => authenticatedRawFetch('/api/notes'),
    (error) => error instanceof ApiError && error.status === 401,
  );
  assert.equal(unauthorizedCalls, 1);
  assert.equal(getLastRefreshOutcome(), 'rejected');
});

test('login stores the token via the strategy, logout delegates to it, and clearAccessToken clears it', async () => {
  const { strategy, state } = createMemoryStrategy();
  setAuthStrategy(strategy);
  globalThis.fetch = async (input) => {
    if (input === '/api/auth/login') {
      return jsonResponse(200, {
        accessToken: 'login-token',
        expiresAt: '2030-01-01T00:00:00Z',
        user: {},
        preferences: {},
      });
    }
    throw new Error(`unexpected request: ${input}`);
  };

  await login({ identifier: 'ada', password: 'secret' });
  assert.equal(state.accessToken, 'login-token');

  await logout();
  assert.equal(state.accessToken, null);
  assert.equal(state.logoutCalls, 1);

  strategy.setAccessToken('again');
  clearAccessToken();
  assert.equal(state.accessToken, null);
});

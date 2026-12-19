import type {
  AccountPreferences,
  AgentToken,
  HouseholdMember,
  InviteItem,
  SessionItem,
  UpdatePreferencesPayload,
  UserProfile,
} from '../../types/atrium';
import {
  createWebCookieAuthStrategy,
  type AuthRefreshOutcome,
  type AuthTokenStrategy,
} from './authStrategy.ts';
import { resolveApiPath } from '../../shared/apiBase.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly body?: unknown;

  constructor(status: number, message: string, body?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

export interface AuthSessionPayload {
  accessToken: string;
  expiresAt: string;
  user: UserProfile;
  preferences: AccountPreferences;
}

export interface AccountMePayload {
  user: UserProfile;
  preferences: AccountPreferences;
}

export interface CreateTokenPayload {
  token: AgentToken;
  secret: string;
}

export interface CreateInvitePayload {
  invite: InviteItem;
  code: string;
  invitePath: string;
}

// Access token storage and refresh are pluggable so a native (keychain-backed)
// strategy can replace the web cookie strategy without touching API clients.
let authStrategy: AuthTokenStrategy = createWebCookieAuthStrategy();
let inFlightRefresh: Promise<AuthRefreshOutcome> | null = null;
let lastRefreshOutcome: AuthRefreshOutcome | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setAuthStrategy(strategy: AuthTokenStrategy): void {
  authStrategy = strategy;
  inFlightRefresh = null;
  lastRefreshOutcome = null;
}

export function resetAuthStrategy(): void {
  setAuthStrategy(createWebCookieAuthStrategy());
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function clearAccessToken(): void {
  authStrategy.setAccessToken(null);
}

export function getLastRefreshOutcome(): AuthRefreshOutcome | null {
  return lastRefreshOutcome;
}

async function runRefresh(): Promise<AuthRefreshOutcome> {
  if (inFlightRefresh) return inFlightRefresh;
  inFlightRefresh = (async () => {
    try {
      const outcome = authStrategy.refreshWithOutcome
        ? await authStrategy.refreshWithOutcome()
        : (await authStrategy.refresh())
          ? 'refreshed'
          : 'rejected';
      lastRefreshOutcome = outcome;
      return outcome;
    } finally {
      inFlightRefresh = null;
    }
  })();
  return inFlightRefresh;
}

export async function refreshAccessTokenWithOutcome(): Promise<AuthRefreshOutcome> {
  return runRefresh();
}

export async function refreshAccessToken(): Promise<boolean> {
  return (await runRefresh()) === 'refreshed';
}

export async function authenticatedRawFetch(
  path: string,
  options: RequestInit = {},
  { authenticated = true, retryOn401 = true } = {},
): Promise<Response> {
  const headers = new Headers(options.headers);
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  if (options.body && !isFormData && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (authenticated) {
    const accessToken = authStrategy.getAccessToken();
    if (accessToken) {
      headers.set('Authorization', `Bearer ${accessToken}`);
    }
  }

  const response = await fetch(resolveApiPath(path), {
    ...options,
    headers,
    credentials: 'same-origin',
  });

  if (response.status === 401 && authenticated && retryOn401) {
    const outcome = await runRefresh();
    if (outcome === 'refreshed') {
      return authenticatedRawFetch(path, options, { authenticated, retryOn401: false });
    }
    if (outcome === 'rejected') {
      unauthorizedHandler?.();
    }
    // Unreachable server: keep the local session and surface the 401 to callers
    // (mirror read-through and sync retry handle it without clearing local data).
  }

  if (!response.ok) {
    let body: unknown;
    let message = `Request failed (${response.status})`;
    try {
      body = (await response.json()) as unknown;
      if (body && typeof body === 'object') {
        const record = body as { error?: unknown; title?: unknown };
        if (typeof record.error === 'string' && record.error) {
          message = record.error;
        } else if (typeof record.title === 'string' && record.title) {
          message = record.title;
        }
      }
    } catch {
      // Non-JSON error response
    }
    throw new ApiError(response.status, message, body);
  }

  return response;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  { authenticated = true, retryOn401 = true } = {},
): Promise<T> {
  const response = await authenticatedRawFetch(path, options, {
    authenticated,
    retryOn401,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export async function getAuthStatus(): Promise<{ initialized: boolean }> {
  return apiFetch<{ initialized: boolean }>(
    '/api/auth/status',
    { method: 'GET' },
    { authenticated: false },
  );
}

export async function setupOwner(payload: {
  username: string;
  email: string;
  displayName: string;
  password: string;
}): Promise<AuthSessionPayload> {
  const res = await apiFetch<AuthSessionPayload>(
    '/api/auth/setup',
    { method: 'POST', body: JSON.stringify(payload) },
    { authenticated: false },
  );
  authStrategy.setAccessToken(res.accessToken);
  lastRefreshOutcome = null;
  return res;
}

export async function login(payload: {
  identifier: string;
  password: string;
}): Promise<AuthSessionPayload> {
  const res = await apiFetch<AuthSessionPayload & { refreshToken?: string }>(
    authStrategy.loginPath ?? '/api/auth/login',
    { method: 'POST', body: JSON.stringify(payload) },
    { authenticated: false },
  );
  await authStrategy.onSessionEstablished?.(res);
  authStrategy.setAccessToken(res.accessToken);
  lastRefreshOutcome = null;
  return res;
}

export async function registerWithInvite(payload: {
  inviteCode: string;
  username: string;
  email: string;
  displayName: string;
  password: string;
}): Promise<AuthSessionPayload> {
  const res = await apiFetch<AuthSessionPayload>(
    '/api/auth/register',
    { method: 'POST', body: JSON.stringify(payload) },
    { authenticated: false },
  );
  authStrategy.setAccessToken(res.accessToken);
  lastRefreshOutcome = null;
  return res;
}

export async function logout(): Promise<void> {
  await authStrategy.logout();
}

export async function getAccountMe(): Promise<AccountMePayload> {
  return apiFetch<AccountMePayload>('/api/account/me', { method: 'GET' });
}

export async function updateProfile(payload: {
  displayName: string;
  username: string;
  email: string;
  bio: string;
  timezone: string;
  avatarDataUrl: string | null;
}): Promise<UserProfile> {
  return apiFetch<UserProfile>('/api/account/profile', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function updatePreferences(
  payload: UpdatePreferencesPayload,
): Promise<AccountPreferences> {
  return apiFetch<AccountPreferences>('/api/account/preferences', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function changePassword(payload: {
  currentPassword: string;
  newPassword: string;
}): Promise<{ passwordUpdatedAt: string }> {
  return apiFetch<{ passwordUpdatedAt: string }>(
    '/api/account/password',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    { retryOn401: false },
  );
}

export async function listSessions(): Promise<SessionItem[]> {
  return apiFetch<SessionItem[]>('/api/account/sessions', { method: 'GET' });
}

export async function revokeSession(id: string): Promise<void> {
  return apiFetch<void>(`/api/account/sessions/${id}`, { method: 'DELETE' });
}

export async function revokeOtherSessions(): Promise<void> {
  return apiFetch<void>('/api/account/sessions/revoke-others', {
    method: 'POST',
  });
}

export async function listTokens(): Promise<AgentToken[]> {
  return apiFetch<AgentToken[]>('/api/account/tokens', { method: 'GET' });
}

export async function createToken(
  name: string,
  scopes: string[],
): Promise<CreateTokenPayload> {
  return apiFetch<CreateTokenPayload>('/api/account/tokens', {
    method: 'POST',
    body: JSON.stringify({ name, scopes }),
  });
}

export async function revokeToken(id: string): Promise<void> {
  return apiFetch<void>(`/api/account/tokens/${id}`, { method: 'DELETE' });
}

export async function listInvites(): Promise<InviteItem[]> {
  return apiFetch<InviteItem[]>('/api/account/invites', { method: 'GET' });
}

export async function createInvite(
  label: string | null,
  expiresInDays = 7,
): Promise<CreateInvitePayload> {
  return apiFetch<CreateInvitePayload>('/api/account/invites', {
    method: 'POST',
    body: JSON.stringify({ label, expiresInDays }),
  });
}

export async function revokeInvite(id: string): Promise<void> {
  return apiFetch<void>(`/api/account/invites/${id}`, { method: 'DELETE' });
}

export async function listMembers(): Promise<HouseholdMember[]> {
  return apiFetch<HouseholdMember[]>('/api/account/members', { method: 'GET' });
}

export async function setMemberActive(
  id: string,
  isActive: boolean,
): Promise<HouseholdMember> {
  return apiFetch<HouseholdMember>(`/api/account/members/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  });
}

export async function deleteMember(id: string): Promise<void> {
  return apiFetch<void>(`/api/account/members/${id}`, { method: 'DELETE' });
}


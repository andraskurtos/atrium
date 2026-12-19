// Configurable Atrium server base URL for cross-origin native shells (Tauri).
// The browser PWA leaves this empty and keeps same-origin relative API paths.
let apiBaseUrl = '';

/** Normalizes an http(s) server base URL, stripping trailing slashes; invalid input yields ''. */
export function normalizeApiBaseUrl(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
  } catch {
    return '';
  }
  return trimmed;
}

/** Sets the active server base URL ('' restores same-origin relative API calls). */
export function configureApiBaseUrl(raw: string | null | undefined): string {
  apiBaseUrl = normalizeApiBaseUrl(raw);
  return apiBaseUrl;
}

export function getApiBaseUrl(): string {
  return apiBaseUrl;
}

/** Prefixes API/MCP paths with the configured server base; other paths stay relative. */
export function resolveApiPath(path: string): string {
  if (!apiBaseUrl || !path.startsWith('/')) return path;
  if (
    path === '/api' ||
    path.startsWith('/api/') ||
    path === '/mcp' ||
    path.startsWith('/mcp/')
  ) {
    return `${apiBaseUrl}${path}`;
  }
  return path;
}

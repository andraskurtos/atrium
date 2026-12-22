import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/outfit';
import '@fontsource-variable/inter';
import '@fontsource-variable/newsreader';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import { App } from './App';
import { I18nProvider } from './shared/i18n';
import 'katex/dist/katex.min.css';
import './styles/tokens.css';
import './styles.css';
import { setAuthStrategy } from './features/account/authClient';
import {
  createNativeKeychainAuthStrategy,
  createTauriKeychainTokenStore,
  getTauriInvoke,
  isTauriRuntime,
} from './features/account/nativeAuthStrategy';
import { configureApiBaseUrl } from './shared/apiBase';

/**
 * Inside the Tauri wrapper, swap the web cookie auth strategy for the native
 * keychain-backed strategy and point API calls at the configured self-hosted
 * server. Plain browsers keep the unchanged cookie strategy and same-origin API.
 */
async function installDesktopRuntime(): Promise<void> {
  if (!isTauriRuntime()) return;
  const invoke = getTauriInvoke();
  if (!invoke) return;

  setAuthStrategy(
    createNativeKeychainAuthStrategy({
      tokenStore: createTauriKeychainTokenStore(invoke),
    }),
  );

  try {
    const config = (await invoke('get_server_config')) as { serverUrl?: unknown } | null;
    if (config && typeof config.serverUrl === 'string') {
      configureApiBaseUrl(config.serverUrl);
    }
  } catch {
    // Server URL lookup failed; fall back to same-origin relative paths.
  }
}

async function bootstrap() {
  await installDesktopRuntime();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <I18nProvider>
        <App />
      </I18nProvider>
    </StrictMode>,
  );
}

void bootstrap();

if (import.meta.env.DEV && 'serviceWorker' in navigator) {
  // Dev only: register the lightweight push worker directly. The Workbox
  // service worker (built for production) stays off in dev so a stale
  // precached index.html cannot break Safari after dev-server restarts.
  void navigator.serviceWorker.register('/push-sw.js', { scope: '/' }).catch(() => {
    // Push testing is optional in dev; ignore registration failures.
  });
}

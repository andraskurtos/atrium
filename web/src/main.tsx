import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/outfit';
import '@fontsource-variable/inter';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import { App } from './App';
import 'katex/dist/katex.min.css';
import './styles/tokens.css';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if (import.meta.env.DEV && 'serviceWorker' in navigator) {
  // Dev only: register the lightweight push worker directly. The Workbox
  // service worker (built for production) stays off in dev so a stale
  // precached index.html cannot break Safari after dev-server restarts.
  void navigator.serviceWorker.register('/push-sw.js', { scope: '/' }).catch(() => {
    // Push testing is optional in dev; ignore registration failures.
  });
}

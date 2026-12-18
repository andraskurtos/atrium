import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const apiTarget = 'http://127.0.0.1:5000';

const devEnv =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const devHttpsCert = devEnv.ATRIUM_DEV_HTTPS_CERT;
const devHttpsKey = devEnv.ATRIUM_DEV_HTTPS_KEY;
const devHttps =
  devHttpsCert && devHttpsKey ? { cert: devHttpsCert, key: devHttpsKey } : undefined;

export default defineConfig(({ command }) => ({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      devOptions: {
        enabled: true,
        suppressWarnings: true,
      },
      includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png'],
      workbox: {
        // Dev SW must not precache/index-fallback: a stale cached index.html
        // breaks Safari after dev-server restarts. Builds keep SPA fallback.
        navigateFallback: command === 'serve' ? '' : 'index.html',
        navigateFallbackDenylist: [/^\/api/, /^\/mcp/],
        importScripts: ['push-sw.js'],
      },
      manifest: {
        name: 'Atrium',
        short_name: 'Atrium',
        description: 'Private self-hosted personal everything-app',
        theme_color: '#141311',
        background_color: '#141311',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
    }),
  ],
  server: {
    host: true,
    port: 5173,
    ...(devHttps ? { https: devHttps } : {}),
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
      },
      '/mcp': {
        target: apiTarget,
        changeOrigin: true,
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('node_modules/react/') ||
            id.includes('node_modules/react-dom/') ||
            id.includes('node_modules/scheduler/')
          ) {
            return 'react-vendor';
          }
          if (id.includes('node_modules/@lezer/')) {
            return 'lezer';
          }
          if (
            id.includes('node_modules/@codemirror/') ||
            id.includes('node_modules/crelt/') ||
            id.includes('node_modules/style-mod/') ||
            id.includes('node_modules/w3c-keyname/')
          ) {
            return 'codemirror';
          }
          if (
            id.includes('node_modules/react-markdown/') ||
            id.includes('node_modules/remark-') ||
            id.includes('node_modules/rehype-') ||
            id.includes('node_modules/unified/') ||
            id.includes('node_modules/micromark') ||
            id.includes('node_modules/mdast-') ||
            id.includes('node_modules/hast-') ||
            id.includes('node_modules/unist-') ||
            id.includes('node_modules/vfile')
          ) {
            return 'markdown-reader';
          }
        },
      },
    },
  },
}));

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { COLORS, ROOT_DIR, logLine } from './env.mjs';

const CERT_DIR = path.join(ROOT_DIR, '.dev-certs');

/**
 * Generates a locally-trusted HTTPS certificate (via mkcert) covering localhost
 * and every LAN IPv4 address, so the Vite dev server can be opened from a phone
 * and the PWA service worker / Web Push permission prompt work on iOS.
 *
 * Returns `{ certPath, keyPath, caRootPath }` on success, or `null` when mkcert
 * is unavailable (dev falls back to plain HTTP).
 */
export function ensureDevHttps(lanIps) {
  const certPath = path.join(CERT_DIR, 'dev-cert.pem');
  const keyPath = path.join(CERT_DIR, 'dev-key.pem');

  const carootResult = spawnSync('mkcert', ['-CAROOT'], { encoding: 'utf8' });
  if (carootResult.error || carootResult.status !== 0) {
    logLine(
      'dev',
      COLORS.yellow,
      'mkcert not found — Vite will serve over HTTP (Web Push / iPhone install unavailable). Install mkcert to enable HTTPS.',
    );
    return null;
  }

  const caroot = carootResult.stdout.trim();
  const caRootPath = path.join(caroot, 'rootCA.pem');
  if (!fs.existsSync(caRootPath)) {
    const installResult = spawnSync('mkcert', ['-install'], { encoding: 'utf8' });
    if (installResult.status !== 0) {
      logLine(
        'dev',
        COLORS.yellow,
        `mkcert -install failed (${(installResult.stderr || '').trim()}) — continuing over HTTP. Run "mkcert -install" manually.`,
      );
      return null;
    }
  }

  fs.mkdirSync(CERT_DIR, { recursive: true });
  const hosts = ['localhost', '127.0.0.1', '::1', ...new Set(lanIps)];
  const certResult = spawnSync(
    'mkcert',
    ['-cert-file', certPath, '-key-file', keyPath, ...hosts],
    { encoding: 'utf8' },
  );
  if (certResult.status !== 0) {
    logLine(
      'dev',
      COLORS.yellow,
      `mkcert failed to issue the dev certificate (${(certResult.stderr || '').trim()}) — continuing over HTTP.`,
    );
    return null;
  }

  return {
    certPath,
    keyPath,
    certPem: fs.readFileSync(certPath, 'utf8'),
    keyPem: fs.readFileSync(keyPath, 'utf8'),
    caRootPath,
  };
}

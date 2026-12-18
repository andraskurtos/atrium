import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ensurePostgres } from './ensure-postgres.mjs';
import { ensureDevHttps } from './dev-https.mjs';
import { COLORS, ROOT_DIR, loadAtriumEnv, logLine, pipePrefixed } from './env.mjs';

function getLanIpv4Addresses() {
  const nets = os.networkInterfaces();
  const addresses = [];
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal) {
        addresses.push(info.address);
      }
    }
  }
  return addresses;
}

const env = loadAtriumEnv();
const children = [];
let shuttingDown = false;

function runStep(cmd, args, label, color, stepEnv = env) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: ROOT_DIR,
      env: stepEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    pipePrefixed(child, label, color);
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} ${args.join(' ')} exited with code ${code}`));
    });
  });
}

function signalChildGroup(child, signal) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      // Child already exited
    }
  }
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  logLine('dev', COLORS.yellow, 'Shutting down dev services...');

  const alive = children.filter(
    (child) => child.exitCode === null && child.signalCode === null,
  );
  if (alive.length === 0) {
    process.exit(exitCode);
    return;
  }

  let remaining = alive.length;
  const finish = () => {
    clearTimeout(forceKillTimer);
    process.exit(exitCode);
  };

  for (const child of alive) {
    child.once('exit', () => {
      remaining -= 1;
      if (remaining <= 0) {
        finish();
      }
    });
    signalChildGroup(child, 'SIGTERM');
  }

  const forceKillTimer = setTimeout(() => {
    for (const child of alive) {
      signalChildGroup(child, 'SIGKILL');
    }
    setTimeout(() => process.exit(exitCode), 150).unref();
  }, 2500);
  forceKillTimer.unref();
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
process.on('SIGHUP', () => shutdown(0));

function needsWebInstall() {
  const nodeModulesDir = path.join(ROOT_DIR, 'web', 'node_modules');
  if (!fs.existsSync(nodeModulesDir)) return true;

  const lockFile = path.join(ROOT_DIR, 'web', 'package-lock.json');
  const installedLockFile = path.join(nodeModulesDir, '.package-lock.json');
  if (fs.existsSync(lockFile)) {
    if (!fs.existsSync(installedLockFile)) return true;
    if (fs.statSync(lockFile).mtimeMs > fs.statSync(installedLockFile).mtimeMs) return true;
  }

  const pkgJsonPath = path.join(ROOT_DIR, 'web', 'package.json');
  if (fs.existsSync(pkgJsonPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
    const allDeps = Object.keys({ ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) });
    for (const dep of allDeps) {
      if (!fs.existsSync(path.join(nodeModulesDir, dep))) return true;
    }
  }

  return false;
}

async function main() {
  logLine('dev', COLORS.yellow, 'Starting Atrium development environment...');
  await ensurePostgres(env);

  if (needsWebInstall()) {
    logLine('web', COLORS.magenta, 'Installing frontend dependencies...');
    await runStep('npm', ['--prefix', 'web', 'install'], 'web', COLORS.magenta);
  }

  const apiEnv = {
    ...env,
    ASPNETCORE_ENVIRONMENT: 'Development',
    ASPNETCORE_URLS: `http://0.0.0.0:${env.API_PORT}`,
    DOTNET_WATCH_RESTART_ON_RUDE_EDIT: 'true',
  };

  logLine('api', COLORS.green, `Starting .NET API (watch) on http://0.0.0.0:${env.API_PORT}...`);
  const api = spawn(
    'dotnet',
    [
      'watch',
      'run',
      '--non-interactive',
      '--project',
      'api/Atrium.Api/Atrium.Api.csproj',
      '--no-launch-profile',
    ],
    {
      cwd: ROOT_DIR,
      env: apiEnv,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  children.push(api);
  pipePrefixed(api, 'api', COLORS.green);

  const lanIps = getLanIpv4Addresses();
  const https = ensureDevHttps(lanIps);
  const scheme = https ? 'https' : 'http';
  const webEnv = { ...env };
  if (https) {
    webEnv.ATRIUM_DEV_HTTPS_CERT = https.certPem;
    webEnv.ATRIUM_DEV_HTTPS_KEY = https.keyPem;
  }
  logLine('web', COLORS.magenta, `Starting Vite PWA dev server on ${scheme}://localhost:5173 (LAN enabled)...`);
  for (const ip of lanIps) {
    logLine('dev', COLORS.cyan, `Network (iPhone / LAN): ${scheme}://${ip}:5173`);
  }
  if (https) {
    logLine(
      'dev',
      COLORS.cyan,
      `iPhone first-time setup: serve and install the CA ${https.caRootPath} (e.g. python3 -m http.server 8099 -d $(mkcert -CAROOT)), open http://<lan-ip>:8099/rootCA.pem on the iPhone, install the profile, then Settings → General → About → Certificate Trust Settings → enable full trust.`,
    );
  }
  const web = spawn('npm', ['--prefix', 'web', 'run', 'dev', '--', '--host'], {
    cwd: ROOT_DIR,
    env: webEnv,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.push(web);
  pipePrefixed(web, 'web', COLORS.magenta);

  const onChildExit = (name) => (code, signal) => {
    if (shuttingDown) return;
    logLine(
      'dev',
      COLORS.red,
      `${name} exited unexpectedly (code=${code ?? 'null'}, signal=${signal ?? 'none'}).`,
      process.stderr,
    );
    shutdown(code ?? 1);
  };

  api.on('exit', onChildExit('api'));
  web.on('exit', onChildExit('web'));
}

main().catch((err) => {
  logLine('dev', COLORS.red, err.message, process.stderr);
  shutdown(1);
});


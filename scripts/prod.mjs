import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ensurePostgres } from './ensure-postgres.mjs';
import { COLORS, ROOT_DIR, loadAtriumEnv, logLine, pipePrefixed } from './env.mjs';

const env = loadAtriumEnv();
let apiProcess = null;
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

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (apiProcess && !apiProcess.killed && apiProcess.exitCode === null) {
    logLine('prod', COLORS.yellow, 'Stopping production server...');
    try {
      process.kill(-apiProcess.pid, 'SIGTERM');
    } catch {
      apiProcess.kill('SIGTERM');
    }
  }
  setTimeout(() => process.exit(exitCode), 500).unref();
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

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
  logLine('prod', COLORS.yellow, 'Building and starting Atrium in production mode...');
  await ensurePostgres(env);

  if (needsWebInstall()) {
    logLine('web', COLORS.magenta, 'Installing frontend dependencies...');
    await runStep('npm', ['--prefix', 'web', 'install'], 'web', COLORS.magenta);
  }

  logLine('web', COLORS.magenta, 'Building production PWA bundle...');
  await runStep('npm', ['--prefix', 'web', 'run', 'build'], 'web', COLORS.magenta);

  logLine('api', COLORS.green, 'Building .NET API (Release)...');
  await runStep(
    'dotnet',
    ['build', '-c', 'Release', 'api/Atrium.Api/Atrium.Api.csproj'],
    'api',
    COLORS.green,
  );

  const webDistPath = path.join(ROOT_DIR, 'web', 'dist');
  let jwtSecret = env.ATRIUM_JWT_SECRET || env.Atrium__Auth__JwtSigningKey || '';
  if (Buffer.byteLength(jwtSecret, 'utf8') < 32) {
    jwtSecret = crypto.randomBytes(48).toString('base64url');
    logLine(
      'prod',
      COLORS.yellow,
      'ATRIUM_JWT_SECRET not set in .env; using ephemeral random key for this local production run.',
    );
  }

  const prodEnv = {
    ...env,
    ASPNETCORE_ENVIRONMENT: 'Production',
    ASPNETCORE_URLS: `http://localhost:${env.API_PORT}`,
    Atrium__WebDistPath: webDistPath,
    Atrium__Auth__JwtSigningKey: jwtSecret,
  };

  logLine(
    'prod',
    COLORS.yellow,
    `Starting Atrium production server on http://localhost:${env.API_PORT} (serving API + PWA from web/dist)...`,
  );

  apiProcess = spawn(
    'dotnet',
    [
      'run',
      '-c',
      'Release',
      '--no-build',
      '--project',
      'api/Atrium.Api/Atrium.Api.csproj',
      '--no-launch-profile',
    ],
    {
      cwd: ROOT_DIR,
      env: prodEnv,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  pipePrefixed(apiProcess, 'api', COLORS.green);

  apiProcess.on('exit', (code, signal) => {
    if (shuttingDown) return;
    logLine(
      'prod',
      COLORS.red,
      `Production server exited (code=${code ?? 'null'}, signal=${signal ?? 'none'}).`,
      process.stderr,
    );
    process.exit(code ?? 1);
  });
}

main().catch((err) => {
  logLine('prod', COLORS.red, err.message, process.stderr);
  shutdown(1);
});


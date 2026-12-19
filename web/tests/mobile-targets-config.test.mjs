import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '../..');
const TAURI_ROOT = resolve(REPO_ROOT, 'src-tauri');

function readJson(relPath) {
  return JSON.parse(readFileSync(resolve(REPO_ROOT, relPath), 'utf8'));
}

function readText(relPath) {
  return readFileSync(resolve(REPO_ROOT, relPath), 'utf8');
}

function isExecutable(relPath) {
  return (statSync(resolve(REPO_ROOT, relPath)).mode & 0o111) !== 0;
}

function pngDimensions(relPath) {
  const bytes = readFileSync(resolve(REPO_ROOT, relPath));
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${relPath} is a PNG`);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

test('mobile config shares one valid reverse-DNS app id and the Atrium name across targets', () => {
  const base = readJson('src-tauri/tauri.conf.json');
  assert.equal(base.productName, 'Atrium');
  // Must be valid for both Android applicationId/Java packages and Apple bundle ids.
  assert.match(base.identifier, /^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/);
  assert.equal(base.identifier, 'dev.atrium.app');

  const android = readJson('src-tauri/tauri.android.conf.json');
  const ios = readJson('src-tauri/tauri.ios.conf.json');
  for (const [name, conf] of [
    ['android', android],
    ['ios', ios],
  ]) {
    assert.equal(conf.identifier, undefined, `${name} config must not override identifier`);
    assert.equal(conf.productName, undefined, `${name} config must not override productName`);
  }
  assert.ok(android.bundle.android.minSdkVersion >= 24);
  assert.match(ios.bundle.iOS.minimumSystemVersion, /^\d+(\.\d+)?$/);

  const gradle = readText('src-tauri/gen/android/app/build.gradle.kts');
  const namespaces = [...gradle.matchAll(/^\s*namespace\s*=\s*"([^"]+)"/gm)].map((m) => m[1]);
  const appIds = [...gradle.matchAll(/^\s*applicationId\s*=\s*"([^"]+)"/gm)].map((m) => m[1]);
  assert.deepEqual(namespaces, [base.identifier]);
  assert.deepEqual(appIds, [base.identifier]);

  const activityPath = `src-tauri/gen/android/app/src/main/java/${base.identifier.replaceAll('.', '/')}/MainActivity.kt`;
  assert.ok(existsSync(resolve(REPO_ROOT, activityPath)), `missing ${activityPath}`);
  assert.match(readText(activityPath), new RegExp(`^package ${base.identifier.replaceAll('.', '\\.')}$`, 'm'));

  assert.equal(readText('src-tauri/gen/android/app/src/main/res/values/strings.xml').includes('Atrium'), true);
  const manifest = readText('src-tauri/gen/android/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /android:label="@string\/app_name"/);
  assert.match(manifest, /android.permission.INTERNET/);
  assert.match(readText('src-tauri/gen/android/settings.gradle'), /include ':app'/);
});

test('mobile icons use the existing PWA asset for iOS and Android resources', () => {
  assert.ok(existsSync(resolve(TAURI_ROOT, 'icons/icon.png')));
  assert.deepEqual(pngDimensions('src-tauri/icons/icon.png'), { width: 512, height: 512 });
  assert.ok(existsSync(resolve(TAURI_ROOT, 'icons/ios/AppIcon-60x60@3x.png')));
  assert.ok(existsSync(resolve(TAURI_ROOT, 'icons/ios/AppIcon-76x76@2x.png')));

  const androidDensities = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'];
  for (const density of androidDensities) {
    const rel = `src-tauri/gen/android/app/src/main/res/mipmap-${density}/ic_launcher.png`;
    assert.ok(existsSync(resolve(REPO_ROOT, rel)), `missing ${rel}`);
    assert.ok(readFileSync(resolve(REPO_ROOT, rel)).length > 100);
  }
});

test('Rust wrapper supports mobile entry, compile-time server URL, and Android Keystore', () => {
  const lib = readText('src-tauri/src/lib.rs');
  assert.match(lib, /#\[cfg_attr\(mobile, tauri::mobile_entry_point\)\]/);
  assert.match(lib, /option_env!\("ATRIUM_SERVER_URL"\)/);
  assert.match(lib, /target_os = "android"/);
  assert.match(lib, /android_native_keyring_store/);
  assert.match(lib, /keyring_core/);

  const cargo = readText('src-tauri/Cargo.toml');
  assert.match(cargo, /crate-type\s*=\s*\["staticlib", "cdylib", "rlib"\]/);
  assert.match(cargo, /\[target\.'cfg\(target_os = "android"\)'\.dependencies\]/);
  assert.match(cargo, /android-native-keyring-store\s*=\s*"2"/);
  assert.match(cargo, /keyring-core\s*=\s*"1"/);
  assert.match(cargo, /keyring\s*=\s*\{[^}]*apple-native/);
});

test('Android project keeps generated sources committed while ignoring build outputs and secrets', () => {
  const rootIgnore = readText('.gitignore');
  assert.match(rootIgnore, /^src-tauri\/target\/$/m);
  assert.match(rootIgnore, /^src-tauri\/gen\/schemas\/$/m);
  assert.doesNotMatch(rootIgnore, /^src-tauri\/gen\/$/m);

  const androidIgnore = readText('src-tauri/gen/android/.gitignore');
  assert.match(androidIgnore, /^keystore\.properties$/m);
  assert.match(androidIgnore, /^build$/m);

  assert.ok(isExecutable('src-tauri/gen/android/gradlew'));

  const gradle = readText('src-tauri/gen/android/app/build.gradle.kts');
  assert.match(gradle, /keystore\.properties/);
  assert.match(gradle, /signingConfigs\s*\{/);
  assert.match(gradle, /create\("release"\)/);
  assert.match(gradle, /signingConfig\s*=\s*signingConfigs\.getByName\("release"\)/);
  assert.match(gradle, /getByName\("debug"\)/);
  assert.match(gradle, /getByName\("release"\)/);

  const pkg = readJson('src-tauri/package.json');
  assert.match(pkg.description, /mobile/i);
  assert.match(pkg.scripts['android:build:debug'], /tauri android build --debug --apk/);
  assert.match(pkg.scripts['android:build:apk'], /tauri android build --apk/);
  assert.match(pkg.scripts['ios:build:debug'], /tauri ios build --debug --export-method debugging/);
  assert.match(pkg.scripts['ios:resign'], /ios-resign\.sh/);
});

test('weekly iOS re-sign script reinstalls in place without wiping app data', () => {
  const rel = 'scripts/ios-resign.sh';
  assert.ok(existsSync(resolve(REPO_ROOT, rel)));
  assert.ok(isExecutable(rel));
  const script = readText(rel);
  assert.match(script, /^#!\/usr\/bin\/env bash/m);
  assert.match(script, /uname -s/);
  assert.match(script, /Darwin/);
  assert.match(script, /APPLE_DEVELOPMENT_TEAM/);
  assert.match(script, /ios run/);
  assert.match(script, /--no-watch/);
  assert.match(script, /ATRIUM_SERVER_URL/);
  assert.doesNotMatch(script, /uninstall|\brm -rf\b|simctl erase/i);
});

test('distribution docs cover zero-cost iOS and Android flows plus limitations', () => {
  const docs = readText('docs/deployment.md');
  const lower = docs.toLowerCase();
  for (const needle of [
    'android',
    'ios',
    'keystore.properties',
    'keytool',
    'adb install',
    'app-universal-debug.apk',
    'app-universal-release.apk',
    'android keystore',
    'apple keychain',
    'personal team',
    '7 days',
    'testflight',
    'apns',
    'play console',
    'atrium_server_url',
    'ios-resign.sh',
    'verification checklist',
  ]) {
    assert.ok(lower.includes(needle), `docs/deployment.md must mention ${needle}`);
  }

  const readme = readText('README.md');
  assert.match(readme, /iOS/);
  assert.match(readme, /Android/);

  const modules = readText('docs/architecture/modules.md');
  assert.match(modules, /## 16\. Tauri (.+)Wrapper \(Linux, macOS, iOS & Android\)/);
  assert.match(modules, /gen\/android/);
  assert.match(modules, /android-native-keyring-store/);
});

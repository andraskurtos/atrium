import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_DIR = resolve(__dirname, '..');

function readWebFile(relativePath) {
  return readFileSync(resolve(WEB_DIR, relativePath), 'utf8');
}

test('shared form primitives exist with canonical class names and className passthrough', () => {
  const files = {
    FormField: 'FormField.tsx',
    FormGrid: 'FormGrid.tsx',
    FormFooter: 'FormFooter.tsx',
    SecretField: 'SecretField.tsx',
  };

  for (const [name, file] of Object.entries(files)) {
    const path = `src/shared/components/${file}`;
    assert.ok(existsSync(resolve(WEB_DIR, path)), `missing ${path}`);
    const source = readWebFile(path);
    assert.match(source, new RegExp(`export function ${name}\\b`), `${file} must export ${name}`);
    assert.match(source, /className\?: string/, `${file} must accept a className prop`);
  }

  assert.match(readWebFile('src/shared/components/FormField.tsx'), /form-field/);
  assert.match(readWebFile('src/shared/components/FormField.tsx'), /field-label/);
  assert.match(readWebFile('src/shared/components/FormGrid.tsx'), /form-grid-/);
  assert.match(readWebFile('src/shared/components/FormFooter.tsx'), /form-footer/);
  assert.match(readWebFile('src/shared/components/SecretField.tsx'), /EyeIcon/);
  assert.match(readWebFile('src/shared/components/SecretField.tsx'), /EyeOffIcon/);
});

test('FormField preserves wrapping-label modal fields and bare field-group roots', () => {
  const source = readWebFile('src/shared/components/FormField.tsx');
  assert.match(source, /rootAs\?: 'div' \| 'label'/);
  assert.match(source, /bare\?: boolean/);
  assert.match(source, /rootAs === 'label'/);
  assert.match(source, /<label className=\{rootClassName\} htmlFor=\{htmlFor\}>/);
  assert.match(source, /joinClasses\('form-field', className\)/);
});

test('standalone account, auth and voice forms use the shared form primitives', () => {
  const consumers = [
    'src/features/account/AccountPage.tsx',
    'src/features/account/AuthScreen.tsx',
    'src/features/chat/VoiceSettingsCard.tsx',
  ];

  for (const relativePath of consumers) {
    const source = readWebFile(relativePath);
    for (const primitive of ['FormField', 'FormGrid', 'FormFooter', 'SecretField']) {
      assert.match(
        source,
        new RegExp(`\\b${primitive}\\b`),
        `${relativePath} must use shared ${primitive}`,
      );
    }
    assert.doesNotMatch(
      source,
      /className="form-field/,
      `${relativePath} must not hand-write form-field scaffolding`,
    );
    assert.doesNotMatch(
      source,
      /className="field-label-row/,
      `${relativePath} must not hand-write field-label-row scaffolding`,
    );
    assert.doesNotMatch(
      source,
      /className="form-grid-2/,
      `${relativePath} must not hand-write form-grid-2 scaffolding`,
    );
    assert.doesNotMatch(
      source,
      /className="form-footer/,
      `${relativePath} must not hand-write form-footer scaffolding`,
    );
  }
});

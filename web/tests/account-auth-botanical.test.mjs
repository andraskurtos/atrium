import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_DIR = resolve(__dirname, '..');
const REPO_DIR = resolve(WEB_DIR, '..');

test('account.css uses Botanical Paper tokens with zero hardcoded colors or legacy tokens', () => {
  const css = readFileSync(resolve(WEB_DIR, 'src/styles/account.css'), 'utf8');

  assert.doesNotMatch(
    css,
    /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/,
    'account.css must not contain hardcoded color literals',
  );
  assert.doesNotMatch(
    css,
    /--surface-muted|--duration-fast|--ease-tactile/,
    'account.css must not use legacy Atelier tokens',
  );

  assert.match(css, /var\(--surface-rail\)/, 'account.css must use --surface-rail for recessed tracks');
  assert.match(css, /var\(--radius-lg\)/, 'account.css must use --radius-lg (18px) for cards');
  assert.match(css, /var\(--radius-pill\)/, 'account.css must use --radius-pill for pill controls');
  assert.match(css, /var\(--dur-fast\)/, 'account.css must use --dur-fast motion token');
  assert.match(css, /var\(--ease-spring\)/, 'account.css must use --ease-spring motion token');
  assert.match(css, /var\(--font-display\)/, 'account.css must use --font-display');
  assert.match(css, /var\(--font-mono\)/, 'account.css must use --font-mono');
});

test('AccountPage.tsx and AuthScreen.tsx contain zero hardcoded color literals', () => {
  const accountPage = readFileSync(
    resolve(WEB_DIR, 'src/features/account/AccountPage.tsx'),
    'utf8',
  );
  const authScreen = readFileSync(
    resolve(WEB_DIR, 'src/features/account/AuthScreen.tsx'),
    'utf8',
  );

  assert.doesNotMatch(
    accountPage,
    /['"`](#[0-9a-fA-F]{3,8}|rgba?\([^)]+\))['"`]/,
    'AccountPage.tsx must not contain hardcoded color literals',
  );
  assert.doesNotMatch(
    authScreen,
    /['"`](#[0-9a-fA-F]{3,8}|rgba?\([^)]+\))['"`]/,
    'AuthScreen.tsx must not contain hardcoded color literals',
  );
});

test('web/AGENTS.md documents Botanical Paper invariants, split CSS, Bento Dashboard, 3-mode Chat, and 7-page Mobile Pager', () => {
  const guide = readFileSync(resolve(WEB_DIR, 'AGENTS.md'), 'utf8');

  assert.match(guide, /Botanical Paper/, 'web/AGENTS.md must reference Botanical Paper');
  assert.match(guide, /Bento/i, 'web/AGENTS.md must document Bento Dashboard');
  assert.match(guide, /7-page|7-Page/, 'web/AGENTS.md must document 7-Page Mobile Depth Pager');
  assert.match(guide, /3-mode|3-Mode|sidecar.*spotlight.*studio/i, 'web/AGENTS.md must document 3-mode Desktop AI Chat');

  for (const cssFile of [
    'notes-layout.css',
    'notes-editor.css',
    'university-courses.css',
    'university-modals.css',
    'learning-hub.css',
    'learning-workspace.css',
    'study-quizzes.css',
    'study-explainers.css',
    'mobile-pager.css',
  ]) {
    assert.ok(
      guide.includes(cssFile),
      `web/AGENTS.md must document split stylesheet ${cssFile}`,
    );
  }
});

test('docs/architecture/modules.md documents Botanical Paper UI surfaces', () => {
  const modulesDoc = readFileSync(
    resolve(REPO_DIR, 'docs/architecture/modules.md'),
    'utf8',
  );
  assert.match(modulesDoc, /Botanical Paper/i, 'modules.md must mention Botanical Paper');
  assert.match(modulesDoc, /7-page|depth pager/i, 'modules.md must mention 7-page mobile depth pager');
  assert.match(modulesDoc, /spotlight/i, 'modules.md must mention Spotlight chat mode');
});

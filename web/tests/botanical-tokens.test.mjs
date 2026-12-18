import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_DIR = resolve(__dirname, '..');
const STYLES_DIR = resolve(WEB_DIR, 'src/styles');

function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('self-hosted Outfit, Inter, and IBM Plex Mono fonts with zero external CDN requests', () => {
  const pkg = JSON.parse(readFileSync(resolve(WEB_DIR, 'package.json'), 'utf8'));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  assert.ok(deps['@fontsource-variable/outfit'], 'package.json must include @fontsource-variable/outfit');
  assert.ok(deps['@fontsource-variable/inter'], 'package.json must include @fontsource-variable/inter');
  assert.ok(deps['@fontsource/ibm-plex-mono'], 'package.json must include @fontsource/ibm-plex-mono');

  const mainTsx = readFileSync(resolve(WEB_DIR, 'src/main.tsx'), 'utf8');
  assert.match(mainTsx, /@fontsource-variable\/outfit/, 'main.tsx must import self-hosted Outfit');
  assert.match(mainTsx, /@fontsource-variable\/inter/, 'main.tsx must import self-hosted Inter');
  assert.match(mainTsx, /@fontsource\/ibm-plex-mono/, 'main.tsx must import self-hosted IBM Plex Mono');

  const indexHtml = readFileSync(resolve(WEB_DIR, 'index.html'), 'utf8');
  assert.doesNotMatch(indexHtml, /fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\./i, 'index.html must not load external font CDNs');
  assert.match(indexHtml, /content="#f7f7f5"/, 'index.html light theme-color must be Botanical Paper alabaster #f7f7f5');
  assert.match(indexHtml, /content="#111312"/, 'index.html dark theme-color must be Botanical Paper charcoal #111312');
});

test('tokens.css implements Botanical Paper 2-tier color-mix() token contract and motion tokens', () => {
  const tokensCss = readFileSync(resolve(STYLES_DIR, 'tokens.css'), 'utf8');

  // Tier 1 base semantic tokens
  const tier1Tokens = [
    '--bg',
    '--surface-rail',
    '--surface',
    '--surface-subtle',
    '--border',
    '--border-strong',
    '--text',
    '--text-muted',
    '--text-faint',
    '--accent',
    '--accent-fg',
    '--live',
    '--ok',
    '--warn',
    '--danger',
  ];
  for (const token of tier1Tokens) {
    assert.match(
      tokensCss,
      new RegExp(`${token}\\s*:`),
      `tokens.css must define Tier 1 token ${token}`,
    );
  }

  // Botanical Paper light & dark signature palette values
  assert.match(tokensCss, /--bg-light:\s*#f7f7f5/i);
  assert.match(tokensCss, /--bg-dark:\s*#111312/i);
  assert.match(tokensCss, /--accent-light:\s*#2d5a43/i);
  assert.match(tokensCss, /--accent-dark:\s*#52a87b/i);

  // Tier 2 derived tints via color-mix(in srgb, ...)
  const tier2Tokens = ['--accent-soft', '--live-soft', '--ok-soft', '--warn-soft', '--danger-soft'];
  for (const token of tier2Tokens) {
    assert.match(
      tokensCss,
      new RegExp(`${token}\\s*:\\s*color-mix\\(in srgb,`),
      `tokens.css must derive Tier 2 token ${token} via color-mix(in srgb, ...)`,
    );
  }

  // Typography & radii & motion tokens
  assert.match(tokensCss, /--font-display:\s*'Outfit'/);
  assert.match(tokensCss, /--font-body:\s*'Inter'/);
  assert.match(tokensCss, /--font-mono:\s*'IBM Plex Mono'/);
  assert.match(tokensCss, /--radius-lg:\s*18px/);
  assert.match(tokensCss, /--radius-rail:\s*20px/);
  assert.match(tokensCss, /--radius-pill:\s*9999px/);
  assert.match(tokensCss, /--ease-spring:\s*cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)/);
  assert.match(tokensCss, /--dur-fast:\s*160ms/);
  assert.match(tokensCss, /--dur-enter:\s*380ms/);
});

test('base.css primitives use Botanical Paper radii, hairlines, and reduced-motion-safe transitions', () => {
  const baseCss = readFileSync(resolve(STYLES_DIR, 'base.css'), 'utf8');
  assert.match(baseCss, /\.card\s*\{[\s\S]*?border-radius:\s*var\(--radius-lg\)/);
  assert.match(baseCss, /\.pill-accent\s*\{[\s\S]*?border-radius:\s*var\(--radius-pill\)/);
  assert.match(baseCss, /\.pill-neutral\s*\{[\s\S]*?border-radius:\s*var\(--radius-pill\)/);
  assert.match(baseCss, /\.btn\s*\{[\s\S]*?var\(--ease-spring\)/);
  assert.match(baseCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
});

test('zero hardcoded #hex, rgb(), or rgba() color literals outside tokens.css', () => {
  const cssFiles = readdirSync(STYLES_DIR)
    .filter((file) => file.endsWith('.css') && file !== 'tokens.css')
    .sort();

  assert.ok(cssFiles.length > 0, 'Expected feature CSS files in web/src/styles/');

  const violations = [];
  const colorLiteralRe = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(/g;

  for (const file of cssFiles) {
    const raw = readFileSync(resolve(STYLES_DIR, file), 'utf8');
    const stripped = stripCssComments(raw);
    const lines = stripped.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const matches = lines[i].match(colorLiteralRe);
      if (matches) {
        violations.push(`${file}:${i + 1}: ${matches.join(', ')} -> ${lines[i].trim()}`);
      }
    }
  }

  assert.deepEqual(
    violations,
    [],
    `Found hardcoded color literals outside tokens.css:\n${violations.join('\n')}`,
  );
});

test('styles.css keeps mobile-guard.css as the final @import', () => {
  const manifest = readFileSync(resolve(WEB_DIR, 'src/styles.css'), 'utf8');
  const imports = [...manifest.matchAll(/^@import\s+['"]([^'"]+)['"]\s*;/gm)].map((m) => m[1]);
  assert.ok(imports.length > 0, 'styles.css must contain @import statements');
  assert.equal(
    imports[imports.length - 1],
    './styles/mobile-guard.css',
    'mobile-guard.css must remain the final @import in web/src/styles.css',
  );
});

test('active branch has no prototype ?variant= switcher', () => {
  const appTsx = readFileSync(resolve(WEB_DIR, 'src/App.tsx'), 'utf8');
  assert.doesNotMatch(appTsx, /PrototypeSwitcher/, 'App.tsx must not reference PrototypeSwitcher');
});

test('root document scrollbar is hidden globally without disabling scrolling', () => {
  const baseCss = readFileSync(resolve(STYLES_DIR, 'base.css'), 'utf8');
  assert.match(baseCss, /html,\s*body\s*\{\s*scrollbar-width:\s*none;\s*\}/s);
  assert.match(baseCss, /html::-webkit-scrollbar,\s*body::-webkit-scrollbar\s*\{\s*display:\s*none;\s*\}/s);
});

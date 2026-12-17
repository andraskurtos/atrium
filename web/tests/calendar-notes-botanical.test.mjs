import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_DIR = resolve(__dirname, '..');
const STYLES_DIR = resolve(WEB_DIR, 'src/styles');

test('notes.css is split into cohesive sub-files imported before mobile-guard.css', () => {
  assert.equal(
    existsSync(resolve(STYLES_DIR, 'notes.css')),
    false,
    'Monolithic notes.css should be removed after splitting into cohesive sub-files',
  );

  const expectedSubFiles = [
    'notes-layout.css',
    'notes-editor.css',
    'notes-citations-wikilinks.css',
    'ink.css',
    'recipes.css',
  ];

  for (const file of expectedSubFiles) {
    assert.equal(
      existsSync(resolve(STYLES_DIR, file)),
      true,
      `Expected notes sub-stylesheet ${file} to exist`,
    );
  }

  const manifest = readFileSync(resolve(WEB_DIR, 'src/styles.css'), 'utf8');
  const imports = [...manifest.matchAll(/^@import\s+['"]([^'"]+)['"]\s*;/gm)].map((m) => m[1]);

  for (const file of expectedSubFiles) {
    assert.ok(
      imports.includes(`./styles/${file}`),
      `styles.css must import ./styles/${file}`,
    );
  }

  assert.equal(
    imports[imports.length - 1],
    './styles/mobile-guard.css',
    'mobile-guard.css must remain the final @import in styles.css',
  );
});

test('calendar.css uses Botanical Paper card radii, pill controls, and Outfit/IBM Plex Mono typography', () => {
  const calendarCss = readFileSync(resolve(STYLES_DIR, 'calendar.css'), 'utf8');
  assert.match(calendarCss, /var\(--radius-lg\)/, 'calendar.css should use --radius-lg for 18px cards/modals');
  assert.match(calendarCss, /var\(--radius-pill\)/, 'calendar.css should use --radius-pill for pill controls');
  assert.match(calendarCss, /var\(--font-display\)/, 'calendar.css should use --font-display (Outfit) for headings');
  assert.match(calendarCss, /var\(--font-mono\)/, 'calendar.css should use --font-mono (IBM Plex Mono) for times/dates');
  assert.match(calendarCss, /var\(--ease-spring\)/, 'calendar.css should use --ease-spring motion token');
});

test('notes sub-stylesheets use Botanical Paper tokens and typography', () => {
  const layoutCss = readFileSync(resolve(STYLES_DIR, 'notes-layout.css'), 'utf8');
  const editorCss = readFileSync(resolve(STYLES_DIR, 'notes-editor.css'), 'utf8');
  const citationsCss = readFileSync(resolve(STYLES_DIR, 'notes-citations-wikilinks.css'), 'utf8');
  const inkCss = readFileSync(resolve(STYLES_DIR, 'ink.css'), 'utf8');
  const recipesCss = readFileSync(resolve(STYLES_DIR, 'recipes.css'), 'utf8');

  assert.match(layoutCss, /var\(--radius-lg\)/, 'notes-layout.css should use --radius-lg');
  assert.match(layoutCss, /var\(--radius-pill\)/, 'notes-layout.css should use --radius-pill');
  assert.match(layoutCss, /var\(--font-display\)/, 'notes-layout.css should use --font-display');

  assert.match(editorCss, /var\(--font-display\)/, 'notes-editor.css should use --font-display for markdown headings');
  assert.match(editorCss, /var\(--font-mono\)/, 'notes-editor.css should use --font-mono for code blocks');

  assert.match(citationsCss, /var\(--radius-pill\)/, 'notes-citations-wikilinks.css should use --radius-pill for citation chips');
  assert.match(inkCss, /touch-action:\s*none/, 'ink.css must preserve touch-action: none for iPadOS/stylus');
  assert.match(recipesCss, /var\(--radius-lg\)/, 'recipes.css should use --radius-lg');
});

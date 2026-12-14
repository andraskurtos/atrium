import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/**
 * Reads web/src/styles.css and recursively inlines local @import statements
 * in exact cascade order so CSS invariant tests inspect the real bundled order.
 */
export function readCombinedStyles(entryCssPath) {
  const seen = new Set();
  function expand(filePath) {
    const abs = resolve(filePath);
    if (seen.has(abs)) return '';
    seen.add(abs);
    const dir = dirname(abs);
    const content = readFileSync(abs, 'utf8');
    return content.replace(
      /^@import\s+['"](\.[^'"]+)['"]\s*;\s*$/gm,
      (_match, relImport) => expand(resolve(dir, relImport)),
    );
  }
  return expand(entryCssPath);
}

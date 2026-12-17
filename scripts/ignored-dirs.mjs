// Directories that are generated, installed, or runtime-only state and must
// never be scanned by repository tooling (map generation, docs audit, etc.).
export const IGNORED_DIRS = new Set([
  'bin',
  'obj',
  'node_modules',
  'dist',
  'dev-dist',
  '.git',
  'uploads',
]);

export function isIgnoredDirName(name) {
  return IGNORED_DIRS.has(name);
}

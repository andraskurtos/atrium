/** True when a drag event carries Files (not just text/links). */
export function isFileDrag(types: readonly string[] | null | undefined): boolean {
  if (!types) return false;
  return types.includes('Files');
}

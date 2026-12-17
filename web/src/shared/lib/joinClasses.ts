/** Join truthy class names with single spaces. */
export function joinClasses(
  ...parts: Array<string | undefined | null | false>
): string {
  return parts.filter(Boolean).join(' ');
}

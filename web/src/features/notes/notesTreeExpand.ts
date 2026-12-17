export type NotesTreeExpandedNodes = Record<string, boolean>;

export function isTreeNodeExpanded(
  expandedNodes: NotesTreeExpandedNodes,
  key: string,
  defaultOpen = true,
): boolean {
  return expandedNodes[key] ?? defaultOpen;
}

export function expandTreeNode(
  expandedNodes: NotesTreeExpandedNodes,
  key: string,
): NotesTreeExpandedNodes {
  return { ...expandedNodes, [key]: true };
}

export function toggleTreeNode(
  expandedNodes: NotesTreeExpandedNodes,
  key: string,
  defaultOpen = true,
): NotesTreeExpandedNodes {
  return {
    ...expandedNodes,
    [key]: !isTreeNodeExpanded(expandedNodes, key, defaultOpen),
  };
}

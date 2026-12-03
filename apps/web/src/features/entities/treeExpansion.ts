export type TreeExpansionState = {
  expandedIds: Set<string>;
  collapsedIds: Set<string>;
  selectedPathKey: string;
};

export function createDefaultTreeState(rootIds: readonly string[]): TreeExpansionState {
  return { expandedIds: new Set(rootIds), collapsedIds: new Set(), selectedPathKey: '' };
}

export function ensureDefaultRootExpansion(state: TreeExpansionState, rootIds: readonly string[]) {
  const nextExpandedIds = new Set(state.expandedIds);
  let changed = false;
  for (const id of rootIds) {
    if (nextExpandedIds.has(id) || state.collapsedIds.has(id)) continue;
    nextExpandedIds.add(id);
    changed = true;
  }
  return changed ? { ...state, expandedIds: nextExpandedIds } : state;
}

export function applySelectionPathExpansion(state: TreeExpansionState, pathIds: readonly string[], pathKey: string): TreeExpansionState {
  if (!pathKey || state.selectedPathKey === pathKey) return state;
  const nextExpandedIds = new Set(state.expandedIds);
  const nextCollapsedIds = new Set(state.collapsedIds);
  for (const id of pathIds) {
    nextExpandedIds.add(id);
    nextCollapsedIds.delete(id);
  }
  return { expandedIds: nextExpandedIds, collapsedIds: nextCollapsedIds, selectedPathKey: pathKey };
}

export function toggleTreeNode(state: TreeExpansionState, id: string): TreeExpansionState {
  const nextExpandedIds = new Set(state.expandedIds);
  const nextCollapsedIds = new Set(state.collapsedIds);
  if (nextExpandedIds.has(id) && !nextCollapsedIds.has(id)) {
    nextExpandedIds.delete(id);
    nextCollapsedIds.add(id);
  } else {
    nextExpandedIds.add(id);
    nextCollapsedIds.delete(id);
  }
  return { ...state, expandedIds: nextExpandedIds, collapsedIds: nextCollapsedIds };
}

export function expandAllTreeState(state: TreeExpansionState, ids: readonly string[]): TreeExpansionState {
  return { ...state, expandedIds: new Set(ids), collapsedIds: new Set() };
}

export function collapseAllTreeState(state: TreeExpansionState, ids: readonly string[] = [], selectedPathKey = state.selectedPathKey): TreeExpansionState {
  return { ...state, expandedIds: new Set(), collapsedIds: new Set(ids), selectedPathKey };
}

export function expandedIdsForRender(state: TreeExpansionState, options: { allNodeIds: readonly string[]; hasActiveFilter: boolean }) {
  return { expandedIds: options.hasActiveFilter ? new Set(options.allNodeIds) : state.expandedIds };
}

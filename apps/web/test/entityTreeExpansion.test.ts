import test from 'node:test';
import assert from 'node:assert/strict';
import { applySelectionPathExpansion, collapseAllTreeState, createDefaultTreeState, ensureDefaultRootExpansion, expandedIdsForRender, toggleTreeNode } from '../src/features/entities/treeExpansion';

const allIds = ['root', 'mist', 'archive', 'market', 'desert'];
const rootIds = ['root'];
const pathToMist = ['root', 'mist'];

test('manual collapse hides children, re-expand restores them, and selection stays unchanged by state helpers', () => {
  const initial = createDefaultTreeState(rootIds);
  assert.deepEqual([...expandedIdsForRender(initial, { allNodeIds: allIds, hasActiveFilter: false }).expandedIds].sort(), ['root']);

  const collapsedRoot = toggleTreeNode(initial, 'root');
  assert.equal(expandedIdsForRender(collapsedRoot, { allNodeIds: allIds, hasActiveFilter: false }).expandedIds.has('root'), false);

  const reopenedRoot = toggleTreeNode(collapsedRoot, 'root');
  assert.equal(expandedIdsForRender(reopenedRoot, { allNodeIds: allIds, hasActiveFilter: false }).expandedIds.has('root'), true);
});

test('manual collapse wins over selected path and same selected path does not reopen it', () => {
  const selectedOpen = applySelectionPathExpansion(createDefaultTreeState(rootIds), pathToMist, 'root>mist');
  const collapsedMist = toggleTreeNode(selectedOpen, 'mist');
  assert.equal(expandedIdsForRender(collapsedMist, { allNodeIds: allIds, hasActiveFilter: false }).expandedIds.has('mist'), false);

  const recreatedSameSelection = applySelectionPathExpansion(collapsedMist, pathToMist, 'root>mist');
  assert.equal(expandedIdsForRender(recreatedSameSelection, { allNodeIds: allIds, hasActiveFilter: false }).expandedIds.has('mist'), false);
});

test('new selection path opens ancestors and the current node for child-card navigation', () => {
  const collapsedMist = toggleTreeNode(applySelectionPathExpansion(createDefaultTreeState(rootIds), pathToMist, 'root>mist'), 'mist');
  const nextSelection = applySelectionPathExpansion(collapsedMist, ['root', 'mist', 'archive'], 'root>mist>archive');
  const rendered = expandedIdsForRender(nextSelection, { allNodeIds: allIds, hasActiveFilter: false }).expandedIds;

  assert.equal(rendered.has('root'), true);
  assert.equal(rendered.has('mist'), true);
  assert.equal(rendered.has('archive'), true);
});

test('collapse all truly collapses roots and filtering is derived without polluting manual state', () => {
  const collapsed = collapseAllTreeState(createDefaultTreeState(rootIds), allIds, 'root');
  assert.equal(expandedIdsForRender(collapsed, { allNodeIds: allIds, hasActiveFilter: false }).expandedIds.has('root'), false);
  const afterRecordRecreation = applySelectionPathExpansion(ensureDefaultRootExpansion(collapsed, rootIds), ['root'], 'root');
  assert.equal(expandedIdsForRender(afterRecordRecreation, { allNodeIds: allIds, hasActiveFilter: false }).expandedIds.has('root'), false);

  const filtered = expandedIdsForRender(collapsed, { allNodeIds: allIds, hasActiveFilter: true });
  assert.deepEqual([...filtered.expandedIds].sort(), [...allIds].sort());

  const afterFilter = expandedIdsForRender(collapsed, { allNodeIds: allIds, hasActiveFilter: false });
  assert.equal(afterFilter.expandedIds.has('root'), false);
});

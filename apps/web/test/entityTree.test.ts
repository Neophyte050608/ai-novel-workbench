import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEntityTree, entityCanonStatus, filterTree, getAncestorPath, type EntityRecord } from '../src/features/entities/model';

function row(id: string, parentId?: string | null): EntityRecord {
  return { id, name: id, fields: { name: id, parentId } };
}

function flattenIds(nodes: ReturnType<typeof buildEntityTree>): string[] {
  return nodes.flatMap((node) => [node.record.id, ...flattenIds(node.children)]);
}

test('buildEntityTree keeps three-level depth and descendant counts', () => {
  const tree = buildEntityTree([row('root'), row('child', 'root'), row('leaf', 'child'), row('sibling', 'root')]);
  assert.deepEqual(tree.map((node) => node.record.id), ['root']);
  const root = tree[0];
  assert.equal(root.depth, 0);
  assert.equal(root.descendantCount, 3);
  assert.deepEqual(root.children.map((node) => [node.record.id, node.depth, node.descendantCount]), [
    ['child', 1, 1],
    ['sibling', 1, 0],
  ]);
  assert.deepEqual(root.children[0].children.map((node) => [node.record.id, node.depth, node.descendantCount]), [['leaf', 2, 0]]);
});

test('buildEntityTree keeps orphan and cyclic nodes once', () => {
  const records = [row('orphan', 'missing'), row('cycle-a', 'cycle-b'), row('cycle-b', 'cycle-a'), row('self', 'self'), row('normal')];
  const tree = buildEntityTree(records);
  assert.deepEqual(flattenIds(tree).sort(), records.map((record) => record.id).sort());
  assert.equal(new Set(flattenIds(tree)).size, records.length);
  assert.deepEqual(tree.map((node) => node.record.id), ['orphan', 'cycle-a', 'cycle-b', 'self', 'normal']);
});

test('filterTree keeps matched nodes and their ancestors', () => {
  const tree = buildEntityTree([row('root'), row('child', 'root'), row('leaf', 'child'), row('other', 'root')]);
  const result = filterTree(tree, (record) => record.id === 'leaf');
  assert.deepEqual([...result.matchedIds], ['leaf']);
  assert.deepEqual(flattenIds(result.nodes), ['root', 'child', 'leaf']);
  assert.equal(result.nodes[0].children[0].record.id, 'child');
});

test('getAncestorPath returns records from root to self', () => {
  const records = [row('root'), row('child', 'root'), row('leaf', 'child'), row('orphan', 'missing')];
  assert.deepEqual(getAncestorPath(records, 'leaf').map((record) => record.id), ['root', 'child', 'leaf']);
  assert.deepEqual(getAncestorPath(records, 'orphan').map((record) => record.id), ['orphan']);
});

test('entityCanonStatus supports explicit fields and legacy localized status without fabricating missing drafts', () => {
  assert.equal(entityCanonStatus({ id: 'explicit', name: 'explicit', status: '进行中', fields: { canonStatus: 'archived', status: 'active' } }), 'archived');
  assert.equal(entityCanonStatus({ id: 'legacy', name: 'legacy', status: '已确认', fields: {} }), 'confirmed');
  assert.equal(entityCanonStatus({ id: 'business', name: 'business', status: '隐藏', fields: { status: 'hidden' } }), undefined);
  assert.equal(entityCanonStatus({ id: 'missing', name: 'missing', fields: {} }), undefined);
});

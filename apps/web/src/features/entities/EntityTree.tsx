import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Button, Tag, Typography } from '@douyinfe/semi-ui';
import { IconChevronDown, IconChevronRight } from '@douyinfe/semi-icons';
import { statusLabel } from '../../shared/i18n/status';
import { EntityCanonMark } from './EntityCanonMark';
import { buildEntityTree, entityCanonStatus, filterTree, getAncestorPath, normalizeCanonStatus, type EntityRecord, type EntityTreeNode, type ModuleConfig } from './model';
import { applySelectionPathExpansion, collapseAllTreeState, createDefaultTreeState, ensureDefaultRootExpansion, expandedIdsForRender, expandAllTreeState, toggleTreeNode } from './treeExpansion';

const { Text } = Typography;

type EntityTreeProps = {
  records: EntityRecord[];
  visibleRecords: EntityRecord[];
  selectedId?: string;
  query: string;
  hasActiveFilter: boolean;
  config: ModuleConfig;
  onSelect: (id: string) => void;
};

export function EntityTree({ records, visibleRecords, selectedId, query, hasActiveFilter, config, onSelect }: EntityTreeProps) {
  const fullTree = useMemo(() => buildEntityTree(records), [records]);
  const rootIds = useMemo(() => fullTree.map((node) => node.record.id), [fullTree]);
  const [treeState, setTreeState] = useState(() => createDefaultTreeState(rootIds));
  const visibleIds = useMemo(() => new Set(visibleRecords.map((record) => record.id)), [visibleRecords]);
  const filtered = useMemo(() => hasActiveFilter ? filterTree(fullTree, (record) => visibleIds.has(record.id)) : { nodes: fullTree, matchedIds: new Set<string>() }, [fullTree, hasActiveFilter, visibleIds]);
  const selectedPathIds = useMemo(() => getAncestorPath(records, selectedId ?? '').map((record) => record.id), [records, selectedId]);
  const selectedPathKey = selectedPathIds.join('>');
  const selectedAncestorIds = useMemo(() => new Set(selectedPathIds), [selectedPathIds]);
  const allNodeIds = useMemo(() => collectNodeIds(filtered.nodes), [filtered.nodes]);
  const renderExpandedIds = expandedIdsForRender(treeState, { allNodeIds, hasActiveFilter }).expandedIds;
  const displayedTree = filtered.nodes;

  useEffect(() => {
    if (hasActiveFilter) return;
    setTreeState((current) => ensureDefaultRootExpansion(current, rootIds));
  }, [rootIds, hasActiveFilter]);

  useEffect(() => {
    if (!selectedId || hasActiveFilter) return;
    setTreeState((current) => applySelectionPathExpansion(current, selectedPathIds, selectedPathKey));
  }, [hasActiveFilter, selectedId, selectedPathIds, selectedPathKey]);

  function isExpanded(node: EntityTreeNode) {
    return renderExpandedIds.has(node.record.id);
  }

  function toggleNode(id: string) {
    setTreeState((current) => toggleTreeNode(current, id));
  }

  function expandAll() {
    setTreeState((current) => expandAllTreeState(current, allNodeIds));
  }

  function collapseAll() {
    setTreeState((current) => collapseAllTreeState(current, allNodeIds));
  }

  return <div className="spirit-entity-tree">
    <div className="spirit-entity-tree__toolbar"><Button theme="borderless" size="small" onClick={expandAll}>全部展开</Button><Text type="tertiary">·</Text><Button theme="borderless" size="small" onClick={collapseAll}>收起</Button></div>
    <div className="spirit-entity-tree__rows">{displayedTree.map((node) => <EntityTreeRow key={node.record.id} node={node} selectedId={selectedId} query={query} config={config} expanded={isExpanded(node)} expandedIds={renderExpandedIds} selectedAncestorIds={selectedAncestorIds} matchedIds={filtered.matchedIds} filterActive={hasActiveFilter} onToggle={toggleNode} onSelect={onSelect} />)}</div>
  </div>;
}

type EntityTreeRowProps = {
  node: EntityTreeNode;
  selectedId?: string;
  query: string;
  config: ModuleConfig;
  expanded: boolean;
  expandedIds: Set<string>;
  selectedAncestorIds: Set<string>;
  matchedIds: Set<string>;
  filterActive: boolean;
  onToggle: (id: string) => void;
  onSelect: (id: string) => void;
};

function EntityTreeRow({ node, selectedId, query, config, expanded, expandedIds, selectedAncestorIds, matchedIds, filterActive, onToggle, onSelect }: EntityTreeRowProps) {
  const hasChildren = node.children.length > 0;
  const canonStatus = entityCanonStatus(node.record);
  const rawLifeStatus = String(node.record.fields.lifeStatus ?? node.record.fields.lifecycleStatus ?? (normalizeCanonStatus(node.record.fields.status) ? '' : node.record.fields.status) ?? (canonStatus ? '' : node.record.status) ?? '').trim();
  const lifeStatusLabel = rawLifeStatus && rawLifeStatus !== 'alive' && rawLifeStatus !== 'active' ? statusLabel(rawLifeStatus, rawLifeStatus) : '';
  const isMatched = !filterActive || matchedIds.has(node.record.id);
  return <>
    <button type="button" className={['spirit-entity-tree-row', selectedId === node.record.id ? 'is-selected' : '', filterActive && !isMatched ? 'is-ancestor' : '', isMatched ? 'is-matched' : ''].filter(Boolean).join(' ')} style={{ '--tree-indent': `${node.depth * 16}px` } as CSSProperties} aria-pressed={selectedId === node.record.id} onClick={() => onSelect(node.record.id)}>
      <span className="spirit-entity-tree-row__indent" aria-hidden="true" />
      {hasChildren ? <span role="button" tabIndex={0} className="spirit-entity-tree-row__toggle" aria-expanded={expanded} aria-label={`${expanded ? '收起' : '展开'} ${node.record.name}`} onClick={(event) => { event.stopPropagation(); onToggle(node.record.id); }} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); onToggle(node.record.id); } }}>{expanded ? <IconChevronDown /> : <IconChevronRight />}</span> : <span className="spirit-entity-tree-row__toggle" aria-hidden="true" />}
      <span className="spirit-entity-tree-row__type" aria-hidden="true" data-kind={config.kind}>{treeGlyph(config.kind)}</span>
      <span className="spirit-entity-tree-row__name">{highlightText(node.record.name, query, isMatched)}{lifeStatusLabel ? <Tag size="small" className="spirit-character-row__life">{lifeStatusLabel}</Tag> : null}</span>
      {canonStatus ? <EntityCanonMark status={canonStatus} /> : null}
      <span className="spirit-entity-tree-row__count">{node.descendantCount > 0 ? node.descendantCount : ''}</span>
    </button>
    {expanded ? node.children.map((child) => <EntityTreeRow key={child.record.id} node={child} selectedId={selectedId} query={query} config={config} expanded={expandedIds.has(child.record.id)} expandedIds={expandedIds} selectedAncestorIds={selectedAncestorIds} matchedIds={matchedIds} filterActive={filterActive} onToggle={onToggle} onSelect={onSelect} />) : null}
  </>;
}

function collectNodeIds(nodes: EntityTreeNode[]): string[] {
  return nodes.flatMap((node) => [node.record.id, ...collectNodeIds(node.children)]);
}

function treeGlyph(kind: ModuleConfig['kind']) {
  return kind === 'locations' ? '地' : '势';
}

function highlightText(text: string, query: string, active: boolean): ReactNode {
  const needle = active ? query.trim() : '';
  if (!needle) return text;
  const lowerText = text.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  const parts: ReactNode[] = [];
  let cursor = 0;
  let index = lowerText.indexOf(lowerNeedle, cursor);
  while (index >= 0) {
    if (index > cursor) parts.push(text.slice(cursor, index));
    parts.push(<mark key={`${index}-${needle}`}>{text.slice(index, index + needle.length)}</mark>);
    cursor = index + needle.length;
    index = lowerText.indexOf(lowerNeedle, cursor);
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts.length > 0 ? parts : text;
}

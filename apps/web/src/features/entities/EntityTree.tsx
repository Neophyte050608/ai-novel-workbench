import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Button, Tag, Typography } from '@douyinfe/semi-ui';
import { IconChevronDown, IconChevronRight } from '@douyinfe/semi-icons';
import { statusLabel } from '../../shared/i18n/status';
import { EntityCanonMark } from './EntityCanonMark';
import { entityCanonStatus, filterTree, normalizeCanonStatus, type EntityRecord, type EntityTreeNode, type ModuleConfig } from './model';
import { applySelectionPathExpansion, collapseAllTreeState, createDefaultTreeState, ensureDefaultRootExpansion, expandedIdsForRender, expandAllTreeState, toggleTreeNode } from './treeExpansion';
import { locationGlyph, locationLifecycleLabel, locationRoleLabel } from './locationFields';

const { Text } = Typography;

type EntityTreeProps = {
  records: EntityRecord[];
  fullTree: EntityTreeNode[];
  selectedPath: EntityRecord[];
  visibleRecords: EntityRecord[];
  selectedId?: string;
  query: string;
  hasActiveFilter: boolean;
  config: ModuleConfig;
  onSelect: (id: string) => void;
  empty?: ReactNode;
};

export function EntityTree({ records, fullTree, selectedPath, visibleRecords, selectedId, query, hasActiveFilter, config, onSelect, empty }: EntityTreeProps) {
  const isLocation = config.kind === 'locations';
  const rootIds = useMemo(() => fullTree
    .filter(({ record }) => !isLocation || ['主要舞台', '主舞台'].includes(locationRoleLabel(record.fields.narrativeRole)))
    .map((node) => node.record.id), [fullTree, isLocation]);
  const [treeState, setTreeState] = useState(() => createDefaultTreeState(rootIds));
  const rowsRef = useRef<HTMLDivElement>(null);
  const visibleIds = useMemo(() => new Set(visibleRecords.map((record) => record.id)), [visibleRecords]);
  const filtered = useMemo(() => hasActiveFilter ? filterTree(fullTree, (record) => visibleIds.has(record.id)) : { nodes: fullTree, matchedIds: new Set<string>() }, [fullTree, hasActiveFilter, visibleIds]);
  const selectedPathIds = useMemo(() => selectedPath.map((record) => record.id), [selectedPath]);
  const selectedPathKey = selectedPathIds.join('>');
  const allNodeIds = useMemo(() => collectNodeIds(filtered.nodes), [filtered.nodes]);
  const renderExpandedIds = expandedIdsForRender(treeState, { allNodeIds, hasActiveFilter }).expandedIds;
  const displayedTree = filtered.nodes;

  useEffect(() => {
    if (hasActiveFilter) return;
    setTreeState((current) => ensureDefaultRootExpansion(current, rootIds));
  }, [rootIds, hasActiveFilter]);

  useEffect(() => {
    if (!selectedId || hasActiveFilter) return;
    setTreeState((current) => applySelectionPathExpansion(current, isLocation ? selectedPathIds.slice(0, -1) : selectedPathIds, selectedPathKey));
  }, [hasActiveFilter, isLocation, selectedId, selectedPathIds, selectedPathKey]);

  useEffect(() => {
    if (!isLocation || !rowsRef.current) return;
    const rows = rowsRef.current;
    const selected = rows.querySelector('.is-selected');
    if (!selected) return;
    const bounds = rows.getBoundingClientRect();
    const row = selected.getBoundingClientRect();
    if (row.top < bounds.top) rows.scrollTop += row.top - bounds.top;
    if (row.bottom > bounds.bottom) rows.scrollTop += row.bottom - bounds.bottom;
  }, [isLocation, selectedId, treeState.selectedPathKey]);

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
    setTreeState((current) => {
      const collapsed = collapseAllTreeState(current, allNodeIds);
      if (!isLocation) return collapsed;
      const ancestors = selectedPathIds.slice(0, -1);
      return { ...collapsed, expandedIds: new Set(ancestors), collapsedIds: new Set(allNodeIds.filter((id) => !ancestors.includes(id))) };
    });
  }

  return <div className="spirit-entity-tree paper-list paper-list--compact paper-list--column">
    <div className="spirit-entity-tree__toolbar paper-toolbar--center paper-list--fields">
      {isLocation ? <span className="spirit-location-tree-count" aria-live="polite">{hasActiveFilter ? `命中 ${filtered.matchedIds.size} 处` : `${records.length} 处地点 · ${fullTree.length} 个区域`}</span> : null}
      <Button theme="borderless" size="small" disabled={isLocation && (hasActiveFilter || !records.length)} onClick={expandAll}>全部展开</Button><Text type="tertiary" aria-hidden="true">·</Text><Button theme="borderless" size="small" disabled={isLocation && (hasActiveFilter || !records.length)} onClick={collapseAll}>收起</Button>
    </div>
    <div className="spirit-entity-tree__rows" ref={rowsRef}>{displayedTree.length ? <ul className="spirit-entity-tree__branch">{displayedTree.map((node) => <EntityTreeRow key={node.record.id} node={node} selectedId={selectedId} query={query} config={config} expanded={isExpanded(node)} expandedIds={renderExpandedIds} matchedIds={filtered.matchedIds} filterActive={hasActiveFilter} onToggle={toggleNode} onSelect={onSelect} />)}</ul> : empty}</div>
  </div>;
}

type EntityTreeRowProps = {
  node: EntityTreeNode;
  selectedId?: string;
  query: string;
  config: ModuleConfig;
  expanded: boolean;
  expandedIds: Set<string>;
  matchedIds: Set<string>;
  filterActive: boolean;
  onToggle: (id: string) => void;
  onSelect: (id: string) => void;
};

function EntityTreeRow({ node, selectedId, query, config, expanded, expandedIds, matchedIds, filterActive, onToggle, onSelect }: EntityTreeRowProps) {
  const childrenId = useId();
  const isLocation = config.kind === 'locations';
  const hasChildren = node.children.length > 0;
  const canonStatus = entityCanonStatus(node.record);
  const rawLifeStatus = String(node.record.fields.lifeStatus ?? node.record.fields.lifecycleStatus ?? (normalizeCanonStatus(node.record.fields.status) ? '' : node.record.fields.status) ?? (canonStatus ? '' : node.record.status) ?? '').trim();
  const lifeStatus = isLocation ? locationLifecycleLabel(rawLifeStatus) : statusLabel(rawLifeStatus, rawLifeStatus);
  const lifeStatusLabel = !['alive', 'active', '存续'].includes(rawLifeStatus) && lifeStatus !== '存续' ? lifeStatus : '';
  const isMatched = !filterActive || matchedIds.has(node.record.id);
  const selected = selectedId === node.record.id;
  const chevron = expanded ? <IconChevronDown /> : <IconChevronRight />;
  return <li>
    <div className={['spirit-entity-tree-row paper-list paper-list--fields', selected ? 'is-selected' : '', filterActive && !isMatched ? 'is-ancestor' : '', filterActive && isMatched ? 'is-matched' : ''].filter(Boolean).join(' ')} style={{ '--tree-indent': `${node.depth * 16}px` } as CSSProperties} data-nested={node.depth > 0}>
      <span className="spirit-entity-tree-row__indent" aria-hidden="true" />
      {hasChildren && (!isLocation || !filterActive)
        ? <button type="button" className="spirit-entity-tree-row__toggle paper-list" aria-expanded={expanded} aria-controls={childrenId} aria-label={`${expanded ? '收起' : '展开'} ${node.record.name}`} onClick={() => onToggle(node.record.id)}>{chevron}</button>
        : <span className="spirit-entity-tree-row__toggle paper-list" aria-hidden="true">{hasChildren ? chevron : null}</span>}
      <button type="button" className="spirit-entity-tree-row__select paper-toolbar--center paper-list--fields paper-list--rows" aria-pressed={selected} onClick={() => onSelect(node.record.id)}>
        <span className="spirit-entity-tree-row__type paper-section-title paper-list" aria-hidden="true" data-kind={config.kind}>{isLocation ? locationGlyph(node.record.type) : '势'}</span>
        <span className="spirit-entity-tree-row__name paper-section-title paper-list--fields">{highlightText(node.record.name, query, isMatched)}</span>
        {lifeStatusLabel ? <Tag size="small" className="spirit-character-row__life">{lifeStatusLabel}</Tag> : null}
        {canonStatus && (!isLocation || canonStatus !== 'confirmed') ? <EntityCanonMark status={canonStatus} /> : null}
        {node.descendantCount > 0 ? <span className="spirit-entity-tree-row__count" aria-label={`下辖 ${node.descendantCount} 处`}>{node.descendantCount}</span> : null}
      </button>
    </div>
    {hasChildren ? <ul id={childrenId} className="spirit-entity-tree__branch" hidden={!expanded}>
      {expanded ? node.children.map((child) => <EntityTreeRow key={child.record.id} node={child} selectedId={selectedId} query={query} config={config} expanded={expandedIds.has(child.record.id)} expandedIds={expandedIds} matchedIds={matchedIds} filterActive={filterActive} onToggle={onToggle} onSelect={onSelect} />) : null}
    </ul> : null}
  </li>;
}

function collectNodeIds(nodes: EntityTreeNode[]): string[] {
  return nodes.flatMap((node) => [node.record.id, ...collectNodeIds(node.children)]);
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

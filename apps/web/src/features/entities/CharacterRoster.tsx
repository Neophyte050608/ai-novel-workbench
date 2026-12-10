import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button, Tag, Typography } from '@douyinfe/semi-ui';
import { IconChevronDown, IconChevronRight } from '@douyinfe/semi-icons';
import { t } from '../../shared/i18n';
import { statusLabel } from '../../shared/i18n/status';
import { ImportanceTicks } from '../../shared/ui/book-spirit';
import { EntityCanonMark } from './EntityCanonMark';
import { entityCanonStatus, groupByImportanceTier, normalizeCanonStatus, sortRoster, type EntityRecord, type ImportanceTier, type RosterSort } from './model';

const { Text } = Typography;
const tierLabels: Record<ImportanceTier['key'], string> = { core: '核心', major: '要角', minor: '配角', extra: '路人' };

type CharacterRosterProps = {
  records: EntityRecord[];
  selectedId?: string;
  query: string;
  hasActiveFilter: boolean;
  totalCount: number;
  sort: RosterSort;
  onSelect: (id: string) => void;
  onClear: () => void;
  view?: 'list' | 'grid';
};

export function CharacterRoster({ records, selectedId, query, hasActiveFilter, totalCount, sort, onSelect, onClear, view = 'list' }: CharacterRosterProps) {
  const [collapsed, setCollapsed] = useState<Set<ImportanceTier['key']>>(() => new Set(['extra']));
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());
  const sortedRecords = useMemo(() => sortRoster(records, sort), [records, sort]);
  const groups = useMemo(() => groupByImportanceTier(sortedRecords), [sortedRecords]);
  const searchActive = Boolean(query.trim());

  useEffect(() => {
    if (!selectedId || sort !== 'importance' || searchActive) return;
    const selectedGroup = groups.find((group) => group.records.some((record) => record.id === selectedId));
    if (!selectedGroup || !collapsed.has(selectedGroup.tier.key)) return;
    setCollapsed((current) => {
      const next = new Set(current);
      next.delete(selectedGroup.tier.key);
      return next;
    });
  }, [collapsed, groups, searchActive, selectedId, sort]);

  useEffect(() => {
    if (!selectedId) return;
    rowRefs.current.get(selectedId)?.scrollIntoView({ block: 'nearest' });
  }, [collapsed, selectedId, sortedRecords]);

  function setRowRef(id: string, node: HTMLButtonElement | null) {
    if (node) rowRefs.current.set(id, node);
    else rowRefs.current.delete(id);
  }

  function toggleTier(key: ImportanceTier['key']) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (sortedRecords.length === 0) return;
    event.preventDefault();
    const currentIndex = selectedId ? sortedRecords.findIndex((record) => record.id === selectedId) : -1;
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    const nextIndex = currentIndex < 0 ? 0 : Math.min(sortedRecords.length - 1, Math.max(0, currentIndex + delta));
    onSelect(sortedRecords[nextIndex].id);
  }

  const flatRows = <div className="spirit-character-roster__rows paper-list paper-list--rows">{sortedRecords.map((record) => <CharacterRosterRow key={record.id} record={record} query={query} selected={record.id === selectedId} onSelect={onSelect} refNode={setRowRef} />)}</div>;

  return <div className="spirit-character-roster paper-list--column paper-list--sections" tabIndex={0} onKeyDown={handleKeyDown}>
    <div className="spirit-character-roster__summary paper-toolbar--center paper-list--rows">
      <Text strong>{t('characterRoster.total', { count: totalCount })}</Text>
      {hasActiveFilter ? <><Text type="tertiary"> · {t('characterRoster.filtered', { count: records.length })}</Text><Button theme="borderless" size="small" onClick={onClear}>{t('actions.clear')}</Button></> : null}
    </div>
    <div className="spirit-character-roster__scroll paper-list paper-list--sections">
      {view === 'grid' ? <div className="spirit-character-cards paper-list paper-list--sections">{sortedRecords.map((record) => <button key={record.id} type="button" className={`spirit-character-card ${record.id === selectedId ? 'is-selected' : ''} paper-card paper-card--flat paper-list paper-list-item paper-list--fields paper-list--compact`} aria-pressed={record.id === selectedId} onClick={() => onSelect(record.id)}>
        <span className="paper-header"><ImportanceTicks value={record.importance} /><EntityCanonMark status={entityCanonStatus(record) ?? 'draft'} /></span>
        <strong>{highlightText(record.name, query)}</strong>
        <small>{[record.fields.role, record.type].filter(Boolean).join(' · ') || '未填写定位'}</small>
        <p>{String(record.fields.personality || record.fields.motivation || '尚无性格与动机')}</p>
      </button>)}</div> : sort === 'importance' ? groups.map((group) => {
        const isCollapsed = !searchActive && collapsed.has(group.tier.key);
        return <section key={group.tier.key} className="spirit-character-tier paper-list paper-list--rows" data-tier={group.tier.key}>
          <button type="button" className="spirit-character-tier__head paper-list paper-list-item paper-list--compact" onClick={() => toggleTier(group.tier.key)} aria-expanded={!isCollapsed}>
            <span className="spirit-character-tier__title paper-section-title">{tierLabels[group.tier.key]}</span>
            <span className="spirit-character-tier__meta paper-meta-row--label">{t('characterRoster.tierMeta', { min: group.tier.min, max: group.tier.max, count: group.records.length })}</span>
            <span className="spirit-character-tier__chevron" aria-hidden="true">{isCollapsed ? <IconChevronRight /> : <IconChevronDown />}</span>
          </button>
          {!isCollapsed ? <div className="spirit-character-roster__rows paper-list paper-list--rows">{group.records.map((record) => <CharacterRosterRow key={record.id} record={record} query={query} selected={record.id === selectedId} onSelect={onSelect} refNode={setRowRef} core={group.tier.key === 'core'} />)}</div> : null}
        </section>;
      }) : flatRows}
    </div>
  </div>;
}

type RosterRowProps = {
  record: EntityRecord;
  selected: boolean;
  query: string;
  onSelect: (id: string) => void;
  refNode?: (id: string, node: HTMLButtonElement | null) => void;
  core?: boolean;
  glyph?: string;
  summaryMode?: 'character' | 'entity';
};

type GenericEntityRosterProps = {
  records: EntityRecord[];
  selectedId?: string;
  query: string;
  sort: RosterSort;
  onSelect: (id: string) => void;
};

export function GenericEntityRoster({ records, selectedId, query, sort, onSelect }: GenericEntityRosterProps) {
  const sortedRecords = useMemo(() => sortRoster(records, sort), [records, sort]);
  return <div className="spirit-character-roster__rows spirit-entity-roster__rows paper-list paper-list--rows">{sortedRecords.map((record) => <CharacterRosterRow key={record.id} record={record} query={query} selected={record.id === selectedId} onSelect={onSelect} glyph={firstGrapheme(record.name)} summaryMode="entity" />)}</div>;
}

function CharacterRosterRow({ record, selected, query, onSelect, refNode, core = false, glyph, summaryMode = 'character' }: RosterRowProps) {
  const canonStatus = entityCanonStatus(record);
  const rawLifeStatus = String(record.fields.lifeStatus ?? record.fields.lifecycleStatus ?? (normalizeCanonStatus(record.fields.status) ? '' : record.fields.status) ?? (canonStatus ? '' : record.status) ?? '').trim();
  const lifeStatusLabel = rawLifeStatus && rawLifeStatus !== 'alive' && rawLifeStatus !== 'active' ? statusLabel(rawLifeStatus, rawLifeStatus) : '';
  const archived = canonStatus === 'archived';
  const summaryPreview = trimGraphemes(String(record.summary ?? ''), 30);
  const meta = summaryMode === 'entity' ? [record.type, summaryPreview].filter(Boolean).join(' · ') || '—' : [record.fields.role, record.type].map((value) => typeof value === 'string' ? value : '').filter(Boolean).join(' · ') || '—';
  return <button ref={(node) => refNode?.(record.id, node)} type="button" className={['spirit-character-row paper-list-item paper-list--records paper-card paper-card--surface paper-card--flat paper-list', selected ? 'is-selected' : '', core ? 'is-core' : '', archived ? 'is-archived' : ''].filter(Boolean).join(' ')} aria-pressed={selected} onClick={() => onSelect(record.id)}>
    <span className="spirit-character-row__seal paper-section-title paper-list" aria-hidden="true">{glyph ?? firstGrapheme(record.name)}</span>
    <span className="spirit-character-row__body paper-list paper-list--fields">
      <span className="spirit-character-row__name paper-toolbar--center paper-section-title paper-list--fields paper-list--rows">{highlightText(record.name, query)}{lifeStatusLabel ? <Tag size="small" className="spirit-character-row__life">{lifeStatusLabel}</Tag> : null}</span>
      <span className="spirit-character-row__meta paper-meta-row--label">{meta}</span>
    </span>
    <span className="spirit-character-row__marks paper-toolbar--center paper-list--compact"><ImportanceTicks value={record.importance} />{canonStatus ? <EntityCanonMark status={canonStatus} /> : null}</span>
  </button>;
}

function firstGrapheme(value: string) {
  return Array.from(value.trim())[0] ?? '人';
}

function trimGraphemes(value: string, max: number) {
  const chars = Array.from(value.trim());
  if (chars.length <= max) return chars.join('');
  return `${chars.slice(0, max).join('')}…`;
}

function highlightText(text: string, query: string): ReactNode {
  const needle = query.trim();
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

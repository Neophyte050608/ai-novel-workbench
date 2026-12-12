import { useId, useMemo, useState } from 'react';
import type { GenerationSource } from './generationDisplay';
import { classifyGenerationSources, type ClassifiedGenerationSource } from './generationSourcesModel';
import { SpiritSealTag } from '../book-spirit/BookSpiritPrimitives';

type ViewMode = 'cards' | 'chips';
const INITIAL_CARD_LIMIT = 8;

function SourceSlipContent({ item }: { item: ClassifiedGenerationSource }) {
  if (item.archetype === 'anchor') {
    return <>
      <div className="generation-source-head">
        <span className="generation-source-seal" aria-hidden="true">{item.seal}</span>
        <strong>{item.source.name}</strong>
        <span className="generation-source-kind">{item.source.kind}</span>
      </div>
      {item.noteBody && <p className="generation-source-note">{item.noteBody}</p>}
    </>;
  }

  if (item.archetype === 'relationship' && item.relationship) {
    const { from, to, tag } = item.relationship;
    return <>
      <div className="generation-source-rel-row">
        <span className="generation-source-seal" aria-hidden="true">{item.seal}</span>
        <div className="generation-source-link" title={item.source.name}>
          <span className="generation-source-node">{from}</span>
          <span className="generation-source-thread">
            <i className="generation-source-thread__line" aria-hidden="true" />
            {tag && <span className="generation-source-thread__tag">{tag}</span>}
            <i className="generation-source-thread__line" aria-hidden="true" />
          </span>
          <span className="generation-source-node">{to}</span>
        </div>
        <span className="generation-source-kind generation-source-kind--subtle">{item.source.kind}</span>
      </div>
      {item.noteBody && <p className="generation-source-note">{item.noteBody}</p>}
    </>;
  }

  return <>
    <div className="generation-source-head">
      <span className="generation-source-seal" aria-hidden="true">{item.seal}</span>
      <strong>{item.source.name}</strong>
      <span className="generation-source-badges">
        {item.roleBadge && <span className="generation-source-role">{item.roleBadge}</span>}
        <span className="generation-source-kind">{item.archetype === 'draft' ? '未落正史' : item.source.kind}</span>
      </span>
    </div>
    {item.noteBody && <p className="generation-source-note">{item.noteBody}</p>}
  </>;
}

export function GenerationSources({ sources, title = '本次参考资料', description }: {
  sources: GenerationSource[]; title?: string; description?: string;
}) {
  const id = useId();
  const { items, groups, draftCount } = useMemo(() => classifyGenerationSources(sources), [sources]);
  const [activeKind, setActiveKind] = useState<string>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('cards');
  const [showAll, setShowAll] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const effectiveKind = activeKind === 'all' || groups.some((group) => group.kind === activeKind) ? activeKind : 'all';
  const visible = effectiveKind === 'all' ? items : items.filter((item) => item.source.kind === effectiveKind);
  const anchorBonus = visible[0]?.archetype === 'anchor' ? 1 : 0;
  const cardLimit = INITIAL_CARD_LIMIT + anchorBonus;
  const hiddenCardCount = !showAll && visible.length > cardLimit ? visible.length - cardLimit : 0;
  const shownCards = hiddenCardCount > 0 ? visible.slice(0, cardLimit) : visible;
  const spotlightIndex = Math.max(0, visible.findIndex((item) => item.source.id === selectedId));
  const spotlightItem = visible[spotlightIndex];

  const toggleExpand = (sourceId: string) => {
    if (typeof window !== 'undefined' && window.getSelection?.()?.toString().trim()) return;
    setExpandedId((current) => (current === sourceId ? null : sourceId));
  };

  const stepSpotlight = (delta: number) => {
    if (!visible.length) return;
    const next = visible[(spotlightIndex + delta + visible.length) % visible.length];
    if (next) setSelectedId(next.source.id);
  };

  return <details className="generation-sources">
    <summary className="generation-sources__summary" aria-controls={id}>
      <span className="generation-sources__chevron" aria-hidden="true">▸</span>
      <span className="generation-sources__title">{title}</span>
      <span className="generation-sources-count">{items.length} 项</span>
      {groups.length > 0 && <span className="generation-sources-kinds">
        {groups.slice(0, 4).map((group) => <span key={group.kind} className="generation-sources__summary-pill" data-tone={group.tone}>
          <em aria-hidden="true">{group.seal}</em>{group.kind} {group.count}
        </span>)}
        {groups.length > 4 && <span className="generation-sources__summary-more">+{groups.length - 4} 类</span>}
      </span>}
      {draftCount > 0 && !groups.slice(0, 4).some((group) => group.tone === 'lilac') && (
        <span className="generation-sources__summary-pill" data-tone="lilac">
          <em aria-hidden="true">灵</em>含 {draftCount} 份草稿
        </span>
      )}
      <span className="generation-sources__cue" aria-hidden="true" />
    </summary>

    <div id={id} className="generation-sources__panel">
      {description && <p className="generation-sources-description">{description}</p>}
      {items.length === 0 ? <p className="generation-sources-description">本轮未提供可展示的资料来源。</p> : <>
        {(groups.length > 1 || items.length >= 4) && <div className="generation-sources__bar">
          {groups.length > 1 ? <div className="generation-sources__tabs" role="group" aria-label="按资料类型筛选">
            <button type="button" className="generation-sources__tab" aria-pressed={effectiveKind === 'all'}
              onClick={() => setActiveKind('all')}>
              全部 <b>{items.length}</b>
            </button>
            {groups.map((group) => <button key={group.kind} type="button" className="generation-sources__tab"
              data-tone={group.tone} aria-pressed={effectiveKind === group.kind}
              onClick={() => setActiveKind(group.kind)}>
              <span className="generation-sources__tab-seal" aria-hidden="true">{group.seal}</span>
              {group.kind} <b>{group.count}</b>
            </button>)}
          </div> : <span className="generation-sources__bar-hint">共 {items.length} 项参考资料</span>}

          {items.length >= 4 && <div className="generation-sources__modes" role="group" aria-label="参考资料视图">
            <button type="button" className="generation-sources__mode" aria-pressed={viewMode === 'cards'}
              onClick={() => setViewMode('cards')}>笺牌阵</button>
            <button type="button" className="generation-sources__mode" aria-pressed={viewMode === 'chips'}
              onClick={() => setViewMode('chips')}>书签墙</button>
          </div>}
        </div>}

        {viewMode === 'cards' ? <>
          <ul className="generation-sources__grid" aria-label="资料来源列表">
            {shownCards.map((item) => {
              const expanded = expandedId === item.source.id;
              const expandable = Boolean(item.noteBody && item.noteBody.length > 44);
              return <li key={item.source.id} className="generation-source-slip"
                data-archetype={item.archetype} data-tone={item.tone} data-expanded={expanded ? 'true' : 'false'}
                data-expandable={expandable ? 'true' : 'false'}
                onClick={expandable ? () => toggleExpand(item.source.id) : undefined}>
                <SourceSlipContent item={item} />
                {item.source.stale === true && <SpiritSealTag tone="gold">正文已改·待核对</SpiritSealTag>}
                {expandable && <button type="button" className="generation-source-toggle"
                  aria-expanded={expanded} onClick={(event) => { event.stopPropagation(); toggleExpand(item.source.id); }}>
                  {expanded ? '收起' : '展读'}
                </button>}
              </li>;
            })}
          </ul>
          {visible.length > cardLimit && <div className="generation-sources__more">
            <button type="button" className="generation-sources__more-btn" aria-expanded={showAll}
              onClick={() => setShowAll((current) => !current)}>
              {showAll ? '收起部分纸笺 ▴' : `展开其余 ${hiddenCardCount} 项参考资料 ▾`}
            </button>
          </div>}
        </> : (
          <div className="generation-sources__wall-wrap">
            <ul className="generation-sources__wall" aria-label="资料来源列表">
              {visible.map((item) => {
                const selected = spotlightItem?.source.id === item.source.id;
                const chipLabel = item.relationship ? `${item.relationship.from} ↔ ${item.relationship.to}` : item.source.name;
                const chipMeta = item.relationship?.tag ?? item.roleBadge;
                return <li key={item.source.id} className="generation-source-wall-item">
                  <button type="button" className="generation-source-chip" data-tone={item.tone}
                    data-archetype={item.archetype} aria-pressed={selected}
                    onClick={() => setSelectedId(item.source.id)}>
                    <span className="generation-source-seal" aria-hidden="true">{item.seal}</span>
                    <span className="generation-source-chip__name">{chipLabel}</span>
                    {chipMeta && <span className="generation-source-chip__meta">{chipMeta}</span>}
                    {item.source.stale === true && <SpiritSealTag tone="gold">正文已改·待核对</SpiritSealTag>}
                  </button>
                </li>;
              })}
            </ul>

            {spotlightItem && <div className="generation-sources__spotlight" data-tone={spotlightItem.tone}
              data-archetype={spotlightItem.archetype} role="region" aria-label="当前选中资料详情">
              <div className="generation-sources__spotlight-body">
                <SourceSlipContent item={spotlightItem} />
                {spotlightItem.source.stale === true && <SpiritSealTag tone="gold">正文已改·待核对</SpiritSealTag>}
              </div>
              {visible.length > 1 && <div className="generation-sources__spotlight-nav">
                <span>{spotlightIndex + 1} / {visible.length}</span>
                <button type="button" onClick={() => stepSpotlight(-1)} aria-label="上一项参考资料">‹</button>
                <button type="button" onClick={() => stepSpotlight(1)} aria-label="下一项参考资料">›</button>
              </div>}
            </div>}
          </div>
        )}
      </>}
    </div>
  </details>;
}

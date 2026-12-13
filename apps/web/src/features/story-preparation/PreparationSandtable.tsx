import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, Checkbox, Input, Select } from '@douyinfe/semi-ui';
import { characterRoleOptions, characterRelationshipOptions } from '@ai-novel/shared-types';
import { spiritDropAttributes } from '../../shared/book-spirit/bookSpiritDrop';
import type { GeneratedDraft } from '../ai-drafts/types';
import type { useStoryPreparation } from './useStoryPreparation';
import { asRecord, computeSandtableEdges, draftName, draftGlyph, endpointName, fieldText, sandtableCurve, type SandtableBox } from './storyPreparationModel';

export type PreparationState = ReturnType<typeof useStoryPreparation>;
const EMPTY_DRAFTS: GeneratedDraft[] = [];

export function PreparationSandtable({ projectId, state, skeleton, onOpen }: {
  projectId: string; state: PreparationState; skeleton: boolean; onOpen: (id: string) => void;
}) {
  const board = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<string>();
  const [geometry, setGeometry] = useState<{ width: number; height: number; boxes: Record<string, SandtableBox> }>({ width: 0, height: 0, boxes: {} });
  const drafts = state.activeRound?.drafts ?? EMPTY_DRAFTS;
  const edges = useMemo(() => skeleton || state.kind !== 'characters' ? [] : computeSandtableEdges(drafts, state.reviews,
    state.characters.filter((item) => item.canonStatus === 'confirmed')), [drafts, skeleton, state.kind, state.reviews, state.characters]);
  const sourceIds = new Set(edges.flatMap((edge) => [edge.from, edge.to]).filter((id) => id.startsWith('character:')));
  const sources = state.characters.filter((item) => sourceIds.has(`character:${item.id}`));
  const disabled = Boolean(state.busy) || state.loading;

  useLayoutEffect(() => {
    const element = board.current;
    if (!element) return;
    let frame = 0;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      const boxes: Record<string, SandtableBox> = {};
      element.querySelectorAll<HTMLElement>('[data-sandtable-id]').forEach((card) => {
        const box = card.getBoundingClientRect();
        boxes[card.dataset.sandtableId!] = { left: box.left - rect.left, top: box.top - rect.top, width: box.width, height: box.height };
      });
      const next = { width: rect.width, height: rect.height, boxes };
      setGeometry((previous) => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    };
    const schedule = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(measure);
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule);
    observer?.observe(element);
    element.querySelectorAll('[data-sandtable-id]').forEach((card) => observer?.observe(card));
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    return () => { observer?.disconnect(); window.cancelAnimationFrame(frame); window.removeEventListener('resize', schedule); window.removeEventListener('scroll', schedule, true); };
  }, [drafts, skeleton, state.cast, state.reviews, state.characters]);

  const linked = new Set(hover ? [hover] : []);
  if (hover) edges.forEach((edge) => {
    if ([edge.from, edge.to, edge.relationshipId].includes(hover)) {
      linked.add(edge.from); linked.add(edge.to); linked.add(edge.relationshipId);
    }
  });
  function titleFor(draft: GeneratedDraft) {
    const payload = state.reviews[draft.id]?.payload ?? asRecord(draft.payload);
    return draft.targetType === 'story_relationship'
      ? fieldText(payload.label) || `${endpointName(fieldText(payload.sourceKey), state.activeRound, state.characters, state.endpointMap)} → ${endpointName(fieldText(payload.targetKey), state.activeRound, state.characters, state.endpointMap)}`
      : draftName(draft, payload);
  }
  return <div ref={board} className="preparation-sand-board" aria-label={skeleton ? '演员表骨架排阵' : '灵光纸牌排阵'}>
    {state.kind === 'characters' ? <svg className="preparation-sand-threads" width={geometry.width} height={geometry.height} aria-hidden="true">
      {edges.map((edge) => {
        const a = geometry.boxes[edge.from]; const b = geometry.boxes[edge.to];
        if (!a || !b) return null;
        const curve = sandtableCurve(a, b);
        const hot = Boolean(hover && [edge.from, edge.to, edge.relationshipId].includes(hover));
        const label = edge.label.length > 18 ? `${edge.label.slice(0, 18)}…` : edge.label;
        const width = Math.max(48, label.length * 12 + 16);
        return <g key={edge.id} data-sandtable-edge={edge.id} className={hot ? 'is-hot' : hover ? 'is-dim' : ''}>
          <path d={curve.d} /><rect x={curve.label.x - width / 2} y={curve.label.y - 11} width={width} height={22} rx={11} />
          <text x={curve.label.x} y={curve.label.y + 4} textAnchor="middle">{label}</text>
        </g>;
      })}
    </svg> : null}
    {!skeleton ? sources.map((source) => <article key={source.id} data-sandtable-id={`character:${source.id}`}
      className={`preparation-sand-card is-source${hover && !linked.has(`character:${source.id}`) ? ' is-dim' : ''}`}
      onMouseEnter={() => setHover(`character:${source.id}`)} onMouseLeave={() => setHover(undefined)} tabIndex={0}
      onFocus={() => setHover(`character:${source.id}`)} onBlur={() => setHover(undefined)}>
      <header><span className="preparation-sand-glyph">人</span><h3>{source.name}</h3><span className="preparation-sand-status">正史参考</span></header>
      <p className="preparation-sand-role">{source.role || '已采用人物'}</p>
      <p className="preparation-sand-excerpt">{source.motivation || source.personality || '本轮关系引用的已采用人物，仅作参考。'}</p>
    </article>) : null}
    {skeleton ? state.cast.map((member) => {
      const names = [member.name, ...member.aliases];
      const existing = state.characters.find((item) => item.id === member.existingCharacterId || [item.name, ...(item.aliases ?? [])].some((name) => names.includes(name)));
      const pending = state.drafts.find((draft) => draft.targetType === 'story_character' && draft.status === 'pending' && !draft.targetId
        && (draft.id === member.pendingDraftId || [asRecord(draft.payload).name,
          ...(Array.isArray(asRecord(draft.payload).aliases) ? asRecord(draft.payload).aliases as string[] : [])].some((name) => names.includes(String(name)))));
      return <article key={member.key} className="preparation-sand-card is-skeleton">
        <header><span className="preparation-sand-glyph">人</span><Checkbox disabled={disabled || Boolean(existing || pending)}
          checked={state.selectedCastKeys.includes(member.key) && !existing && !pending}
          onChange={() => state.setSelectedCastKeys((keys) => keys.includes(member.key) ? keys.filter((key) => key !== member.key) : [...keys, member.key])}>{member.name}</Checkbox></header>
        <p className="preparation-sand-role">{existing ? '已有档案' : pending ? '已有待审建议' : '待建立档案'}</p>
        <p className="preparation-sand-excerpt">{member.evidence}</p>
        <Select aria-label={`${member.name}故事定位`} value={member.roleType} disabled={disabled} optionList={[...characterRoleOptions]}
          onChange={(value) => void state.editCast(member.key, { roleType: value as typeof member.roleType })} />
        {!existing && !pending ? <details><summary>修订姓名与别名</summary>
          <Input aria-label={`${member.name}目录姓名`} defaultValue={member.name} disabled={disabled} onBlur={(event) => {
            const name = event.currentTarget.value.trim(); if (name && name !== member.name) void state.editCast(member.key, { name });
          }} />
          <Input aria-label={`${member.name}目录别名`} defaultValue={member.aliases.join('、')} disabled={disabled} onBlur={(event) => {
            const aliases = event.currentTarget.value.split(/[、,，]/).map((name) => name.trim()).filter(Boolean);
            if (JSON.stringify(aliases) !== JSON.stringify(member.aliases)) void state.editCast(member.key, { aliases });
          }} />
        </details> : pending ? <Button size="small" onClick={() => onOpen(pending.id)}>展卷已有建议</Button> : null}
      </article>;
    }) : drafts.map((draft) => {
      const payload = state.reviews[draft.id]?.payload ?? asRecord(draft.payload);
      const title = titleFor(draft);
      const relationship = draft.targetType === 'story_relationship';
      const role = relationship ? characterRelationshipOptions.find((item) => item.value === payload.relationType)?.label ?? fieldText(payload.relationType)
        : fieldText(payload.role ?? payload.narrativeRole ?? payload.locationType);
      return <article key={draft.id} data-sandtable-id={draft.id} aria-busy={disabled}
        {...spiritDropAttributes(projectId, 'preparation-card', `展卷细审「${title}」`, { section: 'preparation', action: 'story-draft', draftId: draft.id })}
        className={`preparation-sand-card is-${draft.status}${hover && !linked.has(draft.id) ? ' is-dim' : ''}`}
        onMouseEnter={() => setHover(draft.id)} onMouseLeave={() => setHover(undefined)}
        onFocus={() => setHover(draft.id)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setHover(undefined); }}>
        <button type="button" className="preparation-sand-open" disabled={disabled} onClick={() => onOpen(draft.id)} aria-label={`展卷细审 ${title}`}>
          <header><span className="preparation-sand-glyph">{draftGlyph(draft.targetType)}</span><h3>{title}</h3>
            <span className="preparation-sand-status">{draft.status === 'pending' ? '灵 · 待审' : draft.status === 'applied' ? '已落墨' : draft.status === 'superseded' ? '已替代' : '已光散'}</span></header>
          <p className="preparation-sand-role">{role || '点击展卷核对完整建议'}</p>
          <p className="preparation-sand-excerpt">{fieldText(payload.motivation ?? payload.summary ?? payload.description ?? payload.personality) || draft.textPreview || '展卷查看完整字段'}</p>
        </button>
        <footer><Button theme="borderless" size="small" disabled={disabled} onClick={() => onOpen(draft.id)}>展卷细审 →</Button>
          {draft.status === 'pending' ? <Checkbox aria-label={`选择 ${title}`} checked={Boolean(state.reviews[draft.id]?.selected)} disabled={disabled}
            onChange={(event) => state.selectDraft(draft.id, Boolean(event.target.checked))}>待采用</Checkbox> : null}</footer>
      </article>;
    })}
  </div>;
}

import { useEffect, useRef, useState } from 'react';
import { Button, Checkbox, Input, InputNumber, Popconfirm, Select } from '@douyinfe/semi-ui';
import type { Project } from '../projects/types';
import { GenerationSources } from '../../shared/ui/workbench/GenerationSources';
import { subscribeBookSpiritDockRect, type BookSpiritDockRect } from '../../shared/book-spirit/bookSpiritBus';
import { PreparationActions } from './PreparationActions';
import { asRecord, draftName, kindLabels } from './storyPreparationModel';
import { storyEntityDisplayName, storyEntityKinds, storyEntityRegistry } from '@ai-novel/shared-types';
import { preparationSources } from './preparationSources';
import type { PreparationState } from './PreparationSandtable';

export function PreparationLetter({ project, state, onSkeleton, onPaperHeight }: {
  project: Project; state: PreparationState; onSkeleton: () => void; onPaperHeight: (height: number) => void;
}) {
  const [panel, setPanel] = useState<'sources' | 'tools'>();
  const [feedback, setFeedback] = useState('');
  const host = useRef<HTMLElement>(null);
  const [dock, setDock] = useState<BookSpiritDockRect>();
  const [lift, setLift] = useState(0);
  const disabled = Boolean(state.busy) || state.loading;
  const preparing = state.kind === 'characters' && state.mode === 'prepare';
  const count = preparing ? state.selectedCastKeys.length + state.newCount : state.counts[state.kind];
  const valid = Number.isInteger(count) && count >= 1 && count <= 10 && (!preparing || Boolean(state.catalog));
  const confirmedCharacters = state.characters.filter((item) => item.canonStatus === 'confirmed');
  const confirmedLocations = state.locations.filter((item) => item.canonStatus === 'confirmed');
  const references = state.drafts.filter((draft) => draft.status === 'pending' && draft.targetType !== 'story_cast');
  const names = Object.fromEntries([
    [`project:${project.id}`, project.title],
    ...state.characters.flatMap((item) => [[`character:${item.id}`, item.name], [`character_candidate:${item.id}`, item.name]]),
    ...state.locations.flatMap((item) => [[`location:${item.id}`, item.name], [`location_candidate:${item.id}`, item.name]]),
    ...state.currentEntities.map(item => [`${state.kind === 'story_items' ? 'story_item' : storyEntityRegistry[state.kind].targetType.replace(/^story_/, '')}:${item.id}`, storyEntityDisplayName(item as unknown as Record<string, unknown>, state.kind)]),
    ...state.drafts.map((item) => [`generated_draft:${item.id}`, draftName(item, asRecord(item.payload))]),
  ]);
  const sources = (refs: unknown) => preparationSources(refs, names).map(source => {
    const spec = storyEntityKinds.map(kind => storyEntityRegistry[kind]).find(spec => source.id.startsWith(`${spec.kind === 'story_items' ? 'story_item' : spec.targetType.replace(/^story_/, '')}:`));
    return spec ? { ...source, kind: spec.label } : source;
  });
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const close = (event: MouseEvent) => {
      const target = event.target as Node;
      if (element.contains(target)) return;
      const portal = (event.target as Element | null)?.closest?.('.semi-portal, [role="listbox"], .semi-select-option, .semi-popconfirm, .semi-popover');
      if (!portal) setPanel(undefined);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  useEffect(() => subscribeBookSpiritDockRect(setDock), []);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      const desk = element.offsetParent?.getBoundingClientRect();
      const bottom = Number.parseFloat(window.getComputedStyle(element).getPropertyValue('--preparation-letter-bottom')) || 16;
      const anchorBottom = desk ? Math.min(desk.bottom, window.innerHeight) : window.innerHeight;
      const baselineBottom = anchorBottom - bottom;
      const baselineTop = baselineBottom - rect.height;
      const overlaps = dock && rect.left < dock.left + dock.width && rect.right > dock.left
        && baselineTop < dock.top + dock.height && baselineBottom > dock.top;
      const maxLift = Math.max(0, Math.min(desk?.height ?? window.innerHeight, window.innerHeight) - rect.height - 24);
      const next = overlaps ? Math.max(0, Math.min(anchorBottom - dock!.top + 10, maxLift)) : 0;
      setLift((current) => current === next ? current : next);
      onPaperHeight(rect.height + next);
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    observer?.observe(element);
    if (element.offsetParent) observer?.observe(element.offsetParent);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); };
  }, [dock, onPaperHeight]);

  const execute = () => {
    if (disabled || !valid) return;
    setPanel(undefined);
    void state.generate();
  };
  return <section ref={host} className="preparation-letter" style={lift ? { bottom: lift } : undefined} aria-label="递给书灵的纸笺" onKeyDown={(event) => {
    if (event.key === 'Escape') { event.stopPropagation(); setPanel(undefined); }
  }}>
    {panel ? <div className="preparation-letter-pop" id="preparation-letter-pop" role="region" aria-label={panel === 'sources' ? '金线来源勾选' : '推演整理工具'}>
      <header><strong>{panel === 'sources' ? '本次金线参考' : '整理与批注'}</strong>
        <Button size="small" theme="borderless" onClick={() => setPanel(undefined)}>收起</Button></header>
      {panel === 'sources' ? <>
        <p>卷宗与已确认资料由生成流程读取；额外勾选的草稿只用于本轮参考。</p>
        <div className="preparation-confirmed-sources"><span>卷 · {project.title}</span>
          {confirmedCharacters.map((item) => <span key={item.id}>人 · {item.name}</span>)}
          {confirmedLocations.map((item) => <span key={item.id}>地 · {item.name}</span>)}</div>
        {state.characters.filter((item) => item.canonStatus === 'draft').map((item) => <Checkbox key={`c-${item.id}`}
          disabled={disabled} checked={state.selectedCharacterIds.includes(item.id)} onChange={() => state.toggleCharacterReference(item.id)}>{item.name} · 人物草稿</Checkbox>)}
        {state.locations.filter((item) => item.canonStatus === 'draft').map((item) => <Checkbox key={`l-${item.id}`}
          disabled={disabled} checked={state.selectedLocationIds.includes(item.id)} onChange={() => state.toggleLocationReference(item.id)}>{item.name} · 地点草稿</Checkbox>)}
        {references.map((draft) => <Checkbox key={draft.id} disabled={disabled} checked={state.selectedDraftIds.includes(draft.id)}
          onChange={() => state.toggleReference(draft.id)}>{draftName(draft, asRecord(draft.payload))}</Checkbox>)}
        <Button size="small" disabled={disabled || !valid} onClick={() => void state.preview()}>核对本次参考资料</Button>
        {state.context ? <GenerationSources sources={sources(state.context.sourceRefs)} title="本次资料预览" /> : null}
        {state.activeRound ? <GenerationSources sources={sources(asRecord(state.activeRound.drafts[0]?.generationMetadata).sourceRefs)} title="当前轮次保存的来源" /> : null}
      </> : <>
        {state.rounds.length ? <Select aria-label="切换构思轮次" value={state.activeRound?.id} disabled={disabled}
          optionList={state.rounds.map((round) => ({ value: round.id, label: `${new Date(round.createdAt).toLocaleString('zh-CN')} · ${round.drafts.filter((draft) => draft.status === 'pending').length} 项待审` }))}
          onChange={(id) => state.selectRound(String(id))} /> : null}
        {state.pendingDrafts.length ? <>
          <Input aria-label="调整本轮建议的意见" placeholder="给本轮建议提一句批注…" disabled={disabled} value={feedback} onChange={setFeedback} />
          <Button size="small" disabled={disabled || !feedback.trim()} onClick={() => void state.generate(feedback.trim())}>按批注重拟本轮</Button>
          <div className="preparation-letter-actions">
            <Button size="small" disabled={disabled} onClick={() => void state.save()}>保存编辑</Button>
            <Popconfirm title="丢弃本轮剩余建议？" onConfirm={() => void state.discardRound()} disabled={disabled}>
              <Button size="small" disabled={disabled}>丢弃本轮</Button>
            </Popconfirm>
          </div>
        </> : null}
        <PreparationActions key={`${project.id}:${state.kind}`} projectId={project.id} kind={state.kind} entities={state.currentEntities}
          loadEntities={state.loadCurrentEntities} disabled={disabled} generate={state.generateAction} />
      </>}
    </div> : null}
    <div className="preparation-letter-intents">
      {state.kind === 'characters' ? <>
        <Button size="small" theme={preparing ? 'light' : 'borderless'} disabled={disabled}
          onClick={() => { state.setMode('prepare'); onSkeleton(); if (!state.catalog) void state.recognizeCast(); }}>识别演员表</Button>
        <Button size="small" theme={!preparing ? 'light' : 'borderless'} disabled={disabled} onClick={() => state.setMode('add')}>推演新群像</Button>
        {state.catalog ? <Button size="small" theme="borderless" disabled={disabled} onClick={() => void state.recognizeCast()}>重新识别角色</Button> : null}
      </> : <span>推演{kindLabels[state.kind]}</span>}
      <label className="preparation-letter-count">{preparing ? `已选 ${state.selectedCastKeys.length} 人 · 再添` : `新增${kindLabels[state.kind]}`}
        <InputNumber aria-label={preparing ? '额外新增人物数量' : `新增${kindLabels[state.kind]}数量`}
          value={preparing ? state.newCount : state.counts[state.kind]} min={preparing ? 0 : 1} max={10} step={1} disabled={disabled}
          onChange={(value) => preparing ? state.setNewCount(Number(value)) : state.setCount(Number(value))} /></label>
      <Button size="small" theme="borderless" aria-expanded={panel === 'tools'} aria-controls="preparation-letter-pop"
        onClick={() => setPanel(panel === 'tools' ? undefined : 'tools')}>整理与轮次 ▴</Button>
      <Button size="small" theme="borderless" className="preparation-source-toggle" aria-expanded={panel === 'sources'} aria-controls="preparation-letter-pop"
        onClick={() => setPanel(panel === 'sources' ? undefined : 'sources')}>金线参考 · {state.selectedDraftIds.length + state.selectedCharacterIds.length + state.selectedLocationIds.length} 份草稿 ▴</Button>
    </div>
    <form className="preparation-letter-row" onSubmit={(event) => { event.preventDefault(); execute(); }}>
      <Input aria-label="构思要求" value={state.instruction} onChange={state.setInstruction} disabled={disabled}
        placeholder="递给书灵一句要求，回车铺牌显墨…" />
      {state.stream.active ? <Button type="danger" disabled={state.stream.stopping || !state.stream.progress} loading={state.stream.stopping}
        onClick={() => void state.stream.stop()}>停止落笔</Button> : <Button htmlType="submit" className="spirit-ai-button" disabled={disabled || !valid} loading={state.busy === 'generate'}>
        {preparing && !state.catalog ? '请先识别演员表' : `请书灵推演 · ${count} ${state.kind === 'characters' ? '人' : state.kind === 'locations' ? '地' : '项'}`}
      </Button>}
    </form>
    {!disabled && !valid ? <small className="preparation-count-hint" role="status">{preparing && !state.catalog ? '先识别演员表，或选择「推演新群像」。' : '本轮数量须为 1 到 10 的整数。'}</small> : null}
  </section>;
}

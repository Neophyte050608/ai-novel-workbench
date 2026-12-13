import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Button, Select, Spin } from '@douyinfe/semi-ui';
import { notifyBookSpiritDraftsChanged, notifyBookSpiritStreamState, publishBookSpiritContext, subscribeBookSpiritCommand } from '../../shared/book-spirit/bookSpiritBus';
import type { Project } from '../projects/types';
import { useStoryPreparation, type PreparationApi } from './useStoryPreparation';
import { asRecord, draftFields, draftName, fieldText, kindLabels, type StoryEntityKind } from './storyPreparationModel';
import { storyEntityKinds, storyEntityRegistry } from '@ai-novel/shared-types';
import { readPartialJson } from '../../shared/api/partialJson';
import { StreamingPreview } from '../../shared/ui/workbench/StreamingPreview';
import { preparationInputSources } from './preparationSources';
import type { PreparationStageTarget } from './storyPreparationModel';
import { PreparationSandtable } from './PreparationSandtable';
import { PreparationLetter } from './PreparationLetter';
import { PreparationUnfold } from './PreparationUnfold';
import './storyPreparation.css';

type Props = {
  project: Project; initialKind?: StoryEntityKind; quickEntry?: boolean; fromAiCreate?: boolean;
  onOpenDossier: () => void; onChanged?: () => void | Promise<void>; api?: PreparationApi;
  onOpenStage?: (target: PreparationStageTarget) => void;
};

export function StoryPreparationWorkspace({ project, onOpenDossier, onOpenStage, fromAiCreate, ...options }: Props) {
  const state = useStoryPreparation({ ...options, projectId: project.id });
  const [view, setView] = useState<'skeleton' | 'drafts'>('drafts');
  const [unfoldId, setUnfoldId] = useState<string>();
  const [letterHeight, setLetterHeight] = useState(130);
  const lastTask = useRef<string>();
  const handler = useRef<(command: import('../../shared/book-spirit/bookSpiritBus').BookSpiritCommand) => void>(() => undefined);
  function openDraft(id: string) {
    if (state.busy) return;
    const round = state.rounds.find((item) => item.drafts.some((draft) => draft.id === id));
    if (!round) return;
    if (state.activeRound?.id !== round.id && !state.selectRound(round.id)) return;
    setView('drafts'); setUnfoldId(id);
  }
  handler.current = (command) => {
    if (command.action === 'story-draft') openDraft(command.draftId);
    else if (command.action === 'story-entities' && command.kind !== state.kind) state.changeKind(command.kind);
  };
  useEffect(() => {
    publishBookSpiritContext(project.id, { section: 'preparation' });
    return subscribeBookSpiritCommand(project.id, 'preparation', (command) => handler.current(command));
  }, [project.id]);
  useEffect(() => {
    const progress = state.stream.progress;
    if (progress?.status !== 'succeeded' || lastTask.current === progress.taskId) return;
    lastTask.current = progress.taskId;
    setView(progress.drafts?.[0]?.targetType === 'story_cast' ? 'skeleton' : 'drafts');
    setUnfoldId(undefined);
    notifyBookSpiritDraftsChanged(project.id);
  }, [project.id, state.stream.progress]);
  const activeRoundId = state.activeRound?.id;
  const unfoldRoundId = state.rounds.find((round) => round.drafts.some((draft) => draft.id === unfoldId))?.id;
  const catalogId = state.catalog?.id;
  useEffect(() => {
    if (activeRoundId) {
      setView('drafts');
      if (unfoldRoundId !== activeRoundId) setUnfoldId(undefined);
    }
  }, [activeRoundId, unfoldRoundId]);
  useEffect(() => {
    if (catalogId) { setView('skeleton'); setUnfoldId(undefined); }
  }, [catalogId]);
  const pendingSignature = state.drafts.map((draft) => `${draft.id}:${draft.status}`).join('|');
  useEffect(() => { notifyBookSpiritDraftsChanged(project.id); }, [pendingSignature, project.id]);
  const synchronousGeneration = state.busy === 'generate' && !state.stream.active;
  useEffect(() => {
    const id = `preparation-sandtable:${project.id}`;
    notifyBookSpiritStreamState(id, synchronousGeneration);
    return () => notifyBookSpiritStreamState(id, false);
  }, [project.id, synchronousGeneration]);

  const disabled = Boolean(state.busy) || state.loading;
  const navigationDisabled = disabled || Boolean(unfoldId);
  const skeleton = state.kind === 'characters' && Boolean(state.cast.length)
    && (view === 'skeleton' || !state.activeRound?.drafts.length);
  const streamPreview = state.stream.active || ['failed', 'canceled'].includes(state.stream.progress?.status ?? '');
  const payload = asRecord(readPartialJson(state.stream.progress?.text ?? ''));
  const previewItems = ['cast', ...storyEntityKinds.map(kind => storyEntityRegistry[kind].payloadKey), 'relationships'].flatMap((key) => {
    const items = payload[key];
    return Array.isArray(items) ? items.map((item) => ({ payload: asRecord(item),
      target: key === 'relationships' ? 'story_relationship' : key === 'cast' ? 'story_character'
        : storyEntityRegistry[storyEntityKinds.find(kind => storyEntityRegistry[kind].payloadKey === key)!].targetType })) : [];
  });
  const streamSources = preparationInputSources(state.stream.progress?.input);
  if (streamSources) {
    const confirmed = asRecord(state.stream.progress?.input?.confirmed);
    for (const kind of storyEntityKinds) {
      const spec = storyEntityRegistry[kind];
      const type = kind === 'story_items' ? 'story_item' : spec.targetType.replace(/^story_/, '');
      const items = confirmed[spec.payloadKey];
      if (!Array.isArray(items)) continue;
      for (const value of items) {
        const item = asRecord(value);
        if (typeof item.id !== 'string' || streamSources.some(source => source.id === `${type}:${item.id}`)) continue;
        streamSources.push({ id: `${type}:${item.id}`, kind: spec.label,
          name: draftName({ targetType: spec.targetType }, item), note: fieldText(item.summary) || '本次使用的已确认资料。' });
      }
    }
  }
  const changeKind = (kind: StoryEntityKind) => {
    if (state.changeKind(kind)) { setView('drafts'); setUnfoldId(undefined); }
  };

  return <div className="preparation-sandtable" aria-label="书灵推演台" style={{ '--preparation-letter-space': `${letterHeight + 36}px` } as CSSProperties}>
    <nav className="preparation-ruler" aria-label="推演墨尺">
      <div className="preparation-ruler-modes">
        {storyEntityKinds.map(kind => <Button key={kind} size="small" theme="borderless" aria-label={`切换${kindLabels[kind]}`}
          aria-pressed={state.kind === kind} disabled={navigationDisabled} onClick={() => changeKind(kind)}>
          {kind === 'characters' ? '群像与关系' : kind === 'locations' ? '地点风物' : kindLabels[kind]}</Button>)}
        <details className="preparation-ruler-route"><summary>全书脉络 ▾</summary><div>
          <Button size="small" theme="borderless" disabled={disabled} onClick={onOpenDossier}>立意卷宗 →</Button>
          <Button size="small" theme="borderless" disabled={disabled || !onOpenStage} onClick={() => onOpenStage?.('rules')}>世界规则档案 →</Button>
          <Button size="small" theme="borderless" disabled={disabled || !onOpenStage} onClick={() => onOpenStage?.('factions')}>势力档案 →</Button>
          <Button size="small" theme="borderless" disabled={disabled || !onOpenStage} onClick={() => onOpenStage?.('planning')}>卷章规划 →</Button>
          <Button size="small" theme="borderless" disabled={disabled || !onOpenStage} onClick={() => onOpenStage?.('chapters')}>场景 / 执笔 →</Button>
        </div></details>
      </div>
      <div className="preparation-ruler-tools">
        <span className="preparation-ruler-count">{state.pendingDrafts.length} 待审</span>
        {state.cast.length && state.kind === 'characters' ? <Select aria-label="沙盘视角" size="small" value={view} disabled={navigationDisabled}
          optionList={[{ value: 'skeleton', label: `骨架 · ${state.cast.length}` }, { value: 'drafts', label: '灵光排阵' }]}
          onChange={(value) => { setView(value as typeof view); setUnfoldId(undefined); }} /> : null}
        {state.pendingDrafts.length ? <Button size="small" theme="solid" type="primary" disabled={disabled || !state.selected.length}
          loading={state.busy === 'apply'} onClick={() => void state.applySelected()}>批量落墨 · {state.selected.length}</Button> : null}
      </div>
    </nav>
    <section className="preparation-sand-desk" aria-label="宣纸推演沙盘">
      <div className="preparation-desk-scroll">
        {state.error && !streamPreview ? <div className="preparation-desk-error" role="alert"><span>{state.error}</span>
          <Button size="small" disabled={Boolean(state.busy)} onClick={() => void state.retry()}>重试加载</Button></div> : null}
        {state.notice ? <p className="preparation-desk-notice" role="status">{state.notice}</p> : null}
        {streamPreview ? <StreamingPreview title={`${kindLabels[state.kind]}建议`} status={state.stream.progress?.status ?? 'pending'}
          scrollMode="page"
          startedAt={state.stream.progress?.startedAt} hasText={Boolean(state.stream.progress?.text)} connecting={state.stream.connecting}
          taskId={state.stream.progress?.taskId} error={state.error} stopping={state.stream.stopping}
          onStop={state.stream.active && state.stream.progress ? state.stream.stop : undefined} onReturn={state.stream.dismiss}
          sources={streamSources}
          groups={previewItems.map((item) => ({ title: draftName({ targetType: item.target }, item.payload),
            fields: draftFields(item.target).filter((field) => fieldText(item.payload[field.key])).map((field) => ({ label: field.label, value: fieldText(item.payload[field.key]) })) }))} /> : null}
        {state.loading ? <div className="preparation-empty" role="status"><Spin /><p>正在整理案头资料……</p></div>
          : skeleton || state.activeRound?.drafts.length ? <PreparationSandtable projectId={project.id} state={state} skeleton={skeleton} onOpen={openDraft} />
            : !streamPreview ? <div className="preparation-empty">
              <span className="preparation-empty-glyph" aria-hidden="true">笺</span>
              <h2>{fromAiCreate ? '新书已成，展开世界与群像' : `为故事铺开${state.kind === 'characters' ? '群像与关系' : state.kind === 'locations' ? '地点风物' : kindLabels[state.kind]}`}</h2>
              <p>递一句构思，灵光先留在纸上，审阅后再落墨。</p>
              <div>
                {state.kind === 'characters' ? <>
                  <Button disabled={disabled} onClick={() => { setView('skeleton'); void state.recognizeCast(); }}>识别演员表</Button>
                  <Button disabled={disabled} onClick={() => { state.setMode('add'); document.querySelector<HTMLInputElement>('.preparation-letter input')?.focus(); }}>推演新群像</Button>
                </> : <Button disabled={disabled} onClick={() => void state.generate()}>推演{state.kind === 'world_rules' ? '' : '关键'}{kindLabels[state.kind]}</Button>}
                <Button theme="borderless" disabled={disabled} onClick={onOpenDossier}>核对小说卷宗 →</Button>
              </div>
            </div> : null}
      </div>
      <PreparationLetter project={project} state={state} onSkeleton={() => setView('skeleton')} onPaperHeight={setLetterHeight} />
      {unfoldId && !streamPreview ? <PreparationUnfold id={unfoldId} state={state} onChange={setUnfoldId} /> : null}
    </section>
  </div>;
}

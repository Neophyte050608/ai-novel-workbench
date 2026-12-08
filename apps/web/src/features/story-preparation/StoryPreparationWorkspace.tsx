import { useEffect, useState } from 'react';
import { Button, Checkbox, Popconfirm, Select, Space, Spin, Typography } from '@douyinfe/semi-ui';
import { publishBookSpiritContext, subscribeBookSpiritCommand } from '../../shared/book-spirit/bookSpiritBus';
import { ModuleShell } from '../../shared/ui/workbench/ModuleShell';
import { AiInstructionInput } from '../../shared/ui/workbench/AiInstructionInput';
import type { Project } from '../projects/types';
import type { GeneratedDraft } from '../ai-drafts/types';
import { useStoryPreparation, type PreparationApi } from './useStoryPreparation';
import {
  asRecord, draftFields, fieldText, kindLabels,
  type StoryEntityKind,
} from './storyPreparationModel';
import './storyPreparation.css';
import { readPartialJson } from '../../shared/api/partialJson';
import { StreamingPreview } from '../../shared/ui/workbench/StreamingPreview';
import { GenerationSources } from '../../shared/ui/workbench/GenerationSources';
import { GenerationStatus } from '../../shared/ui/workbench/GenerationStatus';
import { preparationInputSources, preparationSources } from './preparationSources';
import { characterRoleOptions } from '@ai-novel/shared-types';
import { PreparationActions } from './PreparationActions';
import { PreparationStageGuide, type PreparationStageTarget } from './PreparationStageGuide';
import { PreparationDraftCard } from './PreparationDraftCard';

const { Text } = Typography;
type Props = {
  project: Project; initialKind?: StoryEntityKind; quickEntry?: boolean; fromAiCreate?: boolean;
  onOpenDossier: () => void; onChanged?: () => void | Promise<void>; api?: PreparationApi;
  onOpenStage?: (target: PreparationStageTarget) => void;
};

export function StoryPreparationWorkspace({ project, onOpenDossier, fromAiCreate, onOpenStage, ...options }: Props) {
  const state = useStoryPreparation({ ...options, projectId: project.id });
  const [feedback, setFeedback] = useState('');
  const [feedbackDraftId, setFeedbackDraftId] = useState<string>();

  useEffect(() => {
    publishBookSpiritContext(project.id, { section: 'preparation' });
  }, [project.id]);

  useEffect(() => subscribeBookSpiritCommand(project.id, 'preparation', (command) => {
    if (command.section !== 'preparation' || command.action !== 'story-entities') return;
    if (command.kind !== state.kind) {
      state.changeKind(command.kind);
    }
  }), [project.id, state]);
  const confirmedCharacters = state.characters.filter((item) => item.canonStatus === 'confirmed');
  const confirmedLocations = state.locations.filter((item) => item.canonStatus === 'confirmed');
  const existingCount = state.kind === 'characters' ? confirmedCharacters.length : confirmedLocations.length;
  const label = kindLabels[state.kind];
  const disabled = Boolean(state.busy) || state.loading;
  const targetCount = state.kind === 'characters' ? 5 : 3;
  const reviewItems = state.activeRound?.drafts ?? [];
  const referenceDrafts = state.drafts.filter((draft) => draft.status === 'pending');
  const preparing = state.kind === 'characters' && state.mode === 'prepare';
  const validCount = preparing ? Boolean(state.catalog) && state.selectedCastKeys.length + state.newCount >= 1
    && state.selectedCastKeys.length + state.newCount <= 10 && Number.isInteger(state.newCount) && state.newCount >= 0
    : Number.isInteger(state.counts[state.kind]) && state.counts[state.kind] >= 1 && state.counts[state.kind] <= 10;
  const streamPayload = asRecord(readPartialJson(state.stream.progress?.text ?? ''));
  const streamPreview = state.stream.active || state.stream.progress?.status === 'failed' || state.stream.progress?.status === 'canceled';
  const previewItems = [
    ...(Array.isArray(streamPayload.cast) ? streamPayload.cast.map((payload) => ({ target: 'story_character', payload: asRecord(payload) })) : []),
    ...(Array.isArray(streamPayload.characters) ? streamPayload.characters.map((payload) => ({ target: 'story_character', payload: asRecord(payload) })) : []),
    ...(Array.isArray(streamPayload.locations) ? streamPayload.locations.map((payload) => ({ target: 'story_location', payload: asRecord(payload) })) : []),
    ...(Array.isArray(streamPayload.relationships) ? streamPayload.relationships.map((payload) => ({ target: 'story_relationship', payload: asRecord(payload) })) : []),
  ];
  const sourceNames = Object.fromEntries([
    [`project:${project.id}`, project.title],
    ...state.characters.flatMap((item) => [[`character:${item.id}`, item.name], [`character_candidate:${item.id}`, item.name]]),
    ...state.locations.flatMap((item) => [[`location:${item.id}`, item.name], [`location_candidate:${item.id}`, item.name]]),
    ...state.drafts.map((item) => [`generated_draft:${item.id}`, item.textPreview || '待审建议']),
  ]);
  const roundSources = preparationSources(asRecord(state.activeRound?.drafts[0]?.generationMetadata).sourceRefs, sourceNames);

  function adjust(draft?: GeneratedDraft) {
    setFeedbackDraftId(draft?.id);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const feedback = document.getElementById('preparation-feedback');
    feedback?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
    feedback?.querySelector<HTMLTextAreaElement>('textarea')?.focus({ preventScroll: true });
  }

  return <ModuleShell title="书灵推演台" kicker="全书创作流程"
    description="循立意、世界、群像、卷章、场景与执笔六阶推进。在本页构思人物与舞台，审阅后采用，继续规划和写作。"
    action={<Text>已采用 · 人物 {confirmedCharacters.length} · 地点 {confirmedLocations.length}</Text>}
    note={fromAiCreate ? <span>新书方案已保存，可先 <Button theme="borderless" size="small" onClick={onOpenDossier}>查看小说卷宗</Button></span> : undefined}>
    <PreparationStageGuide kind={state.kind} disabled={disabled} onKindChange={state.changeKind}
      onOpenStage={onOpenStage}
      counts={{ characters: confirmedCharacters.length, locations: confirmedLocations.length, pending: state.pendingDrafts.length }} />
    <div className="story-preparation-layout">
      <section className="story-preparation-console" id="preparation-letter" tabIndex={-1} aria-label="本次构思">
        <h3>一 · 递给书灵的纸笺</h3>
        <fieldset disabled={disabled} className="story-preparation-kind">
          <legend>类别</legend>
          {(['characters', 'locations'] as const).map((kind) => <label key={kind}>
            <input type="radio" name="story-kind" checked={state.kind === kind} onChange={() => state.changeKind(kind)} />
            {kindLabels[kind]}
          </label>)}
        </fieldset>
        <div id="preparation-skeleton" tabIndex={-1} className="preparation-skeleton-head">
          <h3>二 · 定骨架</h3><p>{state.kind === 'characters' ? '先核对故事里已有的角色与定位，再决定本轮建立哪些档案。' : '核对地点数量与构思方向，结合上游资料展开舞台建议。'}</p>
        </div>
        {state.kind === 'characters' && <>
          <Select aria-label="人物生成方式" value={state.mode} disabled={disabled} style={{ width: '100%' }}
            optionList={[{ value: 'prepare', label: '根据故事建立角色档案' }, { value: 'add', label: '新增人物' }]}
            onChange={(value) => state.setMode(value as 'prepare' | 'add')} />
          <Button disabled={disabled} onClick={() => void state.recognizeCast()}>识别故事已有角色</Button>
          {state.cast.length > 0 && <div className="story-preparation-cast">
            {state.cast.filter((member) => member.roleType === 'protagonist'
              && !state.characters.some((item) => item.canonStatus === 'confirmed' && [item.name, ...(item.aliases ?? [])]
                .some((name) => [member.name, ...member.aliases].includes(name))))
              .map((member) => <p key={`missing-${member.key}`} role="status">{member.name} 的主角档案尚未采用，请在待审建议中核对。</p>)}
            {state.cast.map((member) => {
              const existing = state.characters.find((item) => item.id === member.existingCharacterId
                || [item.name, ...(item.aliases ?? [])].some((name) => [member.name, ...member.aliases].includes(name)));
              const pending = state.drafts.find((draft) => draft.status === 'pending' && draft.targetType === 'story_character' && !draft.targetId
                && (draft.id === member.pendingDraftId || [asRecord(draft.payload).name,
                  ...(Array.isArray(asRecord(draft.payload).aliases) ? asRecord(draft.payload).aliases as string[] : [])]
                  .some((name) => [member.name, ...member.aliases].includes(String(name)))));
              return <div key={member.key}>
                <Checkbox disabled={disabled || Boolean(existing || pending)} checked={state.selectedCastKeys.includes(member.key) && !existing && !pending}
                  onChange={() => state.setSelectedCastKeys((keys) => keys.includes(member.key) ? keys.filter((key) => key !== member.key) : [...keys, member.key])}>
                  {member.name}{member.aliases.length ? ` / ${member.aliases.join('、')}` : ''} · {characterRoleOptions.find((option) => option.value === member.roleType)?.label}
                </Checkbox>
                <p>{existing ? '已有档案' : pending ? '已有待审建议' : '待建立档案'} · {member.evidence}</p>
                {!existing && !pending && <details><summary>修订识别姓名与别名</summary>
                  <label>姓名<input aria-label={`${member.name}目录姓名`} defaultValue={member.name} disabled={disabled}
                    onBlur={(event) => { if (event.currentTarget.value.trim() !== member.name) void state.editCast(member.key, { name: event.currentTarget.value.trim() }); }} /></label>
                  <label>别名<input aria-label={`${member.name}目录别名`} defaultValue={member.aliases.join('、')} disabled={disabled}
                    onBlur={(event) => {
                      const aliases = event.currentTarget.value.split(/[、,，]/).map((alias) => alias.trim()).filter(Boolean);
                      if (JSON.stringify(aliases) !== JSON.stringify(member.aliases)) void state.editCast(member.key, { aliases });
                    }} /></label>
                </details>}
                <Select aria-label={`${member.name}故事定位`} value={member.roleType} disabled={disabled}
                  optionList={[...characterRoleOptions]} onChange={(value) => void state.editCast(member.key, { roleType: value as typeof member.roleType })} />
              </div>;
            })}
          </div>}
          {preparing && <label className="story-preparation-count">
            <span>所选故事角色 {state.selectedCastKeys.length} 人，额外新增</span>
            <input aria-label="额外新增人物数量" type="number" min={0} max={10} step={1} value={state.newCount}
              disabled={disabled} onChange={(event) => state.setNewCount(Number(event.currentTarget.value))} />
            <Text size="small">本轮共 {state.selectedCastKeys.length + state.newCount} 人，最多 10 人。核心角色可分批建立档案。</Text>
          </label>}
        </>}
        {!preparing && <label className="story-preparation-count">
          <span>已有 {existingCount} 个{label}，本次新增</span>
          <input aria-label={`新增${label}数量`} type="number" min={1} max={10} step={1} value={state.counts[state.kind]}
            disabled={disabled} onChange={(event) => state.setCount(Number(event.currentTarget.value))} />
          <Text type="tertiary" size="small">{options.quickEntry && state.kind === (options.initialKind ?? 'characters') ? '快捷入口默认新增 1 个' : existingCount < targetCount ? `默认补足到 ${targetCount} 个` : '默认新增 1 个'}，可设置 1 到 10 个。</Text>
          {!validCount && <Text type="danger" role="alert">数量须为 1 到 10 的整数</Text>}
        </label>}
        {preparing && !validCount && <p>先识别并选择故事角色，本轮数量须为 1 到 10 人。</p>}
        <AiInstructionInput label="构思要求" value={state.instruction} onChange={state.setInstruction} disabled={disabled}
          placeholder={state.kind === 'characters' ? '例如，围绕港口失踪案构思主角、对手与盟友，人物动机要能推动冲突。' : '例如，构思调查会经过的地点，说明氛围、剧情作用和哪些人物会在这里行动。'} />
        <details className="story-preparation-sources" open>
          <summary>金线参考 · 小说卷宗与已确认资料</summary>
          <p>小说卷宗和已确认资料由生成流程默认读取。下方可额外勾选草稿作为本轮参考。</p>
          <div className="preparation-confirmed-sources" aria-label="已确认参考资料">
            <span>卷 · {project.title}</span>
            {confirmedCharacters.map(item => <span key={`character-${item.id}`}>人 · {item.name}</span>)}
            {confirmedLocations.map(item => <span key={`location-${item.id}`}>地 · {item.name}</span>)}
          </div>
          {state.characters.filter((item) => item.canonStatus === 'draft').map((character) => <Checkbox key={character.id}
            disabled={disabled} checked={state.selectedCharacterIds.includes(character.id)} onChange={() => state.toggleCharacterReference(character.id)}>
            {character.name} · 手动人物草稿
          </Checkbox>)}
          {state.locations.filter((item) => item.canonStatus === 'draft').map((location) => <Checkbox key={location.id}
            disabled={disabled} checked={state.selectedLocationIds.includes(location.id)} onChange={() => state.toggleLocationReference(location.id)}>
            {location.name} · 手动地点草稿
          </Checkbox>)}
          {referenceDrafts.map((draft) => <Checkbox key={draft.id} disabled={disabled} checked={state.selectedDraftIds.includes(draft.id)}
            onChange={() => state.toggleReference(draft.id)}>{draft.textPreview || fieldText(asRecord(draft.payload).name) || '待审建议'}</Checkbox>)}
          <Button disabled={disabled || !validCount} onClick={() => void state.preview()}>查看本次使用的资料</Button>
          {state.context && <GenerationSources sources={preparationSources(state.context.sourceRefs, sourceNames)}
            title="资料预览" description="本次已确认资料与显式选择的草稿参考。" />}
        </details>
        <Button theme="solid" type="primary" className="spirit-ai-button" block disabled={disabled || !validCount}
          loading={state.busy === 'generate'} onClick={() => void state.generate()}>生成{label}建议</Button>
        <PreparationActions key={state.kind} projectId={project.id} kind={state.kind} characters={state.characters}
          locations={state.locations} disabled={disabled} generate={state.generateAction} />
        <div className="story-preparation-picker">
          <Text size="small">待处理建议 · {state.pendingRounds.length} 轮</Text>
          {state.rounds.length > 0 && <Select aria-label="切换构思轮次" value={state.activeRound?.id} disabled={disabled}
            onChange={(id) => state.selectRound(String(id))} style={{ width: '100%' }}>
            {state.rounds.map((round) => <Select.Option key={round.id} value={round.id}>
              {new Date(round.createdAt).toLocaleString('zh-CN')} · {round.drafts.filter((draft) => draft.status === 'pending').length} 项待审
            </Select.Option>)}
          </Select>}
        </div>
        {state.pendingDrafts.length > 0 && <div id="preparation-feedback">
          <AiInstructionInput label={feedbackDraftId ? '调整这张卡片的意见' : '调整本轮建议的意见'} value={feedback} onChange={setFeedback} rows={3} disabled={disabled}
            placeholder="例如，主角的动机再具体一些，让对手也有值得理解的立场。" />
          <Space wrap>
            <Button disabled={disabled || !feedback.trim()} onClick={() => void state.generate(feedback.trim(), feedbackDraftId)}>按意见调整</Button>
            {feedbackDraftId && <Button disabled={disabled} onClick={() => setFeedbackDraftId(undefined)}>改为调整本轮</Button>}
          </Space>
        </div>}
        {state.error && !streamPreview && <div role="alert" className="story-preparation-error"><p>{state.error}</p>
          <Button disabled={Boolean(state.busy)} onClick={() => void state.retry()}>重试加载</Button>
        </div>}
        {state.notice && <p role="status">{state.notice}</p>}
        <Button theme="borderless" onClick={onOpenDossier}>查看小说卷宗</Button>
      </section>
      <div id="preparation-review" tabIndex={-1} className="preparation-results">
      {streamPreview ? <StreamingPreview title={`${label}建议`} status={state.stream.progress?.status ?? 'pending'}
        startedAt={state.stream.progress?.startedAt} hasText={Boolean(state.stream.progress?.text)} connecting={state.stream.connecting}
        taskId={state.stream.progress?.taskId} error={state.error} stopping={state.stream.stopping}
        onStop={state.stream.active && state.stream.progress ? state.stream.stop : undefined} onReturn={state.stream.dismiss}
        sources={preparationInputSources(state.stream.progress?.input)}
        sourceDescription="本次生成保存的输入资料，草稿仅供这一轮参考。"
        groups={previewItems.map((item) => ({
          title: fieldText(item.payload.name ?? item.payload.relationType),
          fields: draftFields(item.target).filter((field) => fieldText(item.payload[field.key]))
            .map((field) => ({ label: field.label, value: fieldText(item.payload[field.key]) })),
        }))} /> : <section className="story-preparation-review" aria-label={`${label}建议`}>
        {state.stream.progress?.status === 'succeeded' && state.activeRound?.id === state.stream.progress.taskId
          && <GenerationStatus title={`${label}建议`} status="succeeded" hasText />}
        <header>
          <h3>三 · 灵光落墨 · {label}建议</h3>
          {state.pendingDrafts.length > 0 && <Button disabled={disabled} onClick={() => adjust()}>调整本轮</Button>}
        </header>
        {state.activeRound && <GenerationSources sources={roundSources} title="本轮生成使用的资料"
          description="来自这轮建议保存的资料来源，可展开核对。" />}
        {state.loading ? <div className="story-preparation-empty" role="status"><Spin /><p>正在整理资料……</p></div>
          : !reviewItems.length ? <div className="story-preparation-empty"><h3>构思故事中的{label}</h3><p>设置数量和要求，生成后在这里阅读、编辑并采用建议。</p></div>
          : <div className="story-preparation-cards">{reviewItems.map(draft =>
            <PreparationDraftCard key={draft.id} draft={draft} state={state} confirmedCharacters={confirmedCharacters}
              confirmedLocations={confirmedLocations} label={label} disabled={disabled} />
          )}</div>}
        {state.pendingDrafts.length > 0 && <footer>
          <Text>已选 {state.selected.length} 项</Text>
          <Space wrap>
            <Button disabled={disabled} onClick={() => void state.save()}>保存编辑</Button>
            <Popconfirm title="丢弃本轮剩余建议？" onConfirm={() => void state.discardRound()} disabled={disabled}>
              <Button disabled={disabled}>丢弃</Button>
            </Popconfirm>
            <Button theme="solid" type="primary" loading={state.busy === 'apply'} disabled={disabled || !state.selected.length}
              onClick={() => void state.applySelected()}>按依赖采用所选</Button>
          </Space>
        </footer>}
      </section>}
      </div>
    </div>
  </ModuleShell>;
}

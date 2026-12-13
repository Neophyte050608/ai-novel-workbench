import type { ReactNode } from 'react';
import { memo, useEffect, useRef } from 'react';
import { Button, Popconfirm, Skeleton, Space, Typography } from '@douyinfe/semi-ui';
import { IconPlus } from '@douyinfe/semi-icons';
import { CanonMark, replayAnimation, SpiritLantern, SpiritPrimaryButton, SpiritSealTag, spiritMotion, VersionSourceMark } from '../../shared/ui/book-spirit';
import type { Scene, SceneHandoff, ScenePlan, SceneProfile, SceneSummary, SceneVersion } from './sceneTypes';
import { displayValue, type SceneDetailTab, type SceneResourceItem, type SceneResourceKind } from './writingModels';
import { EmptyState } from './ChapterWorkspaceParts';
import { countWords, entityLabel, shortText, versionLabel } from './chapterDisplay';
import { dispatchBookSpiritCommand } from '../../shared/book-spirit/bookSpiritBus';
import { spiritDropAttributes } from '../../shared/book-spirit/bookSpiritDrop';
import { SpiritSelectionSurface } from '../../shared/ui/book-spirit/SpiritSelectionSurface';

const { Title, Text, Paragraph } = Typography;
const sceneTabs: SceneDetailTab[] = ['plan', 'version', 'summary', 'handoff'];

export function ChapterFlowPanel({ sceneList, sceneResourcePanel, assemblyActions }: { sceneList: ReactNode; sceneResourcePanel: ReactNode; assemblyActions?: ReactNode }) {
  return <div className="writing-flow-grid paper-list paper-split paper-list--sections"><div>{sceneList}</div><div>{sceneResourcePanel}</div>{assemblyActions}</div>;
}

export const WritingFlowPanel = memo(function WritingFlowPanel({ loading, scenes, allScenes, profiles, selectedScene, selectedSceneProfile, sceneTab, setSceneTab, sceneFilter, setSceneFilter, plans, versions, summaries, handoffs, inlineEditor, stampedResourceId, hasPendingBreakdownDraft, hasPendingScenePlanDraft, hasPendingSceneVersionDraft, hasPendingSceneSummaryDraft, hasPendingSceneHandoffDraft, onAiBreakdownChapter, onAiGenerateScenePlan, onAiGenerateSceneVersion, onAiGenerateSceneRecap, onSelectScene, onCreateScene, onEditScene, onDeleteScene, onCreateResource, onEditResource, onDeleteResource, onActivateResource, onLifecycle, projectId, chapterId }: {
  projectId?: string;
  chapterId?: string;
  loading: boolean;
  scenes: Scene[];
  allScenes: Scene[];
  profiles: Record<string, SceneProfile | undefined>;
  selectedScene?: Scene;
  selectedSceneProfile?: SceneProfile;
  sceneTab: SceneDetailTab;
  setSceneTab: (tab: SceneDetailTab) => void;
  sceneFilter: 'all' | 'blocked' | 'no-body' | 'no-summary' | 'no-handoff';
  setSceneFilter: (filter: 'all' | 'blocked' | 'no-body' | 'no-summary' | 'no-handoff') => void;
  plans: ScenePlan[];
  versions: SceneVersion[];
  summaries: SceneSummary[];
  handoffs: SceneHandoff[];
  inlineEditor?: ReactNode;
  stampedResourceId?: string;
  hasPendingBreakdownDraft?: boolean;
  hasPendingScenePlanDraft?: boolean;
  hasPendingSceneVersionDraft?: boolean;
  hasPendingSceneSummaryDraft?: boolean;
  hasPendingSceneHandoffDraft?: boolean;
  onAiBreakdownChapter?: () => void;
  onAiGenerateScenePlan?: () => void;
  onAiGenerateSceneVersion?: () => void;
  onAiGenerateSceneRecap?: (scope: 'both' | 'summary' | 'handoff') => void;
  onSelectScene: (sceneId: string) => void;
  onCreateScene: () => void;
  onEditScene: (scene: Scene) => void;
  onDeleteScene: (scene: Scene) => void;
  onCreateResource: (kind: SceneResourceKind) => void;
  onEditResource: (kind: SceneResourceKind, item: SceneResourceItem) => void;
  onDeleteResource: (kind: SceneResourceKind, item: SceneResourceItem) => void;
  onActivateResource: (kind: 'plan' | 'version', item: ScenePlan | SceneVersion) => void;
  onLifecycle: (kind: 'summary' | 'handoff', item: SceneSummary | SceneHandoff, action: 'confirm' | 'archive' | 'restore') => void;
}) {
  return <ChapterFlowPanel
    sceneList={<section className="scene-list-card spirit-scene-strip-card spirit-scene-workbench paper-card--flat paper-list paper-list--fields paper-list--sections" aria-label="本章场景">
      <div className="spirit-scene-filter-row paper-toolbar--center paper-meta-row paper-list--compact">
        <div className="spirit-scene-filter-chips paper-meta-row paper-list--fields" role="group" aria-label="场景筛选">
          <Button size="small" theme="borderless" aria-pressed={sceneFilter === 'all'} onClick={() => setSceneFilter('all')}>全部</Button>
          <Button size="small" theme="borderless" aria-pressed={sceneFilter === 'blocked'} onClick={() => setSceneFilter('blocked')}>有阻塞</Button>
          <Button size="small" theme="borderless" aria-pressed={sceneFilter === 'no-body'} onClick={() => setSceneFilter('no-body')}>缺正文</Button>
          <Button size="small" theme="borderless" aria-pressed={sceneFilter === 'no-summary'} onClick={() => setSceneFilter('no-summary')}>缺摘要</Button>
          <Button size="small" theme="borderless" aria-pressed={sceneFilter === 'no-handoff'} onClick={() => setSceneFilter('no-handoff')}>缺交接</Button>
        </div>
        <Space spacing={6}>
          {onAiBreakdownChapter && allScenes.length > 0 ? <Button theme="borderless" size="small" className="spirit-scene-ai-trigger" onClick={onAiBreakdownChapter}>{hasPendingBreakdownDraft ? '审阅拆场草案' : 'AI 拆解本章场景'}</Button> : null}
          <Button size="small" className="spirit-scene-create" theme="borderless" onClick={onCreateScene}>新增场景</Button>
        </Space>
      </div>
      {loading ? <Skeleton placeholder={<Skeleton.Paragraph rows={3} />} loading /> : allScenes.length === 0 ? <EmptyState title="暂无场景" description="可以请书灵按章纲拆解场景，或手动添加第一个场景开始写计划、正文、摘要和交接。" action={<Space wrap>{onAiBreakdownChapter ? <SpiritPrimaryButton onClick={onAiBreakdownChapter}>{hasPendingBreakdownDraft ? '审阅拆场草案' : 'AI 拆解本章场景'}</SpiritPrimaryButton> : null}<Button theme={onAiBreakdownChapter ? 'light' : 'solid'} type="primary" icon={<IconPlus />} onClick={onCreateScene}>新增场景</Button></Space>} /> : scenes.length === 0 ? <EmptyState title="当前筛选无结果" description="切回全部场景继续查看。" action={<Button theme="light" type="primary" onClick={() => setSceneFilter('all')}>查看全部场景</Button>} /> : <div className="spirit-scene-paper-strip paper-toolbar--center">
        {scenes.map((scene, index) => <span key={scene.id} className="spirit-scene-paper-node"><SceneCard scene={scene} selected={scene.id === selectedScene?.id} profile={profiles[scene.id]} onClick={() => onSelectScene(scene.id)} />{index < scenes.length - 1 ? <SceneConnector solid={Boolean(profiles[scene.id]?.latestHandoff)} /> : null}</span>)}
      </div>}
    </section>}
    sceneResourcePanel={<section className="scene-detail-card spirit-scene-paper-detail paper-card paper-card--flat paper-list--fields" aria-label="当前场景详情">
      {!selectedScene ? (allScenes.length > 0 ? <EmptyState title="未选择场景" description="从场景列表选择场景。" /> : null) : <div className="paper-list paper-list--sections">
        <div className="spirit-scene-paper-detail__head paper-header paper-list--sections paper-toolbar--center">
          <div className="spirit-scene-paper-detail__title paper-list--fields">
            <Title heading={5} className="spirit-serif-heading" style={{ margin: 0 }}>#{selectedScene.orderIndex} {selectedScene.title || '未命名场景'}</Title>
            {selectedScene.goal && selectedScene.goal !== selectedSceneProfile?.currentPlan?.goal ? <Paragraph className="spirit-scene-goal" style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap' }}>{selectedScene.goal}</Paragraph> : null}
          </div>
          <Space wrap className="spirit-scene-tools">
            <Button size="small" theme="borderless" onClick={() => onEditScene(selectedScene)}>编辑场景</Button>
            <Popconfirm title="确认删除这个场景？" content="删除后会从本章场景列表移除。" onConfirm={() => onDeleteScene(selectedScene)}><Button size="small" type="danger" theme="borderless">删除</Button></Popconfirm>
          </Space>
        </div>
        <div className="spirit-scene-meta-line paper-meta-row paper-list--rows">
          <span><i>状态</i>{sceneStatusLabel(selectedScene.status)}</span>
          <span><i>POV</i>{entityLabel(selectedSceneProfile?.povCharacter, selectedScene.povCharacterId) ?? '未定'}</span>
          <span><i>地点</i>{entityLabel(selectedSceneProfile?.primaryLocation, selectedScene.primaryLocationId) ?? '未定'}</span>
          <span><i>故事时间</i>{selectedScene.storyTimeLabel || '未定'}</span>
          <span><i>当前计划</i>{selectedSceneProfile?.currentPlan ? planLabel(selectedSceneProfile.currentPlan) : '待整理'}</span>
          <span><i>当前正文</i>{selectedSceneProfile?.currentVersion ? '已写入' : '待写'}</span>
        </div>
        <div role="tablist" aria-label="场景详情" className="spirit-scene-tabs spirit-writing-stage-tabs paper-meta-row paper-list--fields">
          {sceneTabs.map((tab) => <button key={tab} id={`scene-tab-${tab}`} role="tab" aria-selected={sceneTab === tab} aria-controls={`scene-panel-${tab}`} className="spirit-underline-tab paper-section-title" onClick={() => setSceneTab(tab)}>{sceneTabLabel(tab)}</button>)}
        </div>
        <div id={`scene-panel-${sceneTab}`} role="tabpanel" aria-labelledby={`scene-tab-${sceneTab}`} className="spirit-scene-resource-paper">
        {inlineEditor}
        <div hidden={Boolean(inlineEditor)}>
        {sceneTab === 'plan' ? <ScenePlanPanel plans={plans} currentPlanId={selectedScene.currentPlanId} hasPendingDraft={hasPendingScenePlanDraft} onAiGenerate={onAiGenerateScenePlan} onCreate={() => onCreateResource('plan')} onEdit={(item) => onEditResource('plan', item)} onDelete={(item) => onDeleteResource('plan', item)} onActivate={(item) => onActivateResource('plan', item)} /> : null}
        {sceneTab === 'version' ? <SceneVersionPanel projectId={projectId} chapterId={chapterId} sceneId={selectedScene.id} versions={versions} currentVersionId={selectedScene.currentVersionId} hasCurrentVersion={Boolean(selectedSceneProfile?.currentVersion?.content?.trim())} hasPendingVersionDraft={hasPendingSceneVersionDraft} hasPendingRecapDraft={Boolean(hasPendingSceneSummaryDraft || hasPendingSceneHandoffDraft)} onAiGenerateVersion={onAiGenerateSceneVersion} onAiGenerateRecap={onAiGenerateSceneRecap ? () => onAiGenerateSceneRecap('both') : undefined} onCreate={() => onCreateResource('version')} onEdit={(item) => onEditResource('version', item)} onDelete={(item) => onDeleteResource('version', item)} onActivate={(item) => onActivateResource('version', item)} /> : null}
        {sceneTab === 'summary' ? <SceneSummaryPanel summaries={summaries} currentVersionId={selectedSceneProfile ? selectedSceneProfile.scene.currentVersionId : selectedScene.currentVersionId} stale={selectedSceneProfile?.summaryStale} currentRecord={selectedSceneProfile?.latestSummary} stampedResourceId={stampedResourceId} hasPendingDraft={hasPendingSceneSummaryDraft} onAiGenerate={onAiGenerateSceneRecap ? () => onAiGenerateSceneRecap('summary') : undefined} onCreate={() => onCreateResource('summary')} onEdit={(item) => onEditResource('summary', item)} onDelete={(item) => onDeleteResource('summary', item)} onLifecycle={(item, action) => onLifecycle('summary', item, action)} /> : null}
        {sceneTab === 'handoff' ? <SceneHandoffPanel handoffs={handoffs} currentVersionId={selectedSceneProfile ? selectedSceneProfile.scene.currentVersionId : selectedScene.currentVersionId} stale={selectedSceneProfile?.handoffStale} currentRecord={selectedSceneProfile?.latestHandoff} stampedResourceId={stampedResourceId} hasPendingDraft={hasPendingSceneHandoffDraft} onAiGenerate={onAiGenerateSceneRecap ? () => onAiGenerateSceneRecap('handoff') : undefined} onCreate={() => onCreateResource('handoff')} onEdit={(item) => onEditResource('handoff', item)} onDelete={(item) => onDeleteResource('handoff', item)} onLifecycle={(item, action) => onLifecycle('handoff', item, action)} /> : null}
        </div>
        </div>
      </div>}
    </section>}
  />;
});

function sceneStatusLabel(status: string) {
  return ({ planned: '计划中', writing: '写作中', reviewing: '审阅中', done: '已收束' } as Record<string, string>)[status] ?? status;
}

function SceneCard({ scene, profile, selected, onClick }: { scene: Scene; profile?: SceneProfile; selected: boolean; onClick: () => void }) {
  const hasPlan = Boolean(scene.currentPlanId || profile?.currentPlan);
  const hasBody = Boolean(scene.currentVersionId && profile?.currentVersion);
  const hasSummary = Boolean(profile?.latestSummary);
  const hasHandoff = Boolean(profile?.latestHandoff);
  const summaryStale = hasSummary && profile?.summaryStale === true;
  const handoffStale = hasHandoff && profile?.handoffStale === true;
  const unknown = !profile;
  const slipStatus = unknown ? 'is-draft' : !hasBody ? 'is-blocked' : hasSummary && hasHandoff && !summaryStale && !handoffStale ? 'is-canon' : 'is-draft';
  return <button type="button" aria-label={`#${scene.orderIndex} ${scene.title || '未命名场景'}`} onClick={onClick} className={`spirit-scene-slip ${slipStatus} ${selected ? 'is-active' : ''} paper-card paper-card--surface paper-list-item`}>
    <span className="spirit-scene-slip__meta paper-meta-row--label">#{scene.orderIndex} · {entityLabel(profile?.povCharacter, scene.povCharacterId) ?? 'POV 未定'}</span>
    <span className="spirit-scene-slip__title paper-section-title" title={scene.title || '未命名场景'}>{scene.title || '未命名场景'}</span>
    <div className="spirit-lantern-row" style={{ marginTop: 10 }}>
      <SpiritLantern state={hasPlan ? 'canon' : 'empty'} label={hasPlan ? '计划' : '缺计划'} />
      <SpiritLantern state={unknown ? 'draft' : hasBody ? 'canon' : 'blocked'} label={unknown ? '正文未知' : hasBody ? '正文' : '缺正文'} />
      <SpiritLantern state={hasSummary && !summaryStale ? 'canon' : 'draft'} label={summaryStale ? '摘要待更新' : hasSummary ? '摘要' : '缺摘要'} />
      <SpiritLantern state={hasHandoff && !handoffStale ? 'canon' : 'draft'} label={handoffStale ? '交接待更新' : hasHandoff ? '交接' : '缺交接'} />
    </div>
  </button>;
}

function SceneConnector({ solid }: { solid: boolean }) {
  return <svg className="spirit-scene-connector" viewBox="0 0 28 24" aria-hidden="true"><path d="M2 12h24" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray={solid ? undefined : '4 4'} /></svg>;
}

function ScenePlanPanel({ plans, currentPlanId, hasPendingDraft, onAiGenerate, onCreate, onEdit, onDelete, onActivate }: { plans: ScenePlan[]; currentPlanId?: string | null; hasPendingDraft?: boolean; onAiGenerate?: () => void; onCreate: () => void; onEdit: (item: ScenePlan) => void; onDelete: (item: ScenePlan) => void; onActivate: (item: ScenePlan) => void }) {
  const fields = [['goal', '场景目标'], ['outline', '大纲'], ['conflict', '冲突'], ['choice', '选择'], ['consequence', '后果'], ['readerPromise', '对读者的承诺'], ['readerPayoff', '兑现'], ['nextHook', '下一场钩子']] as const;
  return <ResourcePanel
    title="计划"
    empty="还没有场景计划。可以先请书灵生成初稿，或手动写清楚这场要完成什么，再进入正文会更稳。"
    onCreate={onCreate}
    createLabel="新增计划"
    extraAction={onAiGenerate ? <Button size="small" className="spirit-scene-ai-trigger" onClick={onAiGenerate}>{hasPendingDraft ? '审阅计划草案' : currentPlanId ? 'AI 细化计划' : 'AI 生成计划'}</Button> : undefined}
  >
    {plans.map((plan) => currentPlanId === plan.id ? <article key={plan.id} className="spirit-scene-plan-paper paper-list paper-list--sections" aria-label="当前场景计划">
      <dl className="spirit-scene-plan-grid paper-list paper-list--records">
        {fields.map(([key, label]) => <div key={key} className={plan[key]?.trim() ? undefined : 'is-empty'}>
          <dt>{label}</dt><dd>{plan[key]?.trim() || '未填写'}</dd>
        </div>)}
      </dl>
      <div className="spirit-scene-plan-footer paper-header paper-meta-row paper-list--compact paper-toolbar--center">
        <Text type="tertiary" size="small">{planLabel(plan)} · 当前计划</Text>
        <Space wrap>
          <Button size="small" onClick={() => onEdit(plan)}>编辑</Button>
          <Popconfirm title="确认删除？" content="删除为软删除，列表中将不再显示。" onConfirm={() => onDelete(plan)}><Button size="small" type="danger" theme="borderless">删除</Button></Popconfirm>
        </Space>
      </div>
    </article> : <ResourceItem key={plan.id} title={planLabel(plan)} summary={plan.outline || plan.conflict || plan.goal} status={plan.canonStatus} onEdit={() => onEdit(plan)} onDelete={() => onDelete(plan)} extra={<Button size="small" onClick={() => onActivate(plan)}>设为当前</Button>} />)}
  </ResourcePanel>;
}

function SceneVersionPanel({ versions, currentVersionId, hasCurrentVersion, hasPendingVersionDraft, hasPendingRecapDraft, onAiGenerateVersion, onAiGenerateRecap, onCreate, onEdit, onDelete, onActivate, projectId, chapterId, sceneId }: { projectId?: string; chapterId?: string; sceneId?: string; versions: SceneVersion[]; currentVersionId?: string | null; hasCurrentVersion?: boolean; hasPendingVersionDraft?: boolean; hasPendingRecapDraft?: boolean; onAiGenerateVersion?: () => void; onAiGenerateRecap?: () => void; onCreate: () => void; onEdit: (item: SceneVersion) => void; onDelete: (item: SceneVersion) => void; onActivate: (item: SceneVersion) => void }) {
  const original = versions.find((version) => version.id === currentVersionId)?.content ?? '';
  return <div {...projectId && chapterId && sceneId ? spiritDropAttributes(projectId, 'scene-body',
    hasCurrentVersion ? '润色当前场景正文' : '按计划起草本场正文',
    { section: 'chapters', action: 'chapter-ai', mode: 'scene_version', chapterId, sceneId,
      writeMode: hasCurrentVersion ? 'polish' : 'draft', originalText: original }) : {}}>
    <SpiritSelectionSurface originalText={original}
      onPolish={projectId && chapterId && sceneId ? (input) => dispatchBookSpiritCommand(projectId,
        { section: 'chapters', action: 'chapter-ai', mode: 'scene_version', chapterId, sceneId, ...input }) : undefined}
      onSummary={projectId && chapterId && sceneId && hasCurrentVersion ? (input) => dispatchBookSpiritCommand(projectId,
        { section: 'chapters', action: 'chapter-ai', mode: 'scene_recap', recapScope: 'summary', chapterId, sceneId, ...input }) : undefined}>
    <ResourcePanel
    title="正文"
    empty="这个场景还没有正文。可以请书灵按场景计划起草初稿，或手动执笔；写完后它会参与章节正文装配。"
    onCreate={onCreate}
    createLabel="写场景正文"
    extraAction={(onAiGenerateVersion || (hasCurrentVersion && onAiGenerateRecap)) ? (
      <>
        {onAiGenerateVersion ? (
          <Button size="small" className="spirit-scene-ai-trigger" onClick={onAiGenerateVersion}>
            {hasPendingVersionDraft ? '审阅正文草案' : hasCurrentVersion ? 'AI 起草·润色' : 'AI 起草正文'}
          </Button>
        ) : null}
        {hasCurrentVersion && onAiGenerateRecap ? (
          <Button size="small" className="spirit-scene-ai-trigger" onClick={onAiGenerateRecap}>
            {hasPendingRecapDraft ? '审阅摘要·交接草案' : 'AI 提炼摘要与交接'}
          </Button>
        ) : null}
      </>
    ) : undefined}
  >
    {versions.map((version) => <ResourceItem key={version.id} title={versionLabel(version)} summary={version.changeSummary} source={version.source} current={currentVersionId === version.id} currentLabel="当前正文" tags={[`${version.wordCount ?? countWords(version.content)} 字`]} editLabel="修订为新版本" onEdit={() => onEdit(version)} onDelete={() => onDelete(version)} extra={<Button size="small" disabled={currentVersionId === version.id} onClick={() => onActivate(version)}>设为当前正文</Button>}>
      {currentVersionId === version.id ? <div data-spirit-selection-prose className="spirit-scene-reading-body paper-section-title paper-section-title--reading">{version.content}</div>
        : <details className="spirit-scene-history-body"><summary>展开正文</summary><div className="spirit-scene-reading-body paper-section-title paper-section-title--reading">{version.content}</div></details>}
    </ResourceItem>)}
    </ResourcePanel>
    </SpiritSelectionSurface>
  </div>;
}

function SceneSummaryPanel({ summaries, currentVersionId, stale, currentRecord, stampedResourceId, hasPendingDraft, onAiGenerate, onCreate, onEdit, onDelete, onLifecycle }: { summaries: SceneSummary[]; currentVersionId?: string | null; stale?: boolean; currentRecord?: SceneSummary | null; stampedResourceId?: string; hasPendingDraft?: boolean; onAiGenerate?: () => void; onCreate: () => void; onEdit: (item: SceneSummary) => void; onDelete: (item: SceneSummary) => void; onLifecycle: (item: SceneSummary, action: 'confirm' | 'archive' | 'restore') => void }) {
  return <ResourcePanel
    title="摘要"
    empty="还没有场景摘要。完稿后可请书灵提炼摘要草稿，确认后本章才能稳定汇总章节摘要。"
    onCreate={onCreate}
    createLabel="新增摘要"
    extraAction={stale !== true && onAiGenerate ? <Button size="small" className="spirit-scene-ai-trigger" onClick={onAiGenerate}>{hasPendingDraft ? '审阅摘要草案' : 'AI 提炼摘要'}</Button> : undefined}
    notice={stale === true ? <SceneRecapStaleNotice label="摘要" hasPendingDraft={hasPendingDraft} onAiGenerate={onAiGenerate} onEditCurrent={currentRecord?.canonStatus === 'confirmed' ? () => onEdit(currentRecord) : undefined} /> : undefined}
  >
    {summaries.map((summary) => <ResourceItem key={summary.id} title="场景摘要" summary={summary.summary} status={summary.canonStatus} tags={summary.sceneVersionId && currentVersionId && summary.sceneVersionId !== currentVersionId ? ['基于旧版正文'] : []} stamped={summary.id === stampedResourceId} onEdit={() => onEdit(summary)} onDelete={() => onDelete(summary)} extra={<LifecycleButtons status={summary.canonStatus} onAction={(action) => onLifecycle(summary, action)} />}>
      <SceneReadingFields item={summary} fields={[['keyEvents', '关键事件'], ['characterChanges', '人物变化'], ['newFacts', '新增事实']]} />
    </ResourceItem>)}
  </ResourcePanel>;
}

function SceneHandoffPanel({ handoffs, currentVersionId, stale, currentRecord, stampedResourceId, hasPendingDraft, onAiGenerate, onCreate, onEdit, onDelete, onLifecycle }: { handoffs: SceneHandoff[]; currentVersionId?: string | null; stale?: boolean; currentRecord?: SceneHandoff | null; stampedResourceId?: string; hasPendingDraft?: boolean; onAiGenerate?: () => void; onCreate: () => void; onEdit: (item: SceneHandoff) => void; onDelete: (item: SceneHandoff) => void; onLifecycle: (item: SceneHandoff, action: 'confirm' | 'archive' | 'restore') => void }) {
  return <ResourcePanel
    title="交接"
    empty="还没有场景交接。完稿后可请书灵提炼交接草稿，提醒下一场必须接住的变化、悬念和风险。"
    onCreate={onCreate}
    createLabel="新增交接"
    extraAction={stale !== true && onAiGenerate ? <Button size="small" className="spirit-scene-ai-trigger" onClick={onAiGenerate}>{hasPendingDraft ? '审阅交接草案' : 'AI 提炼交接'}</Button> : undefined}
    notice={stale === true ? <SceneRecapStaleNotice label="交接" hasPendingDraft={hasPendingDraft} onAiGenerate={onAiGenerate} onEditCurrent={currentRecord?.canonStatus === 'confirmed' ? () => onEdit(currentRecord) : undefined} /> : undefined}
  >
    {handoffs.map((handoff) => <ResourceItem key={handoff.id} title="场景交接" status={handoff.canonStatus} tags={handoff.sceneVersionId && currentVersionId && handoff.sceneVersionId !== currentVersionId ? ['基于旧版正文'] : []} stamped={handoff.id === stampedResourceId} onEdit={() => onEdit(handoff)} onDelete={() => onDelete(handoff)} extra={<LifecycleButtons status={handoff.canonStatus} onAction={(action) => onLifecycle(handoff, action)} />}>
      <SceneReadingFields item={handoff} fields={[['readerKnows', '读者已知'], ['actualChanges', '实际变化'], ['openQuestions', '悬而未决'], ['promisesOpened', '开启的伏笔'], ['promisesClosed', '收束的伏笔'], ['nextSceneMust', '下一场必须'], ['riskNotes', '风险提示']]} />
    </ResourceItem>)}
  </ResourcePanel>;
}

function SceneRecapStaleNotice({ label, hasPendingDraft, onAiGenerate, onEditCurrent }: { label: '摘要' | '交接'; hasPendingDraft?: boolean; onAiGenerate?: () => void; onEditCurrent?: () => void }) {
  return <div className="paper-card paper-card--inset paper-list paper-list--compact" style={{ padding: 12, marginBottom: 10 }}>
    <Space wrap spacing={8}>
      <SpiritSealTag tone="gold">{label}待更新</SpiritSealTag>
      <Text>当前正文已更新，已确认{label}基于旧版本</Text>
      {onAiGenerate ? <Button size="small" className="spirit-scene-ai-trigger" onClick={onAiGenerate}>{hasPendingDraft ? `审阅${label}草案` : 'AI 重新提炼'}</Button> : null}
      {onEditCurrent ? <Button size="small" onClick={onEditCurrent}>编辑当前记录</Button> : null}
    </Space>
  </div>;
}

function ResourcePanel({ title, empty, onCreate, createLabel, extraAction, notice, children }: { title: string; empty: string; onCreate: () => void; createLabel: string; extraAction?: ReactNode; notice?: ReactNode; children: ReactNode }) {
  const hasChildren = Array.isArray(children) ? children.length > 0 : Boolean(children);
  return <section className="spirit-scene-resource-panel">
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 10, flexWrap: 'wrap' }}>
      <Text strong>{title}</Text>
      <Space wrap spacing={8}>
        {extraAction}
        <Button size="small" theme="solid" type="primary" icon={<IconPlus />} onClick={onCreate}>{createLabel}</Button>
      </Space>
    </div>
    {notice}
    {!hasChildren ? <Text type="tertiary">{empty}</Text> : <div style={{ display: 'grid', gap: 10 }}>{children}</div>}
  </section>;
}

function ResourceItem({ title, summary, status, source, current, currentLabel, tags = [], stamped, extra, onEdit, onDelete, children, editLabel = '编辑' }: { title: string; summary?: string | null; status?: string | null; source?: string | null; current?: boolean; currentLabel?: string; tags?: string[]; stamped?: boolean; extra?: ReactNode; onEdit: () => void; onDelete: () => void; children?: ReactNode; editLabel?: string }) {
  const markRef = useRef<HTMLSpanElement | null>(null);
  useEffect(() => { if (stamped) replayAnimation(markRef.current, spiritMotion.stamp); }, [stamped]);
  const confirmed = status === 'confirmed' || current;
  const archived = status === 'archived';
  return <article className={`spirit-memory-slip ${confirmed ? 'is-canon' : 'is-draft'} paper-card paper-card--surface paper-card--flat paper-list paper-list--sections`}>
    {current ? <span className="spirit-current-ribbon" aria-label={currentLabel ?? '当前'} /> : null}
    <div style={{ minWidth: 0 }}>
      <Space wrap spacing={6}>
        {source ? <VersionSourceMark source={source} /> : null}
        {status === 'confirmed' || archived ? <span ref={status === 'confirmed' ? markRef : undefined} className="spirit-memory-slip__canon paper-list--rows"><CanonMark status={status} withLabel /></span> : status ? <span className="spirit-memory-slip__draft-lamp paper-list--fields"><span className="spirit-progress-dot is-missing" />草稿</span> : null}
        {current ? <SpiritSealTag tone="jade">{currentLabel}</SpiritSealTag> : null}
        {tags.map((tag) => <SpiritSealTag key={tag} tone="gold">{tag}</SpiritSealTag>)}
      </Space>
      <Text strong style={{ display: 'block', marginTop: 8 }}>{title}</Text>
      {summary ? <Paragraph style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap' }}>{summary}</Paragraph> : null}
      {children}
    </div>
    <Space wrap>
      {extra}
      <Button size="small" onClick={onEdit}>{editLabel}</Button>
      <Popconfirm title="确认删除？" content="删除为软删除，列表中将不再显示。" onConfirm={onDelete}><Button size="small" type="danger" theme="borderless">删除</Button></Popconfirm>
    </Space>
  </article>;
}

function SceneReadingFields({ item, fields }: { item: SceneSummary | SceneHandoff; fields: [string, string][] }) {
  return <dl className="spirit-scene-plan-grid spirit-scene-reading-fields paper-list paper-list--records">{fields.map(([key, label]) => {
    const text = displayValue((item as unknown as Record<string, unknown>)[key]);
    return <div key={key} className={text ? undefined : 'is-empty'}><dt>{label}</dt><dd>{text || '未填写'}</dd></div>;
  })}</dl>;
}

function LifecycleButtons({ status, onAction }: { status?: string | null; onAction: (action: 'confirm' | 'archive' | 'restore') => void }) {
  return <Space wrap>
    <Button size="small" disabled={status === 'confirmed'} onClick={() => onAction('confirm')}>确认</Button>
    {status === 'archived' ? <Button size="small" onClick={() => onAction('restore')}>恢复</Button> : <Button size="small" onClick={() => onAction('archive')}>归档</Button>}
  </Space>;
}

function planLabel(plan: ScenePlan) {
  return plan.title || plan.goal || `计划 ${shortText(plan.id, 8)}`;
}

function sceneTabLabel(tab: SceneDetailTab) {
  return ({ plan: '计划', version: '正文', summary: '摘要', handoff: '交接' } as const)[tab];
}

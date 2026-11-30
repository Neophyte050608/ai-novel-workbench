import type { ReactNode } from 'react';
import { Button, Card, Popconfirm, Skeleton, Space, Tag, Typography } from '@douyinfe/semi-ui';
import { IconDelete, IconEdit, IconPlus } from '@douyinfe/semi-icons';
import { StatusTag } from '../../shared/ui/StatusTag';
import { SpiritLantern, SpiritSealTag } from '../../shared/ui/book-spirit';
import type { Scene, SceneHandoff, ScenePlan, SceneProfile, SceneSummary, SceneVersion } from '../scenes/types';
import { displayValue, type SceneDetailTab, type SceneResourceItem, type SceneResourceKind } from './writingModels';
import { countWords, EmptyState, entityLabel, InfoTag, shortText, versionLabel } from './ChapterWorkspaceParts';

const { Title, Text, Paragraph } = Typography;
const sceneTabs: SceneDetailTab[] = ['plan', 'version', 'summary', 'handoff'];

export function ChapterFlowPanel({ sceneList, sceneResourcePanel, assemblyActions }: { sceneList: ReactNode; sceneResourcePanel: ReactNode; assemblyActions?: ReactNode }) {
  return <div className="writing-flow-grid"><div>{sceneList}</div><div>{sceneResourcePanel}</div>{assemblyActions}</div>;
}

export function WritingFlowPanel({ loading, scenes, allScenes, profiles, selectedScene, selectedSceneProfile, sceneTab, setSceneTab, sceneFilter, setSceneFilter, plans, versions, summaries, handoffs, onSelectScene, onCreateScene, onEditScene, onDeleteScene, onCreateResource, onEditResource, onDeleteResource, onActivateResource, onLifecycle }: {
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
    sceneList={<Card title="本章场景" className="scene-list-card" bodyStyle={{ padding: 12 }}>
      <Space wrap spacing={6} style={{ marginBottom: 12, rowGap: 6 }}>
        <Button size="small" theme={sceneFilter === 'all' ? 'solid' : 'light'} type="primary" onClick={() => setSceneFilter('all')}>全部</Button>
        <Button size="small" theme={sceneFilter === 'blocked' ? 'solid' : 'light'} type="primary" onClick={() => setSceneFilter('blocked')}>有阻塞</Button>
        <Button size="small" theme={sceneFilter === 'no-body' ? 'solid' : 'light'} type="primary" onClick={() => setSceneFilter('no-body')}>缺正文</Button>
        <Button size="small" theme={sceneFilter === 'no-summary' ? 'solid' : 'light'} type="primary" onClick={() => setSceneFilter('no-summary')}>缺摘要</Button>
        <Button size="small" theme={sceneFilter === 'no-handoff' ? 'solid' : 'light'} type="primary" onClick={() => setSceneFilter('no-handoff')}>缺交接</Button>
      </Space>
      <Button icon={<IconPlus />} theme="solid" type="primary" block onClick={onCreateScene} style={{ marginBottom: 12 }}>新增场景</Button>
      {loading ? <Skeleton placeholder={<Skeleton.Paragraph rows={6} />} loading /> : allScenes.length === 0 ? <EmptyState title="暂无场景" description="添加第一个场景后，就可以在章节页内写计划、正文、摘要和交接。" action={<Button theme="solid" type="primary" icon={<IconPlus />} onClick={onCreateScene}>新增场景</Button>} /> : scenes.length === 0 ? <EmptyState title="当前筛选无结果" description="切回全部场景继续查看。" action={<Button theme="light" type="primary" onClick={() => setSceneFilter('all')}>查看全部场景</Button>} /> : <div className="spirit-scene-slip-list">
        {scenes.map((scene) => <SceneCard key={scene.id} scene={scene} selected={scene.id === selectedScene?.id} profile={profiles[scene.id]} onClick={() => onSelectScene(scene.id)} />)}
      </div>}
    </Card>}
    sceneResourcePanel={<Card title="当前场景详情" className="scene-detail-card" bodyStyle={{ padding: 16 }}>
      {!selectedScene ? <EmptyState title="未选择场景" description="从场景列表选择场景，或新增一条。" action={<Button theme="solid" type="primary" icon={<IconPlus />} onClick={onCreateScene}>新增场景</Button>} /> : <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 14 }}>
          <div>
            <Title heading={5} style={{ margin: 0 }}>{selectedScene.title || `场景 #${selectedScene.orderIndex}`}</Title>
            <Paragraph type={selectedScene.goal ? undefined : 'tertiary'} style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap' }}>{selectedScene.goal || '未填写场景目标'}</Paragraph>
            <Space wrap spacing={6} style={{ marginTop: 8 }}>
              <Tag>#{selectedScene.orderIndex}</Tag>
              <StatusTag status={selectedScene.status} />
              {selectedScene.currentPlanId ? <Tag color="green">有当前计划</Tag> : <Tag>缺计划</Tag>}
              {selectedScene.currentVersionId ? <Tag color="green">有正文</Tag> : <Tag>缺正文</Tag>}
            </Space>
          </div>
          <Space>
            <Button icon={<IconEdit />} onClick={() => onEditScene(selectedScene)}>编辑基础信息</Button>
            <Popconfirm title="确认删除这个场景？" content="删除后会从本章场景列表移除。" onConfirm={() => onDeleteScene(selectedScene)}><Button icon={<IconDelete />} type="danger" theme="borderless">删除</Button></Popconfirm>
          </Space>
        </div>
        <div style={{ padding: 12, border: '1px solid var(--semi-color-border)', borderRadius: 12, marginBottom: 14 }}>
          <Space wrap spacing={8}>
            <InfoTag label="POV" value={entityLabel(selectedSceneProfile?.povCharacter, selectedScene.povCharacterId)} />
            <InfoTag label="地点" value={entityLabel(selectedSceneProfile?.primaryLocation, selectedScene.primaryLocationId)} />
            <InfoTag label="故事时间" value={selectedScene.storyTimeLabel} />
            <InfoTag label="当前计划" value={selectedSceneProfile?.currentPlan ? planLabel(selectedSceneProfile.currentPlan) : undefined} />
            <InfoTag label="当前正文" value={selectedSceneProfile?.currentVersion ? versionLabel(selectedSceneProfile.currentVersion) : undefined} />
          </Space>
        </div>
        <div role="tablist" aria-label="场景详情" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
          {sceneTabs.map((tab) => <Button key={tab} id={`scene-tab-${tab}`} role="tab" aria-selected={sceneTab === tab} aria-controls={`scene-panel-${tab}`} size="small" theme={sceneTab === tab ? 'solid' : 'borderless'} type={sceneTab === tab ? 'primary' : 'tertiary'} onClick={() => setSceneTab(tab)}>{sceneTabLabel(tab)}</Button>)}
        </div>
        <div id={`scene-panel-${sceneTab}`} role="tabpanel" aria-labelledby={`scene-tab-${sceneTab}`}>
        {sceneTab === 'plan' ? <ScenePlanPanel plans={plans} currentPlanId={selectedScene.currentPlanId} onCreate={() => onCreateResource('plan')} onEdit={(item) => onEditResource('plan', item)} onDelete={(item) => onDeleteResource('plan', item)} onActivate={(item) => onActivateResource('plan', item)} /> : null}
        {sceneTab === 'version' ? <SceneVersionPanel versions={versions} currentVersionId={selectedScene.currentVersionId} onCreate={() => onCreateResource('version')} onEdit={(item) => onEditResource('version', item)} onDelete={(item) => onDeleteResource('version', item)} onActivate={(item) => onActivateResource('version', item)} /> : null}
        {sceneTab === 'summary' ? <SceneSummaryPanel summaries={summaries} onCreate={() => onCreateResource('summary')} onEdit={(item) => onEditResource('summary', item)} onDelete={(item) => onDeleteResource('summary', item)} onLifecycle={(item, action) => onLifecycle('summary', item, action)} /> : null}
        {sceneTab === 'handoff' ? <SceneHandoffPanel handoffs={handoffs} onCreate={() => onCreateResource('handoff')} onEdit={(item) => onEditResource('handoff', item)} onDelete={(item) => onDeleteResource('handoff', item)} onLifecycle={(item, action) => onLifecycle('handoff', item, action)} /> : null}
        </div>
      </div>}
    </Card>}
  />;
}

function SceneCard({ scene, profile, selected, onClick }: { scene: Scene; profile?: SceneProfile; selected: boolean; onClick: () => void }) {
  const hasBody = Boolean(scene.currentVersionId && profile?.currentVersion);
  const hasSummary = Boolean(profile?.latestSummary);
  const hasHandoff = Boolean(profile?.latestHandoff);
  const unknown = !profile;
  const summaryState = unknown ? '摘要未知' : hasSummary ? '摘要已确认' : '摘要待确认';
  const handoffState = unknown ? '交接未知' : hasHandoff ? '有交接' : '缺交接';
  const slipStatus = unknown ? 'is-draft' : !hasBody ? 'is-blocked' : hasSummary && hasHandoff ? 'is-canon' : 'is-draft';
  return <button type="button" onClick={onClick} className={`spirit-scene-slip ${slipStatus} ${selected ? 'is-active' : ''}`}>
    <Text strong ellipsis={{ showTooltip: true }} style={{ display: 'block' }}>#{scene.orderIndex} {scene.title || '未命名场景'}</Text>
    <Text type="tertiary" size="small" ellipsis={{ showTooltip: true }} style={{ display: 'block', marginTop: 4 }}>目标：{scene.goal || '未填写'}</Text>
    <div className="spirit-lantern-row" style={{ marginTop: 8 }}>
      <SpiritLantern state={scene.currentPlanId ? 'canon' : 'empty'} label={scene.currentPlanId ? '有计划' : '缺计划'} />
      <SpiritLantern state={unknown ? 'draft' : hasBody ? 'canon' : 'blocked'} label={unknown ? '正文未知' : hasBody ? '有正文' : '缺正文'} />
      <SpiritLantern state={hasSummary ? 'canon' : 'draft'} label={summaryState} />
      <SpiritLantern state={hasHandoff ? 'canon' : 'draft'} label={handoffState} />
    </div>
  </button>;
}

function ScenePlanPanel({ plans, currentPlanId, onCreate, onEdit, onDelete, onActivate }: { plans: ScenePlan[]; currentPlanId?: string | null; onCreate: () => void; onEdit: (item: ScenePlan) => void; onDelete: (item: ScenePlan) => void; onActivate: (item: ScenePlan) => void }) {
  return <ResourcePanel title="计划" empty="还没有场景计划。先写清楚这场要完成什么，再进入正文会更稳。" onCreate={onCreate} createLabel="新增计划">
    {plans.map((plan) => <ResourceItem key={plan.id} title={planLabel(plan)} summary={plan.outline || plan.conflict || plan.goal} tags={[currentPlanId === plan.id ? '当前' : '', plan.canonStatus ?? ''].filter(Boolean)} onEdit={() => onEdit(plan)} onDelete={() => onDelete(plan)} extra={<Button size="small" disabled={currentPlanId === plan.id} onClick={() => onActivate(plan)}>设为当前</Button>} />)}
  </ResourcePanel>;
}

function SceneVersionPanel({ versions, currentVersionId, onCreate, onEdit, onDelete, onActivate }: { versions: SceneVersion[]; currentVersionId?: string | null; onCreate: () => void; onEdit: (item: SceneVersion) => void; onDelete: (item: SceneVersion) => void; onActivate: (item: SceneVersion) => void }) {
  return <ResourcePanel title="正文" empty="这个场景还没有正文。写完后，它会参与章节正文装配。" onCreate={onCreate} createLabel="写场景正文">
    {versions.map((version) => <ResourceItem key={version.id} title={versionLabel(version)} summary={version.changeSummary || version.content} tags={[currentVersionId === version.id ? '当前正文' : '', `${version.wordCount ?? countWords(version.content)} 字`].filter(Boolean)} onEdit={() => onEdit(version)} onDelete={() => onDelete(version)} extra={<Button size="small" disabled={currentVersionId === version.id} onClick={() => onActivate(version)}>设为当前正文</Button>} />)}
  </ResourcePanel>;
}

function SceneSummaryPanel({ summaries, onCreate, onEdit, onDelete, onLifecycle }: { summaries: SceneSummary[]; onCreate: () => void; onEdit: (item: SceneSummary) => void; onDelete: (item: SceneSummary) => void; onLifecycle: (item: SceneSummary, action: 'confirm' | 'archive' | 'restore') => void }) {
  return <ResourcePanel title="摘要" empty="还没有场景摘要。确认摘要后，本章才能稳定汇总章节摘要。" onCreate={onCreate} createLabel="新增摘要">
    {summaries.map((summary) => <ResourceItem key={summary.id} title={shortText(summary.summary, 32) || '摘要'} summary={summary.summary} tags={[summary.canonStatus ?? 'draft', summary.canonStatus === 'confirmed' ? '可靠上下文' : '未确认，不会作为可靠上下文'].filter(Boolean)} onEdit={() => onEdit(summary)} onDelete={() => onDelete(summary)} extra={<LifecycleButtons status={summary.canonStatus} onAction={(action) => onLifecycle(summary, action)} />} />)}
  </ResourcePanel>;
}

function SceneHandoffPanel({ handoffs, onCreate, onEdit, onDelete, onLifecycle }: { handoffs: SceneHandoff[]; onCreate: () => void; onEdit: (item: SceneHandoff) => void; onDelete: (item: SceneHandoff) => void; onLifecycle: (item: SceneHandoff, action: 'confirm' | 'archive' | 'restore') => void }) {
  return <ResourcePanel title="交接" empty="还没有场景交接。交接用于提醒下一场必须接住的变化、悬念和风险。" onCreate={onCreate} createLabel="新增交接">
    {handoffs.map((handoff) => <ResourceItem key={handoff.id} title={shortText(displayValue(handoff.nextSceneMust) || displayValue(handoff.readerKnows), 32) || '交接'} summary={displayValue(handoff.readerKnows) || displayValue(handoff.openQuestions) || displayValue(handoff.nextSceneMust)} tags={[handoff.canonStatus ?? 'draft', handoff.canonStatus === 'confirmed' ? '可靠交接' : '未确认，不会作为可靠上下文'].filter(Boolean)} onEdit={() => onEdit(handoff)} onDelete={() => onDelete(handoff)} extra={<LifecycleButtons status={handoff.canonStatus} onAction={(action) => onLifecycle(handoff, action)} />} />)}
  </ResourcePanel>;
}

function ResourcePanel({ title, empty, onCreate, createLabel, children }: { title: string; empty: string; onCreate: () => void; createLabel: string; children: ReactNode }) {
  const hasChildren = Array.isArray(children) ? children.length > 0 : Boolean(children);
  return <section>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 10 }}>
      <Text strong>{title}</Text>
      <Button size="small" theme="solid" type="primary" icon={<IconPlus />} onClick={onCreate}>{createLabel}</Button>
    </div>
    {!hasChildren ? <Text type="tertiary">{empty}</Text> : <div style={{ display: 'grid', gap: 10 }}>{children}</div>}
  </section>;
}

function ResourceItem({ title, summary, tags, extra, onEdit, onDelete }: { title: string; summary?: string | null; tags: string[]; extra?: ReactNode; onEdit: () => void; onDelete: () => void }) {
  const isCanon = tags.some((tag) => tag.includes('当前') || tag.includes('confirmed') || tag.includes('可靠'));
  return <article className={`spirit-memory-slip ${isCanon ? 'is-canon' : 'is-draft'}`}>
    <div style={{ minWidth: 0 }}>
      <Space wrap spacing={6}>{tags.map((tag) => <SpiritSealTag key={tag} tone={tag.includes('当前') || tag.includes('confirmed') || tag.includes('可靠') ? 'jade' : 'gold'}>{tag}</SpiritSealTag>)}</Space>
      <Text strong style={{ display: 'block', marginTop: 8 }}>{title}</Text>
      {summary ? <Paragraph ellipsis={{ rows: 3, showTooltip: true }} style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap' }}>{summary}</Paragraph> : null}
    </div>
    <Space wrap>
      {extra}
      <Button size="small" onClick={onEdit}>编辑</Button>
      <Popconfirm title="确认删除？" content="删除为软删除，列表中将不再显示。" onConfirm={onDelete}><Button size="small" type="danger" theme="borderless">删除</Button></Popconfirm>
    </Space>
  </article>;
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

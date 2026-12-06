import { EditorDialog } from '../../shared/ui/workbench/EditorDialog';
import './scenePaper.css';
import '../../shared/ui/workbench/workbenchShell.css';
import { useState } from 'react';
import { Button, Card, Empty, Form, Input, Popconfirm, Select, Skeleton, Space, Tag, Typography } from '@douyinfe/semi-ui';
import { IllustrationNoContent, IllustrationNoContentDark } from '@douyinfe/semi-illustrations';
import { IconDelete, IconEdit, IconPlus } from '@douyinfe/semi-icons';
import { StatusTag } from '../../shared/ui/StatusTag';
import { allSceneChapters, useSceneWorkspace } from './useSceneWorkspace';
import { SceneChildSection } from './SceneChildSection';
import { SceneBaseForm } from './SceneBaseForm';
import { InlinePaperEditor } from '../../shared/ui/workbench/InlinePaperEditor';
import { childConfigs, normalizeSceneInput, nextSceneOrderIndex, chapterLabel, sceneStatusLabel, canonStatusLabel, readinessItemLabel, readinessWarningLabel, entityLabel, displayValue, isEmpty, type SceneChildKind } from './sceneWorkspaceModel';
import type { Scene, SceneProfile } from './types';

const { Title, Text, Paragraph } = Typography;
type FormApi = Parameters<NonNullable<React.ComponentProps<typeof Form>['getFormApi']>>[0];
export function SceneWorkspace({ projectId, onOpenChapter }: { projectId: string; onOpenChapter?: (chapterId: string, sceneId?: string) => void }) {
  const [formApi, setFormApi] = useState<FormApi>();
  const [query, setQuery] = useState('');
  const {
    chapters,
    chaptersLoading,
    chaptersLoaded,
    chaptersError,
    refreshChapters,
    appliedChapterId,
    scenes,
    selectedId,
    selectedScene,
    selectedChapter,
    profile,
    loading,
    profileError,
    profileLoading,
    editingScene,
    setEditingScene,
    saving,
    saveError,
    markSceneDirty,
    listError,
    unsavedGuard,
    sceneLookupOptions,
    selectedIdRef,
    selectChapter,
    setSelectedSceneId,
    openCreateScene,
    openEditScene,
    saveScene,
    handleDeleteScene,
    refreshProfile,
    refreshScenes,
  } = useSceneWorkspace({ projectId, formApi, normalizeSceneInput });
  const visibleScenes = scenes.filter(scene => !query.trim() || [scene.title, scene.goal, scene.storyTimeLabel,
    chapters.find(chapter => chapter.id === scene.chapterId)?.title, `#${scene.orderIndex}`].some(value => value?.includes(query.trim())));
  const isAllChapters = appliedChapterId === allSceneChapters;
  const baseEditor = editingScene ? <SceneBaseForm key={editingScene.formKey} scene={editingScene.mode === 'edit' ? editingScene.scene : undefined}
    orderIndex={nextSceneOrderIndex(scenes)} lookupOptions={sceneLookupOptions} setFormApi={setFormApi} onDirty={markSceneDirty}
    disabled={editingScene.mode === 'create' && saving} /> : null;
  function closeEditor() { unsavedGuard.resetDirty('scene'); setEditingScene(undefined); }

  return <div className="spirit-scene-studio">
    {profileError ? <div role="alert"><Text type="danger">场景详情加载失败：{profileError}</Text><Button onClick={refreshProfile}>重试场景详情</Button></div> : null}

    <section className="spirit-module-head" style={{ marginBottom: 'var(--spirit-space-4)' }}>
      <div className="spirit-module-head__copy">
        <span className="spirit-module-head__kicker">执笔创作</span>
        <Title heading={3} className="spirit-module-head__title" style={{ margin: '0' }}>场景工坊</Title>
        <Text type="tertiary" className="spirit-module-head__description">跨章节检索与维护场景。要继续写作，可回到“章节执笔”，在当前章节中整理场景、正文和交接。</Text>
      </div>
      <Space>
        <Button onClick={() => onOpenChapter?.(selectedScene?.chapterId ?? appliedChapterId, selectedId)} disabled={!selectedScene && (!appliedChapterId || isAllChapters)}>回章节执笔继续写本章</Button>
        <Button theme="solid" type="primary" icon={<IconPlus />} onClick={openCreateScene} disabled={!appliedChapterId || isAllChapters || Boolean(editingScene)}>新增场景</Button>
      </Space>
    </section>

    <Card className="spirit-scene-chapter-selector" style={{ borderRadius: 'var(--spirit-radius-paper)', marginBottom: 'var(--spirit-space-4)' }} bodyStyle={{ padding: 'var(--spirit-space-3)' }}>
      <Space wrap style={{ gap: 'var(--spirit-space-2)', width: '100%', rowGap: 'var(--spirit-space-2)' }}>
        <Select value={appliedChapterId || undefined} onChange={(value) => selectChapter(String(value))} placeholder={chaptersLoading ? '章节加载中…' : '选择章节'} loading={chaptersLoading} disabled={chaptersLoading || chapters.length === 0} style={{ width: 360 }}>
          <Select.Option value={allSceneChapters}>全部章节 · 跨章检索</Select.Option>
          {chapters.map((chapter) => <Select.Option key={chapter.id} value={chapter.id}>{chapterLabel(chapter)}</Select.Option>)}
        </Select>
        {isAllChapters ? <Tag>全书 {scenes.length} 个场景 · 新增请先选择章节</Tag> : selectedChapter ? <Tag>当前章节：{selectedChapter.title}</Tag> : chaptersLoaded && chapters.length === 0 ? <Text type="tertiary">暂无章节，请先到“章节”工作台创建章节。</Text> : <Text type="tertiary">选择章节后即可管理该章节的场景。</Text>}
      </Space>
      {chaptersError ? <div role="alert"><Text type="danger">章节列表加载失败：{chaptersError}</Text><Button onClick={refreshChapters}>重试章节列表</Button></div> : null}
    </Card>

    <div className="spirit-scene-library-layout">
      <Card className="spirit-scene-library-list" style={{ borderRadius: 'var(--spirit-radius-paper)' }} bodyStyle={{ padding: 'var(--spirit-space-3)' }}>
        <Input aria-label="检索场景" placeholder="标题、目标或故事时间" value={query} onChange={setQuery} showClear />
        {listError ? <div role="alert"><Text type="danger">{listError}</Text><Button onClick={() => refreshScenes()}>重试场景列表</Button></div> : null}
        {!appliedChapterId ? <EmptyState title="未选择章节" description={chaptersLoaded && chapters.length === 0 ? '暂无章节，请先到“章节”工作台创建章节。' : '请先从上方选择章节。'} /> : loading ? <Skeleton placeholder={<Skeleton.Paragraph rows={6} />} loading /> : scenes.length === 0 ? <EmptyState title="暂无场景" description="点击右上角新增场景。" /> : <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spirit-space-2)' }}>
          {visibleScenes.length === 0 ? <Text type="tertiary">当前检索无结果，详情与未保存输入继续保留。</Text> : null}
          {visibleScenes.map((scene) => <button key={scene.id} type="button" className={`spirit-scene-library-row ${scene.id === selectedId ? 'is-selected' : ''}`} onClick={() => setSelectedSceneId(scene.id)} style={{ textAlign: 'left', padding: 'var(--spirit-space-3)', borderRadius: 'var(--spirit-radius-paper)', border: `1px solid ${scene.id === selectedId ? 'var(--semi-color-primary-light-active)' : 'var(--semi-color-border)'}`, background: scene.id === selectedId ? 'var(--semi-color-primary-light-default)' : 'var(--semi-color-bg-0)', cursor: 'pointer' }}>
            <Text strong ellipsis={{ showTooltip: true }} style={{ display: 'block' }}>{scene.title || `场景 #${scene.orderIndex}`}</Text>
            <Text type="tertiary" size="small" ellipsis={{ showTooltip: true }} style={{ display: 'block', marginTop: 'var(--spirit-space-1)' }}>{scene.goal || scene.storyTimeLabel || '未填写场景目标'}</Text>
            {isAllChapters ? <Text size="small" type="tertiary">{chapters.find(chapter => chapter.id === scene.chapterId)?.title}</Text> : null}
            <Space style={{ gap: 'var(--spirit-space-1)', marginTop: 'var(--spirit-space-2)' }}>
              <Tag size="small">#{scene.orderIndex}</Tag>
              <StatusTag status={scene.status} label={sceneStatusLabel(scene.status)} />
              {scene.canonStatus ? <StatusTag status={scene.canonStatus} label={canonStatusLabel(scene.canonStatus)} /> : null}
            </Space>
          </button>)}
        </div>}
      </Card>

      <Card className="spirit-scene-library-detail" style={{ borderRadius: 'var(--spirit-radius-paper)', minHeight: 560 }} bodyStyle={{ padding: 'var(--spirit-panel-padding)' }}>
        {!selectedScene ? <EmptyState title="未选择场景" description="从左侧选择场景，或新增一条。" /> : <>
          <div className="spirit-scene-library-head" style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--spirit-space-4)', marginBottom: 'var(--spirit-space-4)' }}>
            <div>
              <Title heading={4} style={{ margin: '0' }}>{selectedScene.title || `场景 #${selectedScene.orderIndex}`}</Title>
              <Text type="tertiary">{selectedScene.goal || selectedScene.storyTimeLabel || '未填写场景目标'}</Text>
            </div>
            <Space>
              <Button icon={<IconEdit />} onClick={() => openEditScene(selectedScene)} disabled={Boolean(editingScene)}>编辑</Button>
              <Popconfirm title="确认删除这个场景？" content="删除后会从当前章节列表移除。" onConfirm={() => handleDeleteScene(selectedScene)}><Button icon={<IconDelete />} type="danger" theme="borderless">删除</Button></Popconfirm>
            </Space>
          </div>
          {editingScene?.mode === 'edit' ? <InlinePaperEditor key={editingScene.formKey} title="编辑场景基础项"
            dirty={unsavedGuard.isDirty('scene')} saving={saving} error={saveError} onSave={saveScene} onClose={closeEditor}>
            {baseEditor}
          </InlinePaperEditor> : null}
          <SceneProfilePanel profile={profile} loading={profileLoading} fallbackScene={selectedScene} />
          <div style={{ marginTop: 'var(--spirit-section-gap)', display: 'grid', gap: 'var(--spirit-section-gap)' }}>
            {(Object.keys(childConfigs) as SceneChildKind[]).map((kind) => <SceneChildSection key={`${selectedScene.id}:${kind}`} projectId={projectId} sceneId={selectedScene.id} scenes={scenes} config={childConfigs[kind]} profile={profile} onChanged={() => { if (selectedIdRef.current !== selectedScene.id) return; refreshProfile(); refreshScenes(selectedScene.id); }} />)}
          </div>
        </>}
      </Card>
    </div>

    {editingScene?.mode === 'create' ? <EditorDialog title="新增场景" visible onCancel={() => unsavedGuard.guard('scene', closeEditor)} size="standard" footer={<div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--spirit-space-2)' }}><Button disabled={saving} onClick={() => unsavedGuard.guard('scene', closeEditor)}>取消</Button><Button theme="solid" type="primary" loading={saving} disabled={saving} onClick={saveScene}>保存</Button></div>}>
      {saveError ? <div role="alert">{saveError.message}</div> : null}
      {baseEditor}
    </EditorDialog> : null}
  </div>;
}

function SceneProfilePanel({ profile, loading, fallbackScene }: { profile?: SceneProfile; loading: boolean; fallbackScene: Scene }) {
  const scene = profile?.scene ?? fallbackScene;
  if (loading) return <Skeleton placeholder={<Skeleton.Paragraph rows={4} />} loading />;
  const readiness = profile?.readiness;
  const readinessWarnings = readiness?.warnings.map(readinessWarningLabel) ?? [];
  const needsConfirmationAbility = readiness?.warnings.some((message) => message === 'Scene has no confirmed summary available for context.' || message === 'Scene has no confirmed handoff available for context.') ?? false;
  return <section className="spirit-scene-readiness" style={{ padding: 'var(--spirit-space-4)', border: '1px solid var(--semi-color-border)', borderRadius: 'var(--spirit-radius-paper)', background: 'var(--semi-color-fill-0)' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--spirit-space-3)', alignItems: 'center', marginBottom: 'var(--spirit-space-3)' }}>
      <Title heading={5} style={{ margin: '0' }}>场景准备度</Title>
      {readiness ? <Tag color={readiness.ready ? 'green' : 'orange'}>{readiness.score}/{readiness.total}</Tag> : <Tag>未加载</Tag>}
    </div>
    <div className="spirit-scene-readiness-fields" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 'var(--spirit-space-3)' }}>
      <InfoCell label="状态" value={sceneStatusLabel(scene.status)} />
      <InfoCell label="目标" value={scene.goal} />
      <InfoCell label="故事时间" value={scene.storyTimeLabel} />
      <InfoCell label="POV" value={entityLabel(profile?.povCharacter, scene.povCharacterId)} />
      <InfoCell label="地点" value={entityLabel(profile?.primaryLocation, scene.primaryLocationId)} />
      <InfoCell label="当前计划" value={profile?.currentPlan ? childConfigs.plans.getTitle(profile.currentPlan) : undefined} />
      <InfoCell label="当前正文" value={profile?.currentVersion ? childConfigs.versions.getTitle(profile.currentVersion) : undefined} />
      <InfoCell label="最新摘要" value={profile?.latestSummary?.summary} />
      <InfoCell label="最新交接" value={profile?.latestHandoff ? childConfigs.handoffs.getSummary?.(profile.latestHandoff) : undefined} />
    </div>
    {readiness ? <div style={{ marginTop: 'var(--spirit-space-3)' }}><Space wrap style={{ gap: 'var(--spirit-space-2)', rowGap: 'var(--spirit-space-2)' }}>{readiness.items.map((item) => <Tag key={item.key} color={item.ready ? 'green' : 'orange'}>{readinessItemLabel(item)}</Tag>)}</Space>{readinessWarnings.length > 0 ? <Paragraph type="tertiary" style={{ margin: 'var(--spirit-space-2) 0 0', whiteSpace: 'pre-wrap' }}>{readinessWarnings.join('\n')}</Paragraph> : null}{needsConfirmationAbility ? <Paragraph type="tertiary" style={{ margin: 'var(--spirit-space-2) 0 0' }}>补充并确认摘要、交接后，场景准备度会更完整。</Paragraph> : null}</div> : null}
  </section>;
}

function InfoCell({ label, value }: { label: string; value: unknown }) {
  return <div style={{ minWidth: 0 }}><Text type="tertiary" size="small" style={{ display: 'block', marginBottom: 'var(--spirit-space-1)' }}>{label}</Text><Paragraph type={isEmpty(value) ? 'tertiary' : undefined} ellipsis={{ rows: 2, showTooltip: true }} style={{ margin: '0', whiteSpace: 'pre-wrap' }}>{displayValue(value) || '未填写'}</Paragraph></div>;
}

function EmptyState({ title, description }: { title: string; description: string }) {
  return <Empty title={title} description={description} image={<IllustrationNoContent style={{ width: 112, height: 112 }} />} darkModeImage={<IllustrationNoContentDark style={{ width: 112, height: 112 }} />} />;
}

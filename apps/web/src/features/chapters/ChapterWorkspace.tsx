import { EditorDialog } from '../../shared/ui/workbench/EditorDialog';
import { loadSceneProfiles } from './sceneResourceOperations';
import { useChapterSceneResources } from './hooks/useChapterSceneResources';
import { useChapterSummarySession } from './hooks/useChapterSummarySession';
import { requestWorkspaceDetailChange } from '../../shared/navigation/workspaceNavigationEvents';
import { useChapterBodySession, chapterBodyKey } from './hooks/useChapterBodySession';
import { useWritingDraftReview } from './hooks/useWritingDraftReview';
import { buildSceneProgress, filterScenes, normalizeChapterInput, normalizeSceneInput, summaryInitialValues, resourceInitialValues, nextSuggestions, itemsFromResponse, displayValue, filterRelevantDrafts, safeStringify, draftPayloadPreview, draftTargetLabel } from './writingModels';
import type { DraftActionBusy, DetailTab, SceneDetailTab, SceneResourceKind, SceneResourceItem, EditingSceneResourceState, SceneProgress, WritingIssue, NextSuggestion } from './writingModels';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, Card, Checkbox, Form, Notification, Popconfirm, Select, Skeleton, Space, Tag, Typography } from '@douyinfe/semi-ui';
import { IconDelete, IconEdit, IconPlus } from '@douyinfe/semi-icons';
import { useUnsavedChangesGuard } from '../../shared/hooks/useUnsavedChangesGuard';
import { readInitialNovelLocation } from '../../shared/navigation/workspaceLocation';
import { StatusTag, statusOptions } from '../../shared/ui/StatusTag';
import { BookSpiritAvatar, BookSpiritInlineEmpty, SpiritLantern, SpiritPrimaryButton, SpiritSealTag, SpiritVeilCard } from '../../shared/ui/book-spirit';

import type { GeneratedDraft } from '../ai-drafts/types';
import { listCharacters, listLocations } from '../entities/api';
import type { Character, Location } from '../entities/types';
import { createScene, deleteScene, listScenes, updateScene } from '../scenes/api';
import type { Scene, SceneHandoff, ScenePlan, SceneProfile, SceneSummary, SceneVersion } from '../scenes/types';
import { createChapter, deleteChapter, getChapterProfile, listChapters, updateChapter } from './api';
import type { Chapter, ChapterProfile, ChapterSummary, ChapterVersion } from './types';

const { Title, Text, Paragraph } = Typography;
type FormApi = Parameters<NonNullable<React.ComponentProps<typeof Form>['getFormApi']>>[0];
type EditingChapterState = { mode: 'create' } | { mode: 'edit'; chapter: Chapter };
type EditingSceneState = { mode: 'create'; chapterId: string } | { mode: 'edit'; chapterId: string; scene: Scene };
type SelectOption = { label: string; value: string };

const chapterStatusOptions = statusOptions(['draft', 'generating', 'reviewing', 'done', 'archived'] as const);
const sceneStatusOptions = statusOptions(['planned', 'writing', 'reviewing', 'done'] as const);
const sceneSourceOptions = [
  { label: '手动记录', value: 'user' },
  { label: '导入内容', value: 'imported' },
  { label: '智能辅助', value: 'ai' },
];
const detailTabs: DetailTab[] = ['flow', 'body', 'summaries', 'versions', 'overview'];
const sceneTabs: SceneDetailTab[] = ['plan', 'version', 'summary', 'handoff'];
const resourceTitle: Record<SceneResourceKind, string> = { plan: '场景计划', version: '场景正文版本', summary: '场景摘要', handoff: '场景交接' };


export function ChapterWorkspace({ projectId }: { projectId: string }) {
  const initialLocation = useMemo(() => readInitialNovelLocation(), []);
  const initialMatchesProject = initialLocation.projectId === projectId;
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [selectedChapterId, setSelectedChapterId] = useState<string | undefined>(() => initialMatchesProject ? initialLocation.chapterId : undefined);
  const [loadedProfile, setProfile] = useState<ChapterProfile>();
  const profile = loadedProfile?.chapter.id === selectedChapterId ? loadedProfile : undefined;
  const selectionScope = useMemo(() => ({ id: selectedChapterId }), [projectId, selectedChapterId]);
  const chapterScope = useRef<typeof selectionScope>({ id: undefined });
  const chapterListRequest = useRef(0);
  const projectLifetime = useMemo(() => ({ projectId }), [projectId]);
  const mountedProject = useRef<typeof projectLifetime>();
  useLayoutEffect(() => { mountedProject.current = projectLifetime; return () => { mountedProject.current = undefined; }; }, [projectLifetime]);
  const profileRequest = useRef(0);
  const chapterScenesRequest = useRef(0);
  const [activeTab, setActiveTabLocal] = useState<DetailTab>(() => initialMatchesProject ? initialLocation.chapterTab ?? 'flow' : 'flow');
  const [sceneTab, setSceneTabLocal] = useState<SceneDetailTab>(() => initialMatchesProject ? initialLocation.sceneTab ?? 'plan' : 'plan');
  function setActiveTab(tab: DetailTab) {
    if (requestWorkspaceDetailChange({ chapterTab: tab })) setActiveTabLocal(tab);
  }
  function setSceneTab(tab: SceneDetailTab) {
    if (requestWorkspaceDetailChange({ sceneTab: tab })) setSceneTabLocal(tab);
  }
  function selectScene(id: string) {
    if (id === selectedSceneId) return;
    if (!unsavedGuard.confirmDiscard('scene-resource')) return;
    if (!requestWorkspaceDetailChange({ sceneId: id })) return;
    unsavedGuard.resetDirty('scene-resource');
    setSelectedSceneId(id);
  }
  function selectChapter(id: string) {
    if (id === selectedChapterId) return;
    if (!requestWorkspaceDetailChange({ chapterId: id, sceneId: undefined })) return;
    setSelectedChapterId(id);
    setSelectedSceneId(undefined);
  }
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [progressLoading, setProgressLoading] = useState(false);
  const [chapterProgress, setChapterProgress] = useState<Record<string, SceneProgress>>({});
  const [chapterScenes, setChapterScenes] = useState<Scene[]>([]);
  const [selectedSceneId, setSelectedSceneId] = useState<string | undefined>(() => initialMatchesProject ? initialLocation.sceneId : undefined);
  const [sceneLoadErrors, setSceneLoadErrors] = useState<Record<string, string>>({});
  const [sceneProfiles, setSceneProfiles] = useState<Record<string, SceneProfile | undefined>>({});
  const knownSceneProfiles = useRef(sceneProfiles);
  knownSceneProfiles.current = sceneProfiles;
  const [characters, setCharacters] = useState<Character[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [editingChapter, setEditingChapter] = useState<EditingChapterState>();
  const [editingScene, setEditingScene] = useState<EditingSceneState>();
  const [saving, setSaving] = useState(false);
  const [formApi, setFormApi] = useState<FormApi>();
  const [sceneFormApi, setSceneFormApi] = useState<FormApi>();
  // Server profiles supply the default text; editing creates a separate snapshot.
  const selectedSceneRef = useRef<string>();
  const [sceneFilter, setSceneFilter] = useState<'all' | 'blocked' | 'no-body' | 'no-summary' | 'no-handoff'>('all');
  const [inlineError, setInlineError] = useState<{ title: string; message: string }>();
  const unsavedGuard = useUnsavedChangesGuard();
  const { confirmDiscard, resetDirty } = unsavedGuard;
  const { aiDrafts, aiDraftsLoading, draftSheetOpen, setDraftSheetOpen, editingAiDraft, setEditingAiDraft, draftActionBusy, applyDraftActivate, setApplyDraftActivate, refreshAiDrafts, handleApplyAiDraft, handleDiscardAiDraft, saveAiDraftEdit, handleRegenerateAiDraft } = useWritingDraftReview(projectId, unsavedGuard, refreshAfterDraftApply);

  const selectedChapter = useMemo(() => chapters.find((chapter) => chapter.id === selectedChapterId), [chapters, selectedChapterId]);
  const currentVersion = profile?.currentVersion;
  const currentProgress = selectedChapterId ? chapterProgress[selectedChapterId] : undefined;
  const { draftContent, draftSummary, editBody, latestBody, replaceBody, saveAndActivate, setSaveAndActivate, savingVersion, setSavingVersion, includeSceneTitles, setIncludeSceneTitles, assembleActivate, setAssembleActivate, assembling, setAssembling, handleSaveVersion, handleActivateVersion, handlePreviewVersion, handleAssembleFromScenes } = useChapterBodySession({ projectId, selectedChapter, profile, profileLoading, chapterScope, currentProgress, unsavedGuard, refreshChapters, refreshProfile, setActiveTab, clearInlineError, keepInlineError });

  const { editingSummary, setEditingSummary, summarySaving, setSummaryFormApi, rollingUpSummary, saveSummary, handleSummaryAction, handleRollupSummaryFromScenes } = useChapterSummarySession({ projectId, selectedChapter, chapterScope, unsavedGuard, clearInlineError, keepInlineError, refreshProfile, setActiveTab });
  const selectedScene = useMemo(() => chapterScenes.find((scene) => scene.id === selectedSceneId), [chapterScenes, selectedSceneId]);
  const { selectedSceneProfile, sceneDetailError, scenePlans, sceneVersions, sceneSummaries, sceneHandoffs, editingSceneResource, setEditingSceneResource, setResourceFormApi, resourceSaveError, setResourceSaveError, refreshSelectedSceneDetail, saveSceneResource, handleResourceDelete, handleResourceLifecycle, handleActivateSceneResource } = useChapterSceneResources({ projectId, selectedChapterId, selectedSceneId, selectedScene, chapterScope, selectedSceneRef, unsavedGuard, setSaving, onProfileLoaded: (id, profile) => setSceneProfiles((current) => ({ ...current, [id]: profile })), refreshAfterSceneChange });
  useLayoutEffect(() => {
    chapterScope.current = selectionScope;
    replaceBody();
    resetDirty(chapterBodyKey);
    setSavingVersion(false);
    setAssembling(false);
    setInlineError(undefined);
    setProfile(undefined);
    setProfileLoading(Boolean(selectionScope.id));
    setChapterScenes([]);
    setSceneProfiles({});
    setSceneLoadErrors({});
    setEditingScene(undefined);
    setEditingChapter(undefined);
    setSaving(false);
    return () => { chapterScope.current = { id: undefined }; };
  }, [selectionScope, replaceBody, resetDirty]);


  const nextOrderIndex = useMemo(() => chapters.reduce((max, chapter) => Math.max(max, chapter.orderIndex), -1) + 1, [chapters]);
  const nextSceneOrderIndex = useMemo(() => chapterScenes.reduce((max, scene) => Math.max(max, scene.orderIndex), -1) + 1, [chapterScenes]);
  const sceneOptions = useMemo(() => chapterScenes.map((scene) => ({ value: scene.id, label: scene.title || `场景 #${scene.orderIndex}` })), [chapterScenes]);
  const characterOptions = useMemo(() => characters.map((character) => ({ value: character.id, label: character.name })), [characters]);
  const locationOptions = useMemo(() => locations.map((location) => ({ value: location.id, label: location.name })), [locations]);
  const relevantAiDrafts = useMemo(() => filterRelevantDrafts(aiDrafts, selectedChapterId, selectedSceneId), [aiDrafts, selectedChapterId, selectedSceneId]);

  async function refreshChapters() {
    const lifetime = mountedProject.current;
    const request = ++chapterListRequest.current;
    const isCurrent = () => mountedProject.current === lifetime && chapterListRequest.current === request;
    setLoading(true);
    try {
      const items = await listChapters(projectId);
      if (!isCurrent()) return;
      // An independent refresh must not implicitly discard the active draft.
      const current = chapterScope.current.id;
      const keepDraft = latestBody.current?.dirty;
      setChapters((previous) => {
        const active = keepDraft && previous.find((chapter) => chapter.id === current);
        return active && !items.some((chapter) => chapter.id === current) ? [...items, active] : items;
      });
      const nextId = current && ((keepDraft && current) || items.some((chapter) => chapter.id === current)) ? current : items[0]?.id;
      if (nextId !== current && requestWorkspaceDetailChange({ chapterId: nextId, sceneId: undefined })) setSelectedChapterId(nextId);
      void refreshAllChapterProgress(items);
    } catch (error) {
      if (!isCurrent()) return;
      Notification.error({ title: '章节加载失败', content: String((error as Error).message ?? error) });
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }

  async function refreshProfile(chapterId: string) {
    const scope = chapterScope.current;
    if (scope.id !== chapterId) return;
    const request = ++profileRequest.current;
    const isCurrent = () => chapterScope.current === scope && profileRequest.current === request;
    setProfileLoading(true);
    try {
      const nextProfile = await getChapterProfile(projectId, chapterId);
      if (isCurrent() && nextProfile.chapter.id === chapterId) setProfile(nextProfile);
    } catch (error) {
      if (isCurrent()) Notification.error({ title: '章节详情加载失败', content: String((error as Error).message ?? error) });
    } finally {
      if (isCurrent()) setProfileLoading(false);
    }
  }

  const refreshSelectedChapterScenes = useCallback(async (chapterId: string, preferredSceneId?: string) => {
    const scope = chapterScope.current;
    if (scope.id !== chapterId) return;
    const request = ++chapterScenesRequest.current;
    const isCurrent = () => chapterScope.current === scope && chapterScenesRequest.current === request;
    const sceneAtStart = selectedSceneRef.current;
    setProgressLoading(true);
    try {
      const scenes = await listScenes(projectId, chapterId);
      const { profiles, errors } = await loadSceneProfiles(projectId, scenes, knownSceneProfiles.current);
      if (!isCurrent()) return;
      const nextProgress = buildSceneProgress(scenes, profiles, Boolean(profile?.currentSummary));
      setChapterScenes(scenes);
      setSceneProfiles(profiles);
      setSceneLoadErrors(errors);
      setChapterProgress((current) => ({ ...current, [chapterId]: nextProgress }));
      const selection = selectedSceneRef.current;
      const preferred = selection === sceneAtStart ? preferredSceneId : undefined;
      const nextId = [preferred, selection].find((id) => scenes.some((scene) => scene.id === id)) ?? scenes[0]?.id;
      if (nextId !== selection && requestWorkspaceDetailChange({ sceneId: nextId })) setSelectedSceneId(nextId);
    } catch (error) {
      if (!isCurrent()) return;
      setSceneLoadErrors({ list: String((error as Error).message ?? error) });
      Notification.error({ title: '本章场景加载失败', content: String((error as Error).message ?? error) });
    } finally {
      if (isCurrent()) setProgressLoading(false);
    }
  }, [profile?.currentSummary, projectId]);

  async function refreshAllChapterProgress(items = chapters) {
    const scope = chapterScope.current;
    try {
      const entries = await Promise.all(items.map(async (chapter) => {
        const [chapterProfile, scenes] = await Promise.all([getChapterProfile(projectId, chapter.id), listScenes(projectId, chapter.id)]);
        const { profiles } = await loadSceneProfiles(projectId, scenes, chapterProgress[chapter.id]?.profiles);
        return [chapter.id, buildSceneProgress(scenes, profiles, Boolean(chapterProfile?.currentSummary))] as const;
      }));
      if (chapterScope.current === scope) setChapterProgress((current) => ({ ...Object.fromEntries(entries), ...(scope.id && current[scope.id] ? { [scope.id]: current[scope.id] } : {}) }));
    } catch {
      // 单章详情会展示具体错误；左侧进度失败时保持已有数据。
    }
  }


  useEffect(() => { refreshChapters(); }, [projectId]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listCharacters(projectId), listLocations(projectId)])
      .then(([characterData, locationData]) => {
        if (cancelled) return;
        setCharacters(itemsFromResponse<Character>(characterData));
        setLocations(itemsFromResponse<Location>(locationData));
      })
      .catch(() => {
        if (cancelled) return;
        setCharacters([]);
        setLocations([]);
      });
    return () => { cancelled = true; };
  }, [projectId]);

  useEffect(() => {
    if (selectedChapterId) {
      refreshProfile(selectedChapterId);
      refreshSelectedChapterScenes(selectedChapterId);
    } else {
      setSelectedSceneId(undefined);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, selectedChapterId]);

  async function refreshAfterSceneChange(preferredSceneId?: string) {
    if (!selectedChapter) return;
    await Promise.all([refreshProfile(selectedChapter.id), refreshSelectedChapterScenes(selectedChapter.id, preferredSceneId), refreshAllChapterProgress(), refreshAiDrafts()]);
    if (preferredSceneId) await refreshSelectedSceneDetail(preferredSceneId);
  }

  async function saveChapter() {
    if (!formApi || !editingChapter) return;
    const scope = chapterScope.current;
    const submitted = editingChapter;
    setSaving(true);
    try {
      const values = await formApi.validate() as Record<string, unknown>;
      const input = normalizeChapterInput(values, editingChapter.mode === 'create');
      const saved = await (editingChapter.mode === 'create' ? createChapter(projectId, input) : updateChapter(projectId, editingChapter.chapter.id, input));
      Notification.success({ title: '章节已保存' });
      if (chapterScope.current !== scope) return;
      setEditingChapter((current) => {
        if (current !== submitted) return current;
        unsavedGuard.resetDirty('chapter');
        return undefined;
      });
      if (chapterScope.current === scope && !latestBody.current?.dirty && requestWorkspaceDetailChange({ chapterId: saved.id })) setSelectedChapterId(saved.id);
      await refreshChapters();
    } catch (error) {
      Notification.error({ title: '章节保存失败', content: String((error as Error).message ?? error) });
    } finally {
      if (chapterScope.current === scope) setSaving(false);
    }
  }

  async function handleDeleteChapter(chapter: Chapter) {
    if (!confirmDiscard(chapterBodyKey)) return;
    const scope = chapterScope.current;
    const startingBuffer = latestBody.current;
    try {
      await deleteChapter(projectId, chapter.id);
      Notification.success({ title: '章节已删除' });
      if (chapterScope.current === scope && latestBody.current === startingBuffer) setSelectedChapterId(undefined);
      await refreshChapters();
    } catch (error) {
      Notification.error({ title: '章节删除失败', content: String((error as Error).message ?? error) });
    }
  }

  async function saveScene() {
    if (!sceneFormApi || !editingScene || !selectedChapter) return;
    const scope = chapterScope.current;
    const sceneAtStart = selectedSceneRef.current;
    const submitted = editingScene;
    setSaving(true);
    try {
      const values = await sceneFormApi.validate() as Record<string, unknown>;
      const input = normalizeSceneInput(values);
      const saved = editingScene.mode === 'create' ? await createScene(projectId, editingScene.chapterId, input) : await updateScene(projectId, editingScene.scene.id, input);
      Notification.success({ title: '场景已保存' });
      if (chapterScope.current !== scope) return;
      setEditingScene((current) => {
        if (current !== submitted) return current;
        unsavedGuard.resetDirty('scene');
        return undefined;
      });
      await refreshAfterSceneChange(selectedSceneRef.current === sceneAtStart ? saved.id : undefined);
    } catch (error) {
      Notification.error({ title: '场景保存失败', content: String((error as Error).message ?? error) });
    } finally {
      if (chapterScope.current === scope) setSaving(false);
    }
  }

  async function handleDeleteScene(scene: Scene) {
    try {
      await deleteScene(projectId, scene.id);
      Notification.success({ title: '场景已删除' });
      await refreshAfterSceneChange();
    } catch (error) {
      Notification.error({ title: '场景删除失败', content: String((error as Error).message ?? error) });
    }
  }

  function focusIssue(issue: WritingIssue) {
    if (issue.target === 'summaries') {
      setActiveTab('summaries');
      return;
    }
    setActiveTab('flow');
    if (issue.sceneId) selectScene(issue.sceneId);
    if (sceneTabs.includes(issue.target as SceneDetailTab)) setSceneTab(issue.target as SceneDetailTab);
  }

  const visibleScenes = filterScenes(chapterScenes, sceneProfiles, sceneFilter);

  function clearInlineError() {
    setInlineError(undefined);
  }

  function keepInlineError(title: string, error: unknown) {
    const message = String((error as Error).message ?? error);
    setInlineError({ title, message });
    Notification.error({ title, content: message });
  }

  function closeSheet(key: string, close: () => void) {
    unsavedGuard.guard(key, close);
  }

  async function refreshAfterDraftApply(draft: GeneratedDraft) {
    if (!selectedChapter) return;
    await Promise.all([refreshChapters(), refreshProfile(selectedChapter.id), refreshSelectedChapterScenes(selectedChapter.id, selectedSceneId)]);
    if (selectedSceneId && (draft.targetType === 'scene_version' || draft.targetType === 'scene_plan')) await refreshSelectedSceneDetail(selectedSceneId);
  }

  function handleSuggestionAction(item: NextSuggestion) {
    if (item.kind === 'createScene') {
      if (selectedChapter) setEditingScene({ mode: 'create', chapterId: selectedChapter.id });
      return;
    }
    if (item.kind === 'assembleChapter') {
      setActiveTab('body');
      return;
    }
    if (item.kind === 'rollupSummary') {
      setActiveTab('summaries');
      return;
    }
    if (item.kind === 'chapterComplete') return;
    if (item.sceneId) selectScene(item.sceneId);
    setActiveTab('flow');
    setSceneTab(item.sceneTab);
  }

  return <div className="chapter-workspace spirit-chapter-workspace">
    <section className="app-page-hero spirit-chapter-hero">
      <div>
        <Title heading={3} className="spirit-serif-heading" style={{ margin: 0 }}>章节写作</Title>
        <Text type="tertiary" style={{ display: 'block', marginTop: 6 }}>在第 N 章内完成场景计划、场景正文、摘要交接、章节装配和章节摘要闭环。</Text>
      </div>
      <Space className="app-page-actions">
        <SpiritPrimaryButton icon={<IconPlus />} onClick={() => setEditingChapter({ mode: 'create' })}>新增章节</SpiritPrimaryButton>
      </Space>
    </section>

    {inlineError ? <div role="alert" style={{ marginBottom: 16, padding: 12, border: '1px solid var(--semi-color-danger)', borderRadius: 10, background: 'var(--semi-color-danger-light-default)' }}>
      <Text strong type="danger">{inlineError.title}</Text>
      <Paragraph style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap' }}>{inlineError.message}</Paragraph>
    </div> : null}

    {Object.keys(sceneLoadErrors).length > 0 ? <div role="alert"><Text type="danger">场景进度加载失败，未能确认的资料保持未知，不代表缺少正文。</Text><Button onClick={() => selectedChapterId && refreshSelectedChapterScenes(selectedChapterId)}>重试场景进度</Button></div> : null}
    {sceneDetailError ? <div role="alert"><Text type="danger">场景详情加载失败：{sceneDetailError}</Text><Button onClick={() => selectedSceneId && refreshSelectedSceneDetail(selectedSceneId)}>重试场景详情</Button></div> : null}

    <div className="chapter-workspace__layout">
      <Card title="章节切换" className="chapter-workspace__chapters" bodyStyle={{ padding: 12 }}>
        {loading ? <Skeleton placeholder={<Skeleton.Paragraph rows={8} />} loading /> : chapters.length === 0 ? <EmptyState title="暂无章节" description="先创建章节。创建后可以直接在这里添加本章场景并开始写作。" action={<Button theme="solid" type="primary" icon={<IconPlus />} onClick={() => setEditingChapter({ mode: 'create' })}>新增章节</Button>} /> : <div className="chapter-switcher">
          {chapters.map((chapter) => {
            const selected = chapter.id === selectedChapterId;
            const progress = chapterProgress[chapter.id];
            const sceneCount = progress?.sceneCount ?? 0;
            const hasBlockers = (progress?.hardBlockers.length ?? 0) > 0;
            return <button type="button" key={chapter.id} className={`chapter-switcher__item spirit-chapter-tab ${selected ? 'is-active' : ''} ${hasBlockers ? 'is-blocked' : ''}`} onClick={() => { if (!selected) selectChapter(chapter.id); }}>
              <Space wrap spacing={6} style={{ rowGap: 6 }}>
                <Text strong className="spirit-chapter-tab__title">{chapter.title}</Text>
                <SpiritSealTag tone="gold">#{chapter.orderIndex}</SpiritSealTag>
                <StatusTag status={chapter.status} />
              </Space>
              <Text type={chapter.goal ? undefined : 'tertiary'} ellipsis={{ showTooltip: true }} style={{ display: 'block', whiteSpace: 'pre-wrap' }}>{chapter.goal || '未填写章节目标'}</Text>
              <div className="spirit-lantern-row">
                <SpiritLantern state={sceneCount > 0 && (progress?.currentVersionCount ?? 0) === sceneCount ? 'canon' : (progress?.currentVersionCount ?? 0) > 0 ? 'draft' : 'empty'} label={`场景 ${progress?.currentVersionCount ?? 0}/${sceneCount} 有正文`} />
                <SpiritLantern state={sceneCount > 0 && (progress?.confirmedSummaryCount ?? 0) === sceneCount ? 'canon' : (progress?.confirmedSummaryCount ?? 0) > 0 ? 'draft' : 'empty'} label={`摘要 ${progress?.confirmedSummaryCount ?? 0}/${sceneCount}`} />
                <SpiritLantern state={sceneCount > 0 && (progress?.confirmedHandoffCount ?? 0) === sceneCount ? 'canon' : (progress?.confirmedHandoffCount ?? 0) > 0 ? 'draft' : 'empty'} label={`交接 ${progress?.confirmedHandoffCount ?? 0}/${sceneCount}`} />
                <SpiritLantern state={chapter.currentVersionId ? 'canon' : 'empty'} label={chapter.currentVersionId ? '当前正文：有' : '当前正文：无'} />
              </div>
            </button>;
          })}
        </div>}
      </Card>

      <Card className="chapter-workspace__main" bodyStyle={{ padding: 16 }}>
        {!selectedChapter ? <EmptyState title="未选择章节" description="从上方章节切换条选择章节，或新增章节。" action={<Button theme="solid" type="primary" icon={<IconPlus />} onClick={() => setEditingChapter({ mode: 'create' })}>新增章节</Button>} /> : profileLoading && !profile ? <Skeleton placeholder={<Skeleton.Paragraph rows={10} />} loading /> : <div>
          <section style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, marginBottom: 16 }}>
            <div style={{ minWidth: 0 }}>
              <Space wrap spacing={8} style={{ rowGap: 8 }}>
                <Title heading={4} style={{ margin: 0 }}>{selectedChapter.title}</Title>
                <Tag>#{selectedChapter.orderIndex}</Tag>
                <StatusTag status={selectedChapter.status} />
                {currentVersion ? <Tag color="green">当前章节正文 {shortId(currentVersion.id)}</Tag> : <Tag>暂无当前章节正文</Tag>}
                {profile?.currentSummary ? <Tag color="blue">有已确认章节摘要</Tag> : <Tag>暂无已确认章节摘要</Tag>}
              </Space>
              <Text type="tertiary" style={{ display: 'block', marginTop: 6 }}>写作中 · {currentProgress?.currentVersionCount ?? 0}/{currentProgress?.sceneCount ?? 0} 场景有正文 · {currentProgress?.confirmedSummaryCount ?? 0}/{currentProgress?.sceneCount ?? 0} 场景已确认摘要 · {currentProgress?.confirmedHandoffCount ?? 0}/{currentProgress?.sceneCount ?? 0} 场景有交接 · 当前正文{currentVersion ? '已存在' : '缺失'}</Text>
            </div>
            <Space>
              <Button icon={<IconEdit />} onClick={() => setEditingChapter({ mode: 'edit', chapter: selectedChapter })}>编辑元信息</Button>
              <Popconfirm title="确认删除这个章节？" content="章节会被软删除，并从当前列表移除。" onConfirm={() => handleDeleteChapter(selectedChapter)}><Button icon={<IconDelete />} type="danger" theme="borderless">删除</Button></Popconfirm>
            </Space>
          </section>

          <div role="tablist" aria-label="章节详情" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
            {detailTabs.map((tab) => <Button key={tab} id={`chapter-tab-${tab}`} role="tab" aria-selected={activeTab === tab} aria-controls={`chapter-panel-${tab}`} theme={activeTab === tab ? 'solid' : 'borderless'} type={activeTab === tab ? 'primary' : 'tertiary'} onClick={() => setActiveTab(tab)}>{tabLabel(tab)}</Button>)}
          </div>

          <div id={`chapter-panel-${activeTab}`} role="tabpanel" aria-labelledby={`chapter-tab-${activeTab}`}>
          {activeTab === 'flow' ? <WritingFlowPanel
            loading={progressLoading}
            scenes={visibleScenes}
            allScenes={chapterScenes}
            profiles={sceneProfiles}
            selectedScene={selectedScene}
            selectedSceneProfile={selectedSceneProfile}
            sceneTab={sceneTab}
            setSceneTab={setSceneTab}
            sceneFilter={sceneFilter}
            setSceneFilter={setSceneFilter}
            plans={scenePlans}
            versions={sceneVersions}
            summaries={sceneSummaries}
            handoffs={sceneHandoffs}
            onSelectScene={selectScene}
            onCreateScene={() => { if (selectedChapter) setEditingScene({ mode: 'create', chapterId: selectedChapter.id }); }}
            onEditScene={(scene) => setEditingScene({ mode: 'edit', scene, chapterId: scene.chapterId })}
            onDeleteScene={handleDeleteScene}
            onCreateResource={(kind) => { setResourceSaveError(undefined); if (selectedScene) setEditingSceneResource({ kind, mode: 'create', sceneId: selectedScene.id, currentVersionId: selectedSceneProfile?.scene.currentVersionId }); }}
            onEditResource={(kind, item) => { setResourceSaveError(undefined); if (selectedScene) setEditingSceneResource({ kind, mode: 'edit', item, sceneId: selectedScene.id, currentVersionId: selectedSceneProfile?.scene.currentVersionId }); }}
            onDeleteResource={handleResourceDelete}
            onActivateResource={handleActivateSceneResource}
            onLifecycle={handleResourceLifecycle}
          /> : null}
          {activeTab === 'body' ? <BodyPanel content={draftContent} setContent={(content) => editBody({ content })} changeSummary={draftSummary} setChangeSummary={(summary) => editBody({ summary })} saveAndActivate={saveAndActivate} setSaveAndActivate={setSaveAndActivate} saving={savingVersion} onSave={() => handleSaveVersion(saveAndActivate)} currentVersion={currentVersion} includeSceneTitles={includeSceneTitles} setIncludeSceneTitles={setIncludeSceneTitles} assembleActivate={assembleActivate} setAssembleActivate={setAssembleActivate} assembling={assembling} onAssemble={handleAssembleFromScenes} hardBlockerCount={currentProgress?.hardBlockers.length ?? 0} /> : null}
          {activeTab === 'summaries' ? <SummariesPanel summaries={profile?.summaries ?? []} currentSummary={profile?.currentSummary} currentVersionId={profile?.chapter.currentVersionId ?? selectedChapter.currentVersionId} rollingUp={rollingUpSummary} onCreate={() => setEditingSummary({ mode: 'create', chapterId: selectedChapter.id, currentVersionId: selectedChapter.currentVersionId })} onEdit={(summary) => setEditingSummary({ mode: 'edit', summary, chapterId: selectedChapter.id })} onAction={handleSummaryAction} onRollup={handleRollupSummaryFromScenes} /> : null}
          {activeTab === 'versions' ? <VersionsPanel versions={profile?.versions ?? []} currentVersionId={profile?.chapter.currentVersionId ?? selectedChapter.currentVersionId} onPreview={handlePreviewVersion} onActivate={handleActivateVersion} /> : null}
          {activeTab === 'overview' ? <OverviewPanel chapter={selectedChapter} profile={profile} progress={currentProgress} onAssemble={handleAssembleFromScenes} includeSceneTitles={includeSceneTitles} setIncludeSceneTitles={setIncludeSceneTitles} assembleActivate={assembleActivate} setAssembleActivate={setAssembleActivate} assembling={assembling} /> : null}
          </div>
        </div>}
      </Card>

      <div className="chapter-workspace__context" style={{ display: 'grid', gap: 12 }}>
        <AiDraftEntry drafts={relevantAiDrafts} loading={aiDraftsLoading} onOpen={() => setDraftSheetOpen(true)} />
        <ContextPanel chapter={selectedChapter} profile={profile} progress={currentProgress} onIssueClick={focusIssue} onSuggestionClick={handleSuggestionAction} />
      </div>
    </div>

    <EditorDialog title={editingChapter?.mode === 'create' ? '新增章节' : '编辑章节'} visible={Boolean(editingChapter)} onCancel={() => closeSheet('chapter', () => setEditingChapter(undefined))} size="standard" footer={<SheetFooter onCancel={() => closeSheet('chapter', () => setEditingChapter(undefined))} onSave={saveChapter} saving={saving} />}>
      {editingChapter ? <Form key={editingChapter.mode === 'create' ? 'new-chapter' : editingChapter.chapter.id} initValues={editingChapter.mode === 'create' ? { status: 'draft', orderIndex: nextOrderIndex } : editingChapter.chapter} getFormApi={setFormApi} labelPosition="top" onValueChange={() => unsavedGuard.markDirty('chapter')}>
        <Form.Input field="title" label="章节标题" rules={[{ required: true, message: '请填写章节标题' }]} />
        <Form.Input field="plannedTitle" label="计划标题" />
        <Form.TextArea field="goal" label="章节目标" autosize={{ minRows: 3, maxRows: 8 }} />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 16 }}>
          <Form.InputNumber field="orderIndex" label="排序" style={{ width: '100%' }} />
          <Form.Select field="status" label="状态" style={{ width: '100%' }}>{chapterStatusOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
        </div>
      </Form> : null}
    </EditorDialog>

    <EditorDialog title={editingScene?.mode === 'create' ? '新增本章场景' : '编辑场景基础信息'} visible={Boolean(editingScene)} onCancel={() => closeSheet('scene', () => setEditingScene(undefined))} size="standard" footer={<SheetFooter onCancel={() => closeSheet('scene', () => setEditingScene(undefined))} onSave={saveScene} saving={saving} />}>
      {editingScene ? <Form key={editingScene.mode === 'create' ? `new-scene-${selectedChapterId}` : editingScene.scene.id} initValues={editingScene.mode === 'create' ? { status: 'planned', orderIndex: nextSceneOrderIndex } : editingScene.scene} getFormApi={setSceneFormApi} labelPosition="top" onValueChange={() => unsavedGuard.markDirty('scene')}>
        <Form.Input field="title" label="场景标题" />
        <Form.TextArea field="goal" label="场景目标" autosize={{ minRows: 3, maxRows: 8 }} />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 16 }}>
          <Form.InputNumber field="orderIndex" label="排序" style={{ width: '100%' }} />
          <Form.Select field="status" label="状态" style={{ width: '100%' }}>{sceneStatusOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
        </div>
        <Form.Input field="storyTimeLabel" label="故事时间" />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 16 }}>
          <Form.Select field="povCharacterId" label="POV 人物" showClear style={{ width: '100%' }}>{characterOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
          <Form.Select field="primaryLocationId" label="主要地点" showClear style={{ width: '100%' }}>{locationOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
        </div>
      </Form> : null}
    </EditorDialog>

    <EditorDialog title={editingSceneResource ? `${editingSceneResource.mode === 'create' ? '新增' : '编辑'}${resourceTitle[editingSceneResource.kind]}` : ''} visible={Boolean(editingSceneResource)} onCancel={() => closeSheet('scene-resource', () => setEditingSceneResource(undefined))} size={editingSceneResource?.kind === 'version' ? 'reading' : 'wide'} footer={<SheetFooter onCancel={() => closeSheet('scene-resource', () => setEditingSceneResource(undefined))} onSave={saveSceneResource} saving={saving} />}>
      {editingSceneResource ? <>
        {resourceSaveError ? <div role="alert" style={{ marginBottom: 12, padding: 12, border: '1px solid var(--semi-color-danger)', borderRadius: 10, background: 'var(--semi-color-danger-light-default)' }}>
          <Text strong type="danger">{resourceSaveError.title}</Text>
          <Paragraph style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap' }}>{resourceSaveError.message}</Paragraph>
        </div> : null}
        <SceneResourceForm editing={editingSceneResource} formApiSetter={setResourceFormApi} currentVersionId={editingSceneResource.currentVersionId} sceneVersionOptions={sceneVersions.map((version) => ({ value: version.id, label: versionLabel(version) }))} sceneOptions={sceneOptions} onDirty={() => { setResourceSaveError(undefined); unsavedGuard.markDirty('scene-resource'); }} />
      </> : null}
    </EditorDialog>

    <EditorDialog title="AI 草稿/建议" visible={draftSheetOpen} onCancel={() => setDraftSheetOpen(false)} size="reading">
      <AiDraftPanel drafts={relevantAiDrafts} loading={aiDraftsLoading} busy={draftActionBusy} activate={applyDraftActivate} setActivate={setApplyDraftActivate} onApply={handleApplyAiDraft} onEdit={(draft) => setEditingAiDraft({ draft, payloadText: safeStringify(draft.payload), textPreview: draft.textPreview ?? '', feedback: draft.feedback ?? '' })} onDiscard={handleDiscardAiDraft} onRegenerate={handleRegenerateAiDraft} />
    </EditorDialog>

    <EditorDialog title="编辑 AI 草稿/建议" visible={Boolean(editingAiDraft)} onCancel={() => closeSheet('ai-draft', () => setEditingAiDraft(undefined))} size="reading" footer={<SheetFooter onCancel={() => closeSheet('ai-draft', () => setEditingAiDraft(undefined))} onSave={saveAiDraftEdit} saving={Boolean(draftActionBusy && editingAiDraft?.draft.id === draftActionBusy.draftId && draftActionBusy.action === 'edit')} />}>
      {editingAiDraft ? <div style={{ display: 'grid', gap: 14 }}>
        <Text type="tertiary">只能编辑 pending 草稿的 payload、展示预览和反馈；状态、归属和应用目标由系统控制。</Text>
        <div>
          <label htmlFor="ai-draft-preview" style={fieldLabelStyle}>预览文案</label>
          <textarea id="ai-draft-preview" value={editingAiDraft.textPreview} onChange={(event) => { setEditingAiDraft({ ...editingAiDraft, textPreview: event.target.value }); unsavedGuard.markDirty('ai-draft'); }} style={textareaStyle('18vh')} />
        </div>
        <div>
          <label htmlFor="ai-draft-payload" style={fieldLabelStyle}>Payload JSON</label>
          <Text type="tertiary" size="small" style={{ display: 'block', marginBottom: 6 }}>应用时会按 targetType 解释。chapter_version/scene_version 需要 payload.content，chapter_summary 需要 payload.summary。</Text>
          <textarea id="ai-draft-payload" value={editingAiDraft.payloadText} onChange={(event) => { setEditingAiDraft({ ...editingAiDraft, payloadText: event.target.value }); unsavedGuard.markDirty('ai-draft'); }} style={textareaStyle('42vh')} />
        </div>
        <div>
          <label htmlFor="ai-draft-feedback" style={fieldLabelStyle}>反馈（用于后续重生成）</label>
          <textarea id="ai-draft-feedback" value={editingAiDraft.feedback} onChange={(event) => { setEditingAiDraft({ ...editingAiDraft, feedback: event.target.value }); unsavedGuard.markDirty('ai-draft'); }} style={textareaStyle('16vh')} />
        </div>
      </div> : null}
    </EditorDialog>

    <EditorDialog title={editingSummary?.mode === 'create' ? '新增章节摘要' : '编辑章节摘要'} visible={Boolean(editingSummary)} onCancel={() => closeSheet('summary', () => setEditingSummary(undefined))} size="wide" footer={<SheetFooter onCancel={() => closeSheet('summary', () => setEditingSummary(undefined))} onSave={saveSummary} saving={summarySaving} />}>
      {editingSummary ? <Form key={editingSummary.mode === 'create' ? 'new-summary' : editingSummary.summary.id} initValues={summaryInitialValues(editingSummary, editingSummary.currentVersionId)} getFormApi={setSummaryFormApi} labelPosition="top" onValueChange={() => unsavedGuard.markDirty('summary')}>
        <Form.TextArea field="summary" label="章节摘要" rules={[{ required: true, message: '请填写章节摘要' }]} autosize={{ minRows: 5, maxRows: 12 }} />
        <Form.Input field="chapterVersionId" label="关联章节正文版本（可选）" />
        <Form.TextArea field="keyEventsText" label="关键事件（可选）" placeholder={'例如：主角离开故乡'} extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 3, maxRows: 8 }} />
        <Form.TextArea field="characterChangesText" label="人物变化（可选）" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 3, maxRows: 8 }} />
        <Form.TextArea field="newFactsText" label="新增事实（可选）" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 3, maxRows: 8 }} />
        <Text type="tertiary" size="small">章节摘要只供人工维护和场景摘要汇总，不会触发 AI 自动总结，也不会写入长期 MemoryRecord。</Text>
      </Form> : null}
    </EditorDialog>
  </div>;
}

function WritingFlowPanel({ loading, scenes, allScenes, profiles, selectedScene, selectedSceneProfile, sceneTab, setSceneTab, sceneFilter, setSceneFilter, plans, versions, summaries, handoffs, onSelectScene, onCreateScene, onEditScene, onDeleteScene, onCreateResource, onEditResource, onDeleteResource, onActivateResource, onLifecycle }: {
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
  return <div className="writing-flow-grid">
    <Card title="本章场景" className="scene-list-card" bodyStyle={{ padding: 12 }}>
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
    </Card>

    <Card title="当前场景详情" className="scene-detail-card" bodyStyle={{ padding: 16 }}>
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
    </Card>
  </div>;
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

function ResourcePanel({ title, empty, onCreate, createLabel, children }: { title: string; empty: string; onCreate: () => void; createLabel: string; children: React.ReactNode }) {
  const hasChildren = Array.isArray(children) ? children.length > 0 : Boolean(children);
  return <section>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 10 }}>
      <Text strong>{title}</Text>
      <Button size="small" theme="solid" type="primary" icon={<IconPlus />} onClick={onCreate}>{createLabel}</Button>
    </div>
    {!hasChildren ? <Text type="tertiary">{empty}</Text> : <div style={{ display: 'grid', gap: 10 }}>{children}</div>}
  </section>;
}

function ResourceItem({ title, summary, tags, extra, onEdit, onDelete }: { title: string; summary?: string | null; tags: string[]; extra?: React.ReactNode; onEdit: () => void; onDelete: () => void }) {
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

function BodyPanel({ content, setContent, changeSummary, setChangeSummary, saveAndActivate, setSaveAndActivate, saving, onSave, currentVersion, includeSceneTitles, setIncludeSceneTitles, assembleActivate, setAssembleActivate, assembling, onAssemble, hardBlockerCount }: {
  content: string;
  setContent: (value: string) => void;
  changeSummary: string;
  setChangeSummary: (value: string) => void;
  saveAndActivate: boolean;
  setSaveAndActivate: (value: boolean) => void;
  saving: boolean;
  onSave: () => void;
  currentVersion?: ChapterVersion | null;
  includeSceneTitles: boolean;
  setIncludeSceneTitles: (value: boolean) => void;
  assembleActivate: boolean;
  setAssembleActivate: (value: boolean) => void;
  assembling: boolean;
  onAssemble: () => void;
  hardBlockerCount: number;
}) {
  return <div style={{ display: 'grid', gap: 16 }}>
    <section className="spirit-assemble-strip">
      <div className="spirit-assemble-strip__head">
        <div>
          <Text strong>从场景装配章节正文</Text>
          <Text type="tertiary" size="small" style={{ display: 'block', marginTop: 4 }}>按场景顺序读取每个场景的当前正文，拼接为新的章节正文版本。软提醒不阻止装配，硬阻塞会禁用装配。</Text>
        </div>
        <Button theme="solid" type="primary" loading={assembling} disabled={hardBlockerCount > 0} aria-describedby={hardBlockerCount > 0 ? 'chapter-assemble-disabled-reason' : undefined} onClick={onAssemble}>装配章节正文</Button>
      </div>
      <Space wrap spacing={16} style={{ marginTop: 10 }}>
        <Checkbox checked={includeSceneTitles} onChange={(event) => setIncludeSceneTitles(Boolean(event.target.checked))}>包含场景标题</Checkbox>
        <Checkbox checked={assembleActivate} onChange={(event) => setAssembleActivate(Boolean(event.target.checked))}>装配后设为当前章节正文</Checkbox>
        {hardBlockerCount > 0 ? <Text id="chapter-assemble-disabled-reason" type="warning">还有 {hardBlockerCount} 个硬阻塞未处理，处理后才能装配。</Text> : null}
      </Space>
    </section>
    <section className="spirit-manuscript-sheet">
      <div className="spirit-manuscript-sheet__meta">
        <SpiritSealTag tone="gold">字数 {countWords(content)}</SpiritSealTag>
        {currentVersion ? <Text type="tertiary" size="small">当前章节正文：{shortId(currentVersion.id)} · {formatDate(currentVersion.updatedAt || currentVersion.createdAt)}</Text> : <Text type="tertiary" size="small">暂无当前章节正文，可直接编辑并保存为版本。</Text>}
      </div>
      <div className="spirit-manuscript-sheet__editor">
        <label htmlFor="chapter-body-content" style={fieldLabelStyle}>章节正文</label>
        <Text id="chapter-body-content-help" type="tertiary" size="small" style={{ display: 'block', marginBottom: 8 }}>这里是读者最终看到的章节正文。保存会生成新的章节版本，不会覆盖历史版本。</Text>
        <textarea id="chapter-body-content" className="spirit-manuscript-textarea" value={content} onChange={(event) => setContent(event.target.value)} aria-describedby="chapter-body-content-help" style={textareaStyle('52vh')} />
      </div>
      <div className="spirit-inkstone-bar">
        <div className="spirit-inkstone-bar__summary">
          <label htmlFor="chapter-version-summary" style={fieldLabelStyle}>版本说明（可选）</label>
          <Text id="chapter-version-summary-help" type="tertiary" size="small" style={{ display: 'block', marginBottom: 6 }}>简要说明这次保存的改动，便于之后区分版本。</Text>
          <input id="chapter-version-summary" value={changeSummary} onChange={(event) => setChangeSummary(event.target.value)} aria-describedby="chapter-version-summary-help" style={inputStyle} />
        </div>
        <div className="spirit-inkstone-bar__actions">
          <Checkbox checked={saveAndActivate} onChange={(event) => setSaveAndActivate(Boolean(event.target.checked))}>保存后设为当前章节正文</Checkbox>
          <SpiritPrimaryButton loading={saving} onClick={onSave}>保存为新章节版本</SpiritPrimaryButton>
        </div>
      </div>
    </section>
  </div>;
}

function OverviewPanel({ chapter, profile, progress, onAssemble, includeSceneTitles, setIncludeSceneTitles, assembleActivate, setAssembleActivate, assembling }: {
  chapter: Chapter;
  profile?: ChapterProfile;
  progress?: SceneProgress;
  onAssemble: () => void;
  includeSceneTitles: boolean;
  setIncludeSceneTitles: (value: boolean) => void;
  assembleActivate: boolean;
  setAssembleActivate: (value: boolean) => void;
  assembling: boolean;
}) {
  return <div style={{ display: 'grid', gap: 16 }}>
    <Card title="章节概览" bodyStyle={{ padding: 16 }}>
      <Paragraph style={{ whiteSpace: 'pre-wrap', marginTop: 0 }}>{chapter.goal || '未填写章节目标。'}</Paragraph>
      <Space wrap spacing={8}>
        <Text type="tertiary">创建：{formatDate(chapter.createdAt)}</Text>
        <Text type="tertiary">更新：{formatDate(chapter.updatedAt)}</Text>
        <Text type="tertiary">版本：{profile?.stats.versionCount ?? 0}</Text>
        <Text type="tertiary">场景：{progress?.sceneCount ?? 0}</Text>
      </Space>
    </Card>
    <Card title="从场景装配正文" bodyStyle={{ padding: 16 }}>
      <Text type="tertiary" style={{ display: 'block', marginBottom: 12 }}>按当前章节下未删除场景的 orderIndex 排序，读取每个当前场景正文并拼接为新的 ChapterVersion。</Text>
      <Space wrap spacing={16} style={{ marginBottom: 12 }}>
        <Checkbox checked={includeSceneTitles} onChange={(event) => setIncludeSceneTitles(Boolean(event.target.checked))}>包含场景标题</Checkbox>
        <Checkbox checked={assembleActivate} onChange={(event) => setAssembleActivate(Boolean(event.target.checked))}>装配后设为当前章节正文</Checkbox>
      </Space>
      <Space wrap>
        <Button theme="solid" type="primary" loading={assembling} disabled={(progress?.hardBlockers.length ?? 0) > 0} aria-describedby={(progress?.hardBlockers.length ?? 0) > 0 ? 'chapter-overview-assemble-disabled-reason' : undefined} onClick={onAssemble}>从场景装配</Button>
        <Text id={(progress?.hardBlockers.length ?? 0) > 0 ? 'chapter-overview-assemble-disabled-reason' : undefined} type={(progress?.hardBlockers.length ?? 0) > 0 ? 'warning' : 'tertiary'}>场景数：{progress?.sceneCount ?? 0}；{(progress?.hardBlockers.length ?? 0) > 0 ? '存在硬阻塞，处理后才能装配' : '可装配'}</Text>
      </Space>
    </Card>
  </div>;
}

function VersionsPanel({ versions, currentVersionId, onPreview, onActivate }: { versions: ChapterVersion[]; currentVersionId?: string | null; onPreview: (version: ChapterVersion) => void; onActivate: (version: ChapterVersion) => void }) {
  if (versions.length === 0) return <EmptyState title="暂无版本" description="在“章节正文”中保存，或从场景装配生成 ChapterVersion。" />;
  return <div style={{ display: 'grid', gap: 10 }}>
    {versions.map((version) => <article key={version.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 12, padding: 12, border: '1px solid var(--semi-color-border)', borderRadius: 12 }}>
      <div style={{ minWidth: 0 }}>
        <Space wrap spacing={8}>
          <Tag color={version.id === currentVersionId ? 'green' : undefined}>{version.id === currentVersionId ? '当前章节正文' : shortId(version.id)}</Tag>
          <Tag size="small">{version.source}</Tag>
          <Text type="tertiary" size="small">{formatDate(version.createdAt)}</Text>
          <Text type="tertiary" size="small">字数 {countWords(version.content)}</Text>
        </Space>
        <Paragraph ellipsis={{ rows: 2, showTooltip: true }} style={{ margin: '8px 0 0', whiteSpace: 'pre-wrap' }}>{version.content}</Paragraph>
        {version.changeSummary ? <Text type="tertiary" size="small">说明：{version.changeSummary}</Text> : null}
      </div>
      <Space>
        <Button onClick={() => onPreview(version)}>预览/编辑</Button>
        <Button disabled={version.id === currentVersionId} theme="solid" type="primary" onClick={() => onActivate(version)}>设为当前</Button>
      </Space>
    </article>)}
  </div>;
}

function SummariesPanel({ summaries, currentSummary, currentVersionId, rollingUp, onCreate, onEdit, onAction, onRollup }: {
  summaries: ChapterSummary[];
  currentSummary?: ChapterSummary | null;
  currentVersionId?: string | null;
  rollingUp: boolean;
  onCreate: () => void;
  onEdit: (summary: ChapterSummary) => void;
  onAction: (summary: ChapterSummary, action: 'confirm' | 'archive' | 'restore' | 'delete') => void;
  onRollup: () => void;
}) {
  return <div style={{ display: 'grid', gap: 12 }}>
    <Card bodyStyle={{ padding: 16 }}>
      <Space wrap style={{ justifyContent: 'space-between', width: '100%' }}>
        <div>
          <Text strong>章节摘要</Text>
          <Text type="tertiary" style={{ display: 'block', marginTop: 4 }}>记录本章已经发生的关键变化；从场景摘要汇总只读取已确认 SceneSummary，不调用 AI。</Text>
        </div>
        <Space>
          <Button onClick={onRollup} loading={rollingUp}>从场景摘要汇总</Button>
          <Button theme="solid" type="primary" icon={<IconPlus />} onClick={onCreate}>新增章节摘要</Button>
        </Space>
      </Space>
    </Card>
    {currentSummary ? <Card title="当前已确认章节摘要" bodyStyle={{ padding: 16 }}><Paragraph style={{ whiteSpace: 'pre-wrap', marginTop: 0 }}>{currentSummary.summary}</Paragraph></Card> : null}
    {summaries.length === 0 ? <EmptyState title="暂无章节摘要" description="可手动新增，或先确认场景摘要后从场景摘要汇总。" /> : <div style={{ display: 'grid', gap: 10 }}>
      {summaries.map((summary) => <article key={summary.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 12, padding: 12, border: '1px solid var(--semi-color-border)', borderRadius: 12 }}>
        <div style={{ minWidth: 0 }}>
          <Space wrap spacing={8}>
            <Tag color={summary.canonStatus === 'confirmed' ? 'green' : summary.canonStatus === 'archived' ? 'grey' : undefined}>{summary.canonStatus}</Tag>
            {summary.id === currentSummary?.id ? <Tag color="blue">当前摘要</Tag> : null}
            {summary.chapterVersionId === currentVersionId && currentVersionId ? <Tag size="small" color="green">当前正文版本</Tag> : summary.chapterVersionId ? <Tag size="small">版本 {shortId(summary.chapterVersionId)}</Tag> : null}
            <Text type="tertiary" size="small">{formatDate(summary.createdAt)}</Text>
          </Space>
          <Paragraph ellipsis={{ rows: 4, showTooltip: true }} style={{ margin: '8px 0', whiteSpace: 'pre-wrap' }}>{summary.summary}</Paragraph>
        </div>
        <Space wrap>
          <Button onClick={() => onEdit(summary)}>编辑</Button>
          <Button disabled={summary.canonStatus === 'confirmed'} onClick={() => onAction(summary, 'confirm')}>确认</Button>
          {summary.canonStatus === 'archived' ? <Button onClick={() => onAction(summary, 'restore')}>恢复</Button> : <Button onClick={() => onAction(summary, 'archive')}>归档</Button>}
          <Popconfirm title="确认删除这条章节摘要？" content="删除为软删除；列表中将不再显示。" onConfirm={() => onAction(summary, 'delete')}><Button type="danger" theme="borderless">删除</Button></Popconfirm>
        </Space>
      </article>)}
    </div>}
  </div>;
}


function AiDraftEntry({ drafts, loading, onOpen }: { drafts: GeneratedDraft[]; loading: boolean; onOpen: () => void }) {
  if (!loading && drafts.length === 0) return null;
  return <SpiritVeilCard className="ai-draft-entry">
    <div className="spirit-ai-draft-entry__inner">
      <div className="spirit-ai-draft-entry__head">
        <BookSpiritAvatar size="sm" mood={loading ? 'writing' : 'draft'} />
        <div style={{ minWidth: 0 }}>
          <SpiritSealTag tone="lilac">书灵新笺 · {drafts.length}</SpiritSealTag>
          <Text type="tertiary" size="small" style={{ display: 'block', marginTop: 4 }}>辅助候选，不占用写作上下文</Text>
        </div>
      </div>
      <Button size="small" loading={loading} disabled={drafts.length === 0} onClick={onOpen}>查看草稿</Button>
    </div>
  </SpiritVeilCard>;
}

function AiDraftPanel({ drafts, loading, busy, activate, setActivate, onApply, onEdit, onDiscard, onRegenerate }: {
  drafts: GeneratedDraft[];
  loading: boolean;
  busy?: DraftActionBusy;
  activate: boolean;
  setActivate: (value: boolean) => void;
  onApply: (draft: GeneratedDraft, activate: boolean) => void;
  onEdit: (draft: GeneratedDraft) => void;
  onDiscard: (draft: GeneratedDraft) => void;
  onRegenerate: (draft: GeneratedDraft) => void;
}) {
  if (loading) return <Skeleton placeholder={<Skeleton.Paragraph rows={5} />} loading />;
  if (drafts.length === 0) return <Text type="tertiary">暂无当前章节或当前场景相关的 pending AI 草稿。</Text>;

  return <div style={{ display: 'grid', gap: 12 }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
      <div>
        <Text strong>待处理草稿 {drafts.length}</Text>
        <Text type="tertiary" size="small" style={{ display: 'block', marginTop: 4 }}>这里收纳当前章节与场景的待审草稿。反馈操作只创建附带意见的草稿，不会调用 AI。</Text>
      </div>
      <Checkbox checked={activate} onChange={(event) => setActivate(Boolean(event.target.checked))}>应用版本类草稿后设为当前</Checkbox>
    </div>
    <div style={{ display: 'grid', gap: 10 }}>
      {drafts.map((draft) => {
        const canActivate = draft.targetType === 'chapter_version' || draft.targetType === 'scene_version' || draft.targetType === 'scene_plan';
        const applyBusy = busy?.draftId === draft.id && busy.action === 'apply';
        const discardBusy = busy?.draftId === draft.id && busy.action === 'discard';
        const regenerateBusy = busy?.draftId === draft.id && busy.action === 'regenerate';
        const actionDisabled = Boolean(busy && busy.draftId !== draft.id);
        return <article key={draft.id} style={{ padding: 12, border: '1px solid var(--semi-color-border)', borderRadius: 12 }}>
          <Space wrap spacing={6} style={{ rowGap: 6 }}>
            <Tag color="blue">{draftTargetLabel(draft.targetType)}</Tag>
            <Tag>{draft.draftType}</Tag>
            <Tag color="green">{draft.status}</Tag>
            <Text type="tertiary" size="small">{formatDate(draft.updatedAt)}</Text>
          </Space>
          <Paragraph ellipsis={{ rows: 4, showTooltip: true }} style={{ margin: '8px 0', whiteSpace: 'pre-wrap' }}>{draft.textPreview || draftPayloadPreview(draft.payload)}</Paragraph>
          {draft.feedback ? <Text type="tertiary" size="small" ellipsis={{ showTooltip: true }}>反馈：{draft.feedback}</Text> : null}
          <Space wrap style={{ marginTop: 10 }}>
            <Button size="small" theme="solid" type="primary" loading={applyBusy} disabled={actionDisabled} onClick={() => onApply(draft, canActivate ? activate : false)}>应用</Button>
            <Button size="small" disabled={Boolean(busy)} onClick={() => onEdit(draft)}>编辑</Button>
            <Button size="small" loading={regenerateBusy} disabled={actionDisabled} onClick={() => onRegenerate(draft)}>带反馈重生成</Button>
            <Popconfirm title="确认丢弃这个 AI 草稿？" content="丢弃不会物理删除，只会退出 pending 列表。" onConfirm={() => onDiscard(draft)}><Button size="small" type="danger" theme="borderless" loading={discardBusy} disabled={actionDisabled}>丢弃</Button></Popconfirm>
          </Space>
        </article>;
      })}
    </div>
  </div>;
}

function ContextPanel({ chapter, profile, progress, onIssueClick, onSuggestionClick }: { chapter?: Chapter; profile?: ChapterProfile; progress?: SceneProgress; onIssueClick: (issue: WritingIssue) => void; onSuggestionClick: (item: NextSuggestion) => void }) {
  const next = nextSuggestions(chapter, profile, progress);
  return <Card title="书灵旁注" className="chapter-workspace__context" bodyStyle={{ padding: 12 }}>
    {!chapter ? <EmptyState title="未选择章节" description="选择章节后查看目标、阻塞和下一步。" /> : <div style={{ display: 'grid', gap: 14 }}>
      <section>
        <Text strong>本章目标</Text>
        <Paragraph type={chapter.goal ? undefined : 'tertiary'} style={{ whiteSpace: 'pre-wrap', margin: '8px 0 0' }}>{chapter.goal || '未填写章节目标。'}</Paragraph>
      </section>
      <section>
        <Text strong>装配硬阻塞</Text>
        <IssueList empty={progress?.unknownSceneIds.length ? '部分场景资料未知，请重试加载后确认进度。' : '暂无硬阻塞，可以装配章节正文。'} issues={progress?.hardBlockers ?? []} onClick={onIssueClick} color="red" />
      </section>
      <section>
        <Text strong>软提醒</Text>
        <IssueList empty="暂无软提醒。" issues={progress?.softWarnings ?? []} onClick={onIssueClick} color="orange" />
      </section>
      <section>
        <Text strong>下一步建议</Text>
        <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
          {next.map((item) => <Button key={item.label} onClick={() => onSuggestionClick(item)}>{item.label}</Button>)}
        </div>
      </section>
    </div>}
  </Card>;
}

function IssueList({ issues, empty, onClick, color }: { issues: WritingIssue[]; empty: string; onClick: (issue: WritingIssue) => void; color: 'red' | 'orange' }) {
  if (issues.length === 0) return <Text type="tertiary" style={{ display: 'block', marginTop: 8 }}>{empty}</Text>;
  return <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
    {issues.map((issue) => <button key={issue.key} type="button" onClick={() => onClick(issue)} className={`spirit-issue-slip spirit-issue-slip--${color}`}>
      <SpiritSealTag tone={color === 'red' ? 'cinnabar' : 'gold'}>{color === 'red' ? '阻塞' : '提醒'}</SpiritSealTag>
      <Text style={{ marginLeft: 8 }}>{issue.message}</Text>
    </button>)}
  </div>;
}

function SceneResourceForm({ editing, formApiSetter, currentVersionId, sceneVersionOptions, sceneOptions, onDirty }: { editing: EditingSceneResourceState; formApiSetter: (api: FormApi) => void; currentVersionId?: string | null; sceneVersionOptions: SelectOption[]; sceneOptions: SelectOption[]; onDirty: () => void }) {
  const values = resourceInitialValues(editing, currentVersionId);
  return <Form key={`${editing.kind}:${editing.mode}:${editing.mode === 'edit' ? editing.item.id : 'new'}`} initValues={values} getFormApi={formApiSetter} labelPosition="top" onValueChange={onDirty}>
    {editing.kind === 'plan' ? <>
      <Form.Input field="title" label="标题" />
      <Form.TextArea field="goal" label="目标" autosize={{ minRows: 4, maxRows: 10 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="outline" label="梗概" autosize={{ minRows: 5, maxRows: 12 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="conflict" label="冲突" autosize={{ minRows: 5, maxRows: 12 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="choice" label="选择" autosize={{ minRows: 5, maxRows: 12 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="consequence" label="后果" autosize={{ minRows: 5, maxRows: 12 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="readerPromise" label="读者期待" autosize={{ minRows: 3, maxRows: 8 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="readerPayoff" label="读者回报" autosize={{ minRows: 3, maxRows: 8 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="nextHook" label="下一场钩子" autosize={{ minRows: 3, maxRows: 8 }} textareaStyle={longTextareaStyle} />
    </> : null}
    {editing.kind === 'version' ? <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', columnGap: 16 }}>
        <Form.Select field="source" label="来源" style={{ width: '100%' }}>{sceneSourceOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
        <Form.InputNumber field="wordCount" label="字数" style={{ width: '100%' }} />
        <Form.Select field="basedOnVersionId" label="基于正文版本" showClear style={{ width: '100%' }}>{sceneVersionOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
      </div>
      <Form.TextArea field="changeSummary" label="变更说明" autosize={{ minRows: 3, maxRows: 8 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="content" label="正文" extraText="写作优先的大编辑区。保存会生成新的场景正文版本，新增版本会自动设为当前正文。" rules={[{ required: true, message: '请填写正文' }]} autosize={false} rows={24} style={{ width: '100%' }} textareaStyle={writingTextareaStyle} resize="vertical" />
    </> : null}
    {editing.kind === 'summary' ? <>
      <Form.Select field="sceneVersionId" label="关联正文版本" showClear style={{ width: '100%' }}>{sceneVersionOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
      <Form.TextArea field="summary" label="摘要" rules={[{ required: true, message: '请填写摘要' }]} autosize={{ minRows: 6, maxRows: 14 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="keyEventsText" label="关键事件" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 4, maxRows: 10 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="characterChangesText" label="人物变化" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 4, maxRows: 10 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="newFactsText" label="新增事实" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 4, maxRows: 10 }} textareaStyle={longTextareaStyle} />
      <Text type="tertiary" size="small">这条摘要确认前，不会作为可靠上下文使用。</Text>
    </> : null}
    {editing.kind === 'handoff' ? <>
      <Form.Select field="sceneVersionId" label="关联正文版本" showClear style={{ width: '100%' }}>{sceneVersionOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
      <Form.Select field="nextSceneId" label="指向下一场" showClear style={{ width: '100%' }}>{sceneOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
      <Form.TextArea field="readerKnowsText" label="读者已知信息" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 4, maxRows: 10 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="actualChangesText" label="实际变化" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 4, maxRows: 10 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="openQuestionsText" label="未解问题" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 4, maxRows: 10 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="nextSceneMustText" label="下一场必须处理" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 4, maxRows: 10 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="riskNotesText" label="风险备注" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 4, maxRows: 10 }} textareaStyle={longTextareaStyle} />
      <Text type="tertiary" size="small">这条交接确认前，不会作为可靠上下文使用。</Text>
    </> : null}
  </Form>;
}

function SheetFooter({ onCancel, onSave, saving }: { onCancel: () => void; onSave: () => void; saving: boolean }) {
  return <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}><Button onClick={onCancel}>取消</Button><Button theme="solid" type="primary" loading={saving} onClick={onSave}>保存</Button></div>;
}

function EmptyState({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return <BookSpiritInlineEmpty title={title} description={description} action={action} />;
}

function InfoTag({ label, value }: { label: string; value: unknown }) {
  return <Tag>{label}：{displayValue(value) || '未填写'}</Tag>;
}

function entityLabel(entity: Record<string, unknown> | null | undefined, fallback?: string | null) {
  if (!entity) return fallback ?? undefined;
  return String(entity.name ?? entity.title ?? entity.id ?? fallback ?? '');
}

function planLabel(plan: ScenePlan) {
  return plan.title || plan.goal || '未命名计划';
}

function versionLabel(version: SceneVersion) {
  return version.changeSummary || `正文版本 · ${version.wordCount ?? countWords(version.content)} 字 · ${shortId(version.id)}`;
}

function formatDate(value?: string) {
  if (!value) return '';
  return new Date(value).toLocaleString('zh-CN', { hour12: false });
}

function shortId(value: string) {
  return value.slice(-6);
}

function shortText(value: string | undefined | null, length: number) {
  const text = value?.trim() ?? '';
  return text.length > length ? `${text.slice(0, length)}…` : text;
}

function tabLabel(tab: DetailTab) {
  if (tab === 'flow') return '写作流';
  if (tab === 'body') return '章节正文';
  if (tab === 'summaries') return '章节摘要';
  if (tab === 'versions') return '版本记录';
  return '概览';
}

function sceneTabLabel(tab: SceneDetailTab) {
  if (tab === 'plan') return '计划';
  if (tab === 'version') return '正文';
  if (tab === 'summary') return '摘要';
  return '交接';
}

function countWords(content: string) {
  return content.replace(/\s+/g, '').length;
}

function textareaStyle(minHeight: number | string): React.CSSProperties {
  return { width: '100%', boxSizing: 'border-box', minHeight, resize: 'vertical', padding: '18px 20px', border: '1px solid var(--spirit-border, var(--semi-color-border))', borderRadius: 12, color: 'var(--spirit-ink, var(--semi-color-text-0))', background: 'var(--spirit-surface, var(--semi-color-bg-0))', lineHeight: 1.9, fontSize: 15.5 };
}

const writingTextareaStyle: React.CSSProperties = { minHeight: '52vh', lineHeight: 1.9, fontSize: 15.5 };
const longTextareaStyle: React.CSSProperties = { minHeight: 140, lineHeight: 1.75 };

const fieldLabelStyle: React.CSSProperties = { display: 'block', marginBottom: 4, fontWeight: 600, color: 'var(--spirit-ink, var(--semi-color-text-0))' };
const inputStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '10px 12px', border: '1px solid var(--spirit-border, var(--semi-color-border))', borderRadius: 10, color: 'var(--spirit-ink, var(--semi-color-text-0))', background: 'var(--spirit-surface, var(--semi-color-bg-0))' };

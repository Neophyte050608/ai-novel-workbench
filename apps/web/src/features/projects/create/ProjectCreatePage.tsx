import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, Card, Form, Notification, Space, Typography } from '@douyinfe/semi-ui';
import { IconArrowLeft } from '@douyinfe/semi-icons';
import { t } from '../../../shared/i18n';
import { SpiritStamp } from '../../../shared/ui/book-spirit';
import * as defaultDraftApi from '../../ai-drafts/api';
import type { GeneratedDraft } from '../../ai-drafts/types';
import { ProjectProfileAiCreatePanel } from '../ProjectProfileAiCreatePanel';
import {
  buildProjectCreateInputFromDraftState,
  buildProjectProfileDraftEditorState,
  buildProjectProfileGenerationGuidance,
  countSelectedProjectProfileFields,
  normalizeProjectProfileGenerationScopeIds,
  type ProjectProfileDraftDecision,
  type ProjectProfileDraftEditorState,
  type ProjectProfileDraftFieldKey,
  type ProjectProfileGenerationParams,
  type ProjectProfileGenerationScopeId,
} from '../projectProfileDraftReview';
import type { CreateProjectInput, Project, TaxonomyItem } from '../types';
import { canSubmitProjectProfileCandidate } from './projectCreateInput';
import './createPaper.css';

const { Title, Text } = Typography;

export function ProjectCreatePage({ genres, tags, setFormApi, creating, onBack, onCreate, onCreateFromInput, draftApi = defaultDraftApi }: { genres: TaxonomyItem[]; tags: TaxonomyItem[]; setFormApi: React.ComponentProps<typeof Form>['getFormApi']; creating: boolean; onBack: () => void; onCreate: (selection?: Pick<CreateProjectInput, 'genreIds' | 'tagIds'>) => void; onCreateFromInput: (input: CreateProjectInput) => void; draftApi?: Pick<typeof defaultDraftApi, 'createNewProjectProfileCandidate'> }) {
  const lifetime = useRef(0);
  useLayoutEffect(() => () => { lifetime.current += 1; }, []);

  const [mode, setMode] = useState<'manual' | 'ai'>('manual');
  const [genreIds, setGenreIds] = useState<string[]>([]);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [aiIdea, setAiIdea] = useState('');
  const [aiGuidance, setAiGuidance] = useState('');
  const [generationParams, setGenerationParams] = useState<ProjectProfileGenerationParams>(() => ({ targetLength: '中长篇', estimatedChapters: 60, wordsPerChapter: 3000 }));
  const [selectedGenerationScopeIds, setSelectedGenerationScopeIds] = useState<ProjectProfileGenerationScopeId[]>(() => normalizeProjectProfileGenerationScopeIds(undefined));
  const [aiBusy, setAiBusy] = useState(false);
  const [candidate, setCandidate] = useState<GeneratedDraft>();
  const [draftEditorState, setDraftEditorState] = useState<ProjectProfileDraftEditorState>(() => buildProjectProfileDraftEditorState({}, undefined));
  const selectedFieldCount = useMemo(() => countSelectedProjectProfileFields(draftEditorState), [draftEditorState]);
  const candidateTitle = draftEditorState.values.title?.trim() ?? '';
  const canCreateCandidate = canSubmitProjectProfileCandidate(candidate, draftEditorState);
  const emptyProject = useMemo(() => ({ id: 'new-project', title: '', status: 'planning', language: 'zh-CN', genres: [], tags: [], _count: { chapters: 0, characters: 0, worldItems: 0, generationTasks: 0 }, createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString() } as Project), []);

  useEffect(() => {
    setDraftEditorState(buildProjectProfileDraftEditorState({}, candidate?.payload));
  }, [candidate?.payload]);

  function toggleValue(values: string[], id: string) {
    return values.includes(id) ? values.filter((item) => item !== id) : [...values, id];
  }

  function updateDraftValue(key: ProjectProfileDraftFieldKey, value: string) {
    setDraftEditorState((current) => ({ ...current, values: { ...current.values, [key]: value } }));
  }

  function updateDraftDecision(key: ProjectProfileDraftFieldKey, decision: ProjectProfileDraftDecision) {
    setDraftEditorState((current) => ({ ...current, decisions: { ...current.decisions, [key]: decision } }));
  }

  function toggleGenerationScope(id: ProjectProfileGenerationScopeId) {
    setSelectedGenerationScopeIds((current) => {
      if (id === 'compressedStory') return current;
      const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
      return normalizeProjectProfileGenerationScopeIds(next.length > 0 ? next : current);
    });
  }

  async function handleGenerateCandidate() {
    if (!aiIdea.trim() && !aiGuidance.trim()) {
      Notification.warning({ title: '请先填写创意或补充要求' });
      return;
    }
    const owner = lifetime.current;
    setAiBusy(true);
    try {
      const userGuidance = buildProjectProfileGenerationGuidance({ userGuidance: aiGuidance, selectedScopeIds: selectedGenerationScopeIds, params: generationParams });
      const next = await draftApi.createNewProjectProfileCandidate({ idea: aiIdea, userGuidance });
      if (owner !== lifetime.current) return;
      const now = new Date().toISOString();
      setCandidate({ id: 'new-project-profile-candidate', projectId: 'new-project', targetId: null, status: 'pending', sourceTaskId: null, feedback: null, previousDraftId: null, appliedTargetType: null, appliedTargetId: null, appliedAt: null, discardedAt: null, supersededAt: null, deletedAt: null, createdAt: now, updatedAt: now, ...next });
      Notification.success({ title: 'AI 基础草案已生成' });
    } catch (error) {
      if (owner === lifetime.current) Notification.error({ title: 'AI 生成失败', content: String((error as Error).message ?? error) });
    } finally {
      if (owner === lifetime.current) setAiBusy(false);
    }
  }

  function handleCreateFromCandidate() {
    if (!canCreateCandidate) return;
    try {
      const input = buildProjectCreateInputFromDraftState(draftEditorState, { genreIds, tagIds }) as CreateProjectInput;
      onCreateFromInput(input);
    } catch (error) {
      Notification.warning({ title: '无法创建小说', content: String((error as Error).message ?? error) });
    }
  }

  return (
    <Card className="project-create-card spirit-create-desk" bodyStyle={{ padding: '0' }}>
      <div className="project-create-inner">
        <div className="spirit-create-header">
          <Button icon={<IconArrowLeft />} onClick={onBack}>{t('projects.creation.back')}</Button>
          <div className="project-create-heading">
            <SpiritStamp>开卷</SpiritStamp>
            <Title heading={3} style={{ margin: 'var(--spirit-space-2) 0 var(--spirit-space-1)' }}>新建小说</Title>
            <Text type="tertiary">手动填写，或先让 AI 生成完整故事雏形，再提炼小说基础草案并确认创建。</Text>
          </div>
          <Space className="project-create-mode-switch spirit-create-mode-switch">
            <Button theme={mode === 'manual' ? 'solid' : 'light'} type={mode === 'manual' ? 'primary' : 'tertiary'} onClick={() => setMode('manual')}>手动创建</Button>
            <Button className={mode === 'ai' ? 'spirit-ai-button' : undefined} theme={mode === 'ai' ? 'solid' : 'light'} type={mode === 'ai' ? 'primary' : 'tertiary'} onClick={() => setMode('ai')}>AI 生成草案</Button>
          </Space>
        </div>
        {mode === 'manual' ? <Card className="project-create-form-card spirit-create-manual-panel" bodyStyle={{ padding: 'var(--spirit-panel-padding)' }}>
        <Form getFormApi={setFormApi} labelPosition="top">
          <Form.Input field="title" label={t('projects.creation.titleLabel')} placeholder={t('projects.creation.titlePlaceholder')} rules={[{ required: true, message: t('projects.creation.titleRequired') }]} />
          <TaxonomyChoiceGroup title={t('projects.creation.genreLabel')} description={t('projects.creation.genrePlaceholder')} items={genres} selectedIds={genreIds} onToggle={(id) => setGenreIds((current) => toggleValue(current, id))} />
          <TaxonomyChoiceGroup title={t('projects.creation.tagsLabel')} description={t('projects.creation.tagsPlaceholder')} items={tags} selectedIds={tagIds} onToggle={(id) => setTagIds((current) => toggleValue(current, id))} />
          <Form.TextArea field="summary" label={t('projects.creation.summaryLabel')} placeholder={t('projects.creation.summaryPlaceholder')} autosize={{ minRows: 3, maxRows: 5 }} />
          <Form.TextArea field="writingStyle" label={t('projects.creation.writingStyleLabel')} placeholder={t('projects.creation.writingStylePlaceholder')} autosize={{ minRows: 2, maxRows: 4 }} />
        </Form>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 'var(--spirit-space-4)' }}><Button theme="solid" type="primary" loading={creating} onClick={() => onCreate({ genreIds, tagIds })}>{t('projects.creation.submit')}</Button></div>
        </Card> : <ProjectProfileAiCreatePanel aiIdea={aiIdea} aiGuidance={aiGuidance} generationParams={generationParams} selectedScopeIds={selectedGenerationScopeIds} busy={aiBusy} creating={creating} selectedFieldCount={selectedFieldCount} candidate={candidate} candidateTitle={candidateTitle} canCreateCandidate={canCreateCandidate} emptyProject={emptyProject} editorState={draftEditorState} taxonomyControls={<><TaxonomyChoiceGroup title={t('projects.creation.genreLabel')} description={t('projects.creation.genrePlaceholder')} items={genres} selectedIds={genreIds} onToggle={(id) => setGenreIds((current) => toggleValue(current, id))} /><TaxonomyChoiceGroup title={t('projects.creation.tagsLabel')} description={t('projects.creation.tagsPlaceholder')} items={tags} selectedIds={tagIds} onToggle={(id) => setTagIds((current) => toggleValue(current, id))} /></>} onIdeaChange={setAiIdea} onGuidanceChange={setAiGuidance} onGenerationParamsChange={setGenerationParams} onScopeToggle={toggleGenerationScope} onGenerate={handleGenerateCandidate} onCreate={handleCreateFromCandidate} onDraftValueChange={updateDraftValue} onDraftDecisionChange={updateDraftDecision} />}
      </div>
    </Card>
  );
}


function TaxonomyChoiceGroup({ title, description, items, selectedIds, onToggle }: { title: string; description: string; items: TaxonomyItem[]; selectedIds: string[]; onToggle: (id: string) => void }) {
  return (
    <div style={{ marginBottom: 'var(--spirit-space-5)' }}>
      <Text strong style={{ display: 'block', marginBottom: 'var(--spirit-space-1)' }}>{title}</Text>
      <Text type="tertiary" size="small" style={{ display: 'block', marginBottom: 'var(--spirit-space-3)' }}>{description}</Text>
      {items.length === 0 ? <Text type="tertiary">{t('common.notFilled')}</Text> : <Space wrap style={{ gap: 'var(--spirit-space-2)', rowGap: 'var(--spirit-space-2)' }}>{items.map((item) => {
        const selected = selectedIds.includes(item.id);
        return <Button key={item.id} theme={selected ? 'solid' : 'light'} type={selected ? 'primary' : 'tertiary'} onClick={() => onToggle(item.id)}>{item.name}</Button>;
      })}</Space>}
    </div>
  );
}

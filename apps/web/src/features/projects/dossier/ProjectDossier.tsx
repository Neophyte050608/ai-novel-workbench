import { useRef, useState } from 'react';
import './dossier.css';
import { Button, Form, Notification, Popconfirm, Select, Space, Typography } from '@douyinfe/semi-ui';
import { IconDelete, IconEdit } from '@douyinfe/semi-icons';
import { t } from '../../../shared/i18n';
import { statusLabel } from '../../../shared/i18n/status';
import { useUnsavedChangesGuard } from '../../../shared/hooks/useUnsavedChangesGuard';
import { BookSpiritEmptyState, ReadingField, SheenCard, SpiritSealTag, SpiritStamp } from '../../../shared/ui/book-spirit';
import { ModuleShell } from '../../../shared/ui/workbench/ModuleShell';
import * as defaultDraftApi from '../../ai-drafts/api';
import { ProjectProfileAiWorkspace } from '../ProjectProfileAiWorkspace';
import { EditorDialog } from '../../../shared/ui/workbench/EditorDialog';
import type { Project, UpdateProjectInput } from '../types';
import { buildProjectUpdateInput, formatProjectDossierItem, getDossierCompleteness, getDossierTocGroups, getFilledProjectDossierItems, getUnfilledProjectDossierItems, projectInfoGroups, type DossierItem } from './projectDossierModel';
import { DossierToc } from './DossierToc';
import { useProjectProfileDrafts, type ProjectProfileDraftApi } from './useProjectProfileDrafts';

const { Title, Text } = Typography;
type FormApi = Parameters<NonNullable<React.ComponentProps<typeof Form>['getFormApi']>>[0];

function notifyDraft(kind: 'success' | 'warning' | 'error', message: { title: string; content?: string }) {
  Notification[kind](message);
}

export function ProjectDossier({ project, onSave, onProjectApplied, onDelete, onOpenPreparation, draftApi = defaultDraftApi }: { project: Project; onSave: (input: UpdateProjectInput) => Promise<void>; onProjectApplied: () => Promise<void>; onDelete: (id: string) => void; onOpenPreparation?: () => void; draftApi?: ProjectProfileDraftApi }) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formApi, setFormApi] = useState<FormApi>();
  const [aiWorkspaceVisible, setAiWorkspaceVisible] = useState(false);
  const unsavedGuard = useUnsavedChangesGuard();
  const editRevision = useRef(0);
  const saveRunning = useRef(false);
  const closeAiWorkspace = () => setAiWorkspaceVisible(false);
  const {
    instruction, setInstruction, intent, changeIntent, fieldKeys, toggleField, canGenerate, aiDrafts, activeDraft, setActiveDraftId,
    draftEditorState, updateDraftValue, updateDraftDecision, aiBusy, aiGenerating, applying, recentlyAppliedKeys, selectedFieldCount,
    canApplyDraft, canRegenerateDraft, canSaveDraftEdit, closeReview, handleSaveDraftEdit, handleDiscardDraft, handleGenerateProjectProfile, handleRegenerateDraft, handleApplyDraft,
  } = useProjectProfileDrafts({ project, visible: aiWorkspaceVisible, draftApi, onProjectApplied, onClose: closeAiWorkspace, notify: notifyDraft });

  function cancelEdit() {
    unsavedGuard.guard('project-info', () => setEditing(false));
  }

  async function handleSave() {
    if (!formApi || saveRunning.current) return;
    saveRunning.current = true;
    const revision = editRevision.current;
    setSaving(true);
    try {
      const values = await formApi.validate() as Record<string, unknown>;
      const input = buildProjectUpdateInput(values);
      await onSave(input);
      if (revision === editRevision.current) {
        unsavedGuard.resetDirty('project-info');
        setEditing(false);
      }
    } catch (error) {
      Notification.error({ title: t('messages.updateFailed'), content: String((error as Error).message ?? error) });
    } finally {
      saveRunning.current = false;
      setSaving(false);
    }
  }

  const filledDossierItems = getFilledProjectDossierItems(project);
  const unfilledDossierItems = getUnfilledProjectDossierItems(project);

  return <ModuleShell title="小说卷宗" description="查看、补全和审核这部小说的基础卷宗。" action={!editing ? <Space wrap><Button className="spirit-ai-button" onClick={() => setAiWorkspaceVisible(true)}>请书灵补全卷宗</Button><Button icon={<IconEdit />} onClick={() => setEditing(true)}>{t('actions.edit')}</Button><Popconfirm title={t('projects.detail.deleteTitle')} content={t('projects.detail.deleteContent')} onConfirm={() => onDelete(project.id)}><Button icon={<IconDelete />} type="danger" theme="borderless">{t('actions.delete')}</Button></Popconfirm></Space> : <Space><Button onClick={cancelEdit}>{t('actions.cancel')}</Button><Button theme="solid" type="primary" loading={saving} onClick={handleSave}>{t('actions.save')}</Button></Space>}>
    {editing ? <Form key={project.id} initValues={project} getFormApi={setFormApi} labelPosition="top" onValueChange={() => { editRevision.current++; unsavedGuard.markDirty('project-info'); }}><ProjectDossierFields /></Form> : <ProjectDossierReadOnly project={project} filledItems={filledDossierItems} unfilledItems={unfilledDossierItems} onOpenAi={() => setAiWorkspaceVisible(true)} startEdit={() => setEditing(true)} recentlyAppliedKeys={recentlyAppliedKeys} />}
    {!editing && onOpenPreparation && <p>资料齐备后，可前往 <Button size="small" theme="borderless" onClick={onOpenPreparation}>故事准备</Button> 构思人物与舞台。</p>}
    <EditorDialog title={`AI 补全 / 修改卷宗 · ${project.title}`} visible={aiWorkspaceVisible} onCancel={closeReview} size="reading" footer={<div className="profile-ai-footer"><Text type="tertiary" size="small">{activeDraft ? `已选择 ${selectedFieldCount} 项修改` : '生成后在这里审核建议'}</Text><Space wrap><Button onClick={closeReview}>{t('actions.cancel')}</Button>{activeDraft && <><Button loading={aiBusy} disabled={!canSaveDraftEdit || aiBusy} onClick={handleSaveDraftEdit}>保存建议</Button><Popconfirm title="丢弃这份建议？" content="不会修改现有小说内容。" onConfirm={handleDiscardDraft} disabled={aiBusy}><Button disabled={aiBusy || !draftApi.discardAiDraft}>丢弃建议</Button></Popconfirm><Button theme="solid" type="primary" loading={aiBusy} onClick={handleApplyDraft} disabled={!canApplyDraft} title={selectedFieldCount === 0 ? '请至少采用一项修改' : undefined}>应用修改</Button></>}</Space></div>}>
      <ProjectProfileAiWorkspace applying={applying} instruction={instruction} onInstructionChange={setInstruction} intent={intent} onIntentChange={changeIntent} fieldKeys={fieldKeys} onFieldToggle={toggleField} canGenerate={canGenerate} activeDraft={activeDraft} busy={aiBusy} aiGenerating={aiGenerating} canRegenerate={canRegenerateDraft} onGenerate={() => handleGenerateProjectProfile()} onRegenerate={handleRegenerateDraft} editorState={draftEditorState} onValueChange={updateDraftValue} onDecisionChange={updateDraftDecision} drafts={aiDrafts} activeDraftId={activeDraft?.id} onSelect={setActiveDraftId} />
    </EditorDialog>
  </ModuleShell>;
}

function ProjectDossierFields() {
  return <div className="spirit-form-groups">
    {projectInfoGroups.map((group) => <section key={group.title} className="spirit-form-group">
      <Title heading={5}>{group.title}</Title>
      <div className="spirit-form-grid">
        {group.fields.map(({ key, label, long, options }) => {
          if (long) return <Form.TextArea key={key} field={key} label={label} autosize={{ minRows: 3, maxRows: 8 }} fieldStyle={{ gridColumn: '1 / -1', minWidth: 0 }} style={{ width: '100%' }} />;
          if (options) return <Form.Select key={key} field={key} label={label} style={{ width: '100%' }}>{options.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>;
          if (key === 'estimatedChapters' || key === 'wordsPerChapter') return <Form.InputNumber key={key} field={key} label={label} style={{ width: '100%' }} />;
          const rules = key === 'title' ? [{ required: true, message: t('modules.formTitleRequired') }] : undefined;
          return <Form.Input key={key} field={key} label={label} rules={rules} />;
        })}
      </div>
    </section>)}
  </div>;
}

function ProjectDossierReadOnly({
  project,
  filledItems,
  unfilledItems,
  onOpenAi,
  startEdit,
  recentlyAppliedKeys = [],
}: {
  project: Project;
  filledItems: DossierItem[];
  unfilledItems: DossierItem[];
  onOpenAi: () => void;
  startEdit: () => void;
  recentlyAppliedKeys?: string[];
}) {
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());
  const tocGroups = getDossierTocGroups(project);
  const completeness = getDossierCompleteness(project);
  const longFieldKeys = projectInfoGroups.flatMap((group) => group.fields).filter((field) => field.long).map((field) => field.key);
  const bannerKeys = new Set(tocGroups.flatMap((group) => group.items.filter((item) => item.target === 'banner').map((item) => item.key)));
  const highlightedKeys = new Set(recentlyAppliedKeys);
  const isEmpty = filledItems.length === 0;

  const setExpanded = (key: DossierItem['key'], expanded: boolean) => {
    setExpandedKeys((current) => {
      const next = new Set(current);
      if (expanded) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const renderValue = (key: DossierItem['key'], fallback = '—') => {
    const item = filledItems.find((candidate) => candidate.key === key);
    return item ? formatProjectDossierItem(item) : fallback;
  };

  return (
    <div className="spirit-dossier">
      <DossierToc groups={tocGroups} onExpandAll={() => setExpandedKeys(new Set(longFieldKeys))} onCollapseLong={() => setExpandedKeys(new Set())} />
      <div className="spirit-dossier__content">
        <div id="dossier-banner">
          <SheenCard className="spirit-dossier__banner">
            <div className="spirit-dossier__banner-top">
              <SpiritStamp>{statusLabel(project.status, project.status)}</SpiritStamp>
              <div className="spirit-dossier__completeness" aria-label={`完整度 ${completeness.filled}/20`}>
                <span className="spirit-dossier__dots" aria-hidden="true">
                  {Array.from({ length: completeness.total }, (_, index) => <i key={index} className={index < completeness.filled ? 'is-filled' : undefined} />)}
                </span>
                <span>完整度 {completeness.filled}/20</span>
              </div>
            </div>
            <div className="spirit-dossier__banner-main">
              <h2>
                <span>{project.title || '未命名小说'}</span>
                {project.subtitle ? <small className="spirit-dossier__subtitle">{project.subtitle}</small> : null}
              </h2>
              <div className="spirit-dossier__taxonomy">
                {project.genres.map(({ genre, isPrimary }) => <SpiritSealTag key={genre.id} tone={isPrimary ? 'cinnabar' : 'gold'}>{genre.name}</SpiritSealTag>)}
                {project.tags.map(({ tag }) => <SpiritSealTag key={tag.id} tone="default">{tag.name}</SpiritSealTag>)}
              </div>
            </div>
            <dl className="spirit-dossier__metadata">
              <div><dt>状态</dt><dd>{statusLabel(project.status, project.status)}</dd></div>
              <div><dt>语言</dt><dd>{renderValue('language')}</dd></div>
              <div><dt>预计章节</dt><dd>{renderValue('estimatedChapters')}</dd></div>
              <div><dt>单章字数</dt><dd>{renderValue('wordsPerChapter')}</dd></div>
            </dl>
          </SheenCard>
        </div>
        {isEmpty ? (
          <BookSpiritEmptyState compact title="卷宗尚未落笔" description="先补一条故事简介或唤起书灵生成基础草案。" action={<Button className="spirit-ai-button" onClick={onOpenAi}>唤灵补全卷宗</Button>} />
        ) : (
          <div className="spirit-dossier__groups">
            {projectInfoGroups.map((group) => {
              const tocGroup = tocGroups.find((candidate) => candidate.title === group.title);
              return (
                <section key={group.title} className="spirit-dossier__group-card">
                  <header className="spirit-dossier__group-head">
                    <h3>{group.title}</h3>
                    <span>已填 {tocGroup?.filledCount ?? 0}/{tocGroup?.total ?? group.fields.length}</span>
                  </header>
                  <div className="spirit-dossier__field-list">
                    {group.fields.filter((field) => !bannerKeys.has(field.key)).map((field) => {
                      const item = filledItems.find((candidate) => candidate.key === field.key) ?? unfilledItems.find((candidate) => candidate.key === field.key) ?? { key: field.key, label: field.label, value: project[field.key], long: field.long };
                      return <ReadingField key={field.key} id={`dossier-field-${field.key}`} label={field.label} value={item.value == null ? null : formatProjectDossierItem(item as DossierItem)} expanded={expandedKeys.has(field.key)} onExpandedChange={(expanded) => setExpanded(field.key, expanded)} highlighted={highlightedKeys.has(field.key)} emptyActions={<Button theme="borderless" size="small" onClick={startEdit}>补写</Button>} />;
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

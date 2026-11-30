import { useState } from 'react';
import { Button, Form, Modal, Notification, Popconfirm, Select, Space, Typography } from '@douyinfe/semi-ui';
import { IconDelete, IconEdit } from '@douyinfe/semi-icons';
import { t } from '../../../shared/i18n';
import { statusLabel } from '../../../shared/i18n/status';
import { useUnsavedChangesGuard } from '../../../shared/hooks/useUnsavedChangesGuard';
import { BookSpiritEmptyState, SheenCard, SpiritSealTag, SpiritStamp } from '../../../shared/ui/book-spirit';
import { ModuleShell } from '../../../shared/ui/workbench/ModuleShell';
import * as defaultDraftApi from '../../ai-drafts/api';
import { ProjectProfileAiWorkspace, aiWorkspaceFooterStyle } from '../ProjectProfileAiWorkspace';
import type { Project, UpdateProjectInput } from '../types';
import { buildProjectUpdateInput, formatProjectDossierItem, partitionProjectDossierDisplay, getFilledProjectDossierItems, getUnfilledProjectDossierItems, projectInfoGroups, type DossierItem } from './projectDossierModel';
import { useProjectProfileDrafts, type ProjectProfileDraftApi } from './useProjectProfileDrafts';

const { Title, Text, Paragraph } = Typography;
type FormApi = Parameters<NonNullable<React.ComponentProps<typeof Form>['getFormApi']>>[0];

function notifyDraft(kind: 'success' | 'warning' | 'error', message: { title: string; content?: string }) {
  Notification[kind](message);
}

export function ProjectDossier({ project, onSave, onProjectApplied, onDelete, draftApi = defaultDraftApi }: { project: Project; onSave: (input: UpdateProjectInput) => Promise<void>; onProjectApplied: () => Promise<void>; onDelete: (id: string) => void; draftApi?: ProjectProfileDraftApi }) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formApi, setFormApi] = useState<FormApi>();
  const [aiWorkspaceVisible, setAiWorkspaceVisible] = useState(false);
  const unsavedGuard = useUnsavedChangesGuard();
  const closeAiWorkspace = () => setAiWorkspaceVisible(false);
  const {
    aiIdea, setAiIdea, aiGuidance, setAiGuidance, generationParams, setGenerationParams, aiFeedback, setAiFeedback,
    selectedGenerationScopeIds, toggleGenerationScope, aiDrafts, activeDraft, setActiveDraftId,
    draftEditorState, updateDraftValue, updateDraftDecision, aiBusy, selectedFieldCount,
    canApplyDraft, canRegenerateDraft, canSaveDraftEdit, closeReview, handleSaveDraftEdit, handleDiscardDraft, handleGenerateProjectProfile, handleRegenerateDraft, handleApplyDraft,
  } = useProjectProfileDrafts({ project, visible: aiWorkspaceVisible, draftApi, onProjectApplied, onClose: closeAiWorkspace, notify: notifyDraft });

  function cancelEdit() {
    unsavedGuard.guard('project-info', () => setEditing(false));
  }

  async function handleSave() {
    if (!formApi) return;
    const values = await formApi.validate() as Record<string, unknown>;
    const input = buildProjectUpdateInput(values);
    setSaving(true);
    try {
      await onSave(input);
      unsavedGuard.resetDirty('project-info');
      setEditing(false);
    } catch (error) {
      Notification.error({ title: t('messages.updateFailed'), content: String((error as Error).message ?? error) });
    } finally {
      setSaving(false);
    }
  }

  const filledDossierItems = getFilledProjectDossierItems(project);
  const unfilledDossierItems = getUnfilledProjectDossierItems(project);

  return <ModuleShell title="小说卷宗" description="查看、补全和审核这部小说的基础卷宗。" action={!editing ? <Space><Button onClick={() => setAiWorkspaceVisible(true)}>AI 生成/补全故事雏形与基础草案</Button><Button icon={<IconEdit />} onClick={() => setEditing(true)}>{t('actions.edit')}</Button><Popconfirm title={t('projects.detail.deleteTitle')} content={t('projects.detail.deleteContent')} onConfirm={() => onDelete(project.id)}><Button icon={<IconDelete />} type="danger" theme="borderless">{t('actions.delete')}</Button></Popconfirm></Space> : <Space><Button onClick={cancelEdit}>{t('actions.cancel')}</Button><Button theme="solid" type="primary" loading={saving} onClick={handleSave}>{t('actions.save')}</Button></Space>}>
    {editing ? <Form key={project.id} initValues={project} getFormApi={setFormApi} labelPosition="top" onValueChange={() => unsavedGuard.markDirty('project-info')}><ProjectDossierFields /></Form> : <ProjectDossierReadOnly project={project} filledItems={filledDossierItems} unfilledItems={unfilledDossierItems} onOpenAi={() => setAiWorkspaceVisible(true)} />}
    <Modal title="AI 故事雏形与基础草案工作区" visible={aiWorkspaceVisible} onCancel={closeReview} width="92vw" bodyStyle={{ padding: 0, height: 'calc(88vh - 116px)', overflow: 'hidden' }} footer={<div style={aiWorkspaceFooterStyle}><Text type="tertiary" size="small">已选择 {selectedFieldCount} 个字段应用 AI 建议</Text><Space wrap><Button onClick={closeReview}>{t('actions.cancel')}</Button><Button loading={aiBusy} disabled={!canSaveDraftEdit || aiBusy} onClick={handleSaveDraftEdit}>保存编辑</Button><Popconfirm title="丢弃这个基础草案？" content="不会影响正式项目，丢弃后切换下一条待处理草案。" onConfirm={handleDiscardDraft} disabled={!activeDraft || aiBusy}><Button disabled={!activeDraft || aiBusy || !draftApi.discardAiDraft}>丢弃草稿</Button></Popconfirm><Button theme="solid" type="primary" loading={aiBusy} onClick={handleApplyDraft} disabled={!canApplyDraft} title={!activeDraft ? '请先选择基础草案' : selectedFieldCount === 0 ? '请至少采用一个字段' : undefined}>应用选中字段到项目</Button></Space></div>}>
      <ProjectProfileAiWorkspace aiIdea={aiIdea} aiGuidance={aiGuidance} aiFeedback={aiFeedback} selectedScopeIds={selectedGenerationScopeIds} activeDraft={activeDraft} generationParams={generationParams} busy={aiBusy} canRegenerate={canRegenerateDraft} onIdeaChange={setAiIdea} onGuidanceChange={setAiGuidance} onGenerationParamsChange={setGenerationParams} onFeedbackChange={setAiFeedback} onScopeToggle={toggleGenerationScope} onGenerate={handleGenerateProjectProfile} onRegenerate={handleRegenerateDraft} project={project} editorState={draftEditorState} onValueChange={updateDraftValue} onDecisionChange={updateDraftDecision} drafts={aiDrafts} activeDraftId={activeDraft?.id} onSelect={setActiveDraftId} />
    </Modal>
  </ModuleShell>;
}

function ProjectDossierFields() {
  return <div className="spirit-form-groups">
    {projectInfoGroups.map((group) => <section key={group.title} className="spirit-form-group">
      <Title heading={5}>{group.title}</Title>
      <div className="spirit-form-grid">
        {group.fields.map(({ key, label, long, options }) => {
          if (long) return <Form.TextArea key={key} field={key} label={label} autosize={{ minRows: 3, maxRows: 8 }} style={{ gridColumn: '1 / -1' }} />;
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
}: {
  project: Project;
  filledItems: DossierItem[];
  unfilledItems: DossierItem[];
  onOpenAi: () => void;
}) {
  const display = partitionProjectDossierDisplay(filledItems);
  return (
    <div className="spirit-dossier">
      <SheenCard className="spirit-dossier__banner">
        <div>
          <div className="spirit-dossier__eyebrow">
            <SpiritStamp>{statusLabel(project.status, project.status)}</SpiritStamp>
            <SpiritSealTag tone="gold">卷宗完整度 {filledItems.length}/{filledItems.length + unfilledItems.length}</SpiritSealTag>
          </div>
          {display.headline.map(item => item.key === 'title'
            ? <h2 key={item.key}>{formatProjectDossierItem(item)}</h2>
            : <p key={item.key} className="spirit-dossier__subtitle">{formatProjectDossierItem(item)}</p>)}
          <p>已填写内容完整展示；尚未填写的字段可在下方展开查看，或通过编辑补充。</p>
        </div>
      </SheenCard>
      {filledItems.length === 0 ? (
        <BookSpiritEmptyState compact title="卷宗尚未落笔" description="先补一条故事简介或唤起书灵生成基础草案。" action={<Button onClick={onOpenAi}>唤灵补全卷宗</Button>} />
      ) : (
        <>
          {display.metadata.length > 0 ? <dl className="spirit-dossier__metadata">
            {display.metadata.map(item => <div key={item.key}><dt>{item.label}</dt><dd>{formatProjectDossierItem(item)}</dd></div>)}
          </dl> : null}
          <div className="spirit-dossier__narrative">
            {display.narrative.map(item => <section key={item.key} className="spirit-dossier__reading" aria-label={item.label}>
              <h3>{item.label}</h3>
              <Paragraph>{formatProjectDossierItem(item)}</Paragraph>
            </section>)}
          </div>
        </>
      )}
      {unfilledItems.length > 0 ? <details className="spirit-dossier__missing">
        <summary>尚未填写 · {unfilledItems.length} 项（展开查看全部字段）</summary>
        <div className="spirit-dossier__missing-grid">{unfilledItems.map(item => <div key={item.key}><Text strong>{item.label}</Text><Text type="tertiary" size="small">尚未填写，可通过编辑补充</Text></div>)}</div>
      </details> : null}
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import './dossier.css';
import { Button, Form, Notification, Popconfirm, Select, Space, Typography } from '@douyinfe/semi-ui';
import { IconDelete, IconEdit } from '@douyinfe/semi-icons';
import { t } from '../../../shared/i18n';
import { statusLabel } from '../../../shared/i18n/status';
import { BookSpiritEmptyState, ReadingField, SheenCard, SpiritSealTag, SpiritStamp } from '../../../shared/ui/book-spirit';
import { publishBookSpiritContext, subscribeBookSpiritCommand } from '../../../shared/book-spirit/bookSpiritBus';
import { spiritDropAttributes } from '../../../shared/book-spirit/bookSpiritDrop';
import { ModuleShell } from '../../../shared/ui/workbench/ModuleShell';
import * as defaultDraftApi from '../../ai-drafts/api';
import { ProjectProfileAiControls, ProjectProfileAiWorkspace } from '../ProjectProfileAiWorkspace';
import { SpiritTracingSheet } from '../../../shared/ui/workbench/SpiritTracingSheet';
import type { Project, UpdateProjectInput } from '../types';
import { formatProjectDossierItem, getDossierCompleteness, getDossierTocGroups, getFilledProjectDossierItems, getUnfilledProjectDossierItems, projectInfoGroups, type DossierItem } from './projectDossierModel';
import { DossierToc } from './DossierToc';
import { useProjectProfileDrafts, type ProjectProfileDraftApi } from './useProjectProfileDrafts';
import { useDossierEditor } from './useDossierEditor';
import { DossierFieldEditor } from './DossierFieldEditor';
import { useDossierFieldSuggestion } from './useDossierFieldSuggestion';
import { DossierFieldSuggestion } from './DossierFieldSuggestion';
import { profileEditableFields } from '../profile-ai/profileAiModel';
import type { ProjectProfileDraftFieldKey } from '../projectProfileDraftReview';
import { DossierTaxonomyEditor } from './DossierTaxonomyEditor';

const { Title, Text } = Typography;

function notifyDraft(kind: 'success' | 'warning' | 'error', message: { title: string; content?: string }) {
  Notification[kind](message);
}

export function ProjectDossier({ project, onSave, onProjectApplied, onDelete, draftApi = defaultDraftApi }: { project: Project; onSave: (input: UpdateProjectInput) => Promise<void>; onProjectApplied: () => Promise<void>; onDelete: (id: string) => void; onOpenPreparation?: () => void; draftApi?: ProjectProfileDraftApi }) {
  const editor = useDossierEditor({ project, onSave });
  const suggestion = useDossierFieldSuggestion({ project, draftApi, onApplied: onProjectApplied });
  const [aiWorkspaceVisible, setAiWorkspaceVisible] = useState(false);
  const closeAiWorkspace = () => setAiWorkspaceVisible(false);
  const {
    instruction, setInstruction, intent, changeIntent, fieldKeys, toggleField, canGenerate, aiDrafts, activeDraft, setActiveDraftId,
    draftEditorState, updateDraftValue, updateDraftDecision, aiBusy, aiGenerating, applying, recentlyAppliedKeys, selectedFieldCount,
    canApplyDraft, canRegenerateDraft, canSaveDraftEdit, closeReview, handleSaveDraftEdit, handleDiscardDraft, handleGenerateProjectProfile, handleRegenerateDraft, handleApplyDraft,
  } = useProjectProfileDrafts({ project, visible: aiWorkspaceVisible, draftApi, onProjectApplied, onClose: closeAiWorkspace, notify: notifyDraft });

  const filledDossierItems = getFilledProjectDossierItems(project);
  const unfilledDossierItems = getUnfilledProjectDossierItems(project);
  const aiWorkspaceProps = {
    applying, instruction, onInstructionChange: setInstruction, intent, onIntentChange: changeIntent,
    fieldKeys, onFieldToggle: toggleField, canGenerate, activeDraft, busy: aiBusy, aiGenerating,
    canRegenerate: canRegenerateDraft, onGenerate: () => handleGenerateProjectProfile(),
    onRegenerate: handleRegenerateDraft, editorState: draftEditorState, onValueChange: updateDraftValue,
    onDecisionChange: updateDraftDecision, drafts: aiDrafts, activeDraftId: activeDraft?.id, onSelect: setActiveDraftId,
  };

  useEffect(() => {
    publishBookSpiritContext(project.id, { section: 'info' });
  }, [project.id]);

  useEffect(() => subscribeBookSpiritCommand(project.id, 'info', (command) => {
    if (command.section === 'info' && command.action === 'dossier-field') {
      if (!editor.mode && !suggestion.key && !aiWorkspaceVisible
        && profileEditableFields.some((field) => field.key === command.fieldKey)) {
        void suggestion.generate(command.fieldKey as ProjectProfileDraftFieldKey);
      }
      return;
    }
    if (command.section !== 'info' || command.action !== 'dossier-ai') return;
    if (command.intent) changeIntent(command.intent);
    if (command.draftId) setActiveDraftId(command.draftId);
    setAiWorkspaceVisible(true);
  }), [aiWorkspaceVisible, changeIntent, editor.mode, project.id, setActiveDraftId, suggestion]);

  return <ModuleShell title="小说卷宗" description="在纸面上直接改字，或进入整页执笔态整理卷宗。" action={<Space wrap>
    <Button className="spirit-ai-button" disabled={Boolean(editor.mode) || Boolean(suggestion.key)} onClick={() => setAiWorkspaceVisible(true)}>请书灵补全卷宗</Button>
    <Button icon={<IconEdit />} disabled={editor.mode === 'all' || Boolean(suggestion.key)} onClick={() => editor.start('all')}>整页执笔态</Button>
    <Popconfirm title={t('projects.detail.deleteTitle')} content={t('projects.detail.deleteContent')} onConfirm={() => onDelete(project.id)}><Button disabled={Boolean(editor.mode) || Boolean(suggestion.key)} icon={<IconDelete />} type="danger" theme="borderless">{t('actions.delete')}</Button></Popconfirm>
  </Space>}>
    <ProjectDossierReadOnly project={project} editor={editor} suggestion={suggestion} aiOpen={aiWorkspaceVisible} filledItems={filledDossierItems} unfilledItems={unfilledDossierItems} recentlyAppliedKeys={[...recentlyAppliedKeys, ...(suggestion.appliedKey ? [suggestion.appliedKey] : [])]} />
    <SpiritTracingSheet title={`AI 补全 / 修改卷宗 · ${project.title}`} projectId={project.id} contextLabel="小说卷宗 · 灵光待审"
      visible={aiWorkspaceVisible} onCancel={closeReview} streaming={aiGenerating} closeDisabled={aiBusy}
      ribbonSlot={<ProjectProfileAiControls {...aiWorkspaceProps} />}
      compareSlot={activeDraft ? <div>{profileEditableFields.map((field) => <section key={field.key}><h3>{field.label}</h3><p>{draftEditorState.currentValues[field.key] || '未填写'}</p></section>)}</div> : undefined}
      footer={<div className="profile-ai-footer"><Text type="tertiary" size="small">{activeDraft ? `已选择 ${selectedFieldCount} 项修改` : '生成后在这里审核建议'}</Text><Space wrap><Button onClick={closeReview}>{t('actions.cancel')}</Button>{activeDraft && <><Button loading={aiBusy} disabled={!canSaveDraftEdit || aiBusy} onClick={handleSaveDraftEdit}>保存建议</Button><Popconfirm title="丢弃这份建议？" content="不会修改现有小说内容。" onConfirm={handleDiscardDraft} disabled={aiBusy}><Button disabled={aiBusy || !draftApi.discardAiDraft}>丢弃建议</Button></Popconfirm><Button theme="solid" type="primary" loading={aiBusy} onClick={handleApplyDraft} disabled={!canApplyDraft} title={selectedFieldCount === 0 ? '请至少采用一项修改' : undefined}>应用修改</Button></>}</Space></div>}>
      <ProjectProfileAiWorkspace {...aiWorkspaceProps} reviewOnly />
    </SpiritTracingSheet>
  </ModuleShell>;
}

function ProjectDossierFields() {
  return <div className="spirit-form-groups">
    {projectInfoGroups.map((group) => <section key={group.title} className="spirit-form-group">
      <Title heading={5}>{group.title}</Title>
      <div className="spirit-form-grid paper-form-grid">
        {group.fields.map(({ key, label, long, options }) => {
          const fieldStyle = { gridColumn: long ? '1 / -1' : undefined, minWidth: 0 };
          if (long) return <div key={key} id={`dossier-field-${key}`} style={fieldStyle}><Form.TextArea field={key} label={label} aria-label={label} autosize={{ minRows: 3, maxRows: 8 }} style={{ width: '100%' }} /></div>;
          if (options) return <div key={key} id={`dossier-field-${key}`}><Form.Select field={key} label={label} aria-label={label} style={{ width: '100%' }}>{options.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select></div>;
          if (key === 'estimatedChapters' || key === 'wordsPerChapter') return <div key={key} id={`dossier-field-${key}`}><Form.InputNumber field={key} label={label} aria-label={label} min={0} style={{ width: '100%' }} /></div>;
          const rules = key === 'title' ? [{ required: true, message: t('modules.formTitleRequired') }] : undefined;
          return <div key={key} id={`dossier-field-${key}`}><Form.Input field={key} label={label} aria-label={label} rules={rules} /></div>;
        })}
      </div>
    </section>)}
  </div>;
}

function ProjectDossierReadOnly({
  project,
  filledItems,
  unfilledItems,
  aiOpen,
  editor,
  suggestion,
  recentlyAppliedKeys = [],
}: {
  project: Project;
  filledItems: DossierItem[];
  unfilledItems: DossierItem[];
  aiOpen: boolean;
  editor: ReturnType<typeof useDossierEditor>;
  suggestion: ReturnType<typeof useDossierFieldSuggestion>;
  recentlyAppliedKeys?: string[];
}) {
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());
  const previousMode = useRef(editor.mode);
  useEffect(() => {
    const previous = previousMode.current;
    previousMode.current = editor.mode;
    if (!previous || editor.mode) return;
    const label = projectInfoGroups.flatMap((group) => group.fields).find((field) => field.key === previous)?.label;
    const trigger = previous === 'all' ? '整页执笔态' : label;
    if (trigger) {
      const buttons = document.querySelectorAll<HTMLButtonElement>('.spirit-module-shell button');
      [...buttons].find((button) => previous === 'all' ? button.textContent?.includes(trigger) : button.getAttribute('aria-label') === `修改${trigger}` || button.getAttribute('aria-label') === `补写${trigger}`)?.focus({ preventScroll: true });
    }
  }, [editor.mode]);
  const fullEditing = editor.mode === 'all';
  const tocGroups = getDossierTocGroups(fullEditing ? { ...project, ...editor.values } as Project : project);
  const completeness = getDossierCompleteness(project);
  const longFieldKeys = projectInfoGroups.flatMap((group) => group.fields).filter((field) => field.long).map((field) => field.key);
  const longFieldKeySet = new Set<string>(longFieldKeys);
  const aiPolishFieldKeys = new Set<string>(profileEditableFields.filter((field) => !('numeric' in field && field.numeric) && longFieldKeySet.has(field.key)).map((field) => field.key));
  const aiDropFieldKeys = new Set<string>(profileEditableFields.filter((field) => !('numeric' in field && field.numeric)).map((field) => field.key));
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
  const canEdit = !suggestion.key && !editor.saving;
  const fieldDrop = (key: DossierItem['key'], label: string, empty = false) => (
    !editor.mode && !suggestion.key && !aiOpen && aiDropFieldKeys.has(key)
      ? spiritDropAttributes(project.id, 'dossier-field', `请书灵${empty ? '补写' : '润色'}「${label}」`,
        { section: 'info', action: 'dossier-field', fieldKey: key }) : {}
  );
  const fieldActions = (key: DossierItem['key'], label: string, empty = false) => <div className="spirit-dossier-field-actions paper-meta-row">
    <Button theme="borderless" size="small" disabled={!canEdit} aria-label={`${empty ? '补写' : '修改'}${label}`} onClick={() => editor.start(key)}>{key === 'title' ? '改书名' : key === 'subtitle' ? '改副标题' : empty ? '补写' : '改'}</Button>
    {aiPolishFieldKeys.has(key) && <Button theme="borderless" size="small" className="spirit-dossier-field-ai" disabled={Boolean(editor.mode) || Boolean(suggestion.key)} aria-label={`请书灵${empty ? '补写' : '润色'}${label}`} onClick={() => void suggestion.generate(key as ProjectProfileDraftFieldKey)}>✦ {empty ? '补写' : '润色'}</Button>}
  </div>;
  const renderEditor = (key: DossierItem['key']) => <DossierFieldEditor key={key} fieldKey={key} value={editor.values[key]} saving={editor.saving} error={editor.error} onChange={(value) => editor.update(key, value)} onSave={() => void editor.save()} onCancel={editor.exit} />;

  return (
    <div className="spirit-dossier paper-list">
      <DossierToc groups={tocGroups} editing={fullEditing} observationKey={editor.mode} onExpandAll={() => setExpandedKeys(new Set(longFieldKeys))} onCollapseLong={() => setExpandedKeys(new Set())} />
      <div className="spirit-dossier__content paper-list">
        {editor.mode && <div className="spirit-dossier-edit-bar paper-toolbar--center paper-meta-row">
          <div><strong>小说卷宗 · {fullEditing ? '整页执笔态' : '单项执笔'}</strong><span>{editor.dirty ? '有未保存改动，离开将提醒' : '卷宗目录保持可见，可随时对照'}</span></div>
          {fullEditing && <Button theme="solid" loading={editor.saving} disabled={editor.saving} onClick={() => void editor.save()}>保存全部改动</Button>}
          <Button disabled={editor.saving} onClick={editor.exit}>退出执笔</Button>
        </div>}
        {editor.confirming && <section className="spirit-dossier-exit-guard paper-toolbar--center paper-meta-row" role="region" aria-label="未保存修改">
          <strong>有未保存改动</strong><span>放弃后恢复原文，是否退出当前执笔？</span>
          <Button size="small" onClick={editor.stay}>继续执笔</Button><Button size="small" type="danger" onClick={editor.discard}>放弃并退出</Button>
        </section>}
        {fullEditing ? <div className="spirit-dossier__group-card spirit-dossier__edit-sheet paper-card paper-list paper-list--sections">
          {editor.error && <p role="alert" className="spirit-dossier-error">{editor.error}</p>}
          <Form key={project.id} initValues={editor.formInitialValues} labelPosition="top" onValueChange={(values) => editor.updateValues({ ...editor.values, ...Object.fromEntries(projectInfoGroups.flatMap((group) => group.fields.filter((field) => field.key in values).map((field) => [field.key, values[field.key]]))) })}><ProjectDossierFields /></Form>
          <DossierTaxonomyEditor project={project} genreIds={editor.values.genreIds as string[]} tagIds={editor.values.tagIds as string[]} onChange={editor.update} />
        </div> : <>
        <div id="dossier-banner">
          <SheenCard className="spirit-dossier__banner paper-card paper-list paper-list--sections">
            <div className="spirit-dossier__banner-top paper-toolbar--center">
              <SpiritStamp>{statusLabel(project.status, project.status)}</SpiritStamp>
              <div className="spirit-dossier__completeness" aria-label={`完整度 ${completeness.filled}/20`}>
                <span className="spirit-dossier__dots paper-list" aria-hidden="true">
                  {Array.from({ length: completeness.total }, (_, index) => <i key={index} className={index < completeness.filled ? 'is-filled' : undefined} />)}
                </span>
                <span>完整度 {completeness.filled}/20</span>
              </div>
            </div>
            <div className="spirit-dossier__banner-main paper-list">
              <div className="spirit-dossier__headline-row">
                <h2>
                  <span {...fieldDrop('title', '小说名')} onDoubleClick={() => { if (canEdit) editor.start('title'); }}>{project.title || '未命名小说'}</span>
                  {project.subtitle ? <small className="spirit-dossier__subtitle" {...fieldDrop('subtitle', '副标题')} onDoubleClick={() => { if (canEdit) editor.start('subtitle'); }}>{project.subtitle}</small> : null}
                </h2>
                <div className="spirit-dossier__headline-actions paper-meta-row">
                  {fieldActions('title', '小说名')}
                  {fieldActions('subtitle', '副标题', !project.subtitle)}
                </div>
              </div>
              <div className="spirit-dossier__taxonomy paper-meta-row">
                {project.genres.map(({ genre, isPrimary }) => <SpiritSealTag key={genre.id} tone={isPrimary ? 'cinnabar' : 'gold'}>{genre.name}</SpiritSealTag>)}
                {project.tags.map(({ tag }) => <SpiritSealTag key={tag.id} tone="default">{tag.name}</SpiritSealTag>)}
              </div>
            </div>
            <dl className="spirit-dossier__metadata">
              {(['status', 'language', 'estimatedChapters', 'wordsPerChapter'] as const).map((key) => {
                const label = projectInfoGroups.flatMap((group) => group.fields).find((field) => field.key === key)!.label;
                return <div key={key} className="spirit-dossier__meta-cell" onDoubleClick={(event) => { if (canEdit && !(event.target as HTMLElement).closest('button')) editor.start(key); }}><dt>{label}</dt><dd>{renderValue(key)}</dd>{fieldActions(key, label, project[key] == null)}</div>;
              })}
            </dl>
          </SheenCard>
        </div>
        {editor.mode && editor.mode !== 'all' && bannerKeys.has(editor.mode) && renderEditor(editor.mode)}
        {suggestion.key && bannerKeys.has(suggestion.key) && <DossierFieldSuggestion label={projectInfoGroups.flatMap((group) => group.fields).find((field) => field.key === suggestion.key)!.label} state={suggestion} />}
        {isEmpty ? (
          <BookSpiritEmptyState compact title="卷宗尚未落笔" description="先补一条故事简介或从顶部请书灵生成基础草案。" />
        ) : (
          <div className="spirit-dossier__groups paper-list">
            {projectInfoGroups.map((group) => {
              const tocGroup = tocGroups.find((candidate) => candidate.title === group.title);
              return (
                <section key={group.title} className="spirit-dossier__group-card paper-card paper-list paper-list--sections">
                  <header className="spirit-dossier__group-head paper-header">
                    <h3>{group.title}</h3>
                    <span>已填 {tocGroup?.filledCount ?? 0}/{tocGroup?.total ?? group.fields.length}</span>
                  </header>
                  <div className="spirit-dossier__field-list paper-list">
                    {group.fields.filter((field) => !bannerKeys.has(field.key)).map((field) => {
                      const item = filledItems.find((candidate) => candidate.key === field.key) ?? unfilledItems.find((candidate) => candidate.key === field.key) ?? { key: field.key, label: field.label, value: project[field.key], long: field.long };
                      return <div key={field.key} className="spirit-dossier-field" {...fieldDrop(field.key, field.label, !item.value)}>
                        {editor.mode === field.key ? renderEditor(field.key) : <>
                          {item.value != null && item.value !== '' && fieldActions(field.key, field.label)}
                          <div onDoubleClick={(event) => { if (canEdit && !(event.target as HTMLElement).closest('button')) editor.start(field.key); }}>
                            <ReadingField id={`dossier-field-${field.key}`} label={field.label} value={item.value == null ? null : formatProjectDossierItem(item as DossierItem)} expanded={expandedKeys.has(field.key)} onExpandedChange={(expanded) => setExpanded(field.key, expanded)} highlighted={highlightedKeys.has(field.key)} emptyActions={fieldActions(field.key, field.label, true)} />
                          </div>
                        </>}
                        {suggestion.key === field.key && <DossierFieldSuggestion label={field.label} state={suggestion} />}
                      </div>;
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}
        </>}
      </div>
    </div>
  );
}

import { type CSSProperties, useState } from 'react';
import './aiFolioPaper.css';
import { Button, Card, Empty, Input, Radio, Space, Tag, Typography } from '@douyinfe/semi-ui';
import { IllustrationNoContent, IllustrationNoContentDark } from '@douyinfe/semi-illustrations';
import type { GeneratedDraft } from '../ai-drafts/types';
import {
  canUseProjectProfileDraftValue,
  countSelectedProjectProfileFields,
  getProjectProfileDraftFieldStatus,
  normalizeProjectProfileGenerationScopeIds,
  projectProfileDraftFieldGroups,
  projectProfileGenerationScopeOptions,
  readProjectProfileFieldValue,
  type ProjectProfileDraftDecision,
  type ProjectProfileDraftEditorState,
  type ProjectProfileDraftField,
  type ProjectProfileDraftFieldKey,
  type ProjectProfileGenerationParams,
  type ProjectProfileGenerationScopeId,
} from './projectProfileDraftReview';
import type { Project } from './types';
import { BookSpiritRitualStage, SpiritLightCard, SpiritSealTag, SpiritStamp } from '../../shared/ui/book-spirit';

const { Title, Text, Paragraph } = Typography;

export const aiWorkspaceShellStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(300px, 0.82fr) minmax(0, 1.35fr) minmax(260px, 0.7fr)',
  gap: 'var(--spirit-section-gap)',
  height: '100%',
  minHeight: 0,
  padding: 'var(--spirit-panel-padding)',
  overflow: 'hidden',
  background: 'linear-gradient(135deg, var(--spirit-paper-2), var(--spirit-paper))',
};

export const aiWorkspaceColumnStyle: CSSProperties = {
  minWidth: 0,
  minHeight: 0,
  overflowY: 'auto',
  overflowX: 'hidden',
  border: '1px solid var(--spirit-border, var(--semi-color-border))',
  borderRadius: 'var(--spirit-radius-paper)',
  background: 'var(--spirit-paper)',
  padding: 'var(--spirit-panel-padding)',
  boxShadow: 'var(--spirit-shadow-sm)',
};

export const aiWorkspaceFooterStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: 'var(--spirit-space-3)',
  width: '100%',
};

export const aiTextareaStyle: CSSProperties = {
  width: '100%',
  minWidth: 0,
  boxSizing: 'border-box',
  border: '1px solid var(--semi-color-border)',
  borderRadius: 'var(--spirit-radius-paper)',
  padding: 'var(--spirit-space-2) var(--spirit-space-3)',
  resize: 'vertical',
  color: 'var(--semi-color-text-0)',
  background: 'var(--semi-color-bg-0)',
  overflowX: 'hidden',
  overflowWrap: 'anywhere',
};

const aiWorkspaceReviewColumnStyle: CSSProperties = {
  ...aiWorkspaceColumnStyle,
  overflowY: 'auto',
  overflowX: 'hidden',
};

const aiChangeBlockStyle: CSSProperties = {
  border: '1px solid var(--semi-color-border)',
  borderRadius: 'var(--spirit-radius-paper)',
  background: 'var(--semi-color-bg-0)',
  overflow: 'hidden',
  minWidth: 0,
};

const aiChangeBlockHeaderStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'flex-start',
  gap: 'var(--spirit-space-3)',
  padding: 'var(--spirit-space-4) var(--spirit-space-4)',
  borderBottom: '1px solid var(--semi-color-border)',
  background: 'linear-gradient(180deg, var(--semi-color-fill-0), var(--semi-color-bg-0))',
};

const aiLongDiffGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  gap: 'var(--spirit-space-3)',
  padding: 'var(--spirit-panel-padding)',
};

const aiShortDiffGridStyle: CSSProperties = {
  ...aiLongDiffGridStyle,
};

const aiDiffPanelBaseStyle: CSSProperties = {
  minWidth: 0,
  maxHeight: 220,
  overflow: 'auto',
  border: '1px solid var(--spirit-border, var(--semi-color-border))',
  borderRadius: 'var(--spirit-radius-paper)',
  padding: 'var(--spirit-space-3)',
};

const aiCurrentPaperStyle: CSSProperties = {
  ...aiDiffPanelBaseStyle,
  background: 'var(--spirit-paper-2)',
};

const aiCurrentPaperKeptStyle: CSSProperties = {
  ...aiCurrentPaperStyle,
  borderLeft: '3px solid var(--spirit-gold)',
};

const aiSuggestionPaperStyle: CSSProperties = {
  maxHeight: 220,
  overflow: 'auto',
  padding: 'var(--spirit-space-3)',
};

const aiSuggestionKeptStyle: CSSProperties = {
  ...aiSuggestionPaperStyle,
  opacity: 0.52,
  filter: 'saturate(0.42)',
};

const aiDiffTextStyle: CSSProperties = {
  margin: 'var(--spirit-space-2) 0 0',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  lineHeight: 1.7,
};

const aiEditAreaStyle: CSSProperties = {
  padding: '0 var(--spirit-space-4) var(--spirit-space-4)',
};

const aiSuggestionEditStyle: CSSProperties = {
  ...aiTextareaStyle,
  minHeight: 118,
  lineHeight: 1.6,
};

type GenerationParamFieldsProps = {
  params: ProjectProfileGenerationParams;
  onChange: (params: ProjectProfileGenerationParams) => void;
};

type GenerationScopeChoiceProps = {
  selectedIds: ProjectProfileGenerationScopeId[];
  onToggle: (id: ProjectProfileGenerationScopeId) => void;
};

type ProjectProfileDraftInputColumnProps = {
  aiIdea: string;
  aiGuidance: string;
  aiFeedback: string;
  selectedScopeIds: ProjectProfileGenerationScopeId[];
  activeDraft?: GeneratedDraft;
  generationParams: ProjectProfileGenerationParams;
  busy: boolean;
  aiGenerating?: boolean;
  canRegenerate: boolean;
  onIdeaChange: (value: string) => void;
  onGuidanceChange: (value: string) => void;
  onGenerationParamsChange: (value: ProjectProfileGenerationParams) => void;
  onFeedbackChange: (value: string) => void;
  onScopeToggle: (id: ProjectProfileGenerationScopeId) => void;
  onGenerate: () => void;
  onRegenerate: () => void;
};

type ProjectProfileDraftReviewColumnProps = {
  project: Project;
  activeDraft?: GeneratedDraft;
  editorState: ProjectProfileDraftEditorState;
  selectedScopeIds?: ProjectProfileGenerationScopeId[];
  onValueChange: (key: ProjectProfileDraftFieldKey, value: string) => void;
  onDecisionChange: (key: ProjectProfileDraftFieldKey, decision: ProjectProfileDraftDecision) => void;
};

type ProjectProfileDraftPickerProps = {
  drafts: GeneratedDraft[];
  activeDraftId?: string;
  onSelect: (draftId: string) => void;
};

type ProjectProfileAiWorkspaceProps = ProjectProfileDraftInputColumnProps & ProjectProfileDraftReviewColumnProps & ProjectProfileDraftPickerProps;

export function ProjectProfileAiWorkspace({
  aiIdea,
  aiGuidance,
  aiFeedback,
  selectedScopeIds,
  activeDraft,
  generationParams,
  busy,
  aiGenerating,
  canRegenerate,
  onIdeaChange,
  onGuidanceChange,
  onGenerationParamsChange,
  onFeedbackChange,
  onScopeToggle,
  onGenerate,
  onRegenerate,
  project,
  editorState,
  onValueChange,
  onDecisionChange,
  drafts,
  activeDraftId,
  onSelect,
}: ProjectProfileAiWorkspaceProps) {
  return <div className="ai-workspace-shell spirit-project-ai-workspace" style={aiWorkspaceShellStyle}>
    <ProjectProfileDraftInputColumn aiIdea={aiIdea} aiGuidance={aiGuidance} aiFeedback={aiFeedback} selectedScopeIds={selectedScopeIds} activeDraft={activeDraft} generationParams={generationParams} busy={busy} aiGenerating={aiGenerating} canRegenerate={canRegenerate} onIdeaChange={onIdeaChange} onGuidanceChange={onGuidanceChange} onGenerationParamsChange={onGenerationParamsChange} onFeedbackChange={onFeedbackChange} onScopeToggle={onScopeToggle} onGenerate={onGenerate} onRegenerate={onRegenerate} />
    <ProjectProfileDraftReviewColumn project={project} activeDraft={activeDraft} editorState={editorState} selectedScopeIds={selectedScopeIds} onValueChange={onValueChange} onDecisionChange={onDecisionChange} />
    <ProjectProfileDraftPicker drafts={drafts} activeDraftId={activeDraftId} onSelect={onSelect} />
  </div>;
}

export function GenerationParamFields({ params, onChange }: GenerationParamFieldsProps) {
  function update<K extends keyof ProjectProfileGenerationParams>(key: K, value: ProjectProfileGenerationParams[K]) {
    onChange({ ...params, [key]: value });
  }

  return <div style={{ width: '100%', marginTop: 'var(--spirit-space-3)' }}>
    <Text strong style={{ display: 'block', marginBottom: 'var(--spirit-space-1)' }}>生成参数</Text>
    <Text type="tertiary" size="small" style={{ display: 'block', marginBottom: 'var(--spirit-space-3)' }}>这些会作为 AI 生成的硬参考，也会写入目标篇幅、预计章节数、单章字数。</Text>
    <div className="project-generation-params">
      <label>
        <Text type="tertiary" size="small" style={{ display: 'block', marginBottom: 'var(--spirit-space-2)' }}>目标篇幅</Text>
        <Input value={params.targetLength ?? ''} placeholder="中长篇" onChange={(value) => update('targetLength', value)} />
      </label>
      <label>
        <Text type="tertiary" size="small" style={{ display: 'block', marginBottom: 'var(--spirit-space-2)' }}>预计章节数</Text>
        <Input value={String(params.estimatedChapters ?? '')} placeholder="60" onChange={(value) => update('estimatedChapters', value)} />
      </label>
      <label>
        <Text type="tertiary" size="small" style={{ display: 'block', marginBottom: 'var(--spirit-space-2)' }}>单章字数</Text>
        <Input value={String(params.wordsPerChapter ?? '')} placeholder="3000" onChange={(value) => update('wordsPerChapter', value)} />
      </label>
    </div>
  </div>;
}

export function GenerationScopeChoice({ selectedIds, onToggle }: GenerationScopeChoiceProps) {
  return <div style={{ width: '100%', marginTop: 'var(--spirit-space-3)' }}>
    <Text strong style={{ display: 'block', marginBottom: 'var(--spirit-space-1)' }}>生成范围</Text>
    <Text type="tertiary" size="small" style={{ display: 'block', marginBottom: 'var(--spirit-space-3)' }}>完整故事雏形默认必生成；其他范围只影响基础草案提炼重点，不拆分生成流程。</Text>
    <Space wrap style={{ gap: 'var(--spirit-space-2)', rowGap: 'var(--spirit-space-2)' }}>
      {projectProfileGenerationScopeOptions.map((option) => {
        const selected = selectedIds.includes(option.id);
        return <Button key={option.id} theme={selected ? 'solid' : 'light'} type={selected ? 'primary' : 'tertiary'} disabled={option.id === 'compressedStory'} onClick={() => onToggle(option.id)}>{option.label}{option.id === 'compressedStory' ? '（必生成）' : ''}</Button>;
      })}
    </Space>
    <div style={{ display: 'grid', gap: 'var(--spirit-space-1)', marginTop: 'var(--spirit-space-3)' }}>
      {projectProfileGenerationScopeOptions.map((option) => <Text key={option.id} type={selectedIds.includes(option.id) ? 'secondary' : 'tertiary'} size="small">{option.label}：{option.description}{selectedIds.includes(option.id) ? '' : '（本次未重点生成）'}</Text>)}
    </div>
  </div>;
}

export function ProjectProfileDraftInputColumn({ aiIdea, aiGuidance, aiFeedback, selectedScopeIds, activeDraft, generationParams, busy, aiGenerating = busy, canRegenerate, onIdeaChange, onGuidanceChange, onGenerationParamsChange, onFeedbackChange, onScopeToggle, onGenerate, onRegenerate }: ProjectProfileDraftInputColumnProps) {
  return <section className="spirit-project-ai-workspace__console" style={aiWorkspaceColumnStyle} aria-label="生成输入">
    <BookSpiritRitualStage active={aiGenerating} title={aiGenerating ? '书灵正在重整卷宗' : activeDraft ? '继续修订草案' : '唤灵补全卷宗'} description={activeDraft ? '这份草案仍在审核态，应用选中字段后才写入正式卷宗。' : '填写创意、范围和补充要求，生成可逐项审核的基础草案。'} />
    <div className="spirit-project-ai-workspace__console-title">
      <SpiritStamp>{activeDraft ? '修订' : '生成'}</SpiritStamp>
      <div>
        <Title heading={5} style={{ margin: '0' }}>生成控制台</Title>
        <Text type="tertiary" size="small" style={{ display: 'block', marginTop: 'var(--spirit-space-1)' }}>基于当前小说信息生成/补全故事雏形与基础草案；一次生成后在中间先审故事、再审字段。</Text>
      </div>
    </div>
    <div className="spirit-project-ai-workspace__field-stack">
      <label style={{ width: '100%' }}><Text strong style={{ display: 'block', marginBottom: 'var(--spirit-space-2)' }}>小说创意</Text><textarea value={aiIdea} onChange={(event) => onIdeaChange(event.currentTarget.value)} placeholder="例如：废土里捡到一颗会说话的星星" rows={5} aria-label="小说创意" style={aiTextareaStyle} /></label>
      <details className="spirit-project-ai-workspace__fold" open>
        <summary>生成参数与范围</summary>
        <GenerationParamFields params={generationParams} onChange={onGenerationParamsChange} />
        <GenerationScopeChoice selectedIds={selectedScopeIds} onToggle={onScopeToggle} />
      </details>
      <label style={{ width: '100%' }}><Text strong style={{ display: 'block', marginBottom: 'var(--spirit-space-2)' }}>补充要求</Text><textarea value={aiGuidance} onChange={(event) => onGuidanceChange(event.currentTarget.value)} placeholder="例如：偏轻喜剧，保留史诗感；不要超过 60 章" rows={5} aria-label="补充要求" style={aiTextareaStyle} /></label>
      <Button className="spirit-ai-button" block theme="solid" type="primary" loading={busy} onClick={onGenerate}>生成/补全故事雏形与基础草案</Button>
      {activeDraft ? <Card style={{ width: '100%', borderRadius: 'var(--spirit-radius-paper)' }} bodyStyle={{ padding: 'var(--spirit-space-3)' }}>
        <Text strong style={{ display: 'block', marginBottom: 'var(--spirit-space-2)' }}>对当前草稿的反馈</Text>
        <textarea value={aiFeedback} onChange={(event) => onFeedbackChange(event.currentTarget.value)} placeholder="例如：标题更悬疑；简介缩短；主角动机更明确" rows={4} aria-label="重生成反馈" style={aiTextareaStyle} />
        <Button style={{ marginTop: 'var(--spirit-space-3)' }} block loading={busy} disabled={!canRegenerate} title={!aiFeedback.trim() ? '请先填写反馈' : undefined} onClick={onRegenerate}>带反馈生成新草稿</Button>
      </Card> : <Text type="tertiary">生成草稿后，可在这里填写反馈并派生新版本。</Text>}
    </div>
  </section>;
}

export function ProjectProfileDraftReviewColumn({ project, activeDraft, editorState, selectedScopeIds, onValueChange, onDecisionChange }: ProjectProfileDraftReviewColumnProps) {
  const [editingKey, setEditingKey] = useState<ProjectProfileDraftFieldKey>();
  const allFields: ProjectProfileDraftField[] = projectProfileDraftFieldGroups.flatMap((group) => [...group.fields]);
  const selectedCount = countSelectedProjectProfileFields(editorState);
  const emphasizedScopeIds = normalizeProjectProfileGenerationScopeIds(selectedScopeIds);
  const emphasizedFieldKeys = new Set(projectProfileGenerationScopeOptions.filter((option) => emphasizedScopeIds.includes(option.id)).flatMap((option) => option.fieldKeys));

  function adoptAllChangedFields() {
    for (const field of allFields) {
      const status = getProjectProfileDraftFieldStatus(editorState, field.key);
      if (status !== 'unchanged' && canUseProjectProfileDraftValue(field.key, editorState.values[field.key])) onDecisionChange(field.key, 'use_ai');
    }
  }

  function skipAllFields() {
    for (const field of allFields) onDecisionChange(field.key, 'keep_current');
  }

  return <section className="spirit-project-ai-workspace__review" style={aiWorkspaceReviewColumnStyle} aria-label="变更审查">
    <div className="spirit-project-ai-workspace__review-header" style={{ position: 'sticky', top: 'calc(-1 * var(--spirit-panel-padding))', zIndex: 2, margin: 'calc(-1 * var(--spirit-panel-padding)) calc(-1 * var(--spirit-panel-padding)) var(--spirit-space-4)', padding: 'var(--spirit-panel-padding)', borderBottom: '1px solid var(--spirit-border, var(--semi-color-border))', background: 'var(--spirit-paper)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--spirit-space-3)', alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          <div className="spirit-project-ai-workspace__review-eyebrow"><SpiritSealTag tone="gold">草案审稿台</SpiritSealTag><Text type="tertiary" size="small">同一份基础草案</Text></div>
          <Title heading={4} ellipsis={{ rows: 2, showTooltip: true }} style={{ margin: 'var(--spirit-space-2) 0 0' }}>{activeDraft ? projectProfileDraftTitle(activeDraft) : '暂无基础草案'}</Title>
          <Text type="tertiary" size="small" style={{ display: 'block', marginTop: 'var(--spirit-space-1)' }}>AI 建议先停留在待审状态，只会应用你选中的字段。</Text>
        </div>
        <Space wrap style={{ gap: 'var(--spirit-space-2)' }}>
          <Tag color="blue">已选择 {selectedCount} 个</Tag>
          <Button size="small" disabled={!activeDraft} onClick={adoptAllChangedFields}>全部采用</Button>
          <Button size="small" disabled={!activeDraft} onClick={skipAllFields}>全部跳过</Button>
        </Space>
      </div>
    </div>
    {!activeDraft ? <Empty image={<IllustrationNoContent style={{ width: 120, height: 120 }} />} darkModeImage={<IllustrationNoContentDark style={{ width: 120, height: 120 }} />} title="暂无基础草案" description="下一步：在左侧填写创意或补充要求，生成同一份小说基础草案。" /> : <div style={{ display: 'grid', gap: 'var(--spirit-space-5)' }}>
      {projectProfileDraftFieldGroups.map((group) => {
        const isEmphasized = group.fields.some((field) => emphasizedFieldKeys.has(field.key));
        const isStoryGroup = group.fields.some((field) => field.key === 'compressedStory');
        return <section key={group.title} className={isStoryGroup ? 'ai-story-first-section' : undefined} style={{ display: 'grid', gap: 'var(--spirit-space-3)' }}>
        <div style={{ paddingTop: isStoryGroup ? '0' : 'var(--spirit-space-1)', borderTop: isStoryGroup ? 0 : '1px solid var(--semi-color-border)', display: 'flex', alignItems: 'center', gap: 'var(--spirit-space-2)', flexWrap: 'wrap' }}><Text strong>{isStoryGroup ? '完整故事雏形' : group.title}</Text>{isStoryGroup ? <Tag color="blue">先审故事</Tag> : null}{!isEmphasized ? <Tag color="grey">本次未重点生成</Tag> : null}</div>
        {(group.fields as readonly ProjectProfileDraftField[]).map((field) => {
          const status = getProjectProfileDraftFieldStatus(editorState, field.key);
          const isLongField = Boolean(field.long);
          const currentValue = editorState.currentValues?.[field.key] ?? readProjectProfileFieldValue(project, field.key);
          const suggestionValue = editorState.values[field.key];
          const canUseSuggestion = canUseProjectProfileDraftValue(field.key, suggestionValue);
          const isEditing = editingKey === field.key;
          const changeBlockStyle = field.key === 'compressedStory' ? { ...aiChangeBlockStyle, borderColor: 'var(--spirit-lilac)', boxShadow: '0 10px 30px var(--spirit-lilac-soft)' } : aiChangeBlockStyle;
          if (status === 'unchanged') {
            return <div key={field.key} style={{ ...changeBlockStyle, padding: 'var(--spirit-space-4)' }}>
              <Text type="tertiary">{field.label} · 与当前一致，无需处理</Text>
            </div>;
          }
          return <div key={field.key} style={changeBlockStyle}>
            <div style={aiChangeBlockHeaderStyle}>
              <div style={{ minWidth: 0 }}>
                <Space wrap style={{ gap: 'var(--spirit-space-2)', rowGap: 'var(--spirit-space-1)' }}>
                  <Text strong>{field.label}</Text>
                  <Text type="tertiary" size="small">{field.key}</Text>
                </Space>
              </div>
              <Space wrap style={{ gap: 'var(--spirit-space-2)', justifyContent: 'flex-end' }}>
                <Radio.Group type="button" value={editorState.decisions[field.key]} options={[{ label: '采用灵稿', value: 'use_ai', disabled: !canUseSuggestion }, { label: '保留原文', value: 'keep_current' }]} onChange={(event) => {
                  const decision = event.target.value as ProjectProfileDraftDecision;
                  if (decision === 'use_ai' && !canUseSuggestion) return;
                  onDecisionChange(field.key, decision);
                }} />
                <Button size="small" onClick={() => setEditingKey(isEditing ? undefined : field.key)}>{isEditing ? '完成编辑' : '编辑'}</Button>
              </Space>
            </div>
            {isLongField ? <LongChangeDiff currentValue={currentValue} suggestionValue={suggestionValue} decision={editorState.decisions[field.key]} editing={isEditing} editControl={isEditing ? <SuggestionEditControl field={field} value={suggestionValue} onValueChange={onValueChange} /> : undefined} /> : <ShortChangeDiff currentValue={currentValue} suggestionValue={suggestionValue} decision={editorState.decisions[field.key]} editing={isEditing} editControl={isEditing ? <SuggestionEditControl field={field} value={suggestionValue} onValueChange={onValueChange} /> : undefined} />}
          </div>;
        })}
      </section>;
      })}
    </div>}
  </section>;
}

export function LongChangeDiff({ currentValue, suggestionValue, decision = 'use_ai', editing = false, editControl }: { currentValue: string; suggestionValue: string; decision?: ProjectProfileDraftDecision; editing?: boolean; editControl?: JSX.Element }) {
  return <div style={aiLongDiffGridStyle}>
    <DiffPanel title="当前" tone="current" emptyText="（未填写）" value={currentValue} kept={decision === 'keep_current'} />
    <DiffPanel title="灵稿" tone="suggestion" emptyText="（未填写）" value={suggestionValue} kept={decision === 'keep_current'} editControl={editing ? editControl : undefined} />
  </div>;
}

export function ShortChangeDiff({ currentValue, suggestionValue, decision = 'use_ai', editing = false, editControl }: { currentValue: string; suggestionValue: string; decision?: ProjectProfileDraftDecision; editing?: boolean; editControl?: JSX.Element }) {
  return <div className="ai-short-diff-grid" style={aiShortDiffGridStyle}>
    <DiffPanel title="当前" tone="current" emptyText="（未填写）" value={currentValue} kept={decision === 'keep_current'} />
    <DiffPanel title="灵稿" tone="suggestion" emptyText="（未填写）" value={suggestionValue} kept={decision === 'keep_current'} editControl={editing ? editControl : undefined} />
  </div>;
}

export function DiffPanel({ title, tone, value, emptyText, kept = false, editControl }: { title: string; tone: 'current' | 'suggestion'; value: string; emptyText: string; kept?: boolean; editControl?: JSX.Element }) {
  const hasValue = value.trim().length > 0;
  if (tone === 'suggestion') {
    return <SpiritLightCard className="spirit-ai-diff-card" settled>
      <div style={kept ? aiSuggestionKeptStyle : aiSuggestionPaperStyle}>
        <Text strong size="small">{title}</Text>
        {editControl ?? <Paragraph type={hasValue ? undefined : 'tertiary'} style={aiDiffTextStyle}>{hasValue ? value : emptyText}</Paragraph>}
      </div>
    </SpiritLightCard>;
  }
  return <div style={kept ? aiCurrentPaperKeptStyle : aiCurrentPaperStyle}>
    <Text strong size="small">{title}</Text>
    <Paragraph type={hasValue ? undefined : 'tertiary'} style={aiDiffTextStyle}>{hasValue ? value : emptyText}</Paragraph>
  </div>;
}

function SuggestionEditControl({ field, value, onValueChange }: { field: ProjectProfileDraftField; value: string; onValueChange: (key: ProjectProfileDraftFieldKey, value: string) => void }) {
  return <div style={aiEditAreaStyle}>
    <label style={{ display: 'block' }}>
      <Text type="tertiary" size="small" style={{ display: 'block', marginBottom: 'var(--spirit-space-2)' }}>编辑灵稿</Text>
      {field.long ? <textarea value={value} onChange={(event) => onValueChange(field.key, event.currentTarget.value)} rows={field.key === 'compressedStory' ? 10 : 6} aria-label={`${field.label} AI 建议编辑`} style={aiSuggestionEditStyle} /> : <input value={value} inputMode={field.numeric ? 'numeric' : undefined} onChange={(event) => onValueChange(field.key, event.currentTarget.value)} aria-label={`${field.label} AI 建议编辑`} style={{ ...aiTextareaStyle, resize: 'none' }} />}
    </label>
  </div>;
}

export function ProjectProfileDraftPicker({ drafts, activeDraftId, onSelect }: ProjectProfileDraftPickerProps) {
  return <section className="spirit-project-ai-workspace__queue" style={aiWorkspaceColumnStyle} aria-label="待处理基础草案">
    <div className="spirit-project-ai-workspace__queue-head">
      <SpiritSealTag tone="default">草稿队列</SpiritSealTag>
      <Title heading={5} style={{ margin: 'var(--spirit-space-2) 0 var(--spirit-space-1)' }}>待处理基础草案</Title>
      <Text type="tertiary" size="small">保留待审核版本，方便切换、应用或丢弃。</Text>
    </div>
    {drafts.length === 0 ? <Empty image={<IllustrationNoContent style={{ width: 96, height: 96 }} />} darkModeImage={<IllustrationNoContentDark style={{ width: 96, height: 96 }} />} title="没有待处理草稿" description="下一步：生成新草稿，或应用/丢弃当前草稿后回到这里。" /> : <div style={{ display: 'grid', gap: 'var(--spirit-space-2)', width: '100%', minWidth: 0 }}>
      {drafts.map((draft) => {
        const selected = draft.id === activeDraftId;
        return <button key={draft.id} type="button" onClick={() => onSelect(draft.id)} aria-pressed={selected} style={{ width: '100%', minWidth: 0, textAlign: 'left', padding: 'var(--spirit-space-3) var(--spirit-space-3)', border: `1px solid ${selected ? 'var(--semi-color-primary)' : 'var(--semi-color-border)'}`, borderRadius: 'var(--spirit-radius-paper)', background: selected ? 'var(--semi-color-primary-light-default)' : 'var(--semi-color-bg-0)', color: 'var(--semi-color-text-0)', cursor: 'pointer', overflow: 'hidden' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--spirit-space-2)', minWidth: 0 }}>
            <Text strong ellipsis={{ showTooltip: true }} style={{ minWidth: 0, flex: 1 }}>{projectProfileDraftTitle(draft)}</Text>
          </span>
          <Text type="tertiary" size="small" style={{ display: 'block', marginTop: 'var(--spirit-space-1)' }}>{formatDate(draft.updatedAt)}</Text>
          <Text type="tertiary" size="small" ellipsis={{ rows: 3, showTooltip: true }} style={{ display: 'block', marginTop: 'var(--spirit-space-2)', lineHeight: 1.45, overflowWrap: 'anywhere' }}>{projectProfileDraftPreview(draft)}</Text>
        </button>;
      })}
    </div>}
  </section>;
}

function projectProfileDraftTitle(draft: GeneratedDraft) {
  const payload = draft.payload;
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const record = payload as Record<string, unknown>;
    const title = typeof record.title === 'string' ? record.title.trim() : '';
    if (title) return title.length > 68 ? `${title.slice(0, 68)}…` : title;
  }
  return `基础草案候选 · ${formatDate(draft.updatedAt)}`;
}

function projectProfileDraftPreview(draft: GeneratedDraft) {
  const text = (draft.textPreview || buildProjectProfileDraftPreview(draft.payload) || draft.id).replace(/\s+/g, ' ').trim();
  return text.length > 140 ? `${text.slice(0, 140)}…` : text;
}

function buildProjectProfileDraftPreview(payload: unknown) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return 'AI 生成基础草案候选';
  const record = payload as Record<string, unknown>;
  return [record.title, record.logline, record.summary].filter((value): value is string => typeof value === 'string' && value.trim().length > 0).join('｜').slice(0, 180) || 'AI 生成基础草案候选';
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' }).format(new Date(value));
}

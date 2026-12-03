import type { ReactNode } from 'react';
import { useState } from 'react';
import { Button, Checkbox, Input, Radio, Select, Space, Typography } from '@douyinfe/semi-ui';
import type { GeneratedDraft } from '../../ai-drafts/types';
import {
  canUseProjectProfileDraftValue, countSelectedProjectProfileFields, getProjectProfileDraftFieldStatus,
  projectProfileDraftFieldGroups, projectProfileGenerationScopeOptions,
  type ProjectProfileDraftDecision, type ProjectProfileDraftEditorState, type ProjectProfileDraftFieldKey,
  type ProjectProfileGenerationParams, type ProjectProfileGenerationScopeId,
} from '../projectProfileDraftReview';
import { readProfileReviewMetadata } from './profileAiModel';
import './profileAi.css';

const { Text } = Typography;

export function ProfileAiInput({ label, value, onChange, placeholder, rows = 5, disabled = false }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string; rows?: number; disabled?: boolean }) {
  return <label className="profile-ai-input"><span>{label}</span><textarea aria-label={label} value={value} onChange={(event) => onChange(event.currentTarget.value)} placeholder={placeholder} rows={rows} disabled={disabled} /></label>;
}

export function GenerationParamFields({ params, onChange }: { params: ProjectProfileGenerationParams; onChange: (value: ProjectProfileGenerationParams) => void }) {
  return <div className="project-generation-params">{([
    ['targetLength', '目标篇幅', '中长篇'], ['estimatedChapters', '预计章节数', '60'], ['wordsPerChapter', '单章字数', '3000'],
  ] as const).map(([key, label, placeholder]) => <label key={key}><span>{label}</span><Input aria-label={label} value={String(params[key] ?? '')} placeholder={placeholder} onChange={(value) => onChange({ ...params, [key]: value })} /></label>)}</div>;
}

export function GenerationScopeChoice({ selectedIds, onToggle }: { selectedIds: ProjectProfileGenerationScopeId[]; onToggle: (id: ProjectProfileGenerationScopeId) => void }) {
  return <div className="profile-ai-scopes"><Text type="tertiary" size="small">选择新书方案重点，完整故事雏形会一并生成。</Text><Space wrap>{projectProfileGenerationScopeOptions.filter((option) => option.id !== 'compressedStory').map((option) => <Checkbox key={option.id} checked={selectedIds.includes(option.id)} onChange={() => onToggle(option.id)}>{option.label}</Checkbox>)}</Space></div>;
}

type ReviewProps = {
  disabled?: boolean;
  mode?: 'create' | 'revise';
  project?: unknown;
  activeDraft?: GeneratedDraft;
  editorState: ProjectProfileDraftEditorState;
  selectedScopeIds?: ProjectProfileGenerationScopeId[];
  onValueChange: (key: ProjectProfileDraftFieldKey, value: string) => void;
  onDecisionChange: (key: ProjectProfileDraftFieldKey, decision: ProjectProfileDraftDecision) => void;
};

export function ProjectProfileDraftReviewColumn({ mode = 'revise', activeDraft, editorState, onValueChange, onDecisionChange, disabled = false }: ReviewProps) {
  const [editingKey, setEditingKey] = useState<ProjectProfileDraftFieldKey>();
  const metadata = readProfileReviewMetadata(activeDraft);
  const payload = activeDraft?.payload && typeof activeDraft.payload === 'object' ? activeDraft.payload as Record<string, unknown> : {};
  const visibleFields = projectProfileDraftFieldGroups.flatMap((group) => [...group.fields]).filter((field) => Object.prototype.hasOwnProperty.call(payload, field.key) || mode === 'create' && field.key === 'title');
  const selectedCount = countSelectedProjectProfileFields(editorState);
  const canAdopt = (key: ProjectProfileDraftFieldKey) => canUseProjectProfileDraftValue(key, editorState.values[key]) || Boolean(editorState.clearFieldKeys?.includes(key) && !editorState.values[key].trim());
  const title = mode === 'create' ? '新书方案' : metadata.intent === 'reimagine' ? '故事重构建议' : '修改建议';
  if (!activeDraft) return <section className="profile-ai-review spirit-project-ai-workspace__review" aria-label={title}>
    <div className="profile-ai-empty"><h3>{mode === 'create' ? '从一个故事想法开始' : '写下这次想调整的内容'}</h3><p>{mode === 'create' ? '生成后在这里阅读和编辑新书方案，再确认创建。' : '选择作用字段并生成建议，原有小说内容会保留到你确认应用。'}</p></div>
  </section>;
  return <section className="profile-ai-review spirit-project-ai-workspace__review" aria-label={title}>
    <header className="profile-ai-review-head spirit-project-ai-workspace__review-header">
      <div><h3>{title}</h3><Text type="tertiary" size="small">{mode === 'create' ? '阅读方案，选择想用于新书的内容。' : '以生成时的档案为参考，只应用你选中的修改。'}</Text></div>
      {visibleFields.length > 0 && <Space wrap><Text size="small">已选择 {selectedCount} 项</Text><Button size="small" disabled={disabled} onClick={() => visibleFields.forEach((field) => canAdopt(field.key) && onDecisionChange(field.key, 'use_ai'))}>全部采用</Button><Button size="small" disabled={disabled} onClick={() => visibleFields.forEach((field) => onDecisionChange(field.key, 'keep_current'))}>全部跳过</Button></Space>}
    </header>
    <div className="profile-ai-review-body">
      {metadata.note && <p className="profile-ai-note">{metadata.note}</p>}
      {metadata.question && <div className="profile-ai-question"><Text strong>需要你补充</Text><p>{metadata.question}</p><Text type="tertiary" size="small">在左侧补充要求后重新生成建议。</Text></div>}
      {visibleFields.map((field) => {
        const status = getProjectProfileDraftFieldStatus(editorState, field.key);
        const value = editorState.values[field.key];
        const editing = editingKey === field.key || mode === 'create' && field.key === 'title' && !value.trim();
        const selected = editorState.decisions[field.key] === 'use_ai';
        const editControl = editing ? <ProfileAiInput disabled={disabled} label={`${field.label} AI 建议编辑`} value={value} onChange={(next) => onValueChange(field.key, next)} rows={'long' in field && field.long ? 6 : 2} /> : undefined;
        if (mode === 'revise' && status === 'unchanged') return <div key={field.key} className="profile-ai-unchanged">{field.label} · 与当前一致，无需处理</div>;
        return <article key={field.key} className={`profile-ai-field${field.key === 'compressedStory' ? ' ai-story-first-section' : ''}`}>
          <header><Text strong>{field.label}</Text><Space wrap>
            {mode === 'create'
              ? <Checkbox checked={selected} disabled={disabled || !canUseProjectProfileDraftValue(field.key, value)} onChange={(event) => onDecisionChange(field.key, event.target.checked ? 'use_ai' : 'keep_current')}>采用</Checkbox>
              : <Radio.Group disabled={disabled} type="button" value={editorState.decisions[field.key]} options={[{ label: '采用灵稿', value: 'use_ai', disabled: !canAdopt(field.key) }, { label: '保留原文', value: 'keep_current' }]} onChange={(event) => {
                const decision = event.target.value as ProjectProfileDraftDecision;
                if (decision === 'use_ai' && !canAdopt(field.key)) return;
                if (decision === editorState.decisions[field.key]) return;
                onDecisionChange(field.key, decision);
              }} />}
            <Button size="small" disabled={disabled} onClick={() => setEditingKey(editing ? undefined : field.key)}>{editing ? '完成编辑' : '编辑'}</Button>
          </Space></header>
          {mode === 'create' ? <div className="profile-ai-proposal">{editControl ?? <p>{value || '未提供内容'}</p>}</div>
            : <div className="profile-ai-diff"><DiffPanel title="当前" value={editorState.currentValues[field.key]} /><DiffPanel title="建议" value={!value.trim() && editorState.clearFieldKeys?.includes(field.key) ? '清空此项内容' : value} editControl={editControl} /></div>}
        </article>;
      })}
    </div>
  </section>;
}

function DiffPanel({ title, value, editControl }: { title: string; value: string; editControl?: ReactNode }) {
  return <div className="profile-ai-diff-panel"><Text type="tertiary" size="small">{title}</Text>{editControl ?? <p>{value || '未填写'}</p>}</div>;
}

export function ProjectProfileDraftPicker({ drafts, activeDraftId, onSelect, disabled = false }: { drafts: GeneratedDraft[]; activeDraftId?: string; onSelect: (id: string) => void; disabled?: boolean }) {
  if (!drafts.length) return null;
  return <div className="profile-ai-picker"><Text size="small">待处理建议 · {drafts.length}</Text><Select disabled={disabled} aria-label="切换待处理建议" value={activeDraftId} onChange={(id) => onSelect(id as string)} style={{ minWidth: 0, width: '100%' }}>{drafts.map((draft, index) => <Select.Option value={draft.id} key={draft.id}>{index + 1}. {readProfileReviewMetadata(draft).question ? '待补充' : '修改建议'} · {draft.textPreview?.slice(0, 36) || '待审核'}</Select.Option>)}</Select></div>;
}

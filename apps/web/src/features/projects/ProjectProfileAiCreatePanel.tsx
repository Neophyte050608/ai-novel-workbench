import type { ReactNode } from 'react';
import { Button, Typography } from '@douyinfe/semi-ui';
import type { GeneratedDraft } from '../ai-drafts/types';
import {
  type ProjectProfileDraftDecision,
  type ProjectProfileDraftEditorState,
  type ProjectProfileDraftFieldKey,
  type ProjectProfileGenerationParams,
  type ProjectProfileGenerationScopeId,
} from './projectProfileDraftReview';
import type { Project } from './types';
import { aiTextareaStyle, aiWorkspaceColumnStyle, GenerationParamFields, GenerationScopeChoice, ProjectProfileDraftReviewColumn } from './ProjectProfileAiWorkspace';

const { Title, Text } = Typography;

type ProjectProfileAiCreatePanelProps = {
  aiIdea: string;
  aiGuidance: string;
  generationParams: ProjectProfileGenerationParams;
  selectedScopeIds: ProjectProfileGenerationScopeId[];
  busy: boolean;
  creating: boolean;
  selectedFieldCount: number;
  candidate?: GeneratedDraft;
  candidateTitle: string;
  canCreateCandidate: boolean;
  emptyProject: Project;
  editorState: ProjectProfileDraftEditorState;
  taxonomyControls: ReactNode;
  onIdeaChange: (value: string) => void;
  onGuidanceChange: (value: string) => void;
  onGenerationParamsChange: (value: ProjectProfileGenerationParams) => void;
  onScopeToggle: (id: ProjectProfileGenerationScopeId) => void;
  onGenerate: () => void;
  onCreate: () => void;
  onDraftValueChange: (key: ProjectProfileDraftFieldKey, value: string) => void;
  onDraftDecisionChange: (key: ProjectProfileDraftFieldKey, decision: ProjectProfileDraftDecision) => void;
};

export function ProjectProfileAiCreatePanel({
  aiIdea,
  aiGuidance,
  generationParams,
  selectedScopeIds,
  busy,
  creating,
  selectedFieldCount,
  candidate,
  candidateTitle,
  canCreateCandidate,
  emptyProject,
  editorState,
  taxonomyControls,
  onIdeaChange,
  onGuidanceChange,
  onGenerationParamsChange,
  onScopeToggle,
  onGenerate,
  onCreate,
  onDraftValueChange,
  onDraftDecisionChange,
}: ProjectProfileAiCreatePanelProps) {
  return <div className="ai-create-workspace">
    <section style={aiWorkspaceColumnStyle} aria-label="AI 新建小说输入">
      <Title heading={5} style={{ margin: '0 0 10px' }}>生成输入</Title>
      <Text type="tertiary" size="small" style={{ display: 'block', marginBottom: 12 }}>AI 会先生成完整故事雏形，再提炼小说基础草案；一次生成后在右侧先审故事、再审字段。</Text>
      <label style={{ width: '100%' }}><Text strong style={{ display: 'block', marginBottom: 6 }}>小说创意</Text><textarea value={aiIdea} onChange={(event) => onIdeaChange(event.currentTarget.value)} placeholder="例如：废土里捡到一颗会说话的星星" rows={7} aria-label="小说创意" style={aiTextareaStyle} /></label>
      <GenerationParamFields params={generationParams} onChange={onGenerationParamsChange} />
      <GenerationScopeChoice selectedIds={selectedScopeIds} onToggle={onScopeToggle} />
      <label style={{ width: '100%' }}><Text strong style={{ display: 'block', margin: '12px 0 6px' }}>补充要求</Text><textarea value={aiGuidance} onChange={(event) => onGuidanceChange(event.currentTarget.value)} placeholder="例如：偏轻喜剧，保留史诗感；不要超过 60 章" rows={6} aria-label="补充要求" style={aiTextareaStyle} /></label>
      <Button className="spirit-ai-button" block theme="solid" type="primary" loading={busy} onClick={onGenerate} style={{ marginTop: 12 }}>生成故事雏形与基础草案</Button>
      <div style={{ marginTop: 18 }}>{taxonomyControls}</div>
    </section>
    <section className="ai-create-review-pane">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', padding: '10px 12px', border: '1px solid var(--semi-color-border)', borderRadius: 'var(--spirit-radius-paper)', background: 'var(--semi-color-bg-0)' }}>
        <div><Text strong>同一份基础草案审查</Text><Text type="tertiary" size="small" style={{ display: 'block' }}>已选择 {selectedFieldCount} 个 AI 字段；创建后进入小说信息页。</Text></div>
        <Button theme="solid" type="primary" loading={creating} disabled={!canCreateCandidate} title={!candidate ? '请先生成基础草案' : !candidateTitle ? '请先生成或填写小说标题' : undefined} onClick={onCreate}>确认创建小说</Button>
      </div>
      <ProjectProfileDraftReviewColumn project={emptyProject} activeDraft={candidate} editorState={editorState} selectedScopeIds={selectedScopeIds} onValueChange={onDraftValueChange} onDecisionChange={onDraftDecisionChange} />
    </section>
  </div>;
}

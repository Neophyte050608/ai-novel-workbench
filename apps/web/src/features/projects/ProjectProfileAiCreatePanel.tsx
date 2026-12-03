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
import { ProfileAiInput, GenerationParamFields, GenerationScopeChoice, ProjectProfileDraftReviewColumn } from './profile-ai/ProfileAiParts';

const { Title, Text } = Typography;

type ProjectProfileAiCreatePanelProps = {
  aiIdea: string;
  aiGuidance: string;
  generationParams: ProjectProfileGenerationParams;
  selectedScopeIds: ProjectProfileGenerationScopeId[];
  busy: boolean;
  creating: boolean;
  candidate?: GeneratedDraft;
  candidateTitle: string;
  canCreateCandidate: boolean;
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
  candidate,
  candidateTitle,
  canCreateCandidate,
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
  return <div className="ai-create-workspace profile-ai-layout">
    <section className="profile-ai-console" aria-label="AI 新建小说输入">
      <Title heading={5} style={{ margin: 0 }}>构思新书</Title>
      <Text type="tertiary" size="small">从故事想法生成初始方案，阅读、编辑后再创建小说。</Text>
      <ProfileAiInput label="故事想法" value={aiIdea} onChange={onIdeaChange} placeholder="例如：废土里捡到一颗会说话的星星" rows={6} />
      <ProfileAiInput label="补充要求" value={aiGuidance} onChange={onGuidanceChange} placeholder="例如：偏轻喜剧，保留史诗感；主角通过自己的选择改变结局。" rows={3} />
      <details><summary>篇幅与方案重点</summary><GenerationParamFields params={generationParams} onChange={onGenerationParamsChange} /><GenerationScopeChoice selectedIds={selectedScopeIds} onToggle={onScopeToggle} /></details>
      <Button className="spirit-ai-button" block theme="solid" type="primary" loading={busy} onClick={onGenerate}>生成新书方案</Button>
      <details><summary>类型与标签</summary>{taxonomyControls}</details>
    </section>
    <section className="ai-create-review-pane">
      <ProjectProfileDraftReviewColumn mode="create" activeDraft={candidate} editorState={editorState} onValueChange={onDraftValueChange} onDecisionChange={onDraftDecisionChange} />
      <div className="profile-ai-create-action"><Button theme="solid" type="primary" loading={creating} disabled={!canCreateCandidate} title={!candidate ? '请先生成新书方案' : !candidateTitle ? '请先填写小说标题' : undefined} onClick={onCreate}>确认创建小说</Button></div>
    </section>
  </div>;
}

import type { ReactNode } from 'react';
import { Button, Typography } from '@douyinfe/semi-ui';
import type { GeneratedDraft } from '../ai-drafts/types';
import type { GenerationProgress } from '../ai-drafts/types';
import { StreamingPreview } from '../../shared/ui/workbench/StreamingPreview';
import { GenerationStatus } from '../../shared/ui/workbench/GenerationStatus';
import { projectProfileDraftFieldGroups } from './projectProfileDraftReview';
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
  generationError?: string;
  streamProgress?: GenerationProgress;
  streamStarting?: boolean;
  streamConnecting?: boolean;
  streamingPayload?: Record<string, unknown>;
  onStop?: () => void | Promise<void>;
  streamStopping?: boolean;
  onReturnToCandidate?: () => void;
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
  generationError,
  streamProgress, streamStarting, streamConnecting, streamingPayload, onStop, streamStopping, onReturnToCandidate,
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
      <ProfileAiInput disabled={busy} label="故事想法" value={aiIdea} onChange={onIdeaChange} placeholder="例如：废土里捡到一颗会说话的星星" rows={6} />
      <ProfileAiInput disabled={busy} label="补充要求" value={aiGuidance} onChange={onGuidanceChange} placeholder="例如：偏轻喜剧，保留史诗感；主角通过自己的选择改变结局。" rows={3} />
      <details><summary>篇幅与方案重点</summary><GenerationParamFields disabled={busy} params={generationParams} onChange={onGenerationParamsChange} /><GenerationScopeChoice disabled={busy} selectedIds={selectedScopeIds} onToggle={onScopeToggle} /></details>
      <Button className="spirit-ai-button" block theme="solid" type="primary" loading={busy} disabled={busy} onClick={onGenerate}>生成新书方案</Button>
      {generationError && !streamProgress && !streamStarting && <div role="alert" className="profile-ai-generation-error">{generationError}</div>}
      <details><summary>类型与标签</summary>{taxonomyControls}</details>
    </section>
    <section className="ai-create-review-pane">
      {streamProgress || streamStarting
        ? <StreamingPreview title="新书方案" status={streamProgress?.status ?? 'pending'} startedAt={streamProgress?.startedAt}
          taskId={streamProgress?.taskId} hasText={Boolean(streamProgress?.text)} connecting={streamConnecting}
          error={generationError} onStop={streamProgress && busy ? onStop : undefined} stopping={streamStopping}
          onReturn={onReturnToCandidate} returnLabel={candidate ? '返回方案审阅' : '返回构思'}
          sources={[
            ...(aiIdea.trim() ? [{ id: 'idea', name: '故事想法', kind: '创作输入', note: aiIdea }] : []),
            ...(aiGuidance.trim() ? [{ id: 'guidance', name: '补充要求', kind: '创作输入', note: aiGuidance }] : []),
          ]} sourceDescription="依据你填写的故事想法与补充要求构思，生成后由你审阅。"
          groups={projectProfileDraftFieldGroups.map((group) => ({
            title: group.title,
            fields: group.fields.filter((field) => typeof streamingPayload?.[field.key] === 'string' || typeof streamingPayload?.[field.key] === 'number')
              .map((field) => ({ label: field.label, value: String(streamingPayload?.[field.key]) })),
          })).filter((group) => group.fields.length)} />
        : <div className="ai-create-result">
          {candidate && !busy && <GenerationStatus title="新书方案" status="succeeded" hasText />}
          {busy && !creating && <GenerationStatus title="新书方案" status="running" hasText={false} />}
          <ProjectProfileDraftReviewColumn disabled={busy} mode="create" activeDraft={candidate} editorState={editorState} onValueChange={onDraftValueChange} onDecisionChange={onDraftDecisionChange} />
        </div>}
      {candidate && streamProgress && streamProgress.status !== 'succeeded' && <details className="profile-ai-previous"><summary>上一版方案</summary>
        <ProjectProfileDraftReviewColumn disabled={busy} mode="create" activeDraft={candidate} editorState={editorState} onValueChange={onDraftValueChange} onDecisionChange={onDraftDecisionChange} />
      </details>}
      <div className="profile-ai-create-action"><Button theme="solid" type="primary" loading={creating} disabled={!canCreateCandidate} title={!candidate ? '请先生成新书方案' : !candidateTitle ? '请先填写小说标题' : undefined} onClick={onCreate}>确认创建小说</Button></div>
    </section>
  </div>;
}

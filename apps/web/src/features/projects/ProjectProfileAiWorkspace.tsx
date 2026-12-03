import { Button, Checkbox, Space, Typography } from '@douyinfe/semi-ui';
import type { GeneratedDraft } from '../ai-drafts/types';
import type { ProjectProfileDraftDecision, ProjectProfileDraftEditorState, ProjectProfileDraftFieldKey } from './projectProfileDraftReview';
import { ProfileAiInput, ProjectProfileDraftPicker, ProjectProfileDraftReviewColumn } from './profile-ai/ProfileAiParts';
import { profileEditableFields, readProfileReviewMetadata, type ProfileIntent } from './profile-ai/profileAiModel';
export { ProjectProfileDraftReviewColumn } from './profile-ai/ProfileAiParts';

const { Text } = Typography;
type Props = {
  instruction: string; onInstructionChange: (value: string) => void;
  fieldKeys: ProjectProfileDraftFieldKey[]; onFieldToggle: (key: ProjectProfileDraftFieldKey) => void;
  intent: ProfileIntent; onIntentChange: (intent: ProfileIntent) => void;
  busy: boolean; aiGenerating: boolean; canGenerate: boolean;
  applying: boolean;
  onGenerate: () => void; onRegenerate: () => void; canRegenerate: boolean;
  activeDraft?: GeneratedDraft; editorState: ProjectProfileDraftEditorState;
  onValueChange: (key: ProjectProfileDraftFieldKey, value: string) => void;
  onDecisionChange: (key: ProjectProfileDraftFieldKey, decision: ProjectProfileDraftDecision) => void;
  drafts: GeneratedDraft[]; activeDraftId?: string; onSelect: (id: string) => void;
};

export function ProjectProfileAiWorkspace(props: Props) {
  const question = readProfileReviewMetadata(props.activeDraft).question;
  return <div className="profile-ai-layout spirit-project-ai-workspace">
    <section className="profile-ai-console spirit-project-ai-workspace__console">
      <h3>{props.intent === 'reimagine' ? '重新构思故事' : '这次想调整什么？'}</h3>
      <Text type="tertiary" size="small">{props.intent === 'reimagine' ? '提出主线替代方案，审核后才修改档案。现有章节与场景保持原样。' : '在当前小说的基础上，补全或修改你指定的内容。'}</Text>
      <ProfileAiInput label="修改要求" value={props.instruction} onChange={props.onInstructionChange} placeholder="例如：把简介缩短到 150 字，突出灯塔失踪案的悬疑感，不透露结局。" rows={6} />
      <div><Text strong>作用于</Text><Space wrap style={{ marginTop: 'var(--spirit-space-2)' }}>{profileEditableFields.map((field) => <Checkbox key={field.key} checked={props.fieldKeys.includes(field.key)} onChange={() => props.onFieldToggle(field.key)} disabled={props.intent === 'reimagine' && field.key === 'mainPlot'}>{field.label}</Checkbox>)}</Space></div>
      <Button className="spirit-ai-button" block theme="solid" type="primary" loading={props.aiGenerating} disabled={props.busy || !props.canGenerate} onClick={props.onGenerate}>{question ? '回复问题并生成建议' : props.intent === 'reimagine' ? '生成故事重构建议' : '生成修改建议'}</Button>
      {props.activeDraft && !question && <Button disabled={props.busy || !props.canRegenerate} onClick={props.onRegenerate}>按要求调整当前建议</Button>}
      <details><summary>更多操作</summary><Button theme="borderless" onClick={() => props.onIntentChange(props.intent === 'revise' ? 'reimagine' : 'revise')}>{props.intent === 'revise' ? '重新构思故事' : '返回指定内容修改'}</Button></details>
      <ProjectProfileDraftPicker disabled={props.busy} drafts={props.drafts} activeDraftId={props.activeDraftId} onSelect={props.onSelect} />
    </section>
    <ProjectProfileDraftReviewColumn disabled={props.applying} activeDraft={props.activeDraft} editorState={props.editorState} onValueChange={props.onValueChange} onDecisionChange={props.onDecisionChange} />
  </div>;
}

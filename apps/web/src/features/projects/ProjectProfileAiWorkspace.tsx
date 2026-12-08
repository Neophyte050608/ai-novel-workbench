import { Button, Checkbox, Space } from '@douyinfe/semi-ui';
import type { GeneratedDraft } from '../ai-drafts/types';
import type { ProjectProfileDraftDecision, ProjectProfileDraftEditorState, ProjectProfileDraftFieldKey } from './projectProfileDraftReview';
import { ProfileAiInput, ProjectProfileDraftPicker, ProjectProfileDraftReviewColumn } from './profile-ai/ProfileAiParts';
import { profileEditableFields, readProfileReviewMetadata, type ProfileIntent } from './profile-ai/profileAiModel';
export { ProjectProfileDraftReviewColumn } from './profile-ai/ProfileAiParts';

type Props = {
  reviewOnly?: boolean;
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
  return <div className="spirit-project-ai-workspace">
    {!props.reviewOnly && <ProjectProfileAiControls {...props} />}
    <ProjectProfileDraftReviewColumn showOriginal={false} disabled={props.applying} activeDraft={props.activeDraft} editorState={props.editorState} onValueChange={props.onValueChange} onDecisionChange={props.onDecisionChange} />
  </div>;
}

export function ProjectProfileAiControls(props: Props) {
  const question = readProfileReviewMetadata(props.activeDraft).question;
  return <div className="spirit-project-ai-workspace__ribbon" style={{ gap: 'var(--spirit-space-2)' }}>
    <section className="profile-ai-console spirit-project-ai-workspace__console">
      <ProfileAiInput label="修改要求" value={props.instruction} onChange={props.onInstructionChange} placeholder="交代修改方向…" rows={1} />
      <details><summary>作用于 · {props.fieldKeys.length} 项</summary><Space wrap>{profileEditableFields.map((field) => <Checkbox key={field.key} checked={props.fieldKeys.includes(field.key)} onChange={() => props.onFieldToggle(field.key)} disabled={props.intent === 'reimagine' && field.key === 'mainPlot'}>{field.label}</Checkbox>)}</Space></details>
      <Button className="spirit-ai-button" size="small" theme="solid" type="primary" loading={props.aiGenerating} disabled={props.busy || !props.canGenerate} onClick={props.onGenerate}>{question ? '回复问题并生成建议' : props.intent === 'reimagine' ? '生成故事重构建议' : '生成修改建议'}</Button>
      {props.activeDraft && !question && <Button disabled={props.busy || !props.canRegenerate} onClick={props.onRegenerate}>按要求调整当前建议</Button>}
      <details><summary>更多操作</summary><Button theme="borderless" onClick={() => props.onIntentChange(props.intent === 'revise' ? 'reimagine' : 'revise')}>{props.intent === 'revise' ? '重新构思故事' : '返回指定内容修改'}</Button></details>
      <ProjectProfileDraftPicker disabled={props.busy} drafts={props.drafts} activeDraftId={props.activeDraftId} onSelect={props.onSelect} />
    </section>
  </div>;
}

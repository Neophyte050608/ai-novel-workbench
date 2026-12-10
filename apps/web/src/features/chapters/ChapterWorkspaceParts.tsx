import type { ReactNode, ComponentProps } from 'react';
import { Button, Form, Select, Typography } from '@douyinfe/semi-ui';
import { EditorDialog } from '../../shared/ui/workbench/EditorDialog';
import type { Chapter } from './types';
import type { Scene } from './sceneTypes';
import type { SemiFormApi } from '../../shared/ui/forms/formTypes';
import { statusOptions } from '../../shared/i18n/status';
import { fieldLabelStyle, textareaStyle } from './chapterDisplay';
import { ChapterSceneAiDialog } from './ChapterSceneAiDialog';
import { ChapterSceneBodyRecapDialog } from './ChapterSceneBodyRecapDialog';
import { ChapterChapterAiDialog } from './ChapterChapterAiDialog';
import { AiDraftPanel } from './ChapterContextPanel';
import type { EditingAiDraftState } from './writingModels';
import type { useUnsavedChangesGuard } from '../../shared/hooks/useUnsavedChangesGuard';
import { SpiritPrimaryButton } from '../../shared/ui/book-spirit';
import { IconPlus } from '@douyinfe/semi-icons';

const { Text } = Typography;

export type SelectOption = { label: string; value: string };

export function SheetFooter({ onCancel, onSave, saving }: { onCancel: () => void; onSave: () => void; saving: boolean }) {
  return <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}><Button onClick={onCancel}>取消</Button><Button theme="solid" type="primary" loading={saving} onClick={onSave}>保存</Button></div>;
}

export function EmptyState({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return <div style={{ padding: 24, textAlign: 'center', border: '1px dashed var(--semi-color-border)', borderRadius: 'var(--spirit-radius-paper)' }}><Text strong>{title}</Text><Text type="tertiary" style={{ display: 'block', margin: '8px 0 12px' }}>{description}</Text>{action}</div>;
}

export function InfoTag({ label, value }: { label: string; value: unknown }) {
  return <span className="spirit-info-tag paper-list--fields"><Text type={value ? undefined : 'tertiary'}>{label}：{value ? String(value) : '未填写'}</Text></span>;
}

export function ChapterWorkspaceHero({ disabled, actionLabel, onAi, onCreate }: {
  disabled: boolean; actionLabel: string; onAi: () => void; onCreate: () => void;
}) {
  return <>
    <section className="spirit-module-head spirit-chapter-hero">
      <div className="spirit-module-head__copy paper-list">
        <span className="spirit-module-head__kicker paper-section-title">执笔创作</span>
        <Typography.Title heading={3} className="spirit-module-head__title paper-section-title" style={{ margin: 0 }}>章节执笔</Typography.Title>
        <Text type="tertiary" className="spirit-module-head__description paper-meta-row--label">选择章节或检索全书场景，整理计划、撰写正文，再补齐摘要和交接，装配成完整章节。</Text>
      </div>
      <div className="spirit-module-head__actions paper-toolbar--center paper-meta-row">
        <Button className="spirit-ai-button" disabled={disabled} onClick={onAi}>请书灵{actionLabel}</Button>
        <SpiritPrimaryButton icon={<IconPlus />} onClick={onCreate}>新增章节</SpiritPrimaryButton>
      </div>
    </section>
    <div className="spirit-module-note">章节旁四个小点依次表示「场景正文 / 摘要 / 交接 / 当前正文」。悬停查看详情，书灵旁注会提示尚需补全的内容。</div>
  </>;
}

export type ChapterModal =
  | { kind: 'chapter'; state: { mode: 'create' } | { mode: 'edit'; chapter: Chapter } }
  | { kind: 'scene'; state: { mode: 'create'; chapterId: string } | { mode: 'edit'; chapterId: string; scene: Scene } }
  | { kind: 'sceneAi'; mode: ComponentProps<typeof ChapterSceneAiDialog>['mode'] }
  | { kind: 'recap'; request: ComponentProps<typeof ChapterSceneBodyRecapDialog>['request'] }
  | { kind: 'chapterAi'; mode: ComponentProps<typeof ChapterChapterAiDialog>['mode'] }
  | { kind: 'drafts' }
  | { kind: 'draftEdit'; state: EditingAiDraftState };

export function ChapterMetadataDialog({ modal, onClose, saving, onSave, setFormApi, orderIndex, characters, locations, onDirty }: {
  modal?: Extract<ChapterModal, { kind: 'chapter' | 'scene' }>;
  onClose: () => void; saving: boolean; onSave: () => void; setFormApi: (api: SemiFormApi) => void;
  orderIndex: number; characters: SelectOption[]; locations: SelectOption[]; onDirty: () => void;
}) {
  if (!modal) return null;
  const state = modal.state;
  const isChapter = modal.kind === 'chapter';
  const item = state.mode === 'edit' ? ('chapter' in state ? state.chapter : state.scene) : undefined;
  const options = statusOptions(isChapter ? ['draft', 'generating', 'reviewing', 'done', 'archived'] as const : ['planned', 'writing', 'reviewing', 'done'] as const);
  return <EditorDialog visible title={isChapter ? state.mode === 'create' ? '新增章节' : '编辑章节' : state.mode === 'create' ? '新增本章场景' : '编辑场景基础信息'}
    size="standard" onCancel={onClose} footer={<SheetFooter onCancel={onClose} onSave={onSave} saving={saving} />}>
    <Form disabled={saving} key={item?.id ?? `new-${modal.kind}`} initValues={item ?? { status: isChapter ? 'draft' : 'planned', orderIndex }}
      getFormApi={setFormApi} labelPosition="top" onValueChange={onDirty}>
      <Form.Input field="title" label={isChapter ? '章节标题' : '场景标题'} rules={isChapter ? [{ required: true, message: '请填写章节标题' }] : undefined} />
      {isChapter && <Form.Input field="plannedTitle" label="计划标题" />}
      <Form.TextArea field="goal" label={isChapter ? '章节目标' : '场景目标'} autosize={{ minRows: 3, maxRows: 8 }} />
      <div className="spirit-form-grid paper-form-grid">
        <Form.InputNumber field="orderIndex" label="排序" style={{ width: '100%' }} />
        <Form.Select field="status" label="状态" style={{ width: '100%' }}>{options.map(option =>
          <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
      </div>
      {!isChapter && <>
        <Form.Input field="storyTimeLabel" label="故事时间" />
        <div className="spirit-form-grid paper-form-grid">
          <Form.Select field="povCharacterId" label="POV 人物" showClear style={{ width: '100%' }}>{characters.map(option =>
            <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
          <Form.Select field="primaryLocationId" label="主要地点" showClear style={{ width: '100%' }}>{locations.map(option =>
            <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
        </div>
      </>}
    </Form>
  </EditorDialog>;
}

export function ChapterDraftDialogs({ modal, sceneAi, recap, chapterAi, drafts, editor, onClose }: {
  modal?: ChapterModal;
  sceneAi?: ComponentProps<typeof ChapterSceneAiDialog>;
  recap?: ComponentProps<typeof ChapterSceneBodyRecapDialog>;
  chapterAi?: ComponentProps<typeof ChapterChapterAiDialog>;
  drafts: ComponentProps<typeof AiDraftPanel>;
  editor: { set: (state: EditingAiDraftState) => void; save: () => void; guard: ReturnType<typeof useUnsavedChangesGuard> };
  onClose: () => void;
}) {
  const editing = modal?.kind === 'draftEdit' ? modal.state : undefined;
  return <>
    {modal?.kind === 'sceneAi' && sceneAi && <ChapterSceneAiDialog {...sceneAi} />}
    {modal?.kind === 'recap' && recap && <ChapterSceneBodyRecapDialog {...recap} />}
    {modal?.kind === 'chapterAi' && chapterAi && <ChapterChapterAiDialog {...chapterAi} />}
    <EditorDialog title="AI 草稿/建议" visible={modal?.kind === 'drafts'} onCancel={onClose} size="reading"><AiDraftPanel {...drafts} /></EditorDialog>
    <EditorDialog title="编辑 AI 草稿/建议" visible={Boolean(editing)}
      onCancel={() => editor.guard.guard('ai-draft', onClose)} size="reading"
      footer={<SheetFooter onCancel={() => editor.guard.guard('ai-draft', onClose)} onSave={editor.save}
        saving={drafts.busy?.draftId === editing?.draft.id && drafts.busy?.action === 'edit'} />}>
      {editing && <div style={{ display: 'grid', gap: 14 }}>
        <Text type="tertiary">只能编辑 pending 草稿的 payload、展示预览和反馈；状态、归属和应用目标由系统控制。</Text>
        {([
          ['textPreview', 'ai-draft-preview', '预览文案', '18vh'],
          ['payloadText', 'ai-draft-payload', 'Payload JSON', '42vh'],
          ['feedback', 'ai-draft-feedback', '反馈（用于后续重生成）', '16vh'],
        ] as const).map(([field, id, label, height]) => <div key={field}>
          <label htmlFor={id} style={fieldLabelStyle}>{label}</label>
          {field === 'payloadText' && <Text type="tertiary" size="small" style={{ display: 'block', marginBottom: 6 }}>应用时会按 targetType 解释。chapter_version/scene_version 需要 payload.content，chapter_summary 需要 payload.summary。</Text>}
          <textarea id={id} value={editing[field]} onChange={event => { editor.set({ ...editing, [field]: event.target.value }); editor.guard.markDirty('ai-draft'); }} style={textareaStyle(height)} />
        </div>)}
      </div>}
    </EditorDialog>
  </>;
}

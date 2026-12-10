import { Button, Card, Checkbox, Popconfirm, Skeleton, Space, Tag, Typography } from '@douyinfe/semi-ui';
import { BookSpiritAvatar, SpiritLightCard, SpiritSealTag } from '../../shared/ui/book-spirit';
import type { GeneratedDraft } from '../ai-drafts/types';
import { draftPayloadPreview, draftTargetLabel, nextSuggestions, type DraftActionBusy, type NextSuggestion, type SceneProgress, type WritingIssue } from './writingModels';
import type { Chapter, ChapterProfile } from './types';
import { EmptyState } from './ChapterWorkspaceParts';
import { formatDate } from './chapterDisplay';
import { memo } from 'react';

const { Text, Paragraph } = Typography;

export function AiDraftEntry({ drafts, loading, onOpen }: { drafts: GeneratedDraft[]; loading: boolean; onOpen: () => void }) {
  if (!loading && drafts.length === 0) return null;
  return <SpiritLightCard className="ai-draft-entry">
    <div className="spirit-ai-draft-entry__inner paper-toolbar--center paper-list--records paper-header paper-meta-row">
      <div className="spirit-ai-draft-entry__head paper-toolbar--center paper-list--fields paper-list--records">
        <BookSpiritAvatar size="sm" mood={loading ? 'writing' : 'draft'} />
        <div style={{ minWidth: 0 }}>
          <SpiritSealTag tone="lilac">书灵新笺 · {drafts.length}</SpiritSealTag>
          <Text type="tertiary" size="small" style={{ display: 'block', marginTop: 4 }}>辅助候选，不占用写作上下文</Text>
        </div>
      </div>
      <Button size="small" loading={loading} disabled={drafts.length === 0} onClick={onOpen}>查看草稿</Button>
    </div>
  </SpiritLightCard>;
}

export function AiDraftPanel({ drafts, loading, busy, activate, setActivate, onApply, onEdit, onDiscard, onRegenerate }: {
  drafts: GeneratedDraft[];
  loading: boolean;
  busy?: DraftActionBusy;
  activate: boolean;
  setActivate: (value: boolean) => void;
  onApply: (draft: GeneratedDraft, activate: boolean) => void;
  onEdit: (draft: GeneratedDraft) => void;
  onDiscard: (draft: GeneratedDraft) => void;
  onRegenerate: (draft: GeneratedDraft) => void;
}) {
  if (loading) return <Skeleton placeholder={<Skeleton.Paragraph rows={5} />} loading />;
  if (drafts.length === 0) return <Text type="tertiary">暂无当前章节或当前场景相关的 pending AI 草稿。</Text>;

  return <div style={{ display: 'grid', gap: 12 }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
      <div>
        <Text strong>待处理草稿 {drafts.length}</Text>
        <Text type="tertiary" size="small" style={{ display: 'block', marginTop: 4 }}>这里收纳当前章节与场景的待审草稿。拆场、计划、场景与章节正文、摘要交接草案均支持结构化审阅并按反馈重写；其余类型草稿的反馈仅记录意见，不会调用 AI。</Text>
      </div>
      <Checkbox checked={activate} onChange={(event) => setActivate(Boolean(event.target.checked))}>应用版本类草稿后设为当前</Checkbox>
    </div>
    <div style={{ display: 'grid', gap: 10 }}>
      {drafts.map((draft) => {
        const canActivate = draft.targetType === 'chapter_version' || draft.targetType === 'scene_version' || draft.targetType === 'scene_plan';
        const structuredReview = ['chapter_scenes', 'chapter_version', 'chapter_summary', 'scene_plan', 'scene_version', 'scene_summary', 'scene_handoff'].includes(draft.targetType);
        const applyBusy = busy?.draftId === draft.id && busy.action === 'apply';
        const discardBusy = busy?.draftId === draft.id && busy.action === 'discard';
        const regenerateBusy = busy?.draftId === draft.id && busy.action === 'regenerate';
        const actionDisabled = Boolean(busy && busy.draftId !== draft.id);
        return <article key={draft.id} style={{ padding: 12, border: '1px solid var(--semi-color-border)', borderRadius: 'var(--spirit-radius-paper)' }}>
          <Space wrap spacing={6} style={{ rowGap: 6 }}>
            <Tag color="blue">{draftTargetLabel(draft.targetType)}</Tag>
            <Tag>{draft.draftType}</Tag>
            <Tag color="green">{draft.status}</Tag>
            <Text type="tertiary" size="small">{formatDate(draft.updatedAt)}</Text>
          </Space>
          <Paragraph ellipsis={{ rows: 4, showTooltip: true }} style={{ margin: '8px 0', whiteSpace: 'pre-wrap' }}>{draft.textPreview || draftPayloadPreview(draft.payload)}</Paragraph>
          {draft.feedback ? <Text type="tertiary" size="small" ellipsis={{ showTooltip: true }}>反馈：{draft.feedback}</Text> : null}
          <Space wrap style={{ marginTop: 10 }}>
            <Button size="small" theme="solid" type="primary" loading={applyBusy} disabled={actionDisabled} onClick={() => onApply(draft, canActivate ? activate : false)}>应用</Button>
            <Button size="small" disabled={Boolean(busy)} onClick={() => onEdit(draft)}>{structuredReview ? '审阅编辑' : '编辑'}</Button>
            <Button size="small" loading={regenerateBusy} disabled={actionDisabled} onClick={() => onRegenerate(draft)}>带反馈重生成</Button>
            <Popconfirm title="确认丢弃这个 AI 草稿？" content="丢弃不会物理删除，只会退出 pending 列表。" onConfirm={() => onDiscard(draft)}><Button size="small" type="danger" theme="borderless" loading={discardBusy} disabled={actionDisabled}>丢弃</Button></Popconfirm>
          </Space>
        </article>;
      })}
    </div>
  </div>;
}

export const ContextPanel = memo(function ContextPanel({ chapter, profile, progress, onIssueClick, onSuggestionClick }: { chapter?: Chapter; profile?: ChapterProfile; progress?: SceneProgress; onIssueClick: (issue: WritingIssue) => void; onSuggestionClick: (item: NextSuggestion) => void }) {
  const next = nextSuggestions(chapter, profile, progress);
  return <Card title="书灵旁注" className="chapter-workspace__context" bodyStyle={{ padding: 12 }}>
    {!chapter ? <EmptyState title="未选择章节" description="选择章节后查看目标、阻塞和下一步。" /> : <div style={{ display: 'grid', gap: 14 }}>
      <section>
        <Text strong>本章目标</Text>
        <Paragraph type={chapter.goal ? undefined : 'tertiary'} style={{ whiteSpace: 'pre-wrap', margin: '8px 0 0' }}>{chapter.goal || '未填写章节目标。'}</Paragraph>
      </section>
      <section>
        <Text strong>装配硬阻塞</Text>
        <IssueList empty={progress?.unknownSceneIds.length ? '部分场景资料未知，请重试加载后确认进度。' : '暂无硬阻塞，可以装配章节正文。'} issues={progress?.hardBlockers ?? []} onClick={onIssueClick} color="red" />
      </section>
      <section>
        <Text strong>软提醒</Text>
        <IssueList empty="暂无软提醒。" issues={progress?.softWarnings ?? []} onClick={onIssueClick} color="orange" />
      </section>
      <section>
        <Text strong>下一步建议</Text>
        <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
          {next.map((item) => <Button key={item.label} onClick={() => onSuggestionClick(item)}>{item.label}</Button>)}
        </div>
      </section>
    </div>}
  </Card>;
});

function IssueList({ issues, empty, onClick, color }: { issues: WritingIssue[]; empty: string; onClick: (issue: WritingIssue) => void; color: 'red' | 'orange' }) {
  if (issues.length === 0) return <Text type="tertiary" style={{ display: 'block', marginTop: 8 }}>{empty}</Text>;
  return <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
    {issues.map((issue) => <button key={issue.key} type="button" onClick={() => onClick(issue)} className={`spirit-issue-slip spirit-issue-slip--${color} paper-list-item`}>
      <SpiritSealTag tone={color === 'red' ? 'cinnabar' : 'gold'}>{color === 'red' ? '阻塞' : '提醒'}</SpiritSealTag>
      <Text style={{ marginLeft: 8 }}>{issue.message}</Text>
    </button>)}
  </div>;
}

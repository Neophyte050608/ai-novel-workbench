import { Button, Popconfirm, Space, Typography } from '@douyinfe/semi-ui';
import { IconPlus } from '@douyinfe/semi-icons';
import { useEffect, useRef } from 'react';
import { CanonMark, replayAnimation, SpiritSealTag, spiritMotion } from '../../shared/ui/book-spirit';
import type { ChapterSummary } from './types';
import { EmptyState } from './ChapterWorkspaceParts';
import { formatDate, shortId } from './chapterDisplay';
import { displayValue } from './writingModels';

const { Text, Paragraph } = Typography;

export function ChapterSummaryPanel({ summaries, currentSummary, currentVersionId, summaryStale, rollingUp, stampedSummaryId, hasPendingSummaryDraft, onOpenSummaryAi, onCreate, onEdit, onAction, onRollup }: {
  summaries: ChapterSummary[];
  currentSummary?: ChapterSummary | null;
  currentVersionId?: string | null;
  summaryStale?: boolean;
  rollingUp: boolean;
  stampedSummaryId?: string;
  hasPendingSummaryDraft?: boolean;
  onOpenSummaryAi?: () => void;
  onCreate: () => void;
  onEdit: (summary: ChapterSummary) => void;
  onAction: (summary: ChapterSummary, action: 'confirm' | 'archive' | 'restore' | 'delete') => void;
  onRollup: () => void;
}) {
  const aiAction = onOpenSummaryAi ? <Button className="spirit-scene-ai-trigger" onClick={onOpenSummaryAi}>
    {hasPendingSummaryDraft ? '审阅摘要草案' : summaryStale === true ? 'AI 重新提炼' : 'AI 提炼章节摘要'}
  </Button> : null;
  const rollupAction = <Button onClick={onRollup} loading={rollingUp}>{summaryStale === true ? '重新从场景汇总' : '从场景摘要汇总'}</Button>;
  return <div className="spirit-chapter-summary-stack" style={{ display: 'grid', gap: 12 }}>
    {summaryStale === true ? <div className="paper-card paper-card--inset paper-list paper-list--compact" style={{ padding: 12 }}>
      <Space wrap spacing={8}>
        <SpiritSealTag tone="gold">章节摘要待更新</SpiritSealTag>
        <Text>当前正文已更新，已确认章节摘要基于旧版本</Text>
        {aiAction}
        {rollupAction}
      </Space>
    </div> : null}
    {summaries.length === 0 ? <EmptyState title="暂无章节摘要" description="可让书灵 AI 提炼章节摘要，也可手动新增或按规则从已确认场景摘要汇总。" /> : <div style={{ display: 'grid', gap: 10 }}>
      {summaries.map((summary) => <SummaryItem key={summary.id} summary={summary} currentSummaryId={currentSummary?.id} currentVersionId={currentVersionId} stamped={summary.id === stampedSummaryId} onEdit={() => onEdit(summary)} onAction={(action) => onAction(summary, action)} />)}
    </div>}
    <div className="spirit-chapter-summary-actions paper-list paper-list--compact">
      <Space wrap>
        {summaryStale !== true ? <>{aiAction}{rollupAction}</> : null}
        <Button theme="borderless" icon={<IconPlus />} onClick={onCreate}>新增章节摘要</Button>
      </Space>
      <Text type="tertiary" size="small">「从场景摘要汇总」仅按规则拼接，不会调用 AI；AI 提炼与汇总均先落为草稿，需手动确认后才作为可靠上下文，且确认不会自动写入事实或人物状态。</Text>
    </div>
  </div>;
}

function SummaryItem({ summary, currentSummaryId, currentVersionId, stamped, onEdit, onAction }: { summary: ChapterSummary; currentSummaryId?: string; currentVersionId?: string | null; stamped: boolean; onEdit: () => void; onAction: (action: 'confirm' | 'archive' | 'restore' | 'delete') => void }) {
  const markRef = useRef<HTMLSpanElement | null>(null);
  useEffect(() => { if (stamped) replayAnimation(markRef.current, spiritMotion.stamp); }, [stamped]);
  const confirmed = summary.canonStatus === 'confirmed';
  const archived = summary.canonStatus === 'archived';
  return <article className={`spirit-memory-slip spirit-chapter-summary-paper ${archived ? 'is-archived' : confirmed ? 'is-canon' : 'is-draft'} paper-card paper-card--surface paper-card--flat paper-list paper-list--sections`}>
    <div style={{ minWidth: 0 }}>
      <Space wrap spacing={8}>
        {confirmed || archived ? <span ref={confirmed ? markRef : undefined} className="spirit-memory-slip__canon paper-list--rows"><CanonMark status={summary.canonStatus} withLabel /></span> : <span className="spirit-memory-slip__draft-lamp paper-list--fields"><span className="spirit-progress-dot is-missing" />草稿</span>}
        {summary.id === currentSummaryId ? <SpiritSealTag tone="jade">当前摘要</SpiritSealTag> : null}
        {summary.chapterVersionId === currentVersionId && currentVersionId ? <SpiritSealTag tone="jade">当前正文版本</SpiritSealTag> : summary.chapterVersionId ? <SpiritSealTag tone="gold">版本 {shortId(summary.chapterVersionId)}</SpiritSealTag> : null}
        {summary.chapterVersionId && currentVersionId && summary.chapterVersionId !== currentVersionId ? <SpiritSealTag tone="gold">基于旧版正文</SpiritSealTag> : null}
        <Text type="tertiary" size="small">{formatDate(summary.createdAt)}</Text>
      </Space>
      <Paragraph style={{ margin: '8px 0', whiteSpace: 'pre-wrap' }}>{summary.summary}</Paragraph>
      <dl className="spirit-scene-plan-grid spirit-scene-reading-fields paper-list paper-list--records">{([['keyEvents', '关键事件'], ['characterChanges', '人物变化'], ['newFacts', '新增事实']] as const).map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{displayValue(summary[key]) || '未填写'}</dd></div>)}</dl>
    </div>
    <Space wrap>
      <Button onClick={onEdit}>编辑</Button>
      <Button disabled={confirmed} onClick={() => onAction('confirm')}>确认</Button>
      {summary.canonStatus === 'archived' ? <Button onClick={() => onAction('restore')}>恢复</Button> : <Button onClick={() => onAction('archive')}>归档</Button>}
      <Popconfirm title="确认删除这条章节摘要？" content="删除为软删除；列表中将不再显示。" onConfirm={() => onAction('delete')}><Button type="danger" theme="borderless">删除</Button></Popconfirm>
    </Space>
  </article>;
}

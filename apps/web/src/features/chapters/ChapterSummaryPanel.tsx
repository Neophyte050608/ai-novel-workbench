import { Button, Card, Popconfirm, Space, Tag, Typography } from '@douyinfe/semi-ui';
import { IconPlus } from '@douyinfe/semi-icons';
import type { ChapterSummary } from './types';
import { EmptyState, formatDate, shortId } from './ChapterWorkspaceParts';

const { Text, Paragraph } = Typography;

export function ChapterSummaryPanel({ summaries, currentSummary, currentVersionId, rollingUp, onCreate, onEdit, onAction, onRollup }: {
  summaries: ChapterSummary[];
  currentSummary?: ChapterSummary | null;
  currentVersionId?: string | null;
  rollingUp: boolean;
  onCreate: () => void;
  onEdit: (summary: ChapterSummary) => void;
  onAction: (summary: ChapterSummary, action: 'confirm' | 'archive' | 'restore' | 'delete') => void;
  onRollup: () => void;
}) {
  return <div style={{ display: 'grid', gap: 12 }}>
    <Card bodyStyle={{ padding: 16 }}>
      <Space wrap style={{ justifyContent: 'space-between', width: '100%' }}>
        <div>
          <Text strong>章节摘要</Text>
          <Text type="tertiary" style={{ display: 'block', marginTop: 4 }}>记录本章已经发生的关键变化；从场景摘要汇总只读取已确认 SceneSummary，不调用 AI。</Text>
        </div>
        <Space>
          <Button onClick={onRollup} loading={rollingUp}>从场景摘要汇总</Button>
          <Button theme="solid" type="primary" icon={<IconPlus />} onClick={onCreate}>新增章节摘要</Button>
        </Space>
      </Space>
    </Card>
    {currentSummary ? <Card title="当前已确认章节摘要" bodyStyle={{ padding: 16 }}><Paragraph style={{ whiteSpace: 'pre-wrap', marginTop: 0 }}>{currentSummary.summary}</Paragraph></Card> : null}
    {summaries.length === 0 ? <EmptyState title="暂无章节摘要" description="可手动新增，或先确认场景摘要后从场景摘要汇总。" /> : <div style={{ display: 'grid', gap: 10 }}>
      {summaries.map((summary) => <article key={summary.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 12, padding: 12, border: '1px solid var(--semi-color-border)', borderRadius: 12 }}>
        <div style={{ minWidth: 0 }}>
          <Space wrap spacing={8}>
            <Tag color={summary.canonStatus === 'confirmed' ? 'green' : summary.canonStatus === 'archived' ? 'grey' : undefined}>{summary.canonStatus}</Tag>
            {summary.id === currentSummary?.id ? <Tag color="blue">当前摘要</Tag> : null}
            {summary.chapterVersionId === currentVersionId && currentVersionId ? <Tag size="small" color="green">当前正文版本</Tag> : summary.chapterVersionId ? <Tag size="small">版本 {shortId(summary.chapterVersionId)}</Tag> : null}
            <Text type="tertiary" size="small">{formatDate(summary.createdAt)}</Text>
          </Space>
          <Paragraph ellipsis={{ rows: 4, showTooltip: true }} style={{ margin: '8px 0', whiteSpace: 'pre-wrap' }}>{summary.summary}</Paragraph>
        </div>
        <Space wrap>
          <Button onClick={() => onEdit(summary)}>编辑</Button>
          <Button disabled={summary.canonStatus === 'confirmed'} onClick={() => onAction(summary, 'confirm')}>确认</Button>
          {summary.canonStatus === 'archived' ? <Button onClick={() => onAction(summary, 'restore')}>恢复</Button> : <Button onClick={() => onAction(summary, 'archive')}>归档</Button>}
          <Popconfirm title="确认删除这条章节摘要？" content="删除为软删除；列表中将不再显示。" onConfirm={() => onAction(summary, 'delete')}><Button type="danger" theme="borderless">删除</Button></Popconfirm>
        </Space>
      </article>)}
    </div>}
  </div>;
}

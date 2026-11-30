import { Button, Space, Tag, Typography } from '@douyinfe/semi-ui';
import type { ChapterVersion } from './types';
import { countWords, EmptyState, formatDate, shortId } from './ChapterWorkspaceParts';

const { Text, Paragraph } = Typography;

export function ChapterVersionPanel({ versions, currentVersionId, onPreview, onActivate }: { versions: ChapterVersion[]; currentVersionId?: string | null; onPreview: (version: ChapterVersion) => void; onActivate: (version: ChapterVersion) => void }) {
  if (versions.length === 0) return <EmptyState title="暂无版本" description="在“章节正文”中保存，或从场景装配生成 ChapterVersion。" />;
  return <div style={{ display: 'grid', gap: 10 }}>
    {versions.map((version) => <article key={version.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 12, padding: 12, border: '1px solid var(--semi-color-border)', borderRadius: 12 }}>
      <div style={{ minWidth: 0 }}>
        <Space wrap spacing={8}>
          <Tag color={version.id === currentVersionId ? 'green' : undefined}>{version.id === currentVersionId ? '当前章节正文' : shortId(version.id)}</Tag>
          <Tag size="small">{version.source}</Tag>
          <Text type="tertiary" size="small">{formatDate(version.createdAt)}</Text>
          <Text type="tertiary" size="small">字数 {countWords(version.content)}</Text>
        </Space>
        <Paragraph ellipsis={{ rows: 2, showTooltip: true }} style={{ margin: '8px 0 0', whiteSpace: 'pre-wrap' }}>{version.content}</Paragraph>
        {version.changeSummary ? <Text type="tertiary" size="small">说明：{version.changeSummary}</Text> : null}
      </div>
      <Space>
        <Button onClick={() => onPreview(version)}>预览/编辑</Button>
        <Button disabled={version.id === currentVersionId} theme="solid" type="primary" onClick={() => onActivate(version)}>设为当前</Button>
      </Space>
    </article>)}
  </div>;
}

import { Button, Space, Typography } from '@douyinfe/semi-ui';
import { VersionSourceMark } from '../../shared/ui/book-spirit';
import type { ChapterVersion } from './types';
import { EmptyState } from './ChapterWorkspaceParts';
import { countWords, formatDate, shortId } from './chapterDisplay';

const { Text, Paragraph } = Typography;

export function ChapterVersionPanel({ versions, currentVersionId, onPreview, onActivate }: { versions: ChapterVersion[]; currentVersionId?: string | null; onPreview: (version: ChapterVersion) => void; onActivate: (version: ChapterVersion) => void }) {
  if (versions.length === 0) return <EmptyState title="暂无版本" description="在“章节正文”中保存，或从场景装配生成 ChapterVersion。" />;
  return <div className="spirit-chapter-version-stack" style={{ display: 'grid', gap: 10 }}>
    {versions.map((version) => {
      const current = version.id === currentVersionId;
      return <article key={version.id} className={`spirit-memory-slip spirit-chapter-version-paper ${current ? 'is-current' : ''} ${version.source === 'ai' ? 'is-ai' : ''} paper-card paper-card--surface paper-card--flat paper-list paper-list--sections`}>
        {current ? <span className="spirit-current-ribbon" aria-label="当前章节正文" /> : null}
        <div style={{ minWidth: 0 }}>
          <Space wrap spacing={8}>
            <VersionSourceMark source={version.source} />
            <Text strong>{current ? '当前章节正文' : `版本 ${shortId(version.id)}`}</Text>
            <Text type="tertiary" size="small">{formatDate(version.createdAt)}</Text>
            <Text type="tertiary" size="small">字数 {countWords(version.content)}</Text>
          </Space>
          <Paragraph ellipsis={{ rows: 2, showTooltip: true }} style={{ margin: '8px 0 0', whiteSpace: 'pre-wrap' }}>{version.content}</Paragraph>
          {version.changeSummary ? <Text type="tertiary" size="small">说明：{version.changeSummary}</Text> : null}
        </div>
        <Space>
          <Button onClick={() => onPreview(version)}>预览/编辑</Button>
          <Button disabled={current} theme="solid" type="primary" onClick={() => onActivate(version)}>设为当前</Button>
        </Space>
      </article>;
    })}
  </div>;
}

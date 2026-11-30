import { Button, Card, Checkbox, Space, Typography } from '@douyinfe/semi-ui';
import { SpiritPrimaryButton, SpiritSealTag } from '../../shared/ui/book-spirit';
import type { SceneProgress } from './writingModels';
import type { Chapter, ChapterProfile, ChapterVersion } from './types';
import { countWords, fieldLabelStyle, formatDate, inputStyle, shortId, textareaStyle } from './ChapterWorkspaceParts';

const { Text, Paragraph } = Typography;

export function ChapterBodyPanel({ content, setContent, changeSummary, setChangeSummary, saveAndActivate, setSaveAndActivate, saving, onSave, currentVersion, includeSceneTitles, setIncludeSceneTitles, assembleActivate, setAssembleActivate, assembling, onAssemble, hardBlockerCount }: {
  content: string;
  setContent: (value: string) => void;
  changeSummary: string;
  setChangeSummary: (value: string) => void;
  saveAndActivate: boolean;
  setSaveAndActivate: (value: boolean) => void;
  saving: boolean;
  onSave: () => void;
  currentVersion?: ChapterVersion | null;
  includeSceneTitles: boolean;
  setIncludeSceneTitles: (value: boolean) => void;
  assembleActivate: boolean;
  setAssembleActivate: (value: boolean) => void;
  assembling: boolean;
  onAssemble: () => void;
  hardBlockerCount: number;
}) {
  return <div style={{ display: 'grid', gap: 16 }}>
    <section className="spirit-assemble-strip">
      <div className="spirit-assemble-strip__head">
        <div>
          <Text strong>从场景装配章节正文</Text>
          <Text type="tertiary" size="small" style={{ display: 'block', marginTop: 4 }}>按场景顺序读取每个场景的当前正文，拼接为新的章节正文版本。软提醒不阻止装配，硬阻塞会禁用装配。</Text>
        </div>
        <Button theme="solid" type="primary" loading={assembling} disabled={hardBlockerCount > 0} aria-describedby={hardBlockerCount > 0 ? 'chapter-assemble-disabled-reason' : undefined} onClick={onAssemble}>装配章节正文</Button>
      </div>
      <Space wrap spacing={16} style={{ marginTop: 10 }}>
        <Checkbox checked={includeSceneTitles} onChange={(event) => setIncludeSceneTitles(Boolean(event.target.checked))}>包含场景标题</Checkbox>
        <Checkbox checked={assembleActivate} onChange={(event) => setAssembleActivate(Boolean(event.target.checked))}>装配后设为当前章节正文</Checkbox>
        {hardBlockerCount > 0 ? <Text id="chapter-assemble-disabled-reason" type="warning">还有 {hardBlockerCount} 个硬阻塞未处理，处理后才能装配。</Text> : null}
      </Space>
    </section>
    <section className="spirit-manuscript-sheet">
      <div className="spirit-manuscript-sheet__meta">
        <SpiritSealTag tone="gold">字数 {countWords(content)}</SpiritSealTag>
        {currentVersion ? <Text type="tertiary" size="small">当前章节正文：{shortId(currentVersion.id)} · {formatDate(currentVersion.updatedAt || currentVersion.createdAt)}</Text> : <Text type="tertiary" size="small">暂无当前章节正文，可直接编辑并保存为版本。</Text>}
      </div>
      <div className="spirit-manuscript-sheet__editor">
        <label htmlFor="chapter-body-content" style={fieldLabelStyle}>章节正文</label>
        <Text id="chapter-body-content-help" type="tertiary" size="small" style={{ display: 'block', marginBottom: 8 }}>这里是读者最终看到的章节正文。保存会生成新的章节版本，不会覆盖历史版本。</Text>
        <textarea id="chapter-body-content" className="spirit-manuscript-textarea" value={content} onChange={(event) => setContent(event.target.value)} aria-describedby="chapter-body-content-help" style={textareaStyle('52vh')} />
      </div>
      <div className="spirit-inkstone-bar">
        <div className="spirit-inkstone-bar__summary">
          <label htmlFor="chapter-version-summary" style={fieldLabelStyle}>版本说明（可选）</label>
          <Text id="chapter-version-summary-help" type="tertiary" size="small" style={{ display: 'block', marginBottom: 6 }}>简要说明这次保存的改动，便于之后区分版本。</Text>
          <input id="chapter-version-summary" value={changeSummary} onChange={(event) => setChangeSummary(event.target.value)} aria-describedby="chapter-version-summary-help" style={inputStyle} />
        </div>
        <div className="spirit-inkstone-bar__actions">
          <Checkbox checked={saveAndActivate} onChange={(event) => setSaveAndActivate(Boolean(event.target.checked))}>保存后设为当前章节正文</Checkbox>
          <SpiritPrimaryButton loading={saving} onClick={onSave}>保存为新章节版本</SpiritPrimaryButton>
        </div>
      </div>
    </section>
  </div>;
}

export function ChapterOverviewPanel({ chapter, profile, progress, onAssemble, includeSceneTitles, setIncludeSceneTitles, assembleActivate, setAssembleActivate, assembling }: {
  chapter: Chapter;
  profile?: ChapterProfile;
  progress?: SceneProgress;
  onAssemble: () => void;
  includeSceneTitles: boolean;
  setIncludeSceneTitles: (value: boolean) => void;
  assembleActivate: boolean;
  setAssembleActivate: (value: boolean) => void;
  assembling: boolean;
}) {
  return <div style={{ display: 'grid', gap: 16 }}>
    <Card title="章节概览" bodyStyle={{ padding: 16 }}>
      <Paragraph style={{ whiteSpace: 'pre-wrap', marginTop: 0 }}>{chapter.goal || '未填写章节目标。'}</Paragraph>
      <Space wrap spacing={8}>
        <Text type="tertiary">创建：{formatDate(chapter.createdAt)}</Text>
        <Text type="tertiary">更新：{formatDate(chapter.updatedAt)}</Text>
        <Text type="tertiary">版本：{profile?.stats.versionCount ?? 0}</Text>
        <Text type="tertiary">场景：{progress?.sceneCount ?? 0}</Text>
      </Space>
    </Card>
    <Card title="从场景装配正文" bodyStyle={{ padding: 16 }}>
      <Text type="tertiary" style={{ display: 'block', marginBottom: 12 }}>按当前章节下未删除场景的 orderIndex 排序，读取每个当前场景正文并拼接为新的 ChapterVersion。</Text>
      <Space wrap spacing={16} style={{ marginBottom: 12 }}>
        <Checkbox checked={includeSceneTitles} onChange={(event) => setIncludeSceneTitles(Boolean(event.target.checked))}>包含场景标题</Checkbox>
        <Checkbox checked={assembleActivate} onChange={(event) => setAssembleActivate(Boolean(event.target.checked))}>装配后设为当前章节正文</Checkbox>
      </Space>
      <Space wrap>
        <Button theme="solid" type="primary" loading={assembling} disabled={(progress?.hardBlockers.length ?? 0) > 0} aria-describedby={(progress?.hardBlockers.length ?? 0) > 0 ? 'chapter-overview-assemble-disabled-reason' : undefined} onClick={onAssemble}>从场景装配</Button>
        <Text id={(progress?.hardBlockers.length ?? 0) > 0 ? 'chapter-overview-assemble-disabled-reason' : undefined} type={(progress?.hardBlockers.length ?? 0) > 0 ? 'warning' : 'tertiary'}>场景数：{progress?.sceneCount ?? 0}；{(progress?.hardBlockers.length ?? 0) > 0 ? '存在硬阻塞，处理后才能装配' : '可装配'}</Text>
      </Space>
    </Card>
  </div>;
}

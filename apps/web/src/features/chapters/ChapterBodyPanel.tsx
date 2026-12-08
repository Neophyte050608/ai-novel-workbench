import { Button, Checkbox, Space, Typography } from '@douyinfe/semi-ui';
import { SpiritPrimaryButton, SpiritSealTag } from '../../shared/ui/book-spirit';
import type { SceneProgress } from './writingModels';
import type { Chapter, ChapterProfile, ChapterVersion } from './types';
import { countWords, formatDate, inputStyle, shortId, textareaStyle } from './chapterDisplay';
import { spiritDropAttributes } from '../../shared/book-spirit/bookSpiritDrop';
import type { BookSpiritWritingInput } from '../../shared/book-spirit/bookSpiritBus';
import { SpiritSelectionSurface } from '../../shared/ui/book-spirit/SpiritSelectionSurface';

const { Text, Paragraph } = Typography;

export function ChapterBodyPanel({ content, setContent, changeSummary, setChangeSummary, saveAndActivate, setSaveAndActivate, saving, onSave, currentVersion, includeSceneTitles, setIncludeSceneTitles, assembleActivate, setAssembleActivate, assembling, onAssemble, hardBlockerCount, hasPendingChapterVersionDraft, hasPendingChapterSummaryDraft, onOpenChapterVersionAi, onOpenChapterSummaryAi, projectId, chapterId }: {
  projectId?: string;
  chapterId?: string;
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
  hasPendingChapterVersionDraft?: boolean;
  hasPendingChapterSummaryDraft?: boolean;
  onOpenChapterVersionAi?: (input?: BookSpiritWritingInput) => void;
  onOpenChapterSummaryAi?: (input?: BookSpiritWritingInput) => void;
}) {
  return <div className="spirit-chapter-body-stack">
    <section className="spirit-manuscript-sheet"
      {...projectId && chapterId && !saving && !assembling ? spiritDropAttributes(projectId, 'chapter-body',
        content.trim() ? '润色当前正文' : '按计划起草正文', {
          section: 'chapters', action: 'chapter-ai', mode: 'chapter_version', chapterId,
          writeMode: content.trim() ? 'polish' : 'draft', originalText: content,
        }) : {}}>
      <div className="spirit-manuscript-sheet__meta">
        <div className="spirit-manuscript-sheet__meta-info">
          <SpiritSealTag tone="gold">字数 {countWords(content)}</SpiritSealTag>
          {currentVersion ? <Text type="tertiary" size="small">当前章节正文：{shortId(currentVersion.id)} · {formatDate(currentVersion.updatedAt || currentVersion.createdAt)}</Text> : <Text type="tertiary" size="small">暂无当前章节正文，可直接编辑保存或让书灵起草。</Text>}
        </div>
        {onOpenChapterVersionAi || onOpenChapterSummaryAi ? (
          <div className="spirit-manuscript-sheet__meta-actions">
            {onOpenChapterVersionAi ? (
              <Button size="small" theme="borderless" className="spirit-scene-ai-trigger" onClick={() => onOpenChapterVersionAi()}>
                {hasPendingChapterVersionDraft ? '审阅正文草案' : currentVersion ? 'AI 衔接·润色正文' : 'AI 起草章节'}
              </Button>
            ) : null}
            {onOpenChapterSummaryAi && (currentVersion || hasPendingChapterSummaryDraft) ? (
              <Button size="small" theme="borderless" className="spirit-scene-ai-trigger" onClick={() => onOpenChapterSummaryAi()}>
                {hasPendingChapterSummaryDraft ? '审阅摘要草案' : 'AI 提炼章节摘要'}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="spirit-manuscript-sheet__editor">
        <Text id="chapter-body-content-help" className="spirit-chapter-visually-hidden">这里是读者最终看到的章节正文。保存会生成新的章节版本，不会覆盖历史版本。</Text>
        <SpiritSelectionSurface originalText={content} onPolish={onOpenChapterVersionAi} onSummary={onOpenChapterSummaryAi}>
          <textarea id="chapter-body-content" aria-label="章节正文" className="spirit-manuscript-textarea" value={content} onChange={(event) => setContent(event.target.value)} aria-describedby="chapter-body-content-help" style={textareaStyle('52vh')} />
        </SpiritSelectionSurface>
      </div>
      <div className="spirit-inkstone-bar">
        <div className="spirit-inkstone-bar__summary">
          <input id="chapter-version-summary" aria-label="版本说明（可选）" placeholder="本次修改说明（可选）" value={changeSummary} onChange={(event) => setChangeSummary(event.target.value)} style={inputStyle} />
        </div>
        <div className="spirit-inkstone-bar__actions">
          <Checkbox checked={saveAndActivate} onChange={(event) => setSaveAndActivate(Boolean(event.target.checked))}>保存后设为当前章节正文</Checkbox>
          <SpiritPrimaryButton loading={saving} onClick={onSave}>保存为新章节版本</SpiritPrimaryButton>
        </div>
      </div>
    </section>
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
  return <div className="spirit-chapter-overview" style={{ display: 'grid', gap: 16 }}>
    <section className="spirit-chapter-overview-paper">
      <Text strong>章节概览</Text>
      <Paragraph style={{ whiteSpace: 'pre-wrap', marginTop: 0 }}>{chapter.goal || '未填写章节目标。'}</Paragraph>
      <Space wrap spacing={8}>
        <Text type="tertiary">创建：{formatDate(chapter.createdAt)}</Text>
        <Text type="tertiary">更新：{formatDate(chapter.updatedAt)}</Text>
        <Text type="tertiary">版本：{profile?.stats.versionCount ?? 0}</Text>
        <Text type="tertiary">场景：{progress?.sceneCount ?? 0}</Text>
      </Space>
    </section>
    <section className="spirit-assemble-strip">
      <Text strong>从场景装配正文</Text>
      <Text type="tertiary" style={{ display: 'block', marginBottom: 12 }}>按场景顺序把当前正文装订为新的章节版本，保留原有历史版本。</Text>
      <Space wrap spacing={16} style={{ marginBottom: 12 }}>
        <Checkbox checked={includeSceneTitles} onChange={(event) => setIncludeSceneTitles(Boolean(event.target.checked))}>包含场景标题</Checkbox>
        <Checkbox checked={assembleActivate} onChange={(event) => setAssembleActivate(Boolean(event.target.checked))}>装配后设为当前章节正文</Checkbox>
      </Space>
      <Space wrap>
        <Button theme="solid" type="primary" loading={assembling} disabled={(progress?.hardBlockers.length ?? 0) > 0} aria-describedby={(progress?.hardBlockers.length ?? 0) > 0 ? 'chapter-overview-assemble-disabled-reason' : undefined} onClick={onAssemble}>从场景装配</Button>
        <Text id={(progress?.hardBlockers.length ?? 0) > 0 ? 'chapter-overview-assemble-disabled-reason' : undefined} type={(progress?.hardBlockers.length ?? 0) > 0 ? 'warning' : 'tertiary'}>场景数：{progress?.sceneCount ?? 0}；{(progress?.hardBlockers.length ?? 0) > 0 ? '存在硬阻塞，处理后才能装配' : '可装配'}</Text>
      </Space>
    </section>
  </div>;
}

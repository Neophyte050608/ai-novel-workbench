import { Button, Popconfirm, Skeleton, Typography } from '@douyinfe/semi-ui';
import { IconDelete, IconPlus } from '@douyinfe/semi-icons';
import { t } from '../../../shared/i18n';
import { statusLabel } from '../../../shared/i18n/status';
import { BookSpiritEmptyState, BookSpiritHeroArt, BookSpiritInlineEmpty, SheenCard, SpiritPrimaryButton, SpiritSealTag, SpiritStamp } from '../../../shared/ui/book-spirit';
import { displayText } from '../../../shared/i18n/displayText';
import type { Project, TaxonomyItem } from '../types';
import './shelfPaper.css';

const { Text, Paragraph } = Typography;

export function ProjectShelf({ projects, selectedProject = projects[0], loading, onSelect, onEnter, onCreate, onDelete }: {
  projects: Project[];
  selectedProject?: Project;
  loading: boolean;
  onSelect: (projectId: string) => void;
  onEnter: () => void;
  onCreate: () => void;
  onDelete: (projectId: string) => void;
}) {
  return (
    <div className="spirit-library">
      <section className="spirit-library-welcome paper-card paper-list">
        <div><span className="spirit-library-eyebrow">书灵案头</span><h1>今夜，写哪一本？</h1><p>每一本书都在架上等你。把散落的灵感放到案头，继续写下自己的故事。</p><Button theme="solid" type="primary" icon={<IconPlus />} onClick={onCreate}>与书灵开一本新书</Button></div>
        <div className="spirit-library-welcome-art"><BookSpiritHeroArt variant="hero" /></div>
      </section>
      <div className="project-shelf-layout paper-list">
      <aside className="project-shelf-sidebar spirit-sidebar">
        <div className="spirit-sidebar-current">
          <Text type="tertiary" size="small">当前小说</Text>
          <Text strong ellipsis={{ showTooltip: true }} className="spirit-sidebar-current__title">{selectedProject?.title ?? '尚未选择小说'}</Text>
          <Text type="tertiary" size="small" ellipsis={{ showTooltip: true }}>{selectedProject ? (primaryGenre(selectedProject)?.name || t('projects.detail.noGenre')) : '创建后开始整理书灵线索'}</Text>
        </div>
        <Text type="tertiary" style={{ display: 'block', margin: '12px 0 8px' }}>{t('projects.count', { count: projects.length })}</Text>
        {loading ? <Skeleton placeholder={<Skeleton.Paragraph rows={5} />} loading /> : projects.length === 0 ? (
          <BookSpiritInlineEmpty title={t('projects.emptyTitle')} description={t('projects.emptyDescription')} />
        ) : (
          <div className="spirit-project-list">
            {projects.map((project) => {
              const genre = primaryGenre(project);
              const active = project.id === selectedProject?.id;
              return (
                <button key={project.id} type="button" aria-label={project.title} aria-pressed={active} onClick={() => onSelect(project.id)} className={`spirit-project-pill ${active ? 'is-active' : ''} paper-list`}>
                  <span className="spirit-project-pill__cover paper-list" aria-hidden="true">
                    <span className="spirit-project-pill__spine" />
                    <strong className="spirit-book-spine-title">{project.title}</strong>
                  </span>
                  <span className="spirit-project-pill__body">
                    <Text strong ellipsis={{ showTooltip: true }} style={{ display: 'block' }}>{project.title}</Text>
                    <Text type="tertiary" size="small" ellipsis={{ showTooltip: true }} style={{ display: 'block' }}>{genre?.name || t('projects.detail.noGenre')}</Text>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </aside>
      <main>
        <ShelfDetail project={selectedProject} onEnter={onEnter} onDelete={onDelete} />
      </main>
      </div>
    </div>
  );
}

export function ShelfDetail({ project, onEnter, onCreate, onDelete }: { project?: Project; onEnter: () => void; onCreate?: () => void; onDelete: (id: string) => void }) {
  if (!project) {
    return (
      <BookSpiritEmptyState
        title="第一部小说，从这里开卷。"
        description="可以手动填写题材、梗概与写作风格，也可以让书灵先生成故事草案，再由你确认落笔。"
        action={onCreate ? <SpiritPrimaryButton size="large" onClick={onCreate}>唤灵开卷 · 新建小说</SpiritPrimaryButton> : undefined}
      />
    );
  }
  const genre = primaryGenre(project);
  return <ProjectShelfSummary key={project.id} project={project} genre={genre} onEnter={onEnter} onDelete={onDelete} />;
}

function ProjectShelfSummary({ project, genre, onEnter, onDelete }: { project: Project; genre?: TaxonomyItem; onEnter: () => void; onDelete: (id: string) => void }) {
  const summaryText = project.summary || project.logline || project.premise || project.coreIdea || project.storySeed;
  const chapterCount = project._count?.chapters ?? 0;
  const characterCount = project._count?.characters ?? 0;
  const worldItemCount = project._count?.worldItems ?? 0;
  const aiTaskCount = project._count?.generationTasks ?? 0;

  return (
    <section className="spirit-shelf-stage spirit-library-frontpage paper-list" aria-label={`${project.title}的书案`}>
      <SheenCard className="spirit-shelf-hero paper-list">
        <div className="spirit-shelf-hero__copy">
          <div className="spirit-shelf-hero__tags paper-toolbar--center paper-meta-row">
            <SpiritStamp>{statusLabel(project.status, project.status)}</SpiritStamp>
            <SpiritSealTag tone="gold">{genre?.name || t('projects.detail.noGenre')}</SpiritSealTag>
            {project.tags.slice(0, 4).map(({ tag }) => <SpiritSealTag key={tag.id}>{tag.name}</SpiritSealTag>)}
          </div>
          <h1>{project.title}</h1>
          <p>{displayText(summaryText)}</p>
          <div className="spirit-shelf-hero__actions paper-toolbar--center paper-meta-row">
            <SpiritPrimaryButton size="large" onClick={onEnter}>进入小说工作台</SpiritPrimaryButton>
            <Popconfirm title={t('projects.detail.deleteTitle')} content={t('projects.detail.deleteContent')} onConfirm={() => onDelete(project.id)}>
              <Button size="large" theme="outline" type="danger" icon={<IconDelete />}>删除小说</Button>
            </Popconfirm>
          </div>
          <div className="spirit-shelf-whisper paper-toolbar--center">
            <span className="book-spirit-avatar book-spirit-avatar--sm" />
            <span><strong>书灵引墨：</strong>书案已铺好。进入工作台后，可以整理卷宗、排布章节，再开始执笔。</span>
          </div>
        </div>
        <div className="spirit-shelf-hero__art">
          <div className="spirit-shelf-orbit" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <BookSpiritHeroArt variant="hero" />
        </div>
      </SheenCard>
      <div className="spirit-shelf-bento paper-list">
        <SheenCard className="spirit-shelf-bento__card">
          <Text type="tertiary" size="small">作品规模概览</Text>
          <div className="spirit-shelf-metrics paper-meta-row">
            <span><strong>{chapterCount}</strong> 章</span>
            <span><strong>{characterCount}</strong> 人物</span>
            <span><strong>{worldItemCount}</strong> 设定</span>
            <span><strong>{aiTaskCount}</strong> 生成任务</span>
          </div>
        </SheenCard>
        <SheenCard className="spirit-shelf-bento__card spirit-shelf-bento__card--wide">
          <Text type="tertiary" size="small">写作风格</Text>
          <Paragraph type={project.writingStyle ? undefined : 'tertiary'} ellipsis={{ rows: 3, showTooltip: true }} style={{ margin: '8px 0 0' }}>{displayText(project.writingStyle)}</Paragraph>
        </SheenCard>
      </div>
    </section>
  );
}

function primaryGenre(project: Project) {
  return project.genres.find((item) => item.isPrimary)?.genre ?? project.genres[0]?.genre;
}

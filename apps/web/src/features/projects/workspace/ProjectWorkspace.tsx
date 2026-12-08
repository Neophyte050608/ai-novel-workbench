import { readEntityModuleState, writeEntityModuleState, type WorkspaceSection } from '../../../shared/navigation/workspaceLocation';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Spin } from '@douyinfe/semi-ui';
import { WorkbenchShell } from '../../../shared/ui/workbench';
import { BookSpiritAvatar, type BookSpiritLive2DMood } from '../../../shared/ui/book-spirit';
import { dispatchBookSpiritCommand, type BookSpiritCommand } from '../../../shared/book-spirit/bookSpiritBus';
import { t } from '../../../shared/i18n';
import { moduleConfigs } from '../../entities/config';
import { ShelfDetail } from '../shelf/ProjectShelf';
import type { Project, UpdateProjectInput } from '../types';
import { BookSpiritDeskCompanion } from './BookSpiritDeskCompanion';
import { getWorkspaceNavGroups } from './workspaceNavigation';

const RelationshipWorkspace = lazy(() => import('../../relationships/RelationshipWorkspace').then((module) => ({ default: module.RelationshipWorkspace })));
const ChapterWorkspace = lazy(() => import('../../chapters/ChapterWorkspace').then((module) => ({ default: module.ChapterWorkspace })));
const PlanningWorkspace = lazy(() => import('../../planning/PlanningWorkspace').then((module) => ({ default: module.PlanningWorkspace })));
const AssetsModule = lazy(() => import('../../entities/AssetsModule').then((module) => ({ default: module.AssetsModule })));
const EntityModule = lazy(() => import('../../entities/EntityModule').then((module) => ({ default: module.EntityModule })));
const ProjectDossier = lazy(() => import('../dossier/ProjectDossier').then((module) => ({ default: module.ProjectDossier })));
const StoryPreparationWorkspace = lazy(() => import('../../story-preparation/StoryPreparationWorkspace').then((module) => ({ default: module.StoryPreparationWorkspace })));

export type WorkspaceJumpPatch = { chapterId?: string; sceneId?: string; chapterTab?: 'flow' | 'body' | 'summaries' | 'versions' | 'overview'; sceneTab?: 'plan' | 'version' | 'summary' | 'handoff'; volumeId?: string; planId?: string; preparationKind?: 'characters' | 'locations'; preparationQuickEntry?: boolean };

export function ProjectWorkspace({ project, activeSection, onSectionChange, onBack, onProjectUpdate, onProjectApplied, onProjectResourceChange, onDelete, chapterHistoryKey, preparationKind, preparationQuickEntry, preparationFromAiCreate }: { project?: Project; chapterHistoryKey: number; activeSection: WorkspaceSection; preparationKind?: 'characters' | 'locations'; preparationQuickEntry?: boolean; preparationFromAiCreate?: boolean; onSectionChange: (section: WorkspaceSection, patch?: WorkspaceJumpPatch) => void; onBack: () => void; onProjectUpdate: (projectId: string, input: UpdateProjectInput) => Promise<void>; onProjectApplied: (projectId: string) => Promise<void>; onProjectResourceChange?: (projectId: string) => void | Promise<void>; onDelete: (id: string) => void }) {
  const [spiritOpen, setSpiritOpen] = useState(false);
  const [spiritPendingCount, setSpiritPendingCount] = useState(0);
  const [spiritMood, setSpiritMood] = useState<BookSpiritLive2DMood>('idle');
  const projectId = project?.id;

  useEffect(() => {
    setSpiritOpen(false);
    setSpiritPendingCount(0);
  }, [projectId]);

  const handleNavigateAndDispatch = useCallback((
    section: WorkspaceSection,
    command: BookSpiritCommand,
    jumpPatch?: WorkspaceJumpPatch,
  ) => {
    if (!projectId) return;
    if (section !== activeSection || jumpPatch) {
      onSectionChange(section, jumpPatch);
    }
    dispatchBookSpiritCommand(projectId, command);
  }, [activeSection, onSectionChange, projectId]);

  if (!project) return <ShelfDetail project={project} onEnter={() => undefined} onDelete={onDelete} />;
  const refreshProjectCounts = () => onProjectResourceChange?.(project.id);
  const openCharacter = (characterId: string) => {
    writeEntityModuleState(project.id, 'characters', { ...readEntityModuleState(project.id, 'characters'), selectedId: characterId, query: '', filter: {}, detailTab: 'overview' });
    onSectionChange('characters');
  };
  const railAvatarMood = spiritMood === 'happy' ? 'idle' : spiritMood;
  const railLabel = spiritMood === 'writing'
    ? '书灵正在执笔推演…'
    : spiritPendingCount > 0
      ? `${spiritPendingCount} 份灵稿待审 · 点此查看`
      : t('workspace.spirit.idle');
  return (
    <>
      <WorkbenchShell
        title={project.title}
        subtitle={`${project._count?.chapters ?? 0} 章 · 书灵正在整理本书线索`}
        activeKey={activeSection}
        groups={getWorkspaceNavGroups(project)}
        onSelect={(section) => onSectionChange(section)}
        onBack={onBack}
        topbarExtra={(
          <button
            type="button"
            className="spirit-topbar-spirit-btn"
            data-book-spirit-trigger="true"
            aria-expanded={spiritOpen}
            onClick={() => setSpiritOpen((open) => !open)}
          >
            <span>书灵指令台{spiritPendingCount > 0 ? ` · ${spiritPendingCount}` : ''}</span>
            <kbd>Ctrl+K</kbd>
          </button>
        )}
        companion={(
          <button
            type="button"
            className="spirit-workbench-companion"
            data-book-spirit-trigger="true"
            aria-expanded={spiritOpen}
            onClick={() => setSpiritOpen((open) => !open)}
          >
            <BookSpiritAvatar size="sm" mood={railAvatarMood} />
            <span>{railLabel}</span>
          </button>
        )}
      >
        <Suspense fallback={<div role="status" style={{ padding: 32, textAlign: 'center' }}><Spin /><p>正在打开档案……</p></div>}>
        {activeSection === 'info' ? <ProjectDossier key={`${project.id}:${chapterHistoryKey}`} project={project} onSave={(input) => onProjectUpdate(project.id, input)} onProjectApplied={() => onProjectApplied(project.id)} onDelete={onDelete} onOpenPreparation={() => onSectionChange('preparation')} /> : activeSection === 'preparation' ? <StoryPreparationWorkspace key={`${project.id}:${preparationKind}:${preparationQuickEntry}:${chapterHistoryKey}`} project={project} initialKind={preparationKind} quickEntry={preparationQuickEntry} fromAiCreate={preparationFromAiCreate} onOpenDossier={() => onSectionChange('info')} onOpenStage={target => onSectionChange(target)} onChanged={refreshProjectCounts} /> : activeSection === 'planning' ? <PlanningWorkspace key={`${project.id}:${chapterHistoryKey}`} projectId={project.id} onChaptersChanged={refreshProjectCounts} onOpenPreparation={() => onSectionChange('preparation')} onOpenChapter={(chapterId) => onSectionChange('chapters', { chapterId })} /> : activeSection === 'chapters' ? <ChapterWorkspace key={`${project.id}:${chapterHistoryKey}`} projectId={project.id} onChaptersChanged={refreshProjectCounts} /> : activeSection === 'relationships' ? <RelationshipWorkspace key={`${project.id}:${chapterHistoryKey}`} projectId={project.id} onOpenCharacter={openCharacter}
          onOpenPreparation={() => onSectionChange('preparation')} onOpenFactions={() => onSectionChange('factions')}
          onOpenChapter={(chapterId, sceneId) => onSectionChange('chapters', { chapterId, sceneId, chapterTab: 'flow', sceneTab: 'version' })} /> : activeSection === 'assets' ? <AssetsModule key={`${project.id}:${chapterHistoryKey}`} projectId={project.id} /> : <EntityModule key={`${project.id}:${activeSection}`} projectId={project.id} config={moduleConfigs[activeSection]} onOpenRelationships={() => onSectionChange('relationships')} onRecordsChanged={refreshProjectCounts} onAiCompose={activeSection === 'characters' || activeSection === 'locations' ? () => onSectionChange('preparation', { preparationKind: activeSection, preparationQuickEntry: true }) : undefined} />}
        </Suspense>
      </WorkbenchShell>
      <BookSpiritDeskCompanion
        projectId={project.id}
        activeSection={activeSection}
        open={spiritOpen}
        onOpenChange={setSpiritOpen}
        onNavigateAndDispatch={handleNavigateAndDispatch}
        onPendingCountChange={setSpiritPendingCount}
        onMoodChange={setSpiritMood}
      />
    </>
  );
}

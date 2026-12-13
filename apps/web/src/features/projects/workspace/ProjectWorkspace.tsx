import { readEntityModuleState, writeEntityModuleState, type WorkspaceSection } from '../../../shared/navigation/workspaceLocation';
import { lazy, Suspense, useCallback, useMemo } from 'react';
import { Spin } from '@douyinfe/semi-ui';
import { moduleConfigs } from '../../entities/config';
import { ShelfDetail } from '../shelf/ProjectShelf';
import type { Project, UpdateProjectInput } from '../types';
import { BookSpiritRailStatus } from './BookSpiritRailStatus';
import { getWorkspaceNavGroups } from './workspaceNavigation';

const RelationshipWorkspace = lazy(() => import('../../relationships/RelationshipWorkspace').then((module) => ({ default: module.RelationshipWorkspace })));
const ChapterWorkspace = lazy(() => import('../../chapters/ChapterWorkspace').then((module) => ({ default: module.ChapterWorkspace })));
const PlanningWorkspace = lazy(() => import('../../planning/PlanningWorkspace').then((module) => ({ default: module.PlanningWorkspace })));
const AssetsModule = lazy(() => import('../../entities/AssetsModule').then((module) => ({ default: module.AssetsModule })));
const EntityModule = lazy(() => import('../../entities/EntityModule').then((module) => ({ default: module.EntityModule })));
const ProjectDossier = lazy(() => import('../dossier/ProjectDossier').then((module) => ({ default: module.ProjectDossier })));
const StoryPreparationWorkspace = lazy(() => import('../../story-preparation/StoryPreparationWorkspace').then((module) => ({ default: module.StoryPreparationWorkspace })));

export type WorkspaceJumpPatch = { chapterId?: string; sceneId?: string; chapterTab?: 'flow' | 'body' | 'summaries' | 'versions' | 'overview'; sceneTab?: 'plan' | 'version' | 'summary' | 'handoff'; volumeId?: string; planId?: string; preparationKind?: import('@ai-novel/shared-types').StoryEntityKind; preparationQuickEntry?: boolean };

export function ProjectWorkspace({ project, activeSection, onSectionChange, onBack, onProjectUpdate, onProjectApplied, onProjectResourceChange, onDelete, chapterHistoryKey, preparationKind, preparationQuickEntry, preparationFromAiCreate }: { project?: Project; chapterHistoryKey: number; activeSection: WorkspaceSection; preparationKind?: import('@ai-novel/shared-types').StoryEntityKind; preparationQuickEntry?: boolean; preparationFromAiCreate?: boolean; onSectionChange: (section: WorkspaceSection, patch?: WorkspaceJumpPatch) => void; onBack: () => void; onProjectUpdate: (projectId: string, input: UpdateProjectInput) => Promise<void>; onProjectApplied: (projectId: string) => Promise<void>; onProjectResourceChange?: (projectId: string) => void | Promise<void>; onDelete: (id: string) => void }) {
  const projectId = project?.id;
  const groups = useMemo(() => project ? getWorkspaceNavGroups(project) : [], [project]);
  const refreshProjectCounts = useCallback(() => projectId ? onProjectResourceChange?.(projectId) : undefined, [onProjectResourceChange, projectId]);
  const openCharacter = useCallback((characterId: string) => {
    if (!projectId) return;
    writeEntityModuleState(projectId, 'characters', { ...readEntityModuleState(projectId, 'characters'), selectedId: characterId, query: '', filter: {}, detailTab: 'overview' });
    onSectionChange('characters');
  }, [onSectionChange, projectId]);
  if (!project) return <ShelfDetail project={project} onEnter={() => undefined} onDelete={onDelete} />;
  return (
    <>
      <BookSpiritRailStatus
        key={project.id} projectId={project.id} onSectionChange={onSectionChange}
        title={project.title}
        subtitle={`${project._count?.chapters ?? 0} 章 · 书灵正在整理本书线索`}
        activeKey={activeSection}
        groups={groups}
        onSelect={(section) => onSectionChange(section as WorkspaceSection)}
        onBack={onBack}
      >
        <Suspense fallback={<div role="status" style={{ padding: 32, textAlign: 'center' }}><Spin /><p>正在打开档案……</p></div>}>
        {activeSection === 'info' ? <ProjectDossier key={`${project.id}:${chapterHistoryKey}`} project={project} onSave={(input) => onProjectUpdate(project.id, input)} onProjectApplied={() => onProjectApplied(project.id)} onDelete={onDelete} onOpenPreparation={() => onSectionChange('preparation')} /> : activeSection === 'preparation' ? <StoryPreparationWorkspace key={`${project.id}:${preparationKind}:${preparationQuickEntry}:${chapterHistoryKey}`} project={project} initialKind={preparationKind} quickEntry={preparationQuickEntry} fromAiCreate={preparationFromAiCreate} onOpenDossier={() => onSectionChange('info')} onOpenStage={target => onSectionChange(target)} onChanged={refreshProjectCounts} /> : activeSection === 'planning' ? <PlanningWorkspace key={`${project.id}:${chapterHistoryKey}`} projectId={project.id} onChaptersChanged={refreshProjectCounts} onOpenPreparation={() => onSectionChange('preparation')} onOpenChapter={(chapterId) => onSectionChange('chapters', { chapterId })} /> : activeSection === 'chapters' ? <ChapterWorkspace key={`${project.id}:${chapterHistoryKey}`} projectId={project.id} onChaptersChanged={refreshProjectCounts} /> : activeSection === 'relationships' ? <RelationshipWorkspace key={`${project.id}:${chapterHistoryKey}`} projectId={project.id} onOpenCharacter={openCharacter}
          onOpenPreparation={() => onSectionChange('preparation')} onOpenFactions={() => onSectionChange('factions')}
          onOpenChapter={(chapterId, sceneId) => onSectionChange('chapters', { chapterId, sceneId, chapterTab: 'flow', sceneTab: 'version' })} /> : activeSection === 'assets' ? <AssetsModule key={`${project.id}:${chapterHistoryKey}`} projectId={project.id} onRecordsChanged={refreshProjectCounts} onOpenPreparation={kind => onSectionChange('preparation', { preparationKind: kind })} /> : <EntityModule key={`${project.id}:${activeSection}`} projectId={project.id} config={moduleConfigs[activeSection]} onOpenRelationships={() => onSectionChange('relationships')} onRecordsChanged={refreshProjectCounts} onOpenPreparation={kind => onSectionChange('preparation', { preparationKind: kind })} onAiCompose={activeSection === 'characters' || activeSection === 'locations' ? () => onSectionChange('preparation', { preparationKind: activeSection, preparationQuickEntry: true }) : undefined} />}
        </Suspense>
      </BookSpiritRailStatus>
    </>
  );
}

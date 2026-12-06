import { readEntityModuleState, writeEntityModuleState, type WorkspaceSection } from '../../../shared/navigation/workspaceLocation';
import { lazy, Suspense } from 'react';
import { Spin } from '@douyinfe/semi-ui';
import { WorkbenchShell } from '../../../shared/ui/workbench';
import { BookSpiritAvatar } from '../../../shared/ui/book-spirit';
import { t } from '../../../shared/i18n';
import { moduleConfigs } from '../../entities/config';
import { ShelfDetail } from '../shelf/ProjectShelf';
import type { Project, UpdateProjectInput } from '../types';
import { getWorkspaceNavGroups } from './workspaceNavigation';

const RelationshipWorkspace = lazy(() => import('../../relationships/RelationshipWorkspace').then((module) => ({ default: module.RelationshipWorkspace })));
const ChapterWorkspace = lazy(() => import('../../chapters/ChapterWorkspace').then((module) => ({ default: module.ChapterWorkspace })));
const PlanningWorkspace = lazy(() => import('../../planning/PlanningWorkspace').then((module) => ({ default: module.PlanningWorkspace })));
const SceneWorkspace = lazy(() => import('../../scenes/SceneWorkspace').then((module) => ({ default: module.SceneWorkspace })));
const AssetsModule = lazy(() => import('../../entities/AssetsModule').then((module) => ({ default: module.AssetsModule })));
const EntityModule = lazy(() => import('../../entities/EntityModule').then((module) => ({ default: module.EntityModule })));
const ProjectDossier = lazy(() => import('../dossier/ProjectDossier').then((module) => ({ default: module.ProjectDossier })));
const StoryPreparationWorkspace = lazy(() => import('../../story-preparation/StoryPreparationWorkspace').then((module) => ({ default: module.StoryPreparationWorkspace })));

export type WorkspaceJumpPatch = { chapterId?: string; sceneId?: string; chapterTab?: 'flow' | 'body' | 'summaries' | 'versions' | 'overview'; sceneTab?: 'plan' | 'version' | 'summary' | 'handoff'; preparationKind?: 'characters' | 'locations'; preparationQuickEntry?: boolean };

export function ProjectWorkspace({ project, activeSection, onSectionChange, onBack, onProjectUpdate, onProjectApplied, onProjectResourceChange, onDelete, chapterHistoryKey, preparationKind, preparationQuickEntry, preparationFromAiCreate }: { project?: Project; chapterHistoryKey: number; activeSection: WorkspaceSection; preparationKind?: 'characters' | 'locations'; preparationQuickEntry?: boolean; preparationFromAiCreate?: boolean; onSectionChange: (section: WorkspaceSection, patch?: WorkspaceJumpPatch) => void; onBack: () => void; onProjectUpdate: (projectId: string, input: UpdateProjectInput) => Promise<void>; onProjectApplied: (projectId: string) => Promise<void>; onProjectResourceChange?: (projectId: string) => void | Promise<void>; onDelete: (id: string) => void }) {
  if (!project) return <ShelfDetail project={project} onEnter={() => undefined} onDelete={onDelete} />;
  const refreshProjectCounts = () => onProjectResourceChange?.(project.id);
  const openCharacter = (characterId: string) => {
    writeEntityModuleState(project.id, 'characters', { ...readEntityModuleState(project.id, 'characters'), selectedId: characterId, query: '', filter: {}, detailTab: 'overview' });
    onSectionChange('characters');
  };
  return (
    <WorkbenchShell
      title={project.title}
      subtitle={`${project._count?.chapters ?? 0} 章 · 书灵正在整理本书线索`}
      activeKey={activeSection}
      groups={getWorkspaceNavGroups(project)}
      onSelect={(section) => onSectionChange(section)}
      onBack={onBack}
      companion={<div className="spirit-workbench-companion"><BookSpiritAvatar size="sm" mood="idle" /><span>{t('workspace.spirit.idle')}</span></div>}
    >
      <Suspense fallback={<div role="status" style={{ padding: 32, textAlign: 'center' }}><Spin /><p>正在打开档案……</p></div>}>
      {activeSection === 'info' ? <ProjectDossier key={`${project.id}:${chapterHistoryKey}`} project={project} onSave={(input) => onProjectUpdate(project.id, input)} onProjectApplied={() => onProjectApplied(project.id)} onDelete={onDelete} onOpenPreparation={() => onSectionChange('preparation')} /> : activeSection === 'preparation' ? <StoryPreparationWorkspace key={`${project.id}:${preparationKind}:${preparationQuickEntry}:${chapterHistoryKey}`} project={project} initialKind={preparationKind} quickEntry={preparationQuickEntry} fromAiCreate={preparationFromAiCreate} onOpenDossier={() => onSectionChange('info')} onOpenStage={target => onSectionChange(target)} onChanged={refreshProjectCounts} /> : activeSection === 'planning' ? <PlanningWorkspace key={`${project.id}:${chapterHistoryKey}`} projectId={project.id} onChaptersChanged={refreshProjectCounts} onOpenPreparation={() => onSectionChange('preparation')} onOpenChapter={(chapterId) => onSectionChange('chapters', { chapterId })} /> : activeSection === 'chapters' ? <ChapterWorkspace key={`${project.id}:${chapterHistoryKey}`} projectId={project.id} onChaptersChanged={refreshProjectCounts} /> : activeSection === 'scenes' ? <SceneWorkspace key={`${project.id}:${chapterHistoryKey}`} projectId={project.id} onOpenChapter={(chapterId, sceneId) => onSectionChange('chapters', { chapterId, sceneId, chapterTab: 'flow', sceneTab: 'version' })} /> : activeSection === 'relationships' ? <RelationshipWorkspace key={`${project.id}:${chapterHistoryKey}`} projectId={project.id} onOpenCharacter={openCharacter}
        onOpenPreparation={() => onSectionChange('preparation')} onOpenFactions={() => onSectionChange('factions')}
        onOpenChapter={(chapterId, sceneId) => onSectionChange('chapters', { chapterId, sceneId, chapterTab: 'flow', sceneTab: 'version' })} /> : activeSection === 'assets' ? <AssetsModule key={`${project.id}:${chapterHistoryKey}`} projectId={project.id} /> : <EntityModule key={`${project.id}:${activeSection}`} projectId={project.id} config={moduleConfigs[activeSection]} onOpenRelationships={() => onSectionChange('relationships')} onRecordsChanged={refreshProjectCounts} onAiCompose={activeSection === 'characters' || activeSection === 'locations' ? () => onSectionChange('preparation', { preparationKind: activeSection, preparationQuickEntry: true }) : undefined} />}
      </Suspense>
    </WorkbenchShell>
  );
}

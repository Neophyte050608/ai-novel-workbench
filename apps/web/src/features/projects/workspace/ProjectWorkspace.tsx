import '../../scenes/sceneWorkspace.css';
import '../../entities/entitySurfaces.css';
import '../projectSurfaces.css';
import { readEntityModuleState, writeEntityModuleState, type WorkspaceSection } from '../../../shared/navigation/workspaceLocation';
import { RelationshipWorkspace } from '../../relationships/RelationshipWorkspace';
import { WorkbenchShell } from '../../../shared/ui/workbench';
import { BookSpiritAvatar } from '../../../shared/ui/book-spirit';
import { t } from '../../../shared/i18n';
import { ChapterWorkspace } from '../../chapters/ChapterWorkspace';
import { PlanningWorkspace } from '../../planning/PlanningWorkspace';
import { SceneWorkspace } from '../../scenes/SceneWorkspace';
import { moduleConfigs } from '../../entities/config';
import { AssetsModule } from '../../entities/AssetsModule';
import { EntityModule } from '../../entities/EntityModule';
import { ProjectDossier } from '../dossier/ProjectDossier';
import { ShelfDetail } from '../shelf/ProjectShelf';
import type { Project, UpdateProjectInput } from '../types';
import { getWorkspaceNavGroups } from './workspaceNavigation';

export type WorkspaceJumpPatch = { chapterId?: string; sceneId?: string; chapterTab?: 'flow' | 'body' | 'summaries' | 'versions' | 'overview'; sceneTab?: 'plan' | 'version' | 'summary' | 'handoff' };

export function ProjectWorkspace({ project, activeSection, onSectionChange, onBack, onProjectUpdate, onProjectApplied, onProjectResourceChange, onDelete, chapterHistoryKey }: { project?: Project; chapterHistoryKey: number; activeSection: WorkspaceSection; onSectionChange: (section: WorkspaceSection, patch?: WorkspaceJumpPatch) => void; onBack: () => void; onProjectUpdate: (projectId: string, input: UpdateProjectInput) => Promise<void>; onProjectApplied: (projectId: string) => Promise<void>; onProjectResourceChange?: (projectId: string) => void | Promise<void>; onDelete: (id: string) => void }) {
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
      {activeSection === 'info' ? <ProjectDossier key={`${project.id}:${chapterHistoryKey}`} project={project} onSave={(input) => onProjectUpdate(project.id, input)} onProjectApplied={() => onProjectApplied(project.id)} onDelete={onDelete} /> : activeSection === 'planning' ? <PlanningWorkspace key={`${project.id}:${chapterHistoryKey}`} projectId={project.id} onChaptersChanged={refreshProjectCounts} /> : activeSection === 'chapters' ? <ChapterWorkspace key={`${project.id}:${chapterHistoryKey}`} projectId={project.id} onChaptersChanged={refreshProjectCounts} /> : activeSection === 'scenes' ? <SceneWorkspace key={`${project.id}:${chapterHistoryKey}`} projectId={project.id} onOpenChapter={(chapterId, sceneId) => onSectionChange('chapters', { chapterId, sceneId, chapterTab: 'flow', sceneTab: 'version' })} /> : activeSection === 'relationships' ? <RelationshipWorkspace key={`${project.id}:${chapterHistoryKey}`} projectId={project.id} onOpenCharacter={openCharacter} /> : activeSection === 'assets' ? <AssetsModule key={`${project.id}:${chapterHistoryKey}`} projectId={project.id} /> : <EntityModule key={`${project.id}:${activeSection}`} projectId={project.id} config={moduleConfigs[activeSection]} onOpenRelationships={() => onSectionChange('relationships')} onRecordsChanged={refreshProjectCounts} />}
    </WorkbenchShell>
  );
}

import { lazy, Suspense, useLayoutEffect, useRef } from 'react';
import { ProjectShelf } from '../features/projects/shelf/ProjectShelf';
import type { CreateProjectInput, UpdateProjectInput } from '../features/projects/types';
import { useProjectCollection } from '../features/projects/useProjectCollection';
import { ProjectWorkspace, type WorkspaceJumpPatch } from '../features/projects/workspace/ProjectWorkspace';
import type { useProjectNavigation } from '../features/projects/workspace/useProjectNavigation';
import type { WorkspaceSection } from '../shared/navigation/workspaceLocation';

type Navigation = ReturnType<typeof useProjectNavigation>;
const ProjectCreatePage = lazy(() => import('../features/projects/create/ProjectCreatePage').then((module) => ({ default: module.ProjectCreatePage })));

export function NovelWorkspacePage({ location, navigate, openShelf, openCreate, openWorkspace, openSection, chapterHistoryKey }: Navigation) {
  const collection = useProjectCollection(location.projectId);
  const { selectedProject } = collection;
  const selectedProjectId = selectedProject?.id;
  const activeSection = location.section ?? 'info';
  const needsFallback = selectedProjectId !== undefined && selectedProjectId !== location.projectId;
  const currentLocation = useRef<Navigation['location']>();

  useLayoutEffect(() => {
    currentLocation.current = location;
    return () => { currentLocation.current = undefined; };
  }, [location]);

  // Resolve stale IDs before mounting legacy detail readers. Switching the project
  // through the coordinator drops the old project's scoped detail fields.
  useLayoutEffect(() => {
    if (needsFallback && location.view !== 'manual-create') {
      navigate({ projectId: selectedProjectId, section: location.view === 'workspace' ? activeSection : undefined }, 'replace');
    }
  }, [activeSection, location.view, navigate, needsFallback, selectedProjectId]);

  const isCurrent = () => currentLocation.current === location;
  const backToShelf = () => {
    if (isCurrent()) openShelf(selectedProjectId ?? location.projectId);
  };

  async function handleCreate(selection?: Pick<CreateProjectInput, 'genreIds' | 'tagIds'>) {
    return collection.createFromForm(selection, isCurrent, enterCreatedProject);
  }

  async function handleCreateFromInput(input: CreateProjectInput) {
    return collection.createFromInput(input, isCurrent, (projectId) => enterCreatedProject(projectId, true));
  }

  function enterCreatedProject(projectId?: string, fromAi = false) {
    if (projectId && isCurrent()) {
      navigate({ app: 'shelf', view: 'workspace', projectId, section: fromAi ? 'preparation' : 'info',
        ...(fromAi ? { preparationFromAiCreate: true } : {}) }, 'replace');
    }
  }

  async function handleDelete(id: string) {
    if (!isCurrent() || id !== selectedProjectId) return;
    await collection.removeProject(id, (projectId) => {
      const current = currentLocation.current;
      // A section change does not leave the novel being deleted.
      if (isCurrent() || (current?.view === 'workspace' && current.projectId === id)) {
        openShelf(projectId);
      }
    });
  }

  function handleSectionChange(section: WorkspaceSection, patch?: WorkspaceJumpPatch) {
    if (!isCurrent() || !selectedProjectId || needsFallback) return;
    openSection(section, patch);
  }

  async function handleProjectUpdate(projectId: string, input: UpdateProjectInput) {
    if (isCurrent() && !needsFallback && projectId === selectedProjectId) {
      await collection.handleProjectUpdate(projectId, input);
    }
  }

  async function handleProjectResourceChange(projectId: string) {
    if (isCurrent() && !needsFallback && projectId === selectedProjectId) {
      await collection.refreshProject(projectId);
    }
  }

  if (location.view === 'workspace') {
    if (needsFallback) return null;
    return <ProjectWorkspace project={selectedProject} activeSection={activeSection} preparationKind={location.preparationKind} preparationQuickEntry={location.preparationQuickEntry} preparationFromAiCreate={location.preparationFromAiCreate} onSectionChange={handleSectionChange} onBack={backToShelf} onProjectUpdate={handleProjectUpdate} onProjectApplied={collection.handleProjectApplied} onProjectResourceChange={handleProjectResourceChange} onDelete={handleDelete} chapterHistoryKey={chapterHistoryKey} />;
  }

  if (location.view === 'manual-create') {
    return (
      <main className="project-create-page">
        <Suspense fallback={<div role="status" style={{ padding: 32 }}>正在打开新书页……</div>}>
          <ProjectCreatePage {...collection.createProps} onBack={backToShelf} onCreate={handleCreate} onCreateFromInput={handleCreateFromInput} />
        </Suspense>
      </main>
    );
  }

  return <ProjectShelf projects={collection.projects} selectedProject={selectedProject} loading={collection.loading} onSelect={openShelf} onEnter={() => { if (selectedProjectId) openWorkspace(selectedProjectId); }} onCreate={openCreate} onDelete={handleDelete} />;
}

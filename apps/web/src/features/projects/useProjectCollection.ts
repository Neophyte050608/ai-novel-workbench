import { useCallback, useEffect, useRef, useState, type ComponentProps } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Notification, type Form } from '@douyinfe/semi-ui';
import { t } from '../../shared/i18n';
import { buildProjectCreateInput, buildReviewedProjectCreateInput } from './create/projectCreateInput';
import { createProject, deleteProject, getProject, listGenres, listProjects, listTags, updateProject } from './api';
import { itemsFromResponse } from '../../shared/api/itemsFromResponse';
import { queryKeys } from '../../shared/query/keys';
import type { CreateProjectInput, Project, TaxonomyItem, UpdateProjectInput } from './types';

type FormApi = Parameters<NonNullable<ComponentProps<typeof Form>['getFormApi']>>[0];
type TaxonomySelection = Pick<CreateProjectInput, 'genreIds' | 'tagIds'>;
type OnRefreshed = (projectId?: string) => void;

export function useProjectCollection(projectId?: string) {
  const queryClient = useQueryClient();
  const [projects, setProjects] = useState<Project[]>([]);
  const [genres, setGenres] = useState<TaxonomyItem[]>([]);
  const [tags, setTags] = useState<TaxonomyItem[]>([]);
  const [creating, setCreating] = useState(false);
  const formApi = useRef<FormApi>();
  const lifetime = useRef(0);
  const listRequest = useRef(0);
  const projectRequests = useRef(new Map<string, number>());
  const projectChanges = useRef(new Map<string, number>());
  const changeVersion = useRef(0);

  const projectsQuery = useQuery({ queryKey: queryKeys.projects(), queryFn: async () => itemsFromResponse<Project>(await listProjects()) });
  const taxonomyQuery = useQuery({ queryKey: queryKeys.taxonomies(), queryFn: async () => {
    const [genres, tags] = await Promise.all([listGenres(), listTags()]);
    return { genres, tags };
  } });
  const loading = projectsQuery.isLoading || taxonomyQuery.isLoading;

  useEffect(() => { if (projectsQuery.data) setProjects(projectsQuery.data); }, [projectsQuery.data]);
  useEffect(() => { if (taxonomyQuery.data) { setGenres(taxonomyQuery.data.genres); setTags(taxonomyQuery.data.tags); } }, [taxonomyQuery.data]);
  useEffect(() => {
    if (projectsQuery.error || taxonomyQuery.error) {
      const error = projectsQuery.error ?? taxonomyQuery.error;
      Notification.error({ title: t('messages.loadFailed'), content: String((error as Error).message ?? error) });
    }
  }, [projectsQuery.error, taxonomyQuery.error]);

  const setFormApi = useCallback((api: FormApi) => { formApi.current = api; }, []);

  const refresh = useCallback(async (nextSelectedId?: string, onRefreshed?: OnRefreshed) => {
    const request = ++listRequest.current;
    const owner = lifetime.current;
    const version = changeVersion.current;
    const data = await queryClient.fetchQuery({ queryKey: queryKeys.projects(), queryFn: async () => itemsFromResponse<Project>(await listProjects()) });
    if (request !== listRequest.current || owner !== lifetime.current) return;

    // A list request started before a project save must not overwrite that save.
    const changedIds = new Set([...projectChanges.current].filter(([, changed]) => changed > version).map(([id]) => id));
    setProjects((current) => {
      const currentById = new Map(current.map((project) => [project.id, project]));
      return data.map((project) => (changedIds.has(project.id) && currentById.get(project.id)) || project);
    });
    onRefreshed?.(data.find((project) => project.id === nextSelectedId)?.id ?? data[0]?.id);
  }, [queryClient]);

  useEffect(() => {
    lifetime.current += 1;
    return () => { lifetime.current += 1; };
  }, [projectId]);

  async function submitCreate(input: CreateProjectInput, isCurrent: () => boolean, onRefreshed: OnRefreshed) {
    if (!isCurrent()) return false;
    const owner = lifetime.current;
    setCreating(true);
    try {
      const created = await createProject(input);
      if (owner !== lifetime.current) return false;
      Notification.success({ title: t('projects.createSuccess') });
      if (isCurrent()) formApi.current?.reset();
      await refresh(created.id, onRefreshed);
      return true;
    } catch (error) {
      if (owner === lifetime.current) Notification.error({ title: t('messages.createFailed'), content: String((error as Error).message ?? error) });
      return false;
    } finally {
      if (owner === lifetime.current) setCreating(false);
    }
  }

  async function createFromInput(input: CreateProjectInput, isCurrent: () => boolean, onRefreshed: OnRefreshed) {
    return submitCreate(buildReviewedProjectCreateInput(input), isCurrent, onRefreshed);
  }

  async function createFromForm(selection: TaxonomySelection | undefined, isCurrent: () => boolean, onRefreshed: OnRefreshed) {
    if (!formApi.current || !isCurrent()) return false;
    const values = { ...(await formApi.current.validate() as CreateProjectInput & { idea?: string }), ...selection };
    return submitCreate(buildProjectCreateInput(values), isCurrent, onRefreshed);
  }

  async function syncProject(id: string, fetchProject: () => Promise<Project>) {
    const owner = lifetime.current;
    const request = (projectRequests.current.get(id) ?? 0) + 1;
    projectRequests.current.set(id, request);
    const updated = await fetchProject();
    if (owner !== lifetime.current) return false;
    if (request === projectRequests.current.get(id) && updated.id === id) {
      projectChanges.current.set(id, ++changeVersion.current);
      queryClient.setQueryData<Project[]>(queryKeys.projects(), (current = []) => current.map((project) => (project.id === id ? updated : project)));
      queryClient.setQueryData<Project>(queryKeys.project(id), updated);
      setProjects((current) => current.map((project) => (project.id === id ? updated : project)));
    }
    return true;
  }

  async function handleProjectUpdate(id: string, input: UpdateProjectInput) {
    if (await syncProject(id, () => updateProject(id, input))) Notification.success({ title: t('messages.saveSuccess') });
  }

  async function handleProjectApplied(id: string) {
    await syncProject(id, () => getProject(id));
    await queryClient.invalidateQueries({ queryKey: queryKeys.projects() });
  }

  async function refreshProject(id: string) {
    await syncProject(id, () => getProject(id));
  }

  async function removeProject(id: string, onRefreshed: OnRefreshed) {
    const owner = lifetime.current;
    try {
      await deleteProject(id);
      if (owner !== lifetime.current) return;
      projectRequests.current.set(id, (projectRequests.current.get(id) ?? 0) + 1);
      Notification.success({ title: t('projects.deleteSuccess') });
      queryClient.setQueryData<Project[]>(queryKeys.projects(), (current = []) => current.filter((project) => project.id !== id));
      await queryClient.invalidateQueries({ queryKey: queryKeys.projects() });
      await refresh(projects.find((project) => project.id !== id)?.id, onRefreshed);
    } catch (error) {
      if (owner === lifetime.current) Notification.error({ title: t('messages.deleteFailed'), content: String((error as Error).message ?? error) });
    }
  }

  return {
    projects,
    selectedProject: projects.find((project) => project.id === projectId) ?? projects[0],
    loading,
    createProps: { genres, tags, creating, setFormApi },
    createFromForm,
    createFromInput,
    handleProjectUpdate,
    handleProjectApplied,
    refreshProject,
    removeProject,
  };
}

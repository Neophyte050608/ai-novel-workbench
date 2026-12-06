import { useLayoutEffect, useRef, useState } from 'react';
import { useUnsavedChangesGuard } from '../../../shared/hooks/useUnsavedChangesGuard';
import type { Project, UpdateProjectInput } from '../types';
import { buildProjectUpdateInput, type DossierItem } from './projectDossierModel';

type EditMode = 'all' | DossierItem['key'];
type Session = { projectId: string; revision: number; busy: boolean };
function initialValues(project: Project): Record<string, unknown> {
  return { ...project, genreIds: [...project.genres].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)).map((item) => item.genre.id), tagIds: project.tags.map((item) => item.tag.id) };
}

export function useDossierEditor({ project, onSave }: { project: Project; onSave: (input: UpdateProjectInput) => Promise<void> }) {
  const [mode, setMode] = useState<EditMode>();
  const [values, setValues] = useState(() => initialValues(project));
  const [formInitialValues, setFormInitialValues] = useState(() => initialValues(project));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  const session = useRef<Session>();
  const currentProject = useRef(project);
  currentProject.current = project;
  const baseline = useRef(initialValues(project));
  const pending = useRef<(() => void)>();
  const guard = useUnsavedChangesGuard();
  const { resetDirty } = guard;
  useLayoutEffect(() => {
    session.current = { projectId: project.id, revision: 0, busy: false };
    setMode(undefined);
    setValues(initialValues(currentProject.current));
    setFormInitialValues(initialValues(currentProject.current));
    setSaving(false); setError(undefined); setConfirming(false);
    pending.current = undefined;
    resetDirty('dossier');
    return () => { session.current = undefined; };
  }, [project.id, resetDirty]); // New data for the same book must not reset live input.

  function request(action: () => void) {
    if (session.current?.busy) return;
    if (guard.isDirty('dossier')) { pending.current = action; setConfirming(true); }
    else action();
  }
  function start(next: EditMode) {
    if (mode === next) return;
    request(() => {
      baseline.current = initialValues(project);
      setValues(baseline.current);
      setFormInitialValues(baseline.current);
      setMode(next); setError(undefined); setConfirming(false);
    });
  }
  function updateValues(next: Record<string, unknown>) {
    if (!session.current) return;
    session.current.revision++;
    setValues(next);
    guard.markDirty('dossier');
    setError(undefined);
  }
  function update(key: string, value: unknown) { updateValues({ ...values, [key]: value }); }
  function exit() { request(() => { setMode(undefined); setError(undefined); setConfirming(false); }); }
  function stay() { pending.current = undefined; setConfirming(false); }
  function discard() {
    const action = pending.current;
    guard.resetDirty('dossier');
    stay();
    action?.();
  }
  async function save() {
    const owner = session.current;
    if (!owner || owner.busy || !mode) return;
    const changed = mode === 'all'
      ? Object.fromEntries(Object.entries(values).filter(([key, value]) => {
        const normalize = (value: unknown) => value === '' || value === undefined ? null : value;
        return JSON.stringify(normalize(value)) !== JSON.stringify(normalize(baseline.current[key]));
      }))
      : { [mode]: values[mode] };
    if ('title' in changed && !String(changed.title ?? '').trim()) { setError('小说名不能为空'); return; }
    if ('language' in changed && !String(changed.language ?? '').trim()) { setError('语言不能为空'); return; }
    for (const key of ['estimatedChapters', 'wordsPerChapter']) {
      const value = changed[key];
      if (value !== null && value !== undefined && value !== '' && (!Number.isInteger(Number(value)) || Number(value) < 0)) {
        setError(`${key === 'estimatedChapters' ? '预计章节' : '单章字数'}须为非负整数`); return;
      }
    }
    // Normalize only submitted keys: the full model treats absent optional fields as null.
    const normalized = buildProjectUpdateInput(changed);
    const input = Object.fromEntries(Object.keys(changed).filter((key) => key in normalized).map((key) => [key, normalized[key as keyof UpdateProjectInput]])) as UpdateProjectInput;
    if ('genreIds' in changed) {
      input.genreIds = changed.genreIds as string[];
      input.primaryGenreId = input.genreIds[0] ?? null;
    }
    if ('tagIds' in changed) input.tagIds = changed.tagIds as string[];
    if (!Object.keys(input).length) {
      guard.resetDirty('dossier'); setMode(undefined); stay(); return;
    }
    owner.busy = true;
    const revision = owner.revision;
    setSaving(true); setError(undefined);
    try {
      await onSave(input);
      if (session.current !== owner) return;
      baseline.current = { ...baseline.current, ...changed };
      if (owner.revision === revision) {
        guard.resetDirty('dossier');
        setMode(undefined); stay();
      }
    } catch (cause) {
      if (session.current === owner) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (session.current === owner) { owner.busy = false; setSaving(false); }
    }
  }
  return { mode, values, formInitialValues, saving, error, confirming, dirty: guard.isDirty('dossier'), start, update, updateValues, exit, stay, discard, save };
}

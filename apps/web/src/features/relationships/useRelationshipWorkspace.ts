import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Form } from '@douyinfe/semi-ui';
import { createRelationship, updateRelationship, confirmRelationship, archiveRelationship, deleteRelationship } from '../entities/api';
import type { Character, Relationship, RelationshipInput } from '../entities/types';
import { useUnsavedChangesGuard } from '../../shared/hooks/useUnsavedChangesGuard';
import { loadCharacterRelationshipData } from './relationshipData';
import { relationshipEditorInput, relationshipInitialValues } from './relationshipEditorModel';

type FormApi = Parameters<NonNullable<React.ComponentProps<typeof Form>['getFormApi']>>[0];
type Editor = { key: number; mode: 'create' | 'edit'; item?: Relationship; initial: Record<string, unknown> };
export function useRelationshipWorkspace(projectId: string) {
  const [data, setData] = useState<{ characters: Character[]; relationships: Relationship[] }>({ characters: [], relationships: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editor, setEditor] = useState<Editor>();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<{ title: string; message: string }>();
  const [formApi, setFormApi] = useState<FormApi>();
  const [actionBusy, setActionBusy] = useState(false);
  const latest = useRef(editor);
  latest.current = editor;
  const owner = useRef<object>();
  const request = useRef(0);
  const sequence = useRef(0);
  const lock = useRef<object>();
  const actionLock = useRef(false);
  const guard = useUnsavedChangesGuard();
  const resetDirty = guard.resetDirty;
  useLayoutEffect(() => {
    const requestCounter = request;
    owner.current = {};
    setData({ characters: [], relationships: [] });
    setEditor(undefined); latest.current = undefined;
    setSaving(false); lock.current = undefined;
    setActionBusy(false); actionLock.current = false;
    resetDirty('relationship');
    return () => { owner.current = undefined; requestCounter.current++; latest.current = undefined; lock.current = undefined; };
  }, [projectId, resetDirty]);
  useEffect(() => { void reload(); }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function reload() {
    const scope = owner.current;
    const id = ++request.current;
    setLoading(true); setError('');
    try {
      const next = await loadCharacterRelationshipData(projectId, () => owner.current !== scope || request.current !== id);
      if (next && scope === owner.current && request.current === id) setData(next);
    } catch (cause) {
      if (scope === owner.current && request.current === id) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (scope === owner.current && request.current === id) setLoading(false);
    }
  }
  function openEditor(item?: Relationship, newStage = false) {
    if (!guard.confirmDiscard('relationship')) return false;
    resetDirty('relationship');
    setSaveError(undefined);
    setEditor({ key: ++sequence.current, mode: !item || newStage ? 'create' : 'edit', item,
      initial: { ...relationshipInitialValues(item), ...(newStage ? { isCurrent: false, startsAt: '', endsAt: '' } : {}) } });
    return true;
  }
  function closeEditor() { resetDirty('relationship'); setEditor(undefined); latest.current = undefined; }
  function markDirty() { guard.markDirty('relationship'); setSaveError(undefined); setEditor(current => current ? { ...current } : current); }
  async function save() {
    if (!editor || !formApi || lock.current || actionLock.current) return;
    const submitted = editor;
    const snapshot = structuredClone(formApi.getValues());
    const scope = owner.current;
    const same = () => scope === owner.current && latest.current?.key === submitted.key;
    const token = {}; lock.current = token; setSaving(true); setSaveError(undefined);
    try {
      await formApi.validate();
      if (!same()) return;
      const input = relationshipEditorInput(snapshot, submitted.mode === 'create');
      const saved = submitted.mode === 'create' ? await createRelationship(projectId, input as RelationshipInput)
        : await updateRelationship(projectId, submitted.item!.id, input);
      if (scope !== owner.current) return;
      setData(current => ({ ...current, relationships: current.relationships.some(item => item.id === saved.id)
        ? current.relationships.map(item => item.id === saved.id ? saved : item) : [...current.relationships, saved] }));
      if (!same()) return;
      const changed = JSON.stringify(formApi.getValues()) !== JSON.stringify(snapshot);
      setEditor(current => {
        if (!current || current.key !== submitted.key) return current;
        if (changed) return { ...current, mode: 'edit', item: saved };
        resetDirty('relationship');
        return undefined;
      });
    } catch (cause) {
      if (same()) setSaveError({ title: '关系保存失败', message: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      if (lock.current === token) { lock.current = undefined; setSaving(false); }
    }
  }
  async function lifecycle(item: Relationship, action: 'confirm' | 'archive' | 'delete') {
    if (actionLock.current || lock.current || !guard.confirmDiscard('relationship')) return false;
    const scope = owner.current;
    const startingEditor = latest.current;
    actionLock.current = true; setActionBusy(true);
    try {
      const saved = action === 'confirm' ? await confirmRelationship(projectId, item.id)
        : action === 'archive' ? await archiveRelationship(projectId, item.id) : await deleteRelationship(projectId, item.id);
      if (scope !== owner.current) return false;
      if (latest.current === startingEditor) closeEditor();
      setData(current => ({ ...current, relationships: action === 'delete' ? current.relationships.filter(row => row.id !== item.id)
        : current.relationships.map(row => row.id === saved.id ? saved : row) }));
      return true;
    } catch (cause) {
      if (scope === owner.current) setSaveError({ title: '关系操作失败', message: cause instanceof Error ? cause.message : String(cause) });
      return false;
    } finally {
      if (scope === owner.current) { actionLock.current = false; setActionBusy(false); }
    }
  }
  return { data, loading, error, reload, editor, saving, saveError, setFormApi, guard, markDirty, openEditor, closeEditor, save, lifecycle, actionBusy };
}

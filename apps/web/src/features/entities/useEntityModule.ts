import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { confirmUnsavedNavigation } from '../../shared/hooks/unsavedChangesRegistry';
import { useUnsavedChangesGuard } from '../../shared/hooks/useUnsavedChangesGuard';
import { t } from '../../shared/i18n';
import { readEntityModuleState, writeEntityModuleState } from '../../shared/navigation/workspaceLocation';
import { moduleConfigs } from './config';
import { draftRecord, filterEntityRecords, isPersistedEntityId, mergeSavedRecord, type DetailTab, type EntityRecord, type FilterState, type ModuleKind } from './model';

type EditorFormApi = { validate: () => Promise<Record<string, unknown>> };
type Notice = { type: 'success' | 'error'; title: string; content?: string };
export type EntityModuleDependencies = {
  loadRecords: (projectId: string, kind: ModuleKind) => Promise<EntityRecord[]>;
  loadProfile: (projectId: string, kind: ModuleKind, id: string) => Promise<EntityRecord | undefined>;
  saveRecord: (projectId: string, kind: ModuleKind, selected: EntityRecord, values: Record<string, unknown>) => Promise<EntityRecord>;
  deleteRecord: (projectId: string, kind: ModuleKind, id: string) => Promise<void>;
  notify?: (notice: Notice) => void;
};

const dirtyKey = 'entity-detail';
const ignoreNotice = () => {};
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);

export function useEntityModule({ projectId, kind, loadRecords, loadProfile, saveRecord, deleteRecord, notify = ignoreNotice, onRecordsChanged }: EntityModuleDependencies & { projectId: string; kind: ModuleKind; onRecordsChanged?: () => void | Promise<void> }) {
  const scope = useMemo(() => ({ projectId, kind }), [projectId, kind]);
  const initial = useMemo(() => {
    const stored = readEntityModuleState(scope.projectId, scope.kind);
    return { selectedId: isPersistedEntityId(stored.selectedId) ? stored.selectedId : undefined, query: stored.query ?? '', filter: stored.filter ?? {}, detailTab: stored.detailTab ?? 'overview' };
  }, [scope]);
  const [activeScope, setActiveScope] = useState(scope);
  const [baseRecords, setRecords] = useState<EntityRecord[]>([]);
  const [profile, setProfile] = useState<EntityRecord>();
  const [profileRevision, setProfileRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string>();
  const [selectedId, setSelectedId] = useState(initial.selectedId);
  const [query, setQuery] = useState(initial.query);
  const [filter, setFilter] = useState<FilterState>(initial.filter);
  const [detailTab, setDetailTab] = useState<DetailTab>(initial.detailTab);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formApi, setFormApi] = useState<EditorFormApi>();
  const [editorError, setEditorError] = useState<string>();
  const { guard, markDirty, resetDirty } = useUnsavedChangesGuard();
  const currentScope = useRef<typeof scope | undefined>(scope);
  const currentId = useRef(initial.selectedId);
  const listRequest = useRef(0);
  const profileRequest = useRef(0);
  const mutation = useRef(0);
  const listPending = useRef(false);

  useLayoutEffect(() => {
    const requests = { list: listRequest, profile: profileRequest, mutation };
    currentScope.current = scope;
    currentId.current = initial.selectedId;
    setActiveScope(scope);
    setRecords([]);
    setProfile(undefined);
    setLoading(true);
    setLoadError(undefined);
    setSelectedId(initial.selectedId);
    setQuery(initial.query);
    setFilter(initial.filter);
    setDetailTab(initial.detailTab);
    setEditing(false);
    setSaving(false);
    setFormApi(undefined);
    setEditorError(undefined);
    resetDirty(dirtyKey);
    return () => {
      currentScope.current = undefined;
      requests.list.current++;
      requests.profile.current++;
      requests.mutation.current++;
      listPending.current = false;
    };
  }, [initial, resetDirty, scope]);

  const updateSelection = useCallback((nextId: string | undefined) => {
    if (currentId.current === nextId) return;
    currentId.current = nextId;
    profileRequest.current++;
    setProfile(undefined);
    setSelectedId(nextId);
  }, []);

  const retry = useCallback(async () => {
    if (currentScope.current !== scope) return;
    const request = ++listRequest.current;
    const id = currentId.current;
    const isCurrent = () => currentScope.current === scope && currentId.current === id && request === listRequest.current;
    listPending.current = true;
    setLoading(true);
    setLoadError(undefined);
    try {
      const next = await loadRecords(scope.projectId, scope.kind);
      if (!isCurrent()) return;
      if (id && !isPersistedEntityId(id)) {
        setRecords((current) => [...current.filter((item) => item.id === id), ...next]);
      } else {
        setRecords(next);
        updateSelection(next.some((item) => item.id === id) ? id : next[0]?.id);
      }
    } catch (error) {
      if (!isCurrent()) return;
      const content = errorMessage(error);
      setLoadError(content);
      notify({ type: 'error', title: t('messages.loadFailed'), content });
    } finally {
      // A successful list may itself select the first result.
      if (currentScope.current === scope && request === listRequest.current) {
        listPending.current = false;
        setLoading(false);
      }
    }
  }, [loadRecords, notify, scope, updateSelection]);

  useEffect(() => { void retry(); }, [retry]);

  useEffect(() => {
    if (activeScope !== scope || !isPersistedEntityId(selectedId)) return;
    const requestCounter = profileRequest;
    const request = ++profileRequest.current;
    loadProfile(scope.projectId, scope.kind, selectedId)
      .then((next) => {
        if (currentScope.current === scope && currentId.current === selectedId && request === profileRequest.current && next?.id === selectedId) {
          setProfile(next);
          // Keep accepted enrichment searchable after selecting another record.
          setRecords((current) => current.map((item) => item.id === next.id ? next : item));
        }
      })
      .catch(() => {
        // Background enrichment must not replace a usable base list or change its error state.
      });
    return () => { requestCounter.current++; };
  }, [activeScope, loadProfile, profileRevision, scope, selectedId]);

  useEffect(() => {
    if (activeScope !== scope) return;
    writeEntityModuleState(scope.projectId, scope.kind, { selectedId, query, filter, detailTab });
  }, [activeScope, detailTab, filter, query, scope, selectedId]);

  const records = activeScope !== scope ? [] : profile ? baseRecords.map((item) => item.id === profile.id ? profile : item) : baseRecords;
  const selected = records.find((item) => item.id === selectedId);

  function moveSelection(nextId: string | undefined) {
    if (currentId.current === nextId) return;
    const reload = listPending.current;
    listRequest.current++;
    updateSelection(nextId);
    if (reload) void retry();
  }

  function changeEditor(open: boolean) {
    mutation.current++;
    setEditing(open);
    setSaving(false);
    setFormApi(undefined);
    setEditorError(undefined);
  }

  function openCreate() {
    if (!confirmUnsavedNavigation()) return;
    guard(dirtyKey, () => {
      const fresh = draftRecord(moduleConfigs[kind]);
      setRecords((current) => [fresh, ...current.filter((item) => isPersistedEntityId(item.id))]);
      moveSelection(fresh.id);
      setDetailTab('overview');
      changeEditor(true);
    });
  }

  function openEdit() {
    if (selected && !editing && confirmUnsavedNavigation()) changeEditor(true);
  }

  function cancelEdit() {
    guard(dirtyKey, () => {
      if (selected && !isPersistedEntityId(selected.id)) {
        setRecords((current) => current.filter((item) => item.id !== selected.id));
        moveSelection(baseRecords.find((item) => item.id !== selected.id)?.id);
      }
      changeEditor(false);
    });
  }

  function selectRecord(id: string) {
    if (id === currentId.current || !confirmUnsavedNavigation()) return;
    guard(dirtyKey, () => {
      setRecords((current) => current.filter((item) => isPersistedEntityId(item.id) || item.id === id));
      moveSelection(id);
      setDetailTab('overview');
      changeEditor(false);
    });
  }

  async function save() {
    if (!editing || !formApi || !selected || saving) return;
    const request = ++mutation.current;
    const isCurrent = () => currentScope.current === scope && currentId.current === selected.id && mutation.current === request;
    let values: Record<string, unknown>;
    try {
      values = await formApi.validate();
    } catch {
      // Semi marks invalid fields in place.
      return;
    }
    if (!isCurrent()) return;
    setSaving(true);
    setEditorError(undefined);
    try {
      const saved = await saveRecord(scope.projectId, scope.kind, selected, values);
      if (currentScope.current !== scope) return;
      listRequest.current++;
      listPending.current = false;
      setLoading(false);
      setRecords((current) => mergeSavedRecord(current, saved));
      void onRecordsChanged?.();
      if (isCurrent()) {
        profileRequest.current++;
        setProfile(undefined);
        setProfileRevision((value) => value + 1);
        updateSelection(saved.id);
        setDetailTab('overview');
        resetDirty(dirtyKey);
        changeEditor(false);
        void retry();
      }
      notify({ type: 'success', title: t('messages.saveSuccess') });
    } catch (error) {
      if (!isCurrent()) return;
      const content = errorMessage(error);
      setEditorError(content);
      notify({ type: 'error', title: t('messages.updateFailed'), content });
    } finally {
      if (isCurrent()) setSaving(false);
    }
  }

  async function remove() {
    if (!selected) return;
    const request = ++mutation.current;
    const isCurrent = () => currentScope.current === scope && currentId.current === selected.id && mutation.current === request;
    try {
      if (isPersistedEntityId(selected.id)) await deleteRecord(scope.projectId, scope.kind, selected.id);
      if (currentScope.current !== scope) return;
      listRequest.current++;
      listPending.current = false;
      setLoading(false);
      setRecords((current) => current.filter((item) => item.id !== selected.id));
      void onRecordsChanged?.();
      if (isCurrent()) {
        moveSelection(baseRecords.find((item) => item.id !== selected.id)?.id);
        resetDirty(dirtyKey);
        changeEditor(false);
      }
    } catch (error) {
      if (isCurrent()) notify({ type: 'error', title: t('messages.deleteFailed'), content: errorMessage(error) });
    }
  }

  return {
    list: { records, visibleRecords: filterEntityRecords(records, query, filter, kind), loading, loadError, query, filter, selectedId },
    selection: { selected, detailTab },
    editor: { editing, saving, formApi, error: editorError, setFormApi, markDirty: () => markDirty(dirtyKey) },
    actions: { setQuery, setFilter, setDetailTab: (tab: DetailTab) => { if (tab !== detailTab && confirmUnsavedNavigation()) setDetailTab(tab); }, selectRecord, openCreate, openEdit, cancelEdit, save, remove, retry },
  };
}

import type { Project } from '../src/features/projects/types';

const metrics = { requests: [] as string[], renders: {} as Record<string, number>, commits: [] as { phase: string; duration: number }[] };
const harness = window as typeof window & { __t06: typeof metrics; __REACT_DEVTOOLS_GLOBAL_HOOK__: unknown };
harness.__t06 = metrics;
harness.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
  supportsFiber: true, inject: () => 1,
  onCommitFiberRoot: () => {},
  onCommitFiberUnmount: () => {},
};
const projectId = 't06-fixture';
const date = '2026-12-09T00:00:00.000Z';
const chapters = ['a', 'b'].map((id, index) => ({ id, projectId, title: `章节 ${id.toUpperCase()}`, orderIndex: index + 1, status: 'draft', createdAt: date, updatedAt: date }));
const scenes = ['s1', 's2'].map((id, index) => ({ id, projectId, chapterId: 'a', title: `场景 ${index + 1}`, orderIndex: index, status: 'planned', createdAt: date, updatedAt: date }));
let pending = false;
let savedBody: { id: string; chapterId: string; content: string; source: string; createdAt: string; updatedAt: string } | undefined;
let failSavedProfile = true;
window.fetch = async (input, init) => {
  const path = String(input).replace(/^.*\/api/, '');
  metrics.requests.push(`${init?.method ?? 'GET'} ${path}`);
  let data: unknown = [];
  if (path.endsWith('/chapters/a/versions') && init?.method === 'POST') {
    const content = JSON.parse(String(init.body)).content;
    savedBody = { id: 'saved-new', chapterId: 'a', content, source: 'user', createdAt: date, updatedAt: date };
    data = savedBody;
  } else if (path.endsWith('/activate') && init?.method === 'POST') data = chapters[0];
  else if (path.endsWith('/chapters')) data = chapters;
  else if (path.endsWith('/chapters/progress')) data = { items: chapters.map(chapter => ({
    chapterId: chapter.id, hasConfirmedSummary: false, sceneCount: chapter.id === 'a' ? 2 : 0,
    currentVersionCount: 0, confirmedSummaryCount: 0, confirmedHandoffCount: 0, scenes: [],
  })) };
  else if (path.includes('/chapters/') && path.endsWith('/profile')) {
    const chapter = chapters.find(item => path.includes(`/${item.id}/`))!;
    if (savedBody && chapter.id === 'a' && failSavedProfile) return Response.json({ message: 'independent refresh failure' }, { status: 500 });
    const version = savedBody && chapter.id === 'a' ? savedBody : { id: `v-${chapter.id}`, chapterId: chapter.id, content: `正文 ${chapter.id.toUpperCase()}`, source: 'user', createdAt: date, updatedAt: date };
    data = { chapter, currentVersion: version, versions: [version], summaries: [], scenes: [],
      stats: { versionCount: 1, currentWordCount: 4, summaryCount: 0, sceneCount: chapter.id === 'a' ? 2 : 0 } };
  } else if (path.endsWith('/chapters/a/scenes')) data = scenes;
  else if (path.includes('/scenes/') && path.endsWith('/profile')) data = { scene: scenes.find(scene => path.includes(`/${scene.id}/`)) };
  else if (path.includes('/ai-drafts')) data = pending ? [{ id: 'draft', projectId, targetType: 'chapter_version', targetId: 'a', draftType: 'create', status: 'pending', payload: { content: '候选正文' }, createdAt: date, updatedAt: date }] : [];
  return Response.json(data);
};
window.history.replaceState(null, '', '/test/t06Browser.html?view=workspace&projectId=t06-fixture&section=chapters&chapterId=a&chapterTab=body');
const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
const { ProjectWorkspace } = await import('../src/features/projects/workspace/ProjectWorkspace');
const bus = await import('../src/shared/book-spirit/bookSpiritBus');
const { PreparationLetter } = await import('../src/features/story-preparation/PreparationLetter');
const { useStoryPreparation } = await import('../src/features/story-preparation/useStoryPreparation');
await import('../src/app/app.css');
await import('@douyinfe/semi-ui/dist/css/semi.min.css');
await import('../src/shared/ui/semi/semiTheme.css');
await import('../src/shared/ui/book-spirit/bookSpiritPrimitives.css');
await import('../src/shared/ui/book-spirit/paperPrimitives.css');
await import('../src/shared/ui/workbench/workbenchShell.css');
await import('../src/shared/ui/workbench/formLayout.css');
await import('../src/shared/ui/workbench/editorDialog.css');
await import('../src/features/story-preparation/storyPreparation.css');
await import('../src/app/designTokens.css');
document.getElementById('root')!.className = 'book-spirit-app';
document.getElementById('root')!.setAttribute('data-spirit-theme', 'light');
const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, gcTime: 300_000, retry: false, refetchOnWindowFocus: false } } });
export function LetterEvidence() {
  const state = useStoryPreparation({ projectId, initialKind: 'locations' });
  return <div style={{ position: 'fixed', left: 12, top: 100, width: 'min(900px,calc(100vw - 24px))', height: 'calc(100vh - 112px)', zIndex: 5 }}
    data-t06-letter-desk>
    <PreparationLetter project={{ id: projectId, title: '真实纸笺避让' } as Project} state={state} onSkeleton={() => {}} onPaperHeight={() => {}} />
  </div>;
}
export function EvidenceApp() {
  const [letter, setLetter] = React.useState(false);
  const [sheet, setSheet] = React.useState<{ left: number; top: number; width: number; height: number }>();
  function placeSheet(overlap?: boolean) {
    const rect = overlap === undefined ? undefined : { left: overlap ? 0 : 200, top: 20, width: 880, height: innerHeight - 40 };
    setSheet(rect); setLetter(overlap !== undefined);
    bus.publishBookSpiritCoWritingState(rect ? { open: true, sheetId: 't06-measured', projectId,
      streaming: true, label: '浏览器真实重叠测量', sheetRect: rect } : { open: false, sheetId: 't06-measured', projectId });
  }
  return <>
    <div style={{ position: 'relative', zIndex: 500 }}>
      <button onClick={() => bus.notifyBookSpiritHappy(projectId)}>Test mood</button>
      <button onClick={() => { pending = true; bus.notifyBookSpiritDraftsChanged(projectId); }}>Test pending</button>
      <button onClick={() => placeSheet(true)}>Test letter overlap</button>
      <button onClick={() => placeSheet(false)}>Test letter separate</button>
      <button onClick={() => placeSheet()}>Test close letter</button>
      <button onClick={() => { failSavedProfile = false; }}>Test allow profile sync</button>
    </div>
    {sheet && <div data-t06-measured-sheet style={{ position: 'fixed', ...sheet, border: '1px dashed #b8a680', pointerEvents: 'none' }} />}
    {letter && <LetterEvidence />}
    <React.Profiler id="T06" onRender={(_id, phase, duration) => metrics.commits.push({ phase, duration })}>
      <ProjectWorkspace project={{ id: projectId, title: 'T06 验证小说', _count: { chapters: 2 } } as Project}
        activeSection="chapters" chapterHistoryKey={0} onSectionChange={() => undefined} onBack={() => undefined}
        onProjectUpdate={async () => undefined} onProjectApplied={async () => undefined} onDelete={() => undefined} />
    </React.Profiler>
  </>;
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <EvidenceApp />
  </QueryClientProvider>,
);

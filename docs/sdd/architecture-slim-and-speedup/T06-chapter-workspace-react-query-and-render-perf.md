# T06 — TanStack Query 全面接管、ChapterWorkspace 状态拆分与渲染性能优化

- **波次**：Wave 2（P1 前端性能与减重，依赖 T01 & T04 完成，可与 T05 并行）
- **核心收益**：全面启用已配置的 TanStack Query 消灭手写异步缓存与竞态锁（净减 **≥ 1,000 行**）；打字输入不再重渲章节导航与侧栏；书灵心情与拖拽不再重渲整个工作台。
- **允许新增文件**：最多新增 **3 个聚焦文件**：
  1. `apps/web/src/features/chapters/ChapterBodyEditorPane.tsx`（≤ 180 行，隔离正文高频输入 state）
  2. `apps/web/src/features/chapters/ChapterAssembleStrip.tsx`（≤ 50 行，合并重复拼装条）
  3. `apps/web/src/features/projects/workspace/BookSpiritRailStatus.tsx`（≤ 90 行，封装书灵顶栏按钮 + 伴灵独立状态）

---

## 1. 防过度设计禁令（DO NOT）

- ❌ **禁止引入 Zustand / Jotai / Redux / 自定义 EventStore 框架**！隔离 `ProjectWorkspace` 的书灵状态（`spiritOpen` / `spiritMood` / `spiritPendingCount` / `spiritDockPrefs`）根本不需要任何全局状态库——只要把书灵状态收进一个小型组合组件 `<BookSpiritDockHost>` 或通过 React `children` 组合把 `<WorkbenchShell>` 的主内容作为 `children` 传进去，书灵 state 变更天然 **0 次重渲** 主工作台！
- ❌ **禁止为 TanStack Query 写复杂的通用 `createQueryHookFactory`**——直接在现有 hooks 里调用原生 `useQuery({ queryKey, queryFn, enabled })` 和 `useQueryClient().invalidateQueries(...)` 即可！
- ❌ **禁止把未保存的编辑器草稿（`editBody` / `dirty` / `unsavedGuard`）放进 React Query cache**（遵守 ADR 0007：服务端快照归 React Query，编辑草稿归局部 state）。
- ❌ **不要引入列表虚拟化库（如 `react-window`）**——先做 `React.memo` + `useMemo` 隔离，不增加新依赖。

---

## 2. 精确实现蓝图（Step-by-Step）

### Step 1：补全 `apps/web/src/shared/query/keys.ts`
在现有 `queryKeys` 上按需补齐精确细粒度 key（总计 ≤ 25 行）：
```ts
export const queryKeys = {
  projects: () => ['projects'] as const,
  project: (projectId: string) => ['projects', projectId] as const,
  taxonomies: () => ['taxonomies'] as const,
  planning: (projectId: string) => ['projects', projectId, 'planning'] as const,
  chapters: (projectId: string) => ['projects', projectId, 'chapters'] as const,
  chapterProgress: (projectId: string) => ['projects', projectId, 'chapters', 'progress'] as const,
  chapterProfile: (projectId: string, chapterId: string) => ['projects', projectId, 'chapters', chapterId, 'profile'] as const,
  chapterScenes: (projectId: string, chapterId: string) => ['projects', projectId, 'chapters', chapterId, 'scenes'] as const,
  sceneProfile: (projectId: string, sceneId: string) => ['projects', projectId, 'scenes', sceneId, 'profile'] as const,
  aiDrafts: (projectId: string) => ['projects', projectId, 'ai-drafts'] as const,
  entities: (projectId: string, kind: string) => ['projects', projectId, 'entities', kind] as const,
  locationResources: (projectId: string, locationId: string, resource: string) => ['projects', projectId, 'entities', 'locations', locationId, resource] as const,
  relationships: (projectId: string) => ['projects', projectId, 'relationships'] as const,
};
```

### Step 2：5 个工作台读路径切换为原生 `useQuery` + `invalidateQueries`
依次改造以下 5 处，删掉所有手写 `requestIdRef++` 竞态计数器和手工 `useState` 缓存：
1. `apps/web/src/features/chapters/hooks/useChapterWorkspaceReads.ts`：
   - `listChapters` + `listVolumes` → 2 个 `useQuery`；
   - `getChaptersProgress(projectId)`（来自 T01）→ 1 个 `useQuery({ queryKey: queryKeys.chapterProgress(projectId), ... })`；
   - 当前选中章 `getChapterProfile` & `listScenes` → 2 个 `useQuery({ enabled: Boolean(selectedChapterId) })`；
   - `listCharacters` / `listLocations` → 复用 `queryKeys.entities(projectId, 'characters' | 'locations')`；
   - 对外暴露的 `refreshChapters` / `refreshProfile` / `refreshSelectedChapterScenes` 内部简化为对应的 `queryClient.invalidateQueries(...)`（保持调用方接口兼容，内部代码直接砍掉 >50%！）。
2. `apps/web/src/features/chapters/hooks/useChapterSceneResources.ts`：选中场景的资源读请求改用 `useQuery`，写操作完成后 `invalidateQueries`。
3. `apps/web/src/features/planning/PlanningWorkspace.tsx`：分卷/章纲/AI 草稿读取改为 `useQuery`，写后 `invalidateQueries`。
4. `apps/web/src/features/entities/useEntityModule.ts`：实体列表/详情读取改为 `useQuery({ queryKey: queryKeys.entities(projectId, config.kind) })`，写后 `invalidateQueries`。
5. `apps/web/src/features/relationships/RelationshipWorkspace.tsx`：关系图读取改为 `useQuery({ queryKey: queryKeys.relationships(projectId) })`。

> **单测注意**：检查 `apps/web/test/` 中是否直接渲染这些组件而未包 `<QueryClientProvider>`；若有，统一在测试工具函数里包一层新建的 `QueryClient({ defaultOptions: { queries: { retry: false } } })`。

### Step 3：拆解 `ChapterWorkspace.tsx`（807 → ≤ 380 行）消除打字全树重渲
1. **隔离正文编辑 state**：新建 `ChapterBodyEditorPane.tsx`，把高频更新的 `editBody`（及 `useChapterBodySession` 的输入状态）封装在独立子组件内部，父级 `ChapterWorkspace` 仅通过 `ref`（如 `hasDirtyBody()` / `resetBody()`）与之交互——这样每敲一个字只重渲 `ChapterBodyEditorPane`，**0 次重渲** `ChapterNavigator`、`ChapterFlowPanel`、`ChapterContextPanel`！
2. **合并 8 个模态框开关**：用 1 个联合状态替代 8 组分散的 `open` + `editing` state：
   ```ts
   type ActiveChapterModal =
     | { kind: 'chapterForm'; mode: 'create' | 'edit'; chapter?: Chapter }
     | { kind: 'sceneForm'; mode: 'create' | 'edit'; scene?: Scene }
     | { kind: 'sceneResource'; state: EditingSceneResourceState }
     | { kind: 'aiDraftsList' }
     | { kind: 'editAiDraft'; state: EditingAiDraftState }
     | { kind: 'chapterAi'; request: ChapterAiDialogRequest }
     | { kind: 'sceneAi'; request: SceneAiDialogRequest }
     | { kind: 'sceneBodyRecap'; request: SceneBodyRecapDialogRequest }
     | null;
   ```
3. **Memo 边界**：
   - `visibleScenes = useMemo(() => filterScenes(...), [...])`；
   - 给 `ChapterNavigator`、`ChapterFlowPanel`、`ChapterContextPanel` 包 `React.memo`；
   - 把 `ChapterBodyPanel.tsx:79-92` 与 `ChapterOverviewPanel:118-129` 重复的拼装条抽成 `ChapterAssembleStrip.tsx`。

### Step 4：隔离 `ProjectWorkspace` 书灵状态（0 新库、极简 React 组合）
打开 `apps/web/src/features/projects/workspace/ProjectWorkspace.tsx`（仅 104 行）：
- 目前 L25–29 的 `spiritOpen`、`spiritPendingCount`、`spiritMood`、`spiritHomeToken`、`spiritDockPrefs` 全放在 `ProjectWorkspace` 顶层，导致书灵变化时 L83–87 的整个工作台重渲。
- **最简解法（新建 1 个 ~80 行组件 `BookSpiritRailStatus.tsx` 或 `ProjectWorkspaceShell`）**：
  - 将这 5 个 state 挪进 `BookSpiritWorkspaceFrame`（接收 `children: ReactNode` 为主工作台内容，`ProjectWorkspace` 用 `useMemo` 缓存主工作台 `sectionElement` 作为 `children` 传入！）；
  - 这样当 `spiritMood` / `spiritPendingCount` / `spiritOpen` 变化时，React 对比 `children` 引用完全没变，**主工作台 0 次重渲**！
  - 同时把 `ProjectWorkspace` 里的 `getWorkspaceNavGroups(project)`、`refreshProjectCounts`、`openCharacter` 用 `useMemo`/`useCallback` 稳定住。

### Step 5：书灵拖拽与 Live2D 指针检测 60fps 节流
1. `apps/web/src/features/projects/workspace/BookSpiritDeskCompanion.tsx:309-337`：
   - 拖拽期间把 `pointermove` 合并进单帧 `requestAnimationFrame`（若已有 `rafId` 未执行只更新最新 `clientX/clientY` ref）；
   - 位移通过 `containerRef.current.style.transform = ...` 直接更新 DOM，仅当 `dropTarget` ID 真正发生变化或 `pointerup` 落位时才 `setState`；
2. `apps/web/src/shared/ui/book-spirit/BookSpiritLive2DStage.tsx:99,166`：
   - 用 `rectRef` 缓存 `stageEl.getBoundingClientRect()`，通过 `ResizeObserver` 和 `window` `resize`/`scroll` 更新缓存，**移除 `pointermove` 里的 `getBoundingClientRect()` 调用**（彻底消除每帧强制布局回流）。
3. 在 `bookSpiritMotion.css` / `bookSpiritCompanion.css` 为所有 `infinite` 动画补 `@media (prefers-reduced-motion: reduce) { ... animation: none; }`。

---

## 3. 验收标准与验证命令

1. **缓存与重渲硬断言**（补充测试到 `apps/web/test/`）：
   - 切换第 1 章 → 第 2 章 → 第 1 章，断言第 1 章 `getChapterProfile` 命中缓存不重复发请求；
   - 在正文编辑器连续输入 10 次字符，断言 `ChapterNavigator` render 计数增量为 **0**；
   - 书灵切换 `mood` / `pendingCount`，断言主工作台子组件 render 计数增量为 **0**。
2. **体量指标**：`ChapterWorkspace.tsx` ≤ 380 行；本任务净减 **≥ 1,000 行**。
3. **必跑命令**：
   ```sh
   pnpm typecheck
   pnpm lint
   pnpm test:web
   ```

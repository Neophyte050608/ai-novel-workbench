# T01 — 批量章节进度接口、N+1 查询消除与核心索引迁移

- **波次**：Wave 1（P0 性能起飞，可与 T02/T03/T04 并行）
- **核心收益**：消除写作工作台 `2N + S` HTTP 请求风暴（50 章 × 3 场景从 250+ 请求降至 **1 次**，提速 **50x–100x**）；修复 `chapters.service.ts` 4 处 N+1 查库；补齐热查询复合索引。
- **允许新增文件**：仅允许 1 个 Prisma migration SQL 文件（`apps/api/prisma/migrations/<timestamp>_add_hot_query_indexes/migration.sql`），**禁止新增任何其他 TS/TSX 文件**。

---

## 1. 防过度设计禁令（DO NOT）

- ❌ 不要为 `listChaptersProgress` 新建单独的 `ChapterProgressModule` / `ChapterProgressService` / `ChapterProgressRepository`——直接作为 1 个方法写在 `ChaptersService` 中，路由直接写在 `ChaptersController` 中。
- ❌ 不要手写复杂的原生 `$queryRaw` SQL JOIN 字符串（容易因表名/列名映射出错）——直接用 **5 条并行的标准 Prisma `findMany` + `select`（只取最小字段）**，在内存中用 `Map`/`Set` 聚合，清晰安全且固定 `O(1)` 5 次查询。
- ❌ 不要趁机重写整个 `useChapterWorkspaceReads.ts` 为 React Query（那是 T06 的任务）——本任务只替换 `refreshAllChapterProgress` 的数据源和减少冗余请求。
- ❌ 不要修改任何现有表结构字段名或删除已有模型/索引。

---

## 2. 精确实现蓝图（Step-by-Step）

### Step 1：Prisma 复合索引增量迁移
打开 `apps/api/prisma/schema.prisma`，**只增量添加**以下 `@@index` 行：
1. `model ChapterSummary`（约 L536）：新增 `@@index([projectId, chapterId, canonStatus, createdAt])`
2. 以下 8 个实体模型各自新增 `@@index([projectId, deletedAt, canonStatus, importance])`（先确认该模型有 `importance` 字段；若无 `importance` 字段则跳过该模型或改为 `[projectId, deletedAt, canonStatus]`）：
   - `Character`、`Location`、`Faction`、`Species`、`StoryItem`、`WorldRule`、`WorldItem`、`Ability`
3. 生成 migration 文件（本地 DB 启动时用 `pnpm db:migrate --name add_hot_query_indexes`，若无 DB 则按现有 `apps/api/prisma/migrations/` 命名格式手工编写等价 `CREATE INDEX` migration.sql 并执行 `pnpm db:generate`），并在 `docs/database/migrations/README.md` 末尾补一行记录。

### Step 2：后端新增 `GET projects/:projectId/chapters/progress`
1. 打开 `apps/api/src/modules/chapters/chapters.controller.ts`，**放在 `@Get('chapters/:chapterId/profile')` 之前**（避免路由被 `:chapterId` 匹配劫持）：
   ```ts
   @Get('chapters/progress')
   listChaptersProgress(@Param('projectId') projectId: string) {
     return this.chapters.listChaptersProgress(projectId);
   }
   ```
2. 打开 `apps/api/src/modules/chapters/chapters.service.ts`，实现 `listChaptersProgress(projectId: string)`，严格采用以下 **5 条并行最小字段查询 + 内存聚合** 骨架（0 循环查库）：
   ```ts
   async listChaptersProgress(projectId: string) {
     await this.ensureProjectBoundary(projectId); // 复用本类已有的项目校验方法
     const [chapters, scenes, confirmedChapterSummaries, confirmedSceneSummaries, confirmedSceneHandoffs] = await Promise.all([
       this.prisma.chapter.findMany({
         where: { projectId, deletedAt: null },
         select: { id: true },
         orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
       }),
       this.prisma.scene.findMany({
         where: { projectId, deletedAt: null, canonStatus: { not: 'archived' } },
         select: { id: true, chapterId: true, orderIndex: true, title: true, currentVersionId: true },
         orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
       }),
       this.prisma.chapterSummary.findMany({
         where: { projectId, canonStatus: 'confirmed', deletedAt: null },
         select: { chapterId: true },
         distinct: ['chapterId'],
       }),
       this.prisma.sceneSummary.findMany({
         where: { projectId, canonStatus: 'confirmed', deletedAt: null },
         select: { sceneId: true },
         distinct: ['sceneId'],
       }),
       this.prisma.sceneHandoff.findMany({
         where: { projectId, canonStatus: 'confirmed', deletedAt: null },
         select: { sceneId: true },
         distinct: ['sceneId'],
       }),
     ]);

     // 第 6 条（按需）：批量校验所有非空 currentVersionId 是否仍有效（未软删）
     const versionIds = scenes.map((s) => s.currentVersionId).filter((id): id is string => Boolean(id));
     const validVersions = versionIds.length > 0
       ? await this.prisma.sceneVersion.findMany({
           where: { projectId, id: { in: versionIds }, deletedAt: null },
           select: { id: true, sceneId: true },
         })
       : [];

     const validVersionSet = new Set(validVersions.map((v) => `${v.sceneId}:${v.id}`));
     const chapterSummarySet = new Set(confirmedChapterSummaries.map((s) => s.chapterId));
     const sceneSummarySet = new Set(confirmedSceneSummaries.map((s) => s.sceneId));
     const sceneHandoffSet = new Set(confirmedSceneHandoffs.map((h) => h.sceneId));
     const scenesByChapter = new Map<string, typeof scenes>();
     for (const scene of scenes) {
       const list = scenesByChapter.get(scene.chapterId) ?? [];
       list.push(scene);
       scenesByChapter.set(scene.chapterId, list);
     }

     return {
       items: chapters.map((chapter) => {
         const chapterScenes = scenesByChapter.get(chapter.id) ?? [];
         const sceneItems = chapterScenes.map((scene) => {
           const hasValidCurrentVersion = Boolean(scene.currentVersionId && validVersionSet.has(`${scene.id}:${scene.currentVersionId}`));
           const hasConfirmedSummary = sceneSummarySet.has(scene.id);
           const hasConfirmedHandoff = sceneHandoffSet.has(scene.id);
           return {
             id: scene.id,
             orderIndex: scene.orderIndex,
             title: scene.title,
             currentVersionId: scene.currentVersionId,
             hasValidCurrentVersion,
             hasConfirmedSummary,
             hasConfirmedHandoff,
           };
         });
         return {
           chapterId: chapter.id,
           hasConfirmedSummary: chapterSummarySet.has(chapter.id),
           sceneCount: sceneItems.length,
           currentVersionCount: sceneItems.filter((s) => s.hasValidCurrentVersion).length,
           confirmedSummaryCount: sceneItems.filter((s) => s.hasConfirmedSummary).length,
           confirmedHandoffCount: sceneItems.filter((s) => s.hasConfirmedHandoff).length,
           scenes: sceneItems,
         };
       }),
     };
   }
   ```
   > **注意**：核对 `listScenes` 是否过滤 `canonStatus: { not: 'archived' }`——请先读 `apps/api/src/modules/scenes/scenes.service.ts:108-110` 确认原 `listChapterScenes` 的过滤条件，保持 `listChaptersProgress` 的场景集合与原前端 `buildSceneProgress` 统计口径 **100% 一致**！

### Step 3：修复 `chapters.service.ts` 4 处 N+1 查询
1. `listPreviousConfirmedSummaries`（约 L151）与 `listRecentConfirmedSummaries`（约 L167）：
   - 先收集 `const chapterIds = orderedChapters.map((c) => c.id); if (chapterIds.length === 0) return [];`
   - 1 次 `this.prisma.chapterSummary.findMany({ where: { projectId, chapterId: { in: chapterIds }, canonStatus: 'confirmed', deletedAt: null }, orderBy: latestOrderBy })`
   - 内存按 `chapterId` 取第一条（最新确认摘要），按原 `orderedChapters` 顺序返回非空列表。
2. `assembleFromScenes`（约 L301-308）：
   - 收集所有 `scene.currentVersionId`，1 次 `this.prisma.sceneVersion.findMany({ where: { projectId, chapterId, id: { in: versionIds }, deletedAt: null }, select: { id: true, sceneId: true, content: true } })`，建 `Map<sceneId, content>` 后按原场景顺序拼接（保持原有报错/空正文检查逻辑不变）。
3. `rollupSummaryFromScenes`（约 L423-431）：
   - 1 次 `this.prisma.sceneSummary.findMany({ where: { projectId, chapterId, sceneId: { in: sceneIds }, canonStatus: 'confirmed', deletedAt: null }, orderBy: latestOrderBy })`，内存按 `sceneId` 取最新一条，保持原有字段聚合逻辑不变。
4. `getProfile`（约 L457-460）：
   - 检查是否存在重叠的 `chapterSummary.findMany` + `findFirst` 调用；若已查出 `summaries` 列表（按时间倒序），直接在内存中 `summaries.find((s) => s.canonStatus === 'confirmed') ?? null` 替代额外查询。

### Step 4：前端切换批量进度接口 + 清理 5 个死 API
1. `apps/web/src/features/chapters/types.ts`：新增 `ChapterProgressSceneItem` 与 `ChapterProgressItem` 类型（字段与 Step 2 响应严格一一对应）。
2. `apps/web/src/features/chapters/api.ts`：
   - 新增 `export function getChaptersProgress(projectId: string) { return apiGet<{ items: ChapterProgressItem[] }>(\`/projects/\${projectId}/chapters/progress\`); }`
   - 用 grep 全仓核查以下 5 个函数确认 0 调用（含测试）后删除：`reorderChapters`, `listChapterVersions`, `getChapterVersion`, `updateChapterVersion`, `listChapterSummaries`。
3. `apps/web/src/features/chapters/writingModels.ts`：
   - 新增纯函数 `buildSceneProgressFromSummary(item: ChapterProgressItem): SceneProgress`：
     - 严格复用与 `buildSceneProgress` 完全一致的 `hardBlockers` / `softWarnings` 生成规则和 key（`no-scenes`, `${scene.id}:missing-version`, `${scene.id}:invalid-version`, `${scene.id}:summary`, `${scene.id}:handoff`, `chapter-summary`）；
     - `scenes` 字段置为 `[]`、`profiles` 置为 `{}`、`unknownSceneIds` 置为 `[]`（注意先 grep 全仓检查所有读取 `chapterProgress[id].scenes` 或 `.profiles` 的地方——如果有地方读取 `profiles` 或 `scenes` 列表，只在**当前选中章**由已加载的 `chapterScenes`/`sceneProfiles` 实时算出 `buildSceneProgress(...)` 覆盖，非选中章只用 `sceneCount` / `currentVersionCount` / `confirmedSummaryCount` / `confirmedHandoffCount` / `hardBlockers` / `softWarnings`！）。
4. `apps/web/src/features/chapters/hooks/useChapterWorkspaceReads.ts`：
   - 将 `refreshAllChapterProgress`（L52-72）替换为**单次** `const res = await getChaptersProgress(projectId)`，映射为 `Record<string, SceneProgress>`；
   - 删除本文件不再需要的 `mapConcurrent` 导入（如果别处未用）。
5. `apps/web/src/features/chapters/hooks/useChapterSceneResources.ts`（L62-68）：
   - 查看选中场景时发起的 5 个并行请求；若当前 tab 只展示某一类资源或 profile 已有当前项，保持现有返回结构兼容的前提下，确认是否重复请求了 `getSceneProfile`（若父级 `sceneProfiles[sceneId]` 已有且刚拉取，可直接复用，避免重复打 `getSceneProfile`）。

---

## 3. 验收标准与验证命令

1. **查询次数硬断言**（写在 `apps/api/src/modules/chapters/chapters.service.spec.ts`）：
   - 20 章 × 5 场景 mock 调用 `listChaptersProgress`，断言 Prisma 方法总调用次数 **≤ 6 次**；
   - `listPreviousConfirmedSummaries`（5 章）、`assembleFromScenes`（5 场景）、`rollupSummaryFromScenes`（5 场景）各只调用 **1 次** `findMany`。
2. **前端请求数硬断言**（写在 `apps/web/test/chapterWorkspaceBehavior.test.tsx` 或独立单测）：
   - 构造 3 章项目进入工作台，断言 `getChaptersProgress` 只调用 **1 次**，非选中章的 `getChapterProfile` 调用次数为 **0**。
3. **必跑命令**：
   ```sh
   pnpm db:generate
   pnpm typecheck
   pnpm lint
   pnpm test:web
   (cd apps/api && pnpm exec tsx --test "src/modules/chapters/*.spec.ts")
   ```

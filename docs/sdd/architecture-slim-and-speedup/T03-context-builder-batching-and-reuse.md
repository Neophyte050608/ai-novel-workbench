# T03 — ContextBuilder 批处理重构、预览快照复用与热查询减负

- **波次**：Wave 1（P0 性能起飞，可与 T01/T02/T04 并行）
- **核心收益**：10 场景章节上下文构建 DB 查询数从 ~50 次压到 **≤ 12 次**（提速 **15x–30x**）；消除 `/context` 预览 + `/stream` 生成的双倍重算；精简 `context-builder.service.ts` 约 **350–450 行**重复代码。
- **允许新增文件**：**0 个**（全部在现有 3 个文件内重构）。

---

## 1. 防过度设计禁令（DO NOT）

- ❌ 不要引入第三方缓存库（如 `lru-cache`）或新建 `ContextCacheService` 模块——在 `ContextBuilderService` 内用 1 个简单的私有 `Map<string, { built: BuiltContext; expiresAt: number }>`（上限 50 条、TTL 10 秒）即可，不超过 25 行代码！
- ❌ 不要把 `context-builder.service.ts` 拆成 8 个 Strategy 类文件——把 3 段重复的场景循环收成 1 个私有方法 `buildChapterSceneContexts()`、把 2 段重复的章节前段收成 1 个私有方法 `loadChapterBaseContext()`，直接删掉 350+ 行重复代码就行！
- ❌ 不要改变输出 `payload` 或 `sourceRefs` 的任何字段名和结构（否则下游 Prompt 和测试会挂）。

---

## 2. 精确实现蓝图（Step-by-Step）

### Step 1：在 `apps/api/src/modules/scenes/scenes.service.ts` 新增 2 个批量只读查询方法
对照现有的 `findPlanForContext`（L112-120）与 `findCurrentVersionForContext`（L130-136），紧跟在 L177（`listConfirmedHandoffs` 之后）新增 2 个批量方法：

```ts
async listPlansForContext(projectId: string, chapterId: string, scenes: Array<Pick<SceneBoundary, 'id' | 'currentPlanId'>>) {
  if (scenes.length === 0) return new Map<string, any>();
  const sceneIds = scenes.map((s) => s.id);
  const plans = await this.prisma.scenePlan.findMany({
    where: { projectId, chapterId, sceneId: { in: sceneIds }, deletedAt: null, canonStatus: { not: 'archived' } },
    orderBy: latestOrderBy,
  });
  const byScene = new Map<string, typeof plans>();
  for (const plan of plans) {
    const arr = byScene.get(plan.sceneId) ?? [];
    arr.push(plan);
    byScene.set(plan.sceneId, arr);
  }
  const result = new Map<string, (typeof plans)[number]>();
  for (const scene of scenes) {
    const candidates = byScene.get(scene.id) ?? [];
    // 与 findPlanForContext 100% 等价：currentPlanId 优先 -> 最新 confirmed -> 最新 draft
    const picked =
      (scene.currentPlanId ? candidates.find((p) => p.id === scene.currentPlanId) : undefined)
      ?? candidates.find((p) => p.canonStatus === 'confirmed')
      ?? candidates.find((p) => p.canonStatus === 'draft');
    if (picked) result.set(scene.id, picked);
  }
  return result;
}

async listCurrentVersionsForContext(projectId: string, chapterId: string, scenes: Array<Pick<SceneBoundary, 'id' | 'currentVersionId'>>) {
  const versionIds = scenes.map((s) => s.currentVersionId).filter((id): id is string => Boolean(id));
  if (versionIds.length === 0) return new Map<string, any>();
  const versions = await this.prisma.sceneVersion.findMany({
    where: { projectId, chapterId, id: { in: versionIds }, deletedAt: null },
    select: { id: true, sceneId: true, content: true, wordCount: true, source: true, changeSummary: true, createdAt: true, updatedAt: true },
  });
  const byKey = new Map(versions.map((v) => [`${v.sceneId}:${v.id}`, v]));
  const result = new Map<string, (typeof versions)[number]>();
  for (const scene of scenes) {
    if (!scene.currentVersionId) continue;
    const match = byKey.get(`${scene.id}:${scene.currentVersionId}`);
    if (match) result.set(scene.id, match);
  }
  return result;
}
```
> **注意**：`listConfirmedSummaries` / `listConfirmedHandoffs`（L165-177）已经存在，直接复用并在调用侧按 `sceneId` 取第一条（因为它们已按 `latestOrderBy` 排好序）！

### Step 2：合并 `context-builder.service.ts` 3 处重复场景循环 + 消除逐 ID N+1
打开 `apps/api/src/modules/context-builder/context-builder.service.ts`：
1. 新增私有方法 `buildChapterSceneContexts(projectId, chapterId, scenes, includeVersion, refs)`：
   - 过滤 `activeScenes = scenes.filter((item) => item.canonStatus !== 'archived')`；
   - `const sceneIds = activeScenes.map((s) => s.id)`；
   - **1 次 `Promise.all` 并行拉齐最多 4 条 SQL**：
     ```ts
     const [planMap, versionMap, summaryList, handoffList] = sceneIds.length === 0
       ? [new Map(), new Map(), [], []]
       : await Promise.all([
           this.scenes.listPlansForContext(projectId, chapterId, activeScenes),
           includeVersion ? this.scenes.listCurrentVersionsForContext(projectId, chapterId, activeScenes) : Promise.resolve(new Map()),
           this.scenes.listConfirmedSummaries(projectId, chapterId, sceneIds),
           this.scenes.listConfirmedHandoffs(projectId, chapterId, sceneIds),
         ]);
     ```
   - 将 `summaryList` / `handoffList` 转为 `Map<sceneId, firstItem>`（因为已倒序，首次出现即最新一条）；
   - 按 `activeScenes` 顺序构造 `sceneContexts` 并按原顺序调用 `addSourceRef(refs, ...)`，返回 `{ sceneContexts, confirmedSceneSummaryCount }`。
2. 用 `buildChapterSceneContexts` 替换 L806-825（`buildGenerateChapter`）、L872-891（`buildSummarizeChapter`）以及 L943-959（第三处章节场景构建）。
3. 将 `buildGenerateChapter`（L788-804）与 `buildSummarizeChapter`（L853-869）完全相同的 8 路并行加载抽成 1 个私有方法 `loadChapterBaseContext(project, chapter, dto, refs)`。
4. 检查 L409-410 与 L550-555 的 `Promise.all(ids.map(...))`，如果底层是单条 `findUnique`/`findFirst`，改成单次 `findMany({ where: { id: { in: ids } } })`。

### Step 3：轻量 10 秒预览缓存 + 免序列化 Token 估算
1. 在 `ContextBuilderService` 中新增 1 个私有缓存 `private readonly previewCache = new Map<string, { built: BuiltContext; expiresAt: number }>()`（最多存 50 条，超出删最旧 1 条，TTL = `10_000ms`）：
   - `preview()` 计算完 `BuiltContext` 后按 `cacheKey = JSON.stringify([projectId, normalizedDto])` 写入 `previewCache`；
   - `createSnapshot()` 先查 `previewCache.get(cacheKey)`，未过期则**直接复用该 `BuiltContext` 落盘为新的 `prisma.contextSnapshot.create(...)`**，并立即 `previewCache.delete(cacheKey)`（一次性消费，防止脏缓存长期留存！）。
2. 在 `context-builder.service.ts` 将 `Math.ceil(JSON.stringify(payload).length / 4)`（L459, L1122）替换为 15 行递归字符计数函数 `estimateJsonChars(value)`：
   ```ts
   function estimateJsonChars(value: unknown): number {
     if (value == null) return 4;
     if (typeof value === 'string') return value.length + 2;
     if (typeof value === 'number' || typeof value === 'boolean') return 5;
     if (Array.isArray(value)) return value.reduce((sum, item) => sum + estimateJsonChars(item) + 1, 2);
     if (typeof value === 'object') {
       let sum = 2;
       for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
         sum += k.length + 4 + estimateJsonChars(v);
       }
       return sum;
     }
     return 0;
   }
   ```
   估算值 `Math.ceil(estimateJsonChars(payload) / 4)` 与原结果误差 <5%，但不再分配巨型临时 JSON 字符串。

### Step 4：优化 `apps/api/src/modules/projects/projects.service.ts`
1. `list()`：将 `projectInclude` 中 `generatedDrafts` 的 pending count 子查询改为外部 1 次 `this.prisma.generatedDraft.groupBy({ by: ['projectId'], where: { projectId: { in: projectIds }, status: 'pending', deletedAt: null }, _count: { _all: true } })`，合并回每个项目的 `_count.generatedDrafts`（**保持返回 JSON 结构 100% 不变**）。
2. `getContextTaxonomy(projectId)`：增加 15 秒进程内 `Map` 缓存；在 `update()` / `delete()` 时调用 `this.taxonomyCache.delete(projectId)` 失效。

---

## 3. 验收标准与验证命令

1. **N+1 消除硬断言**（写在 `apps/api/src/modules/context-builder/context-builder.service.spec.ts`）：
   - 10 场景章节测试中，`findPlanForContext` / `findConfirmedSummary` / `findConfirmedHandoff` 逐条方法调用次数为 **0**；
   - `listPlansForContext` / `listCurrentVersionsForContext` / `listConfirmedSummaries` / `listConfirmedHandoffs` 各自最多调用 **1 次**；
   - 同参数先 `preview()` 再 `createSnapshot()`，断言底层查库只执行 **1 次**，且 `contextSnapshot.create` 被调用 **1 次**。
2. **代码量**：`context-builder.service.ts` 从 1,207 行净减 **≥ 250 行**。
3. **必跑命令**：
   ```sh
   pnpm typecheck
   pnpm lint
   (cd apps/api && pnpm exec tsx --test "src/modules/context-builder/*.spec.ts")
   (cd apps/api && pnpm exec tsx --test "src/modules/scenes/*.spec.ts")
   (cd apps/api && pnpm exec tsx --test "src/modules/projects/*.spec.ts")
   ```

# M3 长期记忆与上下文连贯性开发计划与任务单（后端已完成 · 2026-12-20 同步）

> **完成状态（2026-12-20 核验）**：全部 **9/9 个后端可执行 Task**（`MEM-1.1`～`MEM-4.3`）均已实现并合入 `main`（单次迁移 `20261213161707_add_novel_memory_and_remove_legacy_fact` 已落库，完成 `MemoryEntry` / `MemoryEntityLink` 建表、删除空壳 `Fact` / `FactType` 与预增 `GenerationTaskType.reviewWriting`）。§5 `MEM-4.4` 保持暂缓，§6「v8 原型前端交接清单」（`M3-5`）继续延后至 `book-spirit-v8-desk` 前端落地阶段。
>
> 对应权威模块规格：[Novel Memory 模块文档](../modules/novel-memory.md)。
> **策略定型（2026-12-13 已确认）**：
> 1. **后端先行，前端重交互延后至 v8 定稿**：本计划聚焦 **9 个后端可执行 Task（M3-1 ～ M3-4）**；原 `M3-5`（写入页内联简报、收工单、记忆册 UI）归入 §6「v8 原型前端交接清单」，等待 `book-spirit-v8-desk` 原型定稿后统一落地。
> 2. **合并一次干净迁移**：`MEM-2.1` 一次 Prisma migration 完成三件事：① 新增 `MemoryEntry` 与 `MemoryEntityLink` 两表；② 移除零引用的空壳 `Fact` / `FactType`（本地项目不保留旧壳）；③ 预增 `GenerationTaskType.reviewWriting`（为 M4 省去额外迁移）。
> 3. **反过度设计收敛**：延后原 `MEM-4.4`（章末收工单跨三域反哺 `CharacterState` / `Relationship`），M3 首版「本章收工单」只做 `MemoryEntry` / `MemoryEntityLink` 写入，保持单模块事务清晰。
> 4. **专为弱模型可执行优化**：明确写出 Prisma 模型归属、零循环依赖模块图、完整 `GenerationTaskType` 同步清单与接口路径。

---

## 0. 全局铁律与代码防踩坑清单（所有 Task 必读）

1. **零循环依赖模块设计（`architecture.spec.ts` 机械门禁）**：
   - `apps/api/src/architecture.spec.ts` 强制检查 `apps/api/src/modules/*` 业务模块之间**严格无环**。
   - **硬性规定**：`NovelMemoryModule`（`apps/api/src/modules/novel-memory/`）**只能 import `PrismaModule` 及 `apps/api/src/common/**`**，**绝对禁止** import `ContextBuilderModule`、`ChaptersModule`、`ScenesModule`、`AiDraftsModule`、`GenerationModule` 或任何其他业务模块！
   - 依赖流向单向清晰：
     ```text
     common/context/entity-mention-matcher.ts  (纯函数，不属于 modules/)
               ▲                     ▲
               │                     │
     NovelMemoryModule (仅依赖 PrismaModule)
               ▲          ▲           ▲          ▲
               │          │           │          │
     ChaptersModule  AiDraftsModule  ContextBuilderModule  GenerationModule
     ```
   - 别名匹配纯函数由 M2.5 `Q2-2` 置于 `apps/api/src/common/context/entity-mention-matcher.ts`；若 M3 先于 `Q2-2` 实施，则在 `MEM-3.1` 中按相同路径与签名创建，避免重复造轮子或产生 `context-builder <-> novel-memory` 循环依赖！
2. **Prisma 模型归属边界（`architecture.spec.ts` 机械门禁）**：
   - `context-builder.service.ts` 只能用 `this.prisma.contextSnapshot`；
   - `chapters.service.ts` 只能用 `chapter / chapterVersion / chapterSummary`；
   - `ai-drafts.service.ts` 只能用 `generatedDraft`；
   - **因此**：凡是在上述三个服务中读写 `MemoryEntry` / `MemoryEntityLink`，必须通过注入 `NovelMemoryService` / `MemoryRetrievalService`（支持 `.withClient(client)` 复用外层事务），严禁直接 `tx.memoryEntry`！
3. **激活 `GenerationTaskType.extractFacts` 的 5 处必改同步清单（缺一不可）**：
   - `packages/shared-types/src/generation.ts`：`GENERATION_TASK_TYPES` 数组加入 `'extractFacts'`；
   - `apps/api/src/modules/generation-references/generation.contracts.ts`：`standardGenerationTaskTypes` 数组加入 `'extractFacts'`；
   - `apps/api/src/modules/generation/generation.types.ts`：`GENERATION_OUTPUT_RULES` 加入 `extractFacts: { targetType: 'memory_proposal', targetId: (scope) => scope.chapterId ?? scope.projectId, draftType: 'extractFacts', previous: true }`；
   - `apps/api/src/modules/prompts/prompts.service.ts`：新增 `getMemoryVersion(...)` 调用 `getBuiltinVersion(...)`；
   - `apps/api/src/modules/generation/traced-generation-execution.service.ts`：`TracedExecution.intent` 联合类型、`requireTarget()`（校验 `chapterId` 或 `projectId`）与 `promptVersion()` 分支均补充 `extractFacts`。
4. **AI 生成路由统一前缀**：
   - 全仓项目级 AI 生成端点全部挂载于 `@Controller('projects/:projectId/ai-drafts/generation')`，因此记忆提炼接口统一为：
     - `POST /api/projects/:projectId/ai-drafts/generation/memory-extraction`
     - `POST /api/projects/:projectId/ai-drafts/generation/memory-extraction/stream`
     - `POST /api/projects/:projectId/ai-drafts/generation/memory-extraction/context`
   - 正史记忆管理 CRUD 挂载于 `@Controller('projects/:projectId/memories')`。
5. **`write-input.ts` 白名单与 `canReusePreview` 缓存校验**：
   - 给 `BuildContextDto` 新增 `excludedMemoryIds?: string[]` 时，**必须**同步在 `apps/api/src/common/validation/write-input.ts` 的 `writeSchemas.context` 中加入 `excludedMemoryIds: 'strings'`，否则请求会被 `validateWrite` 拦截报 400！
   - 给 `ContextBuilderService` 新增 `payload.continuity`、`payload.memory` 或 `excludedMemoryIds` 时，**必须**同步更新 `canReusePreview()` 与缓存键，防止预览返回过期记忆或未生效的排除项。
6. **本地项目无历史兼容负担**：
   - 已核实 `apps/api/src/` 与 `prisma/seed.ts` 对旧 `Fact` / `FactType` 均为 0 引用，`MEM-2.1` 直接干净删除，不留兼容代码。

---

## 1. 总进度表与依赖关系（共 9 个后端 Task）

```text
【M3-1 · L1 贴身接续 + L2 卷压缩与按章切片（零迁移，可与 M2.5 并行立即启动）】
  [x] MEM-1.1  L1 同章/跨章尾段原文 + 跨章 SceneHandoff 接续
  [x] MEM-1.2  L2 历史分卷摘要压缩 + CharacterState 按章序防倒灌切片

【M3-2 · L3 极简 2 表地基与领域服务（全仓唯一一次 Schema 迁移）】
  [x] MEM-2.1  Prisma Schema + 单次 Migration（+MemoryEntry/+MemoryEntityLink/+reviewWriting, -Fact/-FactType）
       └──▶ [x] MEM-2.2  NovelMemoryModule CRUD、pinned 保护、取代链与章节重排同步

【M3-3 · 别名自动触发召回与写作上下文注入】
  [x] MEM-3.1  MemoryRetrievalService（章序防倒灌 + 别名扫描 + POV 秘密护栏 + reason）
       └──▶ [x] MEM-3.2  ContextBuilderService 接入 payload.memory + excludedMemoryIds 单次排除

【M3-4 · 半自动记忆提炼与「本章收工单」事务闭环】
  [x] MEM-4.1  extract_memory 上下文构建 + memory.prompts.ts + 严格输出解析器
       └──▶ [x] MEM-4.2  MemoryExtractionService（激活 extractFacts + 路由 + 确认后异步触发）
       └──▶ [x] MEM-4.3  AiDraftsService 批量事务应用 memory_proposal 与 pinned 铁律保护

(已延后 MEM-4.4：跨三域反哺 CharacterState / Relationship 延后至 M3 之后)
(已延后 M3-5：写作页简报、收工单、记忆册 UI 归入 §6 v8 原型前端交接清单)
```

---

## 2. 精确数据模型与契约

### 2.1 Prisma Schema 变更规格（`MEM-2.1` 唯一迁移）

在 `apps/api/prisma/schema.prisma` 中：
1. **删除** `enum FactType`、`model Fact` 以及 `Project` 模型中的 `facts Fact[]` 反向关系；
2. **`enum GenerationTaskType`** 追加 `reviewWriting`（供 M4 使用，避免二次迁移）；
3. **新增 3 个枚举与 2 张表**：

```prisma
enum MemoryEntryType {
  fact
  thread
  secret
}

enum MemoryEntryStatus {
  active
  closed
}

enum MemoryTrustState {
  auto
  confirmed
  pinned
}

enum MemoryEntityRole {
  about
  knows
}

model MemoryEntry {
  id                     String             @id @default(cuid())
  projectId              String
  type                   MemoryEntryType
  title                  String
  content                String
  status                 MemoryEntryStatus  @default(active)
  trustState             MemoryTrustState   @default(confirmed)
  readerKnows            Boolean?
  importance             Int                @default(3)
  originChapterId        String?
  originSceneId          String?
  originChapterOrder     Int?
  lastChapterId          String?
  payoffHintChapterOrder Int?
  evidenceSummary        String?
  supersededById         String?
  sourceType             String?
  sourceId               String?
  metadata               Json?
  createdAt              DateTime           @default(now())
  updatedAt              DateTime           @updatedAt
  deletedAt              DateTime?

  project                Project            @relation(fields: [projectId], references: [id], onDelete: Cascade)
  supersededBy           MemoryEntry?       @relation("MemorySupersede", fields: [supersededById], references: [id], onDelete: SetNull)
  supersedes             MemoryEntry[]      @relation("MemorySupersede")
  entityLinks            MemoryEntityLink[]

  @@index([projectId, status, type, deletedAt])
  @@index([projectId, originChapterId, deletedAt])
  @@index([projectId, originChapterOrder, deletedAt])
  @@index([projectId, trustState, deletedAt])
}

model MemoryEntityLink {
  id            String           @id @default(cuid())
  projectId     String
  memoryEntryId String
  entityType    String
  entityId      String
  role          MemoryEntityRole @default(about)
  createdAt     DateTime         @default(now())
  updatedAt     DateTime         @updatedAt

  project       Project          @relation(fields: [projectId], references: [id], onDelete: Cascade)
  memoryEntry   MemoryEntry      @relation(fields: [memoryEntryId], references: [id], onDelete: Cascade)

  @@unique([memoryEntryId, entityType, entityId, role])
  @@index([projectId, entityType, entityId])
  @@index([memoryEntryId])
}
```

并在 `Project` 模型补充 `memoryEntries MemoryEntry[]` 与 `memoryEntityLinks MemoryEntityLink[]`。

### 2.2 召回输出契约（`RetrievedMemoryBundle`）

```ts
export type RetrievedMemoryBundle = {
  matchedEntities: Array<{
    entityType: string;
    id: string;
    name: string;
    matchedBy: 'explicit' | 'name' | 'alias';
  }>;
  facts: Array<{
    id: string;
    title: string;
    content: string;
    trustState: 'confirmed' | 'pinned';
    reason: string;
    originChapterOrder: number | null;
  }>;
  threads: Array<{
    id: string;
    title: string;
    content: string;
    payoffHintChapterOrder: number | null;
    reason: string;
  }>;
  secrets: {
    povKnown: Array<{ id: string; title: string; content: string; readerKnows: boolean; reason: string }>;
    povUnawareGuard: Array<{ id: string; title: string; content: string; readerKnows: boolean; reason: string }>;
  };
  sourceRefs: Array<{ type: 'memory_record'; id: string; label: string }>;
};
```

### 2.3 记忆提炼提案契约（`memory_proposal` 草稿载荷）

```ts
export type MemoryProposalAction = 'create' | 'update' | 'close' | 'supersede' | 'conflict';

export type MemoryProposalOperation = {
  action: MemoryProposalAction;
  targetMemoryId?: string | null; // update / close / supersede / conflict 必填
  type: 'fact' | 'thread' | 'secret';
  title: string;
  content: string;
  importance?: number;            // 1–5，默认 3
  readerKnows?: boolean | null;   // 仅 secret 使用
  payoffHintChapterOrder?: number | null; // 仅 thread 使用
  evidenceSummary?: string | null;
  entityLinks: Array<{
    entityType: 'character' | 'location' | 'faction' | 'species' | 'world_rule' | 'ability' | 'story_item';
    entityId: string;
    role: 'about' | 'knows';
  }>;
  conflictReason?: string | null; // conflict / supersede 时说明冲突点
  touchesPinned?: boolean;        // 由解析/校验阶段根据目标条目 trustState === 'pinned' 自动标出
};

export type MemoryProposalDraftPayload = {
  chapterId: string;
  chapterOrder: number;
  sceneId?: string | null;
  sourceVersionId?: string | null;
  operations: MemoryProposalOperation[];
};
```

---

## 3. 分阶段可执行任务单（M3-1 ～ M3-4）

### 批次 M3-1：L1 贴身接续 + L2 卷压缩与按章状态切片（零迁移）

#### Task MEM-1.1：补齐 L1 贴身接续（同章/跨章尾段原文 + 跨章 `SceneHandoff`）

- **依赖**：无
- **目标**：消除“写第 N 章第 1 场时完全看不到第 N-1 章最后一场的末尾原文与 `SceneHandoff`”的断档问题；同章接场也带上上一场尾段原文。
- **改动文件**：
  - `apps/api/src/modules/chapters/chapters.service.ts`
  - `apps/api/src/modules/scenes/scenes.service.ts`
  - `apps/api/src/modules/context-builder/context-builder.service.ts`
  - `apps/api/src/modules/context-builder/context-builder.service.spec.ts`
- **具体步骤**：
  1. 在 `ChaptersService` 新增 `findPreviousChapterForContext(projectId: string, current: { orderIndex: number; createdAt: Date; id: string })`：返回当前章紧邻的上一章（非归档、未软删，按 `orderIndex desc, createdAt desc, id desc` 取第 1 条）。
  2. 在 `ScenesService` 新增 `findLastSceneTailForContext(projectId: string, chapterId: string)`：查出该章最后一个非归档场景的激活 `SceneVersion` 尾部文本（截取最后 **500 字**，优先在换行符处对齐不截断半行）及最新已确认 `SceneHandoff`（带 stale 标记）。
  3. 在 `ContextBuilderService` 中，为 `generate_scene`、`generate_scene_plan`、`generate_chapter`、`generate_chapter_scenes` 组装 `payload.continuity`：
     - **同章第 K 场（K > 1）**：从已加载的同章前一场 `currentVersion.content` 截取最后 500 字写入 `continuity.previousSceneTailText`，并记录 `continuity.previousSceneTailSource = { chapterId, sceneId, sceneVersionId, crossChapter: false }`；
     - **跨章第 1 场（或整章写作）**：调用 `findPreviousChapterForContext` + `findLastSceneTailForContext` 获取上一章最后一场的尾段（若上一章无场景正文但有激活 `ChapterVersion`，回退截取 `ChapterVersion.content` 最后 500 字），并填入 `continuity.crossChapterHandoff`；若确实无上一章或无正文，显式记录 `continuity.previousSceneTailMissing = true` 而不报错。
     - 将尾段来源写入 `sourceRefs`（`type: 'scene_version'` 或 `'chapter_version'`）。
  4. 同步更新 `canReusePreview()`，确保上一场/上一章正文或交接更新后缓存立即失效。
  5. 单测覆盖：同章第 2 场带入第 1 场尾段、第 2 章第 1 场自动带入第 1 章末场尾段与 `crossChapterHandoff`、第 1 章第 1 场无前章时安全返回不报错。
- **禁止事项**：
  - 不要把整篇上一场 3000 字全塞入 `continuity`（严格截取最后 400–600 字，默认 500 字）。
  - 不要在 `ContextBuilderService` 直接查 `prisma.scene` 或 `prisma.chapter`。
- **验收命令**：
  ```sh
  pnpm --filter @ai-novel/api exec tsx --test src/modules/context-builder/context-builder.service.spec.ts src/architecture.spec.ts
  ```

---

#### Task MEM-1.2：L2 历史分卷摘要压缩 + `CharacterState` 按章序防倒灌切片

- **依赖**：无（可与 `MEM-1.1` 并行，改动点不同）
- **目标**：① 注入更早分卷的已填 `Volume.summary`，防止写到后期超出近 5 章窗口后遗忘前卷主线；② 查询人物状态快照时按 `chapter.orderIndex <= currentChapterOrder` 过滤，防止回改旧章时倒灌后续章节的人物状态。
- **改动文件**：
  - `apps/api/src/modules/planning/planning.service.ts`
  - `apps/api/src/modules/characters/characters.service.ts`
  - `apps/api/src/modules/context-builder/context-builder.service.ts`
  - `apps/api/src/modules/context-builder/context-builder.service.spec.ts`
- **具体步骤**：
  1. 在 `PlanningService` 新增 `listEarlierVolumeSummariesForContext(projectId: string, currentVolumeOrderIndex?: number | null)`：返回所有 `orderIndex < currentVolumeOrderIndex`（若未传则取当前分卷之前的全部分卷）且 `summary` 非空、未归档、未删除的分卷 `{ id, orderIndex, title, summary }`。
  2. 在 `CharactersService` 新增 `listLatestStatesAsOfChapterForContext(projectId: string, characterIds: readonly string[], maxChapterOrder: number)`：
     - 利用 `CharacterState.chapterId` 关联的 `chapter.orderIndex`，仅筛选 `chapterId == null || chapter.orderIndex <= maxChapterOrder` 的状态记录；
     - 对每个 `characterId` 取最新 1 条（优先按关联章序降序，再按 `orderIndex desc, updatedAt desc`）。
  3. 在 `ContextBuilderService` 的写作/规划上下文构建中：
     - 将历史分卷摘要写入 `payload.continuity.earlierVolumeSummaries` 并登记 `sourceRefs`（`type: 'volume'`）；
     - 存在当前章节 `chapter.orderIndex` 时，为上下文中的出场人物（含 POV 人物）附带按章序切片的 `stateAsOfChapter`（不带入未来章节的 `CharacterState`）。
  4. 单测覆盖：
     - 写第 2 卷章节时自动带入第 1 卷的 `Volume.summary`，不带入第 2 卷自身或第 3 卷；
     - 某角色在第 1 章“健康”、第 5 章“断臂”，回改第 2 章预览上下文时只看到第 1 章状态，绝不出现第 5 章“断臂”。
- **禁止事项**：
  - 不要修改 Prisma schema。
- **验收命令**：
  ```sh
  pnpm --filter @ai-novel/api exec tsx --test src/modules/context-builder/context-builder.service.spec.ts src/architecture.spec.ts
  ```

---

### 批次 M3-2：L3 极简 2 表地基与领域服务

#### Task MEM-2.1：Prisma Schema 与唯一 Migration（落 2 表、删 `Fact`、预增 `reviewWriting`）

- **依赖**：无（建议在当前分支稳定且无其他并发 schema 改动时执行）
- **目标**：一次干净的数据库迁移完成 M3 表结构落地、移除旧空壳 `Fact` / `FactType`，并预加 M4 所需的 `GenerationTaskType.reviewWriting`。
- **改动文件**：
  - `apps/api/prisma/schema.prisma`
  - `apps/api/prisma/migrations/<timestamp>_add_novel_memory_and_remove_legacy_fact/migration.sql`
  - `docs/database/migrations/README.md`
  - `docs/database/schema-overview.md`
- **具体步骤**：
  1. 按 §2.1 精确修改 `apps/api/prisma/schema.prisma`。
  2. 运行 `pnpm db:migrate --name add_novel_memory_and_remove_legacy_fact`（若本地数据库未启动，先运行 `pnpm doctor` 或 `docker compose up -d`）并运行 `pnpm db:generate`。
  3. 检查生成的 `migration.sql`：确认包含 `CREATE TABLE "MemoryEntry"`、`CREATE TABLE "MemoryEntityLink"`、`DROP TABLE "Fact"`、`DROP TYPE "FactType"`、`ALTER TYPE "GenerationTaskType" ADD VALUE 'reviewWriting'`。
  4. 在 `docs/database/migrations/README.md` 与 `docs/database/schema-overview.md` 登记本次迁移与模型清单变更。
- **禁止事项**：
  - 禁止修改任何历史已应用的 migration 文件。
- **验收命令**：
  ```sh
  pnpm db:generate
  pnpm typecheck
  (cd apps/api && pnpm exec tsx --test "src/**/*.spec.ts")
  ```

---

#### Task MEM-2.2：`NovelMemoryModule` 领域 CRUD、铁律保护、取代链与章序同步

- **依赖**：`MEM-2.1`
- **目标**：实现独立的 `NovelMemoryModule`（**零业务模块依赖**），提供完整的正史记忆管理 API、总览读模型、`pinned` 铁律保护、取代链、以及章节重排/旧章正文激活时的章序同步与复核标记。
- **改动文件**：
  - `apps/api/src/common/validation/write-input.ts`（登记 `memoryEntry` / `memoryEntryUpdate` 写校验白名单）
  - `apps/api/src/modules/novel-memory/novel-memory.module.ts`（新建）
  - `apps/api/src/modules/novel-memory/novel-memory.controller.ts`（新建）
  - `apps/api/src/modules/novel-memory/novel-memory.service.ts`（新建）
  - `apps/api/src/modules/novel-memory/novel-memory.service.spec.ts`（新建）
  - `apps/api/src/modules/novel-memory/dto/create-memory-entry.dto.ts`（新建）
  - `apps/api/src/modules/novel-memory/dto/update-memory-entry.dto.ts`（新建）
  - `apps/api/src/modules/novel-memory/dto/list-memory-entries.dto.ts`（新建）
  - `apps/api/src/app.module.ts`（注册 `NovelMemoryModule`）
  - `apps/api/src/modules/chapters/chapters.module.ts`（import `NovelMemoryModule`）
  - `apps/api/src/modules/chapters/chapters.service.ts`（章节重排同步 `originChapterOrder`；旧章激活新正文版本时给派生记忆打复核标记）
- **具体步骤**：
  1. **严格守住零循环依赖**：`NovelMemoryModule` 只 import `PrismaModule`；导出 `NovelMemoryService`（及后续 `MemoryRetrievalService`）。在 `NovelMemoryService` 中提供 `.withClient(client)` 以供 `AiDraftsService` / `ChaptersService` 在同一事务中调用。
  2. **领域规则与校验**：
     - 校验项目存在且活跃（直接用 `this.prisma.project.findFirst`）；
     - 校验 `entityLinks` 的 `entityType` 属于 `['character', 'location', 'faction', 'species', 'world_rule', 'ability', 'story_item']`，且当 `role === 'knows'` 时要求 `entry.type === 'secret'`；用 `this.prisma.<model>.findMany` 校验所引用的 `entityId` 均属于当前 `projectId` 且未软删；
     - 若传入 `originChapterId` 未传 `originChapterOrder`，自动查 `chapter.orderIndex` 回填；
     - `importance` 限制 `1..5`；`type !== 'secret'` 时 `readerKnows` 置 `null`；`type !== 'thread'` 时 `payoffHintChapterOrder` 置 `null`；
     - **取代链（`supersedeEntry`）**：事务内创建新条目并将旧条目置为 `status: 'closed', supersededById: newEntry.id`；
     - **`pinned` 铁律保护**：自动化更新/关闭/取代若触碰 `trustState === 'pinned'` 的条目，未显式传 `allowPinnedOverride: true` 时抛出 `ConflictException`。
  3. **REST API（`@Controller('projects/:projectId/memories')`）**：
     - `GET /`：支持 `type` / `status` / `trustState` / `entityType` + `entityId` / `originChapterId` / `needsReview` / `search` 过滤，返回带 `entityLinks` 的条目列表；
     - `GET /overview`：返回聚合读模型 `{ openThreads, secrets, counts: { activeFacts, openThreads, activeSecrets, pinnedCount, needsReviewChapters } }`（`openThreads` 按临期 `payoffHintChapterOrder asc nulls last, importance desc` 排序）；
     - `POST /`、`PATCH /:entryId`、`DELETE /:entryId`（软删除）；
     - `POST /:entryId/close`、`POST /:entryId/reopen`、`POST /:entryId/pin`（快捷状态切换）。
  4. **章节联动（`ChaptersService`）**：
     - `reorderChapters` 事务内调用 `this.novelMemory.withClient(tx).syncOriginChapterOrders(projectId, orderedChapters)` 批量同步 `originChapterOrder`；
     - `activateVersion` 事务内调用 `this.novelMemory.withClient(tx).markChapterEntriesForReview(projectId, chapterId, versionId)`：将该章已存在的派生 `MemoryEntry` 的 `metadata.needsReview = true`（不自动删除或篡改记忆，只打提示标记）。
  5. 编写完整单测：CRUD、项目隔离、跨项目实体 ID 拒绝、`knows` 仅限 `secret`、`pinned` 保护拒绝与显式确认通过、取代链、章节重排同步 `originChapterOrder`、以及 `architecture.spec.ts` 无环校验。
- **验收命令**：
  ```sh
  pnpm --filter @ai-novel/api exec tsx --test src/modules/novel-memory/novel-memory.service.spec.ts src/modules/chapters/chapters.service.spec.ts src/architecture.spec.ts
  ```

---

### 批次 M3-3：别名自动触发召回与写作上下文注入

#### Task MEM-3.1：`MemoryRetrievalService`（章序防倒灌 + 别名扫描 + POV 秘密护栏）

- **依赖**：`MEM-2.2`（复用 `Q2-2` 的 `apps/api/src/common/context/entity-mention-matcher.ts`；若 `Q2-2` 尚未落地则先创建该纯函数文件）
- **目标**：实现零向量依赖、完全可解释（每条带中文 `reason`）的写作期记忆召回服务。
- **改动文件**：
  - `apps/api/src/modules/novel-memory/memory-retrieval.service.ts`（新建）
  - `apps/api/src/modules/novel-memory/memory-retrieval.service.spec.ts`（新建）
  - `apps/api/src/modules/novel-memory/novel-memory.module.ts`（注册并导出 `MemoryRetrievalService`）
- **具体步骤**：
  1. 定义 `retrieveForWriting(input)`：
     - 参数：`projectId`、`currentChapterOrder: number`、`povCharacterId?: string | null`、`primaryLocationId?: string | null`、`scanTexts: Array<string | null | undefined>`、`entityDirectory: EntityDirectoryEntry[]`（由调用方 `ContextBuilderService` 传入，**保持 `NovelMemoryModule` 零业务模块依赖！**）、`excludedMemoryIds?: string[]`。
  2. **5 条核心召回规则**：
     - **规则 A（防剧透倒灌硬底线）**：只查 `projectId, deletedAt: null, status: 'active', trustState: { in: ['confirmed', 'pinned'] }`，且 `originChapterOrder == null || originChapterOrder <= currentChapterOrder`，且 `id NOT IN excludedMemoryIds`；
     - **规则 B（出场实体与别名扫描）**：调用 `matchMentionedEntities({ texts: scanTexts, directory: entityDirectory, explicitRefs })` 得到命中实体集合 `matchedEntities`；
     - **规则 C（`fact` 召回，上限 12 条）**：全部 `pinned` 的 `fact`（reason: `'作者铁律'`）+ 通过 `entityLinks(role='about')` 命中出场实体的 `fact`（reason: `'本场POV'` / `'主要地点'` / `'别名命中: <名称>'`），按 `pinned > 显式命中 > 别名命中 > importance desc` 排序截断；
     - **规则 D（`thread` 伏笔召回，上限 8 条）**：`pinned` 伏笔 + 命中出场实体的伏笔 + 临期伏笔（`payoffHintChapterOrder != null && payoffHintChapterOrder <= currentChapterOrder + 2`，reason: `'临期伏笔（预计第 X 章收束）'`）；
     - **规则 E（`secret` 信息差切分，上限 8 条）**：召回 `pinned` 秘密 + `entityLinks` 命中出场实体或 `povCharacterId` 的秘密：
       - 若 `povCharacterId` 存在且该秘密存在 `entityLinks(entityType='character', entityId=povCharacterId, role='knows')` → 放入 `secrets.povKnown`（reason: `'POV 已知秘密'`）；
       - 否则 → 放入 `secrets.povUnawareGuard`（reason: `'POV 尚未知晓（禁止泄密）'`）。
  3. 同步生成 `sourceRefs: Array<{ type: 'memory_record'; id: string; label: string }>`（涵盖所有实际入选的 `facts` / `threads` / `secrets`）。
  4. 单测覆盖：
     - `originChapterOrder > currentChapterOrder` 严格排除；
     - `closed` 与 `auto` 状态条目不进入默认召回；
     - `excludedMemoryIds` 精准排除指定条目；
     - 同一条秘密在反派 POV 下进 `povKnown`，在主角 POV 下进 `povUnawareGuard`；
     - 临期伏笔即使未被正文计划点名也能顶入 `threads`；
     - 100 章合成数据（150 条活跃记忆）召回数量受固定上限约束，无无关远期条目泄漏。
- **验收命令**：
  ```sh
  pnpm --filter @ai-novel/api exec tsx --test src/modules/novel-memory/memory-retrieval.service.spec.ts src/architecture.spec.ts
  ```

---

#### Task MEM-3.2：`ContextBuilderService` 接入 `payload.memory` 与 `excludedMemoryIds` 单次排除

- **依赖**：`MEM-3.1`
- **目标**：将 `MemoryRetrievalService` 接入 5 个规划/写作 purpose，并支持 `BuildContextDto.excludedMemoryIds` 单次生成排除与快照追溯。
- **改动文件**：
  - `apps/api/src/modules/context-builder/dto/build-context.dto.ts`
  - `apps/api/src/common/validation/write-input.ts`（`writeSchemas.context` 新增 `excludedMemoryIds: 'strings'`）
  - `apps/api/src/modules/context-builder/context-builder.module.ts`（import `NovelMemoryModule`）
  - `apps/api/src/modules/context-builder/context-builder.service.ts`
  - `apps/api/src/modules/context-builder/context-builder.service.spec.ts`
  - `apps/api/src/modules/generation/scene-writing-generation.service.ts`（透传可选 `excludedMemoryIds?: string[]`）
  - `apps/api/src/modules/generation/planning-generation.service.ts`（透传可选 `excludedMemoryIds?: string[]`）
- **具体步骤**：
  1. 在 `BuildContextDto` 与 `writeSchemas.context` 增加 `excludedMemoryIds?: string[]`（归一化去重 trim，上限 100 条）。
  2. 在 `ContextBuilderService` 为 `generate_chapter_plan`、`generate_chapter_scenes`、`generate_scene_plan`、`generate_scene`、`generate_chapter` 调用 `this.memoryRetrieval.retrieveForWriting(...)`（传入当前章序、POV/主地点、扫描文本、7 类资产名录与 `dto.excludedMemoryIds`），结果挂载至 `payload.memory`，并将 `memory.sourceRefs` 合并进主 `sourceRefs`。
  3. 更新 `ContextBuilderService` 预览缓存键与 `canReusePreview()`：
     - 缓存键包含排序后的 `excludedMemoryIds`；
     - `canReusePreview()` 重新核对（或对比）`payload.memory`，确保作者新增/关闭/钉住记忆后立刻生效，不返回旧快照。
  4. 确认 `Q1-2` 的 `formatWritingContextBrief` 已正确渲染 `payload.memory`（尤其把 `secrets.povUnawareGuard` 明确标注为“当前视角人物尚不知道以下秘密，绝对禁止在心理活动或台词中说漏”）。
  5. 单测覆盖：5 个 purpose 均输出 `payload.memory` 与 `memory_record` sourceRefs、传入 `excludedMemoryIds` 精准排除且不命中旧预览缓存、`writeSchemas.context` 放行 `excludedMemoryIds`。
- **验收命令**：
  ```sh
  pnpm --filter @ai-novel/api exec tsx --test src/modules/context-builder/context-builder.service.spec.ts src/architecture.spec.ts
  (cd apps/api && pnpm exec tsx --test "src/**/*.spec.ts")
  ```

---

### 批次 M3-4：半自动记忆提炼与「本章收工单」事务闭环

#### Task MEM-4.1：`extract_memory` 上下文、版本化 Prompt 与严格解析器

- **依赖**：`MEM-2.2`、`MEM-3.1`
- **目标**：补齐 `ContextBuilderService` 中预留的 `extract_memory` purpose，编写版本化提炼 Prompt 与严格校验输出解析器（禁止模型编造不存在的实体 ID 或记忆 ID）。
- **改动文件**：
  - `apps/api/src/modules/context-builder/context-builder.service.ts`
  - `apps/api/src/modules/context-builder/context-builder.service.spec.ts`
  - `apps/api/src/modules/prompts/memory.prompts.ts`（新建）
  - `apps/api/src/modules/prompts/prompts.service.ts`（新增 `getMemoryVersion`）
  - `apps/api/src/modules/generation/memory-extraction-output.ts`（新建）
  - `apps/api/src/modules/generation/memory-extraction-output.spec.ts`（新建）
  - `docs/prompts/memory.md`（新建）
- **具体步骤**：
  1. 在 `ContextBuilderService` 实现 `buildExtractMemory(project, dto)`（`purpose === 'extract_memory'`）：
     - 要求 `dto.chapterId` 必填（`dto.sceneId` 可选）；
     - 打包：① 目标章/场当前激活正文（若无正文但有确认摘要，则用摘要；两者皆无时抛 `BadRequestException`）及确认摘要；② 该项目截至当前章序的所有 `active` `MemoryEntry`（精简为 `id / type / title / content / trustState / payoffHintChapterOrder` 供模型比对更新、收束或冲突检测，上限 60 条）；③ 全书 7 类已确认实体紧凑目录（`entityType | id | name | aliases`）。
  2. 新建 `apps/api/src/modules/prompts/memory.prompts.ts`：
     - `memoryPromptVersions = { extract_memory: 'novel.extractMemory.v1.0.0' } as const`；
     - `memoryUserTemplates = { extract_memory: '{{extractMemoryInput}}' } as const`；
     - `extractMemoryMessages(context)`：固定不变的 `systemPrompt` 明确定义 §2.3 的 JSON 结构（`{"operations":[...]}`），强调：**只提炼有跨章长期价值的既定事实、伏笔与信息差秘密；流水账动作不要入账；如果没有值得新增或更新的长期记忆，直接返回 `{"operations":[]}`**；严禁编造不在目录中的 `entityId` 或 `targetMemoryId`。
  3. 在 `PromptsService` 新增 `getMemoryVersion(intent, systemPrompt, userPrompt, client)` 调用 `getBuiltinVersion('builtin:memory:extract_memory', 'memory-extract', 'extractFacts', ...)`。
  4. 新建 `memory-extraction-output.ts` 实现 `parseMemoryExtractionOutput(text, context)`：
     - 解析 JSON 并校验每条 `operation` 的 `action / type / title / content`；
     - 校验 `targetMemoryId` 必须存在于上下文提供的 `existingMemories` 中（`create` 除外）；若目标条目为 `trustState === 'pinned'`，自动标记 `touchesPinned: true`；
     - 校验并过滤 `entityLinks`：仅保留真实存在于上下文实体目录中的 `(entityType, entityId)`，`role === 'knows'` 仅允许用于 `type === 'secret'`；
     - 返回标准 `GenerationDraftOutput`（`payload` 符合 §2.3 `MemoryProposalDraftPayload`）。
  5. 登记 `docs/prompts/memory.md` 并补齐单测（空提案 `[]`、5 种 action 合法解析、非法 `entityId` 剔除、非法 `targetMemoryId` 拦截、`pinned` 自动打标）。
- **验收命令**：
  ```sh
  pnpm --filter @ai-novel/api exec tsx --test src/modules/generation/memory-extraction-output.spec.ts src/modules/context-builder/context-builder.service.spec.ts
  ```

---

#### Task MEM-4.2：`MemoryExtractionService`、激活 `extractFacts` 与确认后异步触发

- **依赖**：`MEM-4.1`
- **目标**：按 §0 第 3 条的 5 处同步清单正式激活 `GenerationTaskType.extractFacts`，打通手动/流式提炼端点，并在确认章节摘要时可选异步触发一次幂等提炼。
- **改动文件**：
  - `packages/shared-types/src/generation.ts`（`GENERATION_TASK_TYPES` 加入 `'extractFacts'`）
  - `apps/api/src/modules/generation-references/generation.contracts.ts`（`standardGenerationTaskTypes` 加入 `'extractFacts'`）
  - `apps/api/src/modules/generation/generation.types.ts`（`GENERATION_OUTPUT_RULES` 加入 `extractFacts`）
  - `apps/api/src/modules/generation/traced-generation-execution.service.ts`（`intent`、`requireTarget`、`promptVersion` 补齐 `extractFacts`）
  - `apps/api/src/modules/generation/memory-extraction.service.ts`（新建）
  - `apps/api/src/modules/generation/memory-extraction.service.spec.ts`（新建）
  - `apps/api/src/modules/generation/generation.controller.ts`（新增 `MemoryExtractionGenerationController`）
  - `apps/api/src/modules/generation/generation.module.ts`（注册 Service 与 Controller）
- **具体步骤**：
  1. 完成 §0 第 3 条全部 5 处 `extractFacts` 注册。
  2. 实现 `MemoryExtractionService`（复用 `ContextBuilderService`、`TracedGenerationExecutionService` 与 `generation-pipeline.helper.ts`）：
     - `extract(projectId, dto, streaming = false)`：默认低温度 `temperature: 0.25`，`maxTokens: 4500`，产出 `GeneratedDraft(targetType: 'memory_proposal', targetId: chapterId)`；重复针对同一章提炼时自动将旧的 `pending` `memory_proposal` 设为 `superseded`（通过 `sourceDraftId` 或同目标待审取代机制）；
     - `preview(projectId, dto)`：调用 `contextBuilder.preview` 预览本次提炼输入；
     - `triggerIfIdle(projectId, chapterId)`：供半自动触发使用——先检查当前章是否已有正在运行（`pending/running`）的 `extractFacts` 任务或基于最新版本的未处理 `memory_proposal`，有则跳过，无则后台异步启动，异常只记日志绝不抛错阻塞主流程。
  3. 在 `generation.controller.ts` 新增 `@Controller('projects/:projectId/ai-drafts/generation')` 下的 3 个端点：
     - `POST memory-extraction`
     - `POST memory-extraction/stream`
     - `POST memory-extraction/context`
  4. 单元测试覆盖：同步/流式触发、`preview`、缺少正文与摘要报错、重复触发旧草案处理、`triggerIfIdle` 幂等去重与失败静默兜底。
- **禁止事项**：
  - 不要把接口挂到 `/projects/:projectId/generation/...`（与全仓路由风格不一致）。
  - 不要让 `ChaptersModule` 反向 import `GenerationModule`（否则会制造 `chapters <-> generation` 环！若要“确认章节摘要后自动触发”，在 `GenerationModule` 侧提供单独触发调用，或通过 Nest 事件/回调解耦，务必跑 `architecture.spec.ts` 验证无环）。
- **验收命令**：
  ```sh
  pnpm --filter @ai-novel/api exec tsx --test src/modules/generation/memory-extraction.service.spec.ts src/architecture.spec.ts
  pnpm typecheck
  ```

---

#### Task MEM-4.3：`AiDraftsService` 批量事务应用 `memory_proposal` 与铁律保护

- **依赖**：`MEM-2.2`、`MEM-4.2`
- **目标**：在 `AiDraftsService.applyDraft` 中新增 `targetType === 'memory_proposal'` 分支，支持作者勾选「本章收工单」子集项并在单事务内幂等写入 `MemoryEntry` / `MemoryEntityLink`，严格保护 `pinned` 铁律。
- **改动文件**：
  - `apps/api/src/modules/ai-drafts/dto/apply-ai-draft.dto.ts`（已有 `selectedIndexes?: number[]`，补充 `allowPinnedOverride?: boolean`）
  - `apps/api/src/modules/ai-drafts/ai-drafts.module.ts`（import `NovelMemoryModule`）
  - `apps/api/src/modules/ai-drafts/ai-drafts.service.ts`
  - `apps/api/src/modules/ai-drafts/backend-hardening.spec.ts`（或新建 `memory-proposal-apply.spec.ts`）
- **具体步骤**：
  1. `ApplyAiDraftDto` 复用现有 `selectedIndexes?: number[]`（不另造 `selectedOperationIndexes` 以保持全仓统一！），新增可选 `allowPinnedOverride?: boolean`。
  2. 在 `AiDraftsService.applyToTarget` 新增 `if (draft.targetType === 'memory_proposal') return this.applyMemoryProposal(client, draft, dto);`：
     - 读取 `payload.operations`；若传入 `dto.selectedIndexes`，校验索引合法且去重后仅处理选中项；未传时默认处理全部非 `conflict` 项；
     - 逐条调用 `this.novelMemoryService.withClient(client)` 执行：
       - `create` → 创建 `MemoryEntry(trustState: 'confirmed', sourceType: 'generated_draft', sourceId: draft.id)` + `entityLinks`；
       - `update` → 更新指定 `targetMemoryId` 内容/标题/知情人/关联实体（触碰 `pinned` 时校验 `allowPinnedOverride`）；
       - `close` → 关闭指定 `targetMemoryId`（触碰 `pinned` 时校验 `allowPinnedOverride`）；
       - `supersede` → 取代指定 `targetMemoryId` 并建立 `supersededById` 链（触碰 `pinned` 时校验 `allowPinnedOverride`）；
       - `conflict` → 仅作告警项，不执行写操作（若勾选了 `conflict` 项则跳过或返回告警计数，不自动覆盖正史）；
     - 同步清除该章既有记忆的 `metadata.needsReview` 标记；
     - 整包在同一 Prisma 事务中提交：任一条校验失败（如未授权覆盖 `pinned` 或目标条目已删）整批回滚，草稿维持 `pending`。
  3. 单测覆盖：
     - 全选应用与子集 `selectedIndexes` 应用；
     - 混合 `create + update + close + supersede` 单事务原子写入；
     - 触碰 `pinned` 条目在 `allowPinnedOverride !== true` 时抛 `ConflictException` 且全部操作回滚；
     - 传 `allowPinnedOverride: true` 时成功更新；
     - `conflict` 条目不产生静默篡改；
     - 重复调用 `applyDraft` 被草稿状态锁幂等拦截。
- **禁止事项**：
  - 禁止在 `AiDraftsService` 里直接操作 `client.memoryEntry` / `client.memoryEntityLink`（必须通过 `this.novelMemoryService.withClient(client)`，遵守 `architecture.spec.ts`）。
  - 本版本**不实施**原 `MEM-4.4`（跨 `CharacterState` / `Relationship` 同屏反哺）。
- **验收命令**：
  ```sh
  pnpm --filter @ai-novel/api exec tsx --test src/modules/ai-drafts/backend-hardening.spec.ts src/modules/novel-memory/novel-memory.service.spec.ts src/architecture.spec.ts
  (cd apps/api && pnpm exec tsx --test "src/**/*.spec.ts")
  ```

---

## 4. 后端 4 场景实测验收清单（M3-4 完成后即可直接用 API / Spec 验证）

1. **同章接场**：第 1 章 #2 上下文预览自动带入 #1 激活正文最后 ~500 字与 `previousHandoff`。
2. **跨章开场**：第 2 章 #1 上下文预览自动带入第 1 章最后一场尾段、`crossChapterHandoff` 与第 1 章摘要。
3. **重写旧章防倒灌**：第 2 章写入新 `MemoryEntry` 与新 `CharacterState` 后，查第 1 章上下文预览——确认第 2 章记忆与人物状态**零泄漏**；激活第 1 章新正文版本后，第 1 章派生记忆自动标记 `metadata.needsReview = true`。
4. **秘密护栏与伏笔闭环**：建 1 条仅反派 `knows` 的 `secret` 与 1 条 `payoffHintChapterOrder = 2` 的 `thread` → 主角 POV 写第 2 章时，秘密进入 `secrets.povUnawareGuard`、伏笔进入 `threads`；提炼并应用 `memory_proposal` 后伏笔准确转为 `closed`。

---

## 5. 暂缓项（明确不在 M3 首版范围）

- **原 `MEM-4.4`（收工单跨三域反哺 `CharacterState` / `Relationship`）**：等 M3 首版稳定运行后再视实际创作痛点评估是否追加，避免把收工单复杂度翻倍。
- **编年年表 / 向量检索（`KnowledgeChunk`）**：继续保持延后，见 [novel-memory.md §7](../modules/novel-memory.md)。

---

## 6. v8 原型前端交接清单（原 M3-5，待 `book-spirit-v8-desk` 定稿后统一落地）

后端在 M3-4 完成后已提供全部 REST 与 SSE 能力，v8 原型定稿后直接接入以下 3 块界面即可：

1. **执笔长卷右栏 · 本场记忆简报**：展示 `preview` 返回的 `payload.continuity` 与 `payload.memory`（含每条 `reason`），支持勾选单次排除并透传 `excludedMemoryIds`。
2. **执笔长卷 · 本章收工单**：对接 `POST /api/projects/:projectId/ai-drafts/generation/memory-extraction(/stream)` 与 `POST /api/projects/:projectId/ai-drafts/:draftId/apply`（传 `selectedIndexes` 与 `allowPinnedOverride`）；常规项默认勾选，`conflict` / `supersede` / `close` / `touchesPinned` 高亮标红。
3. **独立空间 · 记忆册（轻量总览）**：对接 `GET /api/projects/:projectId/memories/overview` 与 CRUD 端点，聚焦「悬着伏笔」「秘密账本」「按实体查经历」三视角及 `pinned` 钉住操作。

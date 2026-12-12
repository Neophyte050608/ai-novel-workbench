# M3 长期记忆与上下文连贯性开发计划与任务拆分（2026-12-13）

> 对应权威模块规格：[Novel Memory 模块文档](../modules/novel-memory.md)。  
> 调研依据：[竞品对比与改造建议](../research/ai-novel-competitive-review-2026-12-04.md)、[开源项目全景调研](../research/ai-novel-open-source-landscape-2026-11-28.md)、[本地相邻项目分析](../research/local-ai-novel-generator-analysis-2026-11-28.md)。

---

## 1. 设计背景与反过度设计收敛

本计划针对长篇创作的核心瓶颈——**跨章接续断档**与**写到几十章后忘设定、丢伏笔、说漏秘密**——在参考 15+ 外部 AI 小说项目的实战得失后，明确了以下架构取舍：

1. **合并短期连贯与长期记忆**：不孤立建设“记忆数据库”，先补齐当前 [ContextBuilderService](../../apps/api/src/modules/context-builder/context-builder.service.ts) 在**跨章首场缺失上章尾段原文与 `SceneHandoff`** 的真实短板，再接入长期活账本。
2. **放弃早期重型四表与 RAG 主导路线**：
   - 砍掉独立 `MemoryEvidenceRef` 多对多表、四态伏笔工单机、以及 `unaware` 反向关系；收敛为 **`MemoryEntry` + `MemoryEntityLink` 两张表**。
   - 本地项目不背历史包袱，直接移除零引用的旧 `Fact` 模型，避免双轨并存。
   - 不以向量 RAG 为第一记忆来源，优先采用**按章序防倒灌切片 + 实体 `name`/`aliases` 零成本字符串匹配触发 + 伏笔临期提醒**。
3. **压低审核疲劳**：拒绝“每场逐条弹窗确认记忆”，采用**正文/摘要定稿后半自动提炼 → 每章 1 次「本章收工单」批量确认 → 仅冲突/推翻/收束/触碰 `pinned` 铁律时高亮**。
4. **写作现场优先**：作者日常通过章节执笔侧栏的「本场记忆简报」（带入选原因与单次排除开关）直接看见并控制喂给 AI 的记忆；独立「记忆册」收敛为轻量总览（伏笔 / 秘密 / 按实体查）。

---

## 2. 与其他并行计划的边界及零冲突策略

本模块与当前并行推进的其他规划、写作体验或书灵交互改造基本零冲突：

- **数据库隔离**：新增 `MemoryEntry` / `MemoryEntityLink` 两张独立表（加删空壳 `Fact`），不改动 `Chapter`、`Scene`、`Character` 等现有业务表字段；分支合并后按时间序生成或串联 Prisma migration 即可。
- **后端隔离**：业务逻辑全收口在独立新模块 `apps/api/src/modules/novel-memory/`，仅通过 3 个窄扩展点接入现有代码：
  1. `ContextBuilderService`：新增 `payload.continuity`（L1 尾段/跨章 Handoff、L2 卷压缩）与 `payload.memory`（L3 活账本），并补齐已预留的 `extract_memory` purpose，不改写既有字段结构。
  2. `AiDraftsService`：追加 `targetType = 'memory_proposal'` 的批量事务化 `apply` 分支。
  3. `GenerationModule`：新增 `MemoryExtractionService` 复用 `GenerationTaskType.extractFacts` 与 `TracedGenerationExecutionService`。
- **前端隔离**：总览页位于独立目录 `apps/web/src/features/novel-memory/`；章节执笔页仅在侧栏挂载解耦后的「本场记忆简报」与「本章收工单」组件。

---

## 3. 技术架构与核心契约草案

### 3.1 后端目录与职责划分

```text
apps/api/src/modules/
├── novel-memory/
│   ├── novel-memory.module.ts
│   ├── novel-memory.controller.ts       # 正史记忆 CRUD、伏笔/秘密/实体读模型、旧章复核提示
│   ├── novel-memory.service.ts          # 领域写入、pinned 保护、取代链、章序同步、事务应用入口
│   ├── memory-retrieval.service.ts      # 面向 ContextBuilder 的位置敏感召回 + 别名扫描 + reason 生成
│   └── dto/
│       ├── create-memory-entry.dto.ts
│       ├── update-memory-entry.dto.ts
│       └── list-memory-entries.dto.ts
├── prompts/
│   └── memory.prompts.ts                # extract_memory 版本化 Prompt（同步记录 docs/prompts/）
└── generation/
    ├── memory-extraction.service.ts     # 串联 extract_memory 上下文 → 执行追踪 → memory_proposal 草稿
    └── memory-extraction-output.ts      # 严格结构化输出解析与校验
```

### 3.2 关键接口与数据契约

1. **召回服务契约（`MemoryRetrievalService.retrieveForWriting`）**：
   - 输入：`projectId`, `currentChapterOrder`, `povCharacterId?`, `primaryLocationId?`, `scanTexts: string[]`（来自 `ScenePlan` / `ChapterPlan` / 上场 `Handoff`）, `excludedMemoryIds?: string[]`。
   - 输出：
     ```ts
     type RetrievedMemoryBundle = {
       matchedEntities: Array<{ type: string; id: string; name: string; matchedBy: 'pov' | 'location' | 'alias' }>;
       facts: Array<{ id: string; title: string; content: string; trustState: string; reason: string; originChapterOrder?: number }>;
       threads: Array<{ id: string; title: string; content: string; payoffHintChapterOrder?: number | null; reason: string }>;
       secrets: {
         povKnown: Array<{ id: string; title: string; content: string; readerKnows: boolean; reason: string }>;
         povUnawareGuard: Array<{ id: string; title: string; content: string; readerKnows: boolean; reason: string }>;
       };
       sourceRefs: Array<{ type: 'memory_record'; id: string; label: string }>;
     };
     ```
2. **记忆管理 REST API（挂载于 `/api/projects/:projectId/memories`）**：
   - `GET /projects/:projectId/memories`：按 `type` / `status` / `trustState` / `entityType+entityId` / `chapterId` / `search` 列表查询。
   - `GET /projects/:projectId/memories/overview`：返回轻量总览聚合（悬着伏笔按临期排序、秘密账本、统计与待收工章节数）。
   - `POST /projects/:projectId/memories` / `PATCH /projects/:projectId/memories/:entryId` / `DELETE /projects/:projectId/memories/:entryId`：手动新增、编辑、收束/重开、切换 `pinned`、软删除。
   - `POST /projects/:projectId/generation/memory-extraction`：手动或半自动触发指定章/场的记忆提炼，返回任务与待审 `memory_proposal` 草稿。
   - `POST /projects/:projectId/ai-drafts/:draftId/apply`：支持传入 `selectedOperationIndexes` 勾选应用「本章收工单」中的子集项。
3. **`ContextBuilder` 输入与输出扩展**：
   - `BuildContextDto` 新增可选 `excludedMemoryIds?: string[]`（仅对本次预览/生成生效）。
   - 章节/场景写入型 `payload` 新增：
     - `continuity`: `{ previousSceneTailText?: string; previousSceneTailSource?: { chapterId: string; sceneId: string; sceneVersionId: string }; crossChapterHandoff?: ...; earlierVolumeSummaries?: Array<{ id, orderIndex, title, summary }> }`
     - `memory`: `RetrievedMemoryBundle`（与 `sourceRefs` 一致）。

---

## 4. 分阶段开发任务单（M3-1 ～ M3-5）

> 遵循先打通“立刻提升写作连贯性”的底层，再落库、再接提炼、最后做前端的原则；每批均可独立测试与验收。

### 批次 M3-1：L1 跨章贴身接续 + L2 卷级压缩与状态按章切片（不依赖新表）

- **职责**：先修复现有上下文在跨章首场与旧章回改时的连贯性盲区。
- **依赖**：无（基于现有 `ChaptersService`、`ScenesService`、`CharactersService`、`ContextBuilderService`）。

| 编号 | 任务 | 改动范围 | 验收标准 |
| --- | --- | --- | --- |
| **MEM-1.1** | 补齐 L1 贴身接续（同章/跨章尾段原文 + 跨章 `SceneHandoff`） | `ChaptersService`、`ScenesService`、`ContextBuilderService` | 写第 N 章第 1 场时，能自动读取第 N-1 章最后一场有效正文尾段（400–600 字）及确认态 `SceneHandoff`；同章第 K 场读取第 K-1 场尾段；缺失时显式标记而不报错。 |
| **MEM-1.2** | L2 卷级前情压缩 + 实体状态按章序防倒灌 | `PlanningService`、`CharactersService`（及其他 `*State` 读取）、`ContextBuilderService` | 历史卷已填 `Volume.summary` 自动注入 `continuity.earlierVolumeSummaries`；回改第 5 章时，仅读取章序 `<= 5` 的 `CharacterState`（不会带入后续章节状态）；单测覆盖。 |

### 批次 M3-2：L3 长期活账本数据地基与领域服务

- **职责**：建立极简 2 表结构与完整正史管理能力，清理旧空壳 `Fact`。
- **依赖**：M3-1 完成或并行（需等待其他涉及 schema 的并行分支合并后再生成最终 migration）。

| 编号 | 任务 | 改动范围 | 验收标准 |
| --- | --- | --- | --- |
| **MEM-2.1** | Prisma Schema 与 Migration | `apps/api/prisma/schema.prisma`、migration、`docs/database/migrations/` | 新增 `MemoryEntry`、`MemoryEntityLink` 与相关枚举/索引；移除空壳 `Fact` / `FactType`；`pnpm db:generate` 与 `prisma migrate` 通过；迁移文档补齐。 |
| **MEM-2.2** | `NovelMemoryModule` 领域服务与 API | `apps/api/src/modules/novel-memory/`、`ChaptersService`（重排同步 `originChapterOrder` / 旧章正文变更标记） | 支持 CRUD、收束/重开、取代链（`supersededById`）、`pinned` 铁律保护、实体关联校验（防跨项目/归档错误引用）、总览读模型；单测与项目边界隔离测试通过。 |

### 批次 M3-3：别名自动触发召回与写作上下文精准注入

- **职责**：让写作与规划 AI 真正“记得住、不剧透、能解释为什么带了这条记忆”。
- **依赖**：MEM-2.2。

| 编号 | 任务 | 改动范围 | 验收标准 |
| --- | --- | --- | --- |
| **MEM-3.1** | `MemoryRetrievalService` 实现 | `apps/api/src/modules/novel-memory/memory-retrieval.service.ts` | ① 严格过滤 `originChapterOrder <= currentChapterOrder`；② 用 `ScenePlan`/`ChapterPlan`/`Handoff` 文本零成本扫描全书实体 `name` 与 `aliases`；③ 为每条命中记忆生成中文 `reason`；④ 正确切分 `secret` 的 `povKnown` 与 `povUnawareGuard`；⑤ 活跃伏笔按出场实体命中与临期窗口排序。 |
| **MEM-3.2** | 接入 `ContextBuilderService` + 单次排除开关 | `ContextBuilderService`、`BuildContextDto`、写作 Prompt 变量透传 | 5 个规划/写作 purpose 的 `payload.memory` 与 `sourceRefs` 完整输出；传入 `excludedMemoryIds` 可精准排除指定条目且不影响正史；`ContextSnapshot` 可追溯所有 `memory_record` 引用；回归测试通过。 |

### 批次 M3-4：半自动记忆提炼与「本章收工单」闭环

- **职责**：跑通“正文/摘要定稿 → 半自动提炼提案 → 一章一次批量收工确认 → 事务写入活账本”。
- **依赖**：MEM-2.2、MEM-3.1。

| 编号 | 任务 | 改动范围 | 验收标准 |
| --- | --- | --- | --- |
| **MEM-4.1** | `extract_memory` 上下文与版本化 Prompt | `ContextBuilderService`、`apps/api/src/modules/prompts/memory.prompts.ts`、`docs/prompts/` | `extract_memory` 打包目标章/场正文或摘要 + 当前相关 `active` 记忆 + 活跃伏笔 + 实体名录；Prompt 约束输出 `create / update / close / supersede / conflict` 结构并禁止编造未知实体 ID。 |
| **MEM-4.2** | `MemoryExtractionService` 与半自动触发 | `apps/api/src/modules/generation/memory-extraction.service.ts`、`generation.contracts.ts`、章节/摘要确认后钩子 | 复用 `GenerationTaskType.extractFacts` 与 `TracedGenerationExecutionService`；结果落为 `GeneratedDraft(targetType: 'memory_proposal')`；章节定稿/摘要确认后可异步触发一次提炼（幂等防重复触发），失败不阻塞正常写作。 |
| **MEM-4.3** | `AiDraftsService` 批量收工应用与铁律保护 | `apps/api/src/modules/ai-drafts/ai-drafts.service.ts`、`NovelMemoryService` | 单事务内按 `selectedOperationIndexes` 幂等应用多条变更（新增/更新/收束/取代）；若提案触碰 `pinned` 条目必须显式确认标志否则拒绝静默覆写；并发/回滚单测通过。 |

### 批次 M3-5：写作页内联简报与轻量「记忆册」前端

- **职责**：落地“写作页内联所见即所喂 + 每章 5 秒收工 + 轻量总览”体验。
- **依赖**：MEM-3.2、MEM-4.3，且严格遵守 `AGENT.md §13.9`（实现前先确认交互图与导航位置）。

| 编号 | 任务 | 改动范围 | 验收标准 |
| --- | --- | --- | --- |
| **MEM-5.1** | 交互图与导航位置确认（设计门禁） | 设计说明 / 交互图 | 明确侧栏「本场记忆简报」、底部/浮层「本章收工单」、旧章重开提示、以及轻量「记忆册」在左侧导航的落位，获得作者确认。 |
| **MEM-5.2** | 章节执笔页内联简报与收工单 | `apps/web/src/features/chapters/`、`apps/web/src/features/novel-memory/` | 写作侧栏展示本场将注入的记忆及入选原因，支持单次勾选排除；有待收记忆时弹出轻量收工入口，常规项默认勾选、冲突/收束/铁律标红，一章点一次即可完成入册；重开旧章保存新版后提示可重新提炼。 |
| **MEM-5.3** | 轻量「记忆册」总览页与全量回归 | `apps/web/src/features/novel-memory/`、`workspaceNavigation.ts` | 提供「悬着伏笔」「秘密账本」「按人物/实体查经历」三视角及手动增改/`pinned` 钉住；遵守书灵纸墨规范、无手动刷新按钮（`noManualRefresh.test.ts` 通过）、`pnpm typecheck` / `pnpm build` / `pnpm lint` / `pnpm test:web` 全绿。 |

---

## 5. 终局业务验收标准（4 场景实写基准）

沿用 [2026-12-04 竞品调研](../research/ai-novel-competitive-review-2026-12-04.md#L79) 的实证方法，在完成 M3-4 / M3-5 后，使用一本 **≥2 章、每章 ≥2 场**的真实中文测试小说跑通 4 个场景，并辅以 100 章合成数据检查边界：

1. **同章接场**：第 1 章 #2 自动带入 #1 尾段原文与 `SceneHandoff`，动作、场景与情绪无缝衔接。
2. **跨章开场**：第 2 章 #1 自动带入第 1 章最后一场尾段原文、交接卡与确认摘要，不出现跨夜/换地断层。
3. **重写旧场防倒灌**：在第 2 章产生新事实和人物状态变化后，回到第 1 章 #2 重新生成上下文预览——验证第 2 章的新记忆与状态**不会倒灌进第 1 章**；保存第 1 章新正文后，能看到“该章派生记忆需复核/可重新提炼”提示。
4. **秘密与伏笔护栏**：设置 1 条 `readerKnows = false` 且仅反派 `knows` 的 `secret`，以及 1 条设定在第 2 章收束的 `thread`——验证第 2 章以主角 POV 生成时，上下文明确把该秘密放入 `povUnawareGuard`（不泄密），同时把临期伏笔顶到简报提醒，并在收束后可一键将伏笔标为 `closed`。
5. **长篇规模边界**：在 100 章合成数据（~150 条活跃记忆、50 个实体及别名）下，上下文构建耗时稳定、无关远期记忆与已 `closed` 条目不污染写作上下文。

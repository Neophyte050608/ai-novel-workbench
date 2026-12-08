# SDD 架构精简与性能跃升主规范（Master Spec）

> **目标**：在不改变现有用户功能、不削弱「草稿优先 / Canon 确认分离 / 生成溯源 / 纸上有灵美学」核心原则的前提下，通过规范驱动开发（Spec-Driven Development, SDD）分波次完成：
> 1. **非 LLM 本地执行路径 10x–100x 提速**（消除 250+ HTTP 请求风暴、消除 ContextBuilder 40+ 串行 N+1、消除 SSE 每 200ms DB 轮询、消除前端全工作台重渲）；
> 2. **生产代码量净精简 ~45%–50%**（从基线 **53,510 行** 生产代码压缩至 **≤ 28,000 行**，含测试优化后总代码量逼近减半）。

---

## 1. 基线快照（2026-12-08）

| 维度 | 基线实测值 | 目标值 |
| --- | --- | --- |
| 仓库生产代码（`apps/` + `packages/`，不含测试） | **53,510 行**（Web TS/TSX 24,853 + Web CSS 9,310 + API TS 17,776 + Prisma 1,571） | **≤ 28,000 行**（净减 ≥ 47%） |
| 仓库总代码（含测试） | **67,431 行 / 493 文件** | **≤ 36,000 行** |
| 打开 50 章 × 3 场景项目写作页的 HTTP 请求数 | **~252 次**（串行限流 2 章并发） | **≤ 5 次**（提速 **50x–100x**） |
| 10 场景章节 `ContextBuilder` DB 查询数 | **~50+ 次**（含 40 次串行场景循环，且预览+生成重算 2 遍） | **≤ 12 次**（且生成复用预览快照，提速 **15x–30x**） |
| 单任务流式生成期间 SSE 对 PostgreSQL 轮询 QPS | **15–20 QPS/任务**（200ms 读轮询 + 150ms `FOR UPDATE` 写事务） | **0 QPS**（事件推送，仅阶段切换/终态落库） |
| Web 生产 CSS 体积 / 源码行数 | **735.8 KB**（单文件）/ **9,310 行**（238 重复顶层选择器） | **≤ 4,500 行源码** + 按路由拆分 |
| 首屏多余静态资源 | 静态打包 2.23 MB + 667 KB 两份 Hero PNG + 1.76 MB 死图 | **0 死图**，Hero 改懒加载 WebP/优化图 |
| `packages/shared-types` 覆盖率 | 160 行（仅 SSE + ProjectSummary + story-preparation） | 覆盖核心领域 DTO / TaskType / DraftPayload |

---

## 2. 全局不可违背红线（所有执行 Agent 必须遵守）

源自 `AGENT.md`、`CLAUDE.md` 与 `apps/web/scripts/check-architecture.mjs`：

1. **草稿优先与 Canon 分离**：AI 输出必须先落 `GeneratedDraft`，严禁绕过人工审核直接写入 `confirmed` / 正史字段；正文版本激活（`currentVersionId`）与摘要确认（`canonStatus = 'confirmed'`）保持分离。
2. **生成全链路溯源完整**：`GenerationTask -> ContextSnapshot -> PromptVersion/PromptRender -> LLMProvider -> GenerationTaskAttempt -> GeneratedDraft` 主干关系不得破坏；不得删减必需的溯源写入。
3. **后端模块边界**：Controller 仅做路由与参数转交，不含业务逻辑；Prompt 不得拼在前端或散落于业务 Service；Prisma 仅通过 `PrismaService` 注入访问；所有数据库变更必须通过 `prisma migrate`（严禁改写历史迁移文件）。
4. **前端架构与美学边界**：
   - `shared` 只能依赖 `shared`/`assets`；禁止跨 feature 引入 CSS；跨 feature 类型必须 `import type`；
   - `features/` 内禁止直接使用 Semi `SideSheet` / `Drawer`（必须经由 `shared/ui/workbench/EditorDialog` 或 `SpiritTracingSheet`）；
   - 严禁新增常驻「刷新 / 刷新资料 / 重新加载」按钮（`noManualRefresh.test.ts` 必须通过）；
   - 保留 `docs/design/prototypes/book-spirit-paper-ink/` 原型目录不动；
   - 遵循 ADR 0008：`app/designTokens.css` 独占 `--spirit-*` token，公共纸墨布局原语归 `shared/ui`，业务选择器归各自 feature CSS。
5. **功能行为零回归**：所有现有 API 路径（除明确列为删除的死接口外）保持向后兼容；所有现有单元测试、架构检查与构建命令必须全绿。

---

## 3. 任务拆解总览与并行 DAG

```mermaid
flowchart LR
  subgraph W1["Wave 1: P0 性能起飞与止血（4 个任务完全并行）"]
    T01["T01 批量章节进度与索引"]
    T02["T02 SSE 事件推送与去轮询"]
    T03["T03 ContextBuilder 批处理与快照复用"]
    T04["T04 死代码/场景残骸/资源清理"]
  end

  subgraph W2["Wave 2: P1 前端减重与渲染优化（并行）"]
    T05["T05 统一 AiWorkflowSheet 合并 4 抽屉"]
    T06["T06 React Query 全面接管与渲染隔离"]
  end

  subgraph W3["Wave 3: P2 后端引擎统一与契约共享（并行）"]
    T07["T07 GenerationRegistry 与 AiDrafts 统一"]
    T08["T08 八大世界观实体 CRUD 泛化"]
    T09["T09 Shared-Types 单一契约打通"]
  end

  subgraph W4["Wave 4: P3 样式原语化与收官门禁"]
    T10["T10 纸墨 CSS 原语化与架构护栏升级"]
  end

  T01 --> T06
  T04 --> T05
  T04 --> T06
  T02 --> T07
  T03 --> T07
  T04 --> T08
  T04 --> T09
  T05 --> T10
  T06 --> T10
  T07 --> T10
  T08 --> T10
  T09 --> T10
```

| 任务 ID | 名称 | 波次 | 归属端 | 主要收益 | Spec 文件 |
| --- | --- | --- | --- | --- | --- |
| **T01** | 批量章节进度接口、N+1 修复与核心索引 | Wave 1 | API + Web | 写作页加载 **50x–100x** 提速 | [T01-batch-chapter-progress-and-indexes.md](./T01-batch-chapter-progress-and-indexes.md) |
| **T02** | SSE 事件推送改造与去 DB 轮询 | Wave 1 | API | 生成期 DB 负载 **100x+** 下降，推送 <1ms | [T02-sse-event-push-and-redis-cleanup.md](./T02-sse-event-push-and-redis-cleanup.md) |
| **T03** | ContextBuilder 批处理与预览快照复用 | Wave 1 | API | 上下文构建 **15x–30x** 提速，减 ~400 行 | [T03-context-builder-batching-and-reuse.md](./T03-context-builder-batching-and-reuse.md) |
| **T04** | 场景合并残骸、死代码与冗余资源清理 | Wave 1 | API + Web | 净减 **~2,200 行** + 删 **4 MB** 冗余图 + Vite 分包 | [T04-dead-code-and-scenes-remnants-cleanup.md](./T04-dead-code-and-scenes-remnants-cleanup.md) |
| **T05** | 声明式 `AiWorkflowSheet` 合并 4 个千行抽屉 | Wave 2 | Web | 净减 **~2,400 行** 前端代码 | [T05-unified-ai-workflow-sheet.md](./T05-unified-ai-workflow-sheet.md) |
| **T06** | TanStack Query 全面接管与渲染树隔离 | Wave 2 | Web | 净减 **~1,500 行**，切页 0 冗余请求，打字/拖拽 60fps | [T06-chapter-workspace-react-query-and-render-perf.md](./T06-chapter-workspace-react-query-and-render-perf.md) |
| **T07** | 后端 `GenerationRegistry` 与 `AiDrafts` 统一 | Wave 3 | API | 净减 **~2,200 行**，消除 11 层三元与 13 份样板 | [T07-generation-registry-and-ai-drafts-unification.md](./T07-generation-registry-and-ai-drafts-unification.md) |
| **T08** | 八大世界观实体 CRUD 泛化（不动库表） | Wave 3 | API + Web | 净减 **~4,500 行**（API 71 文件 + Web 36 文件收口） | [T08-entity-crud-generalization.md](./T08-entity-crud-generalization.md) |
| **T09** | `packages/shared-types` 单一契约打通 | Wave 3 | Shared + API + Web | 净减 **~1,500 行** 手写双份类型，防前后端漂移 | [T09-shared-types-contract.md](./T09-shared-types-contract.md) |
| **T10** | 纸墨 CSS 原语化与架构护栏升级 | Wave 4 | Web | CSS 9,310 → **≤ 4,500 行**，固化防回退检查 | [T10-paper-ink-css-primitives-and-guardrails.md](./T10-paper-ink-css-primitives-and-guardrails.md) |

---

## 4. 并行执行的文件所有权矩阵（防止多 Agent 冲突）

### Wave 1 互斥写入范围
- **T01 独占**：`apps/api/prisma/schema.prisma`（仅新增索引）、`apps/api/prisma/migrations/*`、`apps/api/src/modules/chapters/*`、`apps/web/src/features/chapters/api.ts`、`apps/web/src/features/chapters/types.ts`、`apps/web/src/features/chapters/hooks/useChapterWorkspaceReads.ts`、`apps/web/src/features/chapters/hooks/useChapterSceneResources.ts`、`apps/web/src/features/chapters/writingModels.ts`
- **T02 独占**：`apps/api/src/modules/generation/generation-progress.service.ts`、`apps/api/src/modules/generation/generation-progress-bus.ts`（新增）、`apps/api/src/modules/generation/generation.controller.ts`（仅 `GenerationProgressController` 段）、`apps/api/src/modules/generation/traced-generation-execution.service.ts`（仅流式进度 flush 逻辑）、`apps/api/package.json`
- **T03 独占**：`apps/api/src/modules/context-builder/*`、`apps/api/src/modules/scenes/scenes.service.ts`（仅新增/优化批量只读上下文查询方法）、`apps/api/src/modules/projects/projects.service.ts`（列表 count 与 taxonomy 缓存）
- **T04 独占**：`apps/web/src/features/scenes/*`（迁移至 `features/chapters/sceneApi.ts` & `sceneTypes.ts`）、`apps/web/scripts/architectureRules.mjs`、`apps/web/src/shared/navigation/workspaceLocation.ts`、`apps/web/src/features/entities/useCharacterCompletion.ts`、`apps/web/src/features/relationships/relationshipData.ts`、`apps/web/src/shared/ui/book-spirit/BookSpiritPrimitives.tsx`、`apps/web/src/assets/book-spirit/*`、`apps/web/vite.config.ts`、`apps/web/package.json`、`apps/api/src/modules/prompts/prompts.service.ts`、`apps/api/src/modules/llm-provider/llm-provider.service.ts`、`apps/api/src/modules/generation/generation.service.ts`、`apps/api/src/modules/generation/generation-trace.service.ts`

> **合并顺序建议**：Wave 1 全部完成后按 `T01 -> T02 -> T03 -> T04` 合并到集成分支并跑全量校验，再并行启动 Wave 2 & Wave 3。

---

## 5. 防过度设计铁律（Anti-Overengineering Rules — 所有执行 Agent 必读）

> **核心原则：本次项目的目标是“删代码、提速度”，不是“炫技搭框架”。任何抽象都必须让总代码量显著净减少；如果为了抽象多写了 3 个文件却只省了 20 行，直接删掉抽象！**

1. **禁止引入任何新 npm 依赖**：不准安装 Zustand、Redux、Immer、Lodash、EventEmitter3、Class-Validator、Tailwind 等任何新包；全部用项目现有依赖（React 18、TanStack Query、Semi Design、NestJS、Prisma、RxJS、Node 原生模块）完成。
2. **禁止发明“企业级设计模式壳子”**：
   - 严禁创建 `*Factory`、`*Strategy`、`*Manager`、`*Coordinator`、`*AdapterManager`、`*RegistryContainer`、`*Repository`、`*Facade`、`*AbstractBase`（除非对应 `Txx` 明确写明了精确文件名与接口签名）。
   - 优先使用**纯函数 + 配置对象（Record/Map） + 简单 helper**，能用 20 行函数解决的绝不写类（Class）或继承树。
3. **严格控制新增文件数量**：每个 `Txx` 都有明确的「允许新增文件清单」，清单之外**禁止擅自新建额外目录或拆成几十个 15 行碎文件**。
4. **严格按蓝图照抄骨架**：每份 `Txx` 都附带了基于真实字段名的「精确实现蓝图（Step-by-Step + 代码骨架）」，执行 Agent 应直接按蓝图落地，不要自己重新发明一套结构。
5. **净代码量反向门禁**：除 `T01`（新增 1 个接口）和 `T02`（新增 1 个 60 行内存总线）外，其他每个重构任务结束后 `git diff --stat` **必须呈现显著净减行（deletions >> insertions）**，否则验收直接打回。

---

## 6. 执行 Agent 标准作业协议

每个执行 Agent 领取单个 `Txx-*.md` 后必须按以下流程执行：

1. **读完对应 Spec 全文**，特别是「变更范围（In Scope）」「明确不做（Out of Scope）」「接口契约」和「验收命令」。
2. **禁止越权改动**：不得修改本任务未列出的模块或文件；若发现前置缺口，在交付报告中标明阻塞点，不得私自扩大范围。
3. **测试先行 / 同步补测**：新接口、新抽象或性能修复必须附带可重复运行的单测（证明 N+1 消失、请求数下降或行为等价）。
4. **交付前必跑本地门禁**：
   ```sh
   pnpm typecheck
   pnpm lint
   pnpm build
   pnpm test:web
   (cd apps/api && pnpm exec tsx --test "src/**/*.spec.ts")
   ```
5. **输出结构化交付回执**：包含修改文件清单、净增减行数（`git diff --stat`）、实测数据对比、所有门禁命令输出，提交给主架构师按 [ACCEPTANCE-RUBRIC.md](./ACCEPTANCE-RUBRIC.md) 验收。

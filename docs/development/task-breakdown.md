# 开发任务与里程碑总览

> 本文件作为当前项目进度、活跃计划与模块边界的唯一真相源（更新日期：**2026-12-20**）。详细可执行任务单见对应专题计划文件。
>
> **2026-12-13 架构审查共识（反过度设计）**：
> - **后端先行，重前端延后至 v8 定稿**：除极小的 `Q1-3`（纯正文流式预览适配）外，M2.5 / M3 / M4 新增重交互界面统一等待 `book-spirit-v8-desk` 原型正式落地时统一实施，当前阶段不做旧页面改造。
> - **本地项目无历史兼容负担**：正文去 JSON 化不留旧 JSON 回退；M3 迁移直接清理零引用的旧 `Fact` 表；砍掉用户级 Prompt CRUD（改为静态内置风格预设）、动态 Token 预算器（改为别名优先+固定上限）与首版跨三域反哺（`MEM-4.4` 延后）。
> - **单次迁移策略**：M2.5 全程零迁移（复用 `Project.metadata` / `ScenePlan.constraints`）；M3 `MEM-2.1` 合并一次 Prisma 迁移（`20261213161707_add_novel_memory_and_remove_legacy_fact`）同时完成 `MemoryEntry`/`MemoryEntityLink` 建表、删除空壳 `Fact`/`FactType` 与预增 `GenerationTaskType.reviewWriting`；M4 全程零额外迁移。

---

## 1. 当前开发阶段与活跃计划

| 阶段 / 主线 | 状态 | 权威文档 | 核心范围 |
| --- | --- | --- | --- |
| **底座与主流程（M0–M2）** | 已完成 | [架构总览](../architecture/overview.md) | 书架/新书构思、小说卷宗、故事准备、卷章规划、章节与场景工作台、8 类世界资产、统一关系与图谱、`GeneratedDraft` 事务应用、`ContextBuilder` 批处理复用、流式 SSE 事件总线与纸墨样式原语化 |
| **创作闭环收口（Track A/B/C）** | 已完成（已合入 `main`） | [创作闭环收口计划](closure-tasks-plan-2026-12-13.md) | **Track A**：场景/章节夹页与卷宗按 6 条排版规范收敛；**Track B**：零迁移 Stale 过期检测与前情刷新联动；**Track C**：势力/物种/规则/能力/道具 5 类世界资产接入 AI 推演与补全 |
| **M2.5 主流程写作质量与共创升级（8 个 Task）** | 已完成（8/8，已合入 `main`） | [主流程写作质量与共创升级计划](writing-quality-plan-2026-12-13.md) | **P0**：`Q1` 纯正文流式协议（零旧 JSON 兼容）+ 叙事简报格式化 + 流式预览适配、`Q2` 确认态 `Relationship` 注入 + 别名优先固定上限召回、`Q3-1` `WritingCraftConfig` 范文/红线/静态内置风格预设；**P1**：`Q4-1` `Scene Beats` 节拍后端、`Q4-3` 光标续写与局部选区改写后端 |
| **M3 长期记忆与上下文连贯性（9 个后端 Task）** | 已完成（9/9，已合入 `main`） | [M3 记忆开发计划](novel-memory-plan-2026-12-13.md) · [模块规格](../modules/novel-memory.md) | **M3-1** L1 跨章尾段/交接 + L2 卷压缩与按章切片 → **M3-2** 单次迁移落 2 表并删 `Fact`、预增 `reviewWriting` + 零循环依赖 `NovelMemoryModule` → **M3-3** 别名召回与 `excludedMemoryIds` → **M3-4** `extract_memory` 与单域事务「本章收工单」 |
| **M4 独立 AI 审稿官与连续性审查（4 个后端 Task）** | 已完成（4/4，零额外迁移） | [M4 连续性审查与 AI 审稿官计划](continuity-critic-plan-2026-12-13.md) | **Writer-Critic 分离**：复用 `MEM-2.1` 预增的 `reviewWriting` 与 `GeneratedDraft`（零额外迁移）；`CRIT-1.1` 契约与确定性套话预检 → `CRIT-1.2` `review_writing` 上下文、版本化 Critic Prompt 与偏移回溯解析器 → `CRIT-2.1` 激活 `reviewWriting` 与流式审稿端点 → `CRIT-2.2` 单条批注状态与 `isStale` 派生 |
| **v8 新工作台前端统一落地（后置汇合）** | 暂不启动，待 `book-spirit-v8-desk` 正式落地 | 各专题计划「v8 前端交接清单」 | 集中承接 `Q3-3`（文风/红线）、`Q4-2`（节拍条）、`Q4-4`（原位划词改写/Diff）、`M3-5`（本场记忆简报/收工单/记忆册）、`M4-3`（审稿批注侧栏）以及 M5/M6 阅读器、完备度、全书检索、Token 看板与多 Provider 设置页 |
| **M5 成稿阅读与完备度检查（后端，不含导出）** | 已完成（1/1，零迁移） | [M5 & M6 后端计划](m5-m6-backend-plan-2026-12-20.md) · [Manuscript 模块](../modules/manuscript.md) | `M56-1` 全书分卷目录（`toc`）、连续阅读（`read`）、全书完备度检查（`readiness`）；TXT / Markdown / DOCX / EPUB 多格式导出延后 |
| **M6 扩展能力（后端核心 3 项）** | 已完成（3/3，1 次枚举迁移） | [M5 & M6 后端计划](m5-m6-backend-plan-2026-12-20.md) · [Search 模块](../modules/search.md) · [LLM Provider 模块](../modules/llm-provider.md) · [ADR 0004](../adr/0004-structured-context-builder-before-vector-rag.md) | `M56-2` 全书统一检索（`SearchModule`）、`M56-3` Token 用量与生成分析（`GenerationAnalyticsService`）、`M56-4` 多模型直连 Provider（`openai_compatible`/`anthropic`/`gemini`）；多实例队列与 `KnowledgeChunk` 向量检索继续延后 |
| **内部大模型统一工具层（`AiToolsModule`）与写作篇幅放宽** | 已完成（5/5 后端 Task，零迁移） | [内部 AI 工具层计划](ai-tools-plan-2026-12-20.md) · [AI Tools 模块规格](../modules/ai-tools.md) | 统一 `AiToolDefinition` 契约、叙事时空沙箱（章序防倒灌/POV 秘密护栏）、中文叙事简报回传、8 个标准只读工具、按场景声明式白名单 `TOOL_PROFILES`、有界循环与弱模型降级；同步放宽场景/章节写作字数与 `maxTokens` 上限并补齐流式/预览端点对称性 |

---

## 2. 近期活跃子任务索引

### A. 创作闭环收口（已完成并合入 `main`，详见 [closure-tasks-plan-2026-12-13.md](closure-tasks-plan-2026-12-13.md)）

- **Track A（UI 排版 6 条规范 v2）**：`A1` 拆场景/场景计划夹页、`A2` 章节正文/摘要夹页、`A3` 场景正文/摘要交接夹页、`A4` 小说卷宗字段编辑
- **Track B（版本与前情 Stale 联动）**：`B1` `shared-types` 判定函数与后端派生字段 → `B2` 进度告警与灯笼联动 / `B3` 摘要交接过期条与一键刷新 / `B4` ContextBuilder 过期标记与来源提示
- **Track C（世界资产 5 类 AI 筹备扩展）**：`C1` 7 类资产统一注册表 → `C2` ContextBuilder / `C4` AiDraftsService → `C3` Generation/Prompt/Parser → `C5` 书灵推演台 / `C6` 5 类实体档案页补全面板

### B. 主流程写作质量与共创升级（M2.5，8/8 已完成并合入 `main`，详见 [writing-quality-plan-2026-12-13.md](writing-quality-plan-2026-12-13.md)）

| 赛道 | 优先级 | 已完成 Task | 核心交付 |
| --- | --- | --- | --- |
| **Track Q1** | P0 | `Q1-1`、`Q1-2`、`Q1-3` | `scene_version`/`chapter_version` 纯正文流式协议（无旧 JSON 回退）+ 高信噪比叙事简报格式化器 + 前端流式预览适配 |
| **Track Q2** | P0 | `Q2-1`、`Q2-2` | 写作/规划上下文注入确认态 `Relationship` + 公共别名匹配器（`common/context`）与「显式绑定 + 别名优先 + 固定分类上限」召回 |
| **Track Q3** | P0 | `Q3-1` | `WritingCraftConfig`（样章范文 + 去 AI 味红线 + 静态内置风格预设）校验与上下文注入（已砍 `Q3-2` CRUD，`Q3-3` 归 v8） |
| **Track Q4** | P1 | `Q4-1`、`Q4-3` | `ScenePlan.constraints.beats` 节拍生成与按拍执笔 + 光标续写/局部选区改写后端与锚点事务应用（`Q4-2`/`Q4-4` 归 v8） |

### C. M3 长期记忆与连贯性（9/9 后端已完成并合入 `main`，详见 [novel-memory-plan-2026-12-13.md](novel-memory-plan-2026-12-13.md)）

| 批次 | 已完成 Task | 核心交付 |
| --- | --- | --- |
| **M3-1（零迁移）** | `MEM-1.1`、`MEM-1.2` | L1 同章/跨章尾段（~500 字）与 `SceneHandoff` 接续；L2 历史分卷摘要 + `CharacterState` 按章序防倒灌切片 |
| **M3-2（唯一迁移）** | `MEM-2.1`、`MEM-2.2` | 单次迁移落 `MemoryEntry`/`MemoryEntityLink`、删空壳 `Fact`/`FactType`、预增 `reviewWriting`；零业务依赖 `NovelMemoryModule` CRUD/铁律/取代链/章序同步 |
| **M3-3** | `MEM-3.1`、`MEM-3.2` | 复用公共别名匹配器的 `MemoryRetrievalService`（章序防倒灌 + POV 秘密护栏 + `reason`）接入 `ContextBuilder` 与 `excludedMemoryIds` |
| **M3-4** | `MEM-4.1`、`MEM-4.2`、`MEM-4.3` | `extract_memory` 上下文与 Prompt + 激活 `extractFacts` 与流式提炼端点 + `AiDraftsService` 单域事务应用（`MEM-4.4` 延后，`M3-5` 归 v8） |

### D. M4 独立 AI 审稿官（4/4 后端已完成，详见 [continuity-critic-plan-2026-12-13.md](continuity-critic-plan-2026-12-13.md)）

| 批次 | 已完成 Task | 核心交付 |
| --- | --- | --- |
| **M4-1** | `CRIT-1.1`、`CRIT-1.2` | `WritingReviewIssue` / `WritingReviewDraftPayload` 契约 + 复用 `Q3-1` 禁词表的确定性套话/禁词/字数预检器；`review_writing` 上下文 + `writing-review.prompts.ts`（`novel.reviewWriting.v1.0.0`）+ 偏移回溯与证据锚定解析器 |
| **M4-2** | `CRIT-2.1`、`CRIT-2.2` | 按 8 处同步清单激活 `reviewWriting` + 流式审稿端点（落盘 `GeneratedDraft(targetType: 'writing_review')`）；单条批注状态（`open / ignored / resolved`）更新接口与基于 `generationMetadata.baseVersionId` 的 `isStale` 派生判定（`M4-3` 归 v8） |

### E. M5 & M6 后端核心能力（4/4 已完成，详见 [m5-m6-backend-plan-2026-12-20.md](m5-m6-backend-plan-2026-12-20.md)）

| Task | 里程碑 | 核心交付 |
| --- | --- | --- |
| `M56-1` | M5（零迁移） | `ManuscriptModule` + `shared-types/manuscript` + `docs/modules/manuscript.md`：全书分卷目录（`toc`）、连续阅读（`read`，支持场景正文只读回退）、8 项完备度检查（`readiness`）；多格式导出延后 |
| `M56-2` | M6（零迁移） | `SearchModule` + `shared-types/search` + `docs/modules/search.md`：全书跨五域统一检索（章节/场景激活正文、8 类资产含别名、长期记忆、卷章场计划） |
| `M56-3` | M6（零迁移） | `GenerationAnalyticsService` + `shared-types/generation`：项目级 Token 用量、成功率、重试次数、平均耗时、按任务类型/模型/日期/Top 章节统计 |
| `M56-4` | M6（唯一枚举迁移） | `20261219183015_add_direct_llm_provider_types` + 共享 native `fetch` `http-transport.ts` + `OpenAiCompatibleAdapter` / `AnthropicAdapter` / `GeminiAdapter` + 通用 `models`/`test` 端点与全局文档收口（`apps/web/**` 保持不变，多 Provider UI 归 v8） |

### F. 内部大模型统一工具层与写作篇幅放宽（5/5 后端已完成，详见 [ai-tools-plan-2026-12-20.md](ai-tools-plan-2026-12-20.md)）

| Task | 范围 | 核心交付 |
| --- | --- | --- |
| `TOOL-1` | `shared-types` + `generation` + `ai-drafts`（零迁移） | `shared-types/ai-tools` 契约、`AiToolError` 构造器；放宽场景正文（10000 字 / 16384 tokens）、整章正文（20000 字 / 32768 tokens）与局部改写（10000 字 / 前 1200 后 800 锚点窗）上限并支持 Provider `defaultMaxTokens` 安全钳制；清理 `regenerateDraft` P1 mock 误导行为 |
| `TOOL-2` | `LlmProviderModule`（零迁移） | 扩展 `tools` / `toolChoice` / `role: 'tool'` / `toolCalls` / `LlmStreamEvent(tool_call)` 与 `TOOLS_NOT_SUPPORTED`，覆盖 `MagpieAdapter`、`OpenAiCompatibleAdapter`、`AnthropicAdapter`、`GeminiAdapter`、`MockAdapter` |
| `TOOL-3` | 新增顶层 `AiToolsModule`（零迁移） | `ToolRegistryService`、`ToolSchemaValidator`、`ToolBriefFormatter`、隐式叙事时空护栏与 8 个只读/确定性校验工具 |
| `TOOL-4` | `AiToolsModule` + `GenerationModule`（零迁移） | 8 组声明式白名单 `TOOL_PROFILES`、`ToolLoopRunnerService` 有界调研与无工具最终收敛/弱模型降级、`TracedGenerationExecutionService` 接入、SSE `toolActivity` 推送与 `GenerationTraceService` 轨迹透出 |
| `TOOL-5` | `GenerationModule` 全链路 + `PromptsModule`（零迁移） | 6 个生成服务全部接入 `toolExecution` 与 `extractNarrativeAnchor`；补齐 `project-profile/{stream,context}` 与 `scene-version/partial-edit/context` 对称端点；工具启用内置 Prompt 补丁版本号递增与全量门禁通过 |

### G. 推荐派发顺序与后续路线

```text
1. [已完成] Track A/B/C 闭环收口已合入 main
2. [已完成] M2.5（8/8）与 M3 后端（9/9）已全部合入 main
3. [已完成] M4 独立 AI 审稿官后端（4/4，零额外迁移）：CRIT-1.1 → CRIT-1.2 → CRIT-2.1 → CRIT-2.2
4. [已完成] M5 & M6 后端核心能力（4/4，不含 TXT/MD/DOCX/EPUB 导出，不改动 apps/web/**）：M56-1 → M56-2 → M56-3 → M56-4（详见 m5-m6-backend-plan-2026-12-20.md）
5. [已完成] 内部大模型统一工具层与写作篇幅放宽（5/5，零迁移，不改动 apps/web/**）：TOOL-1 → TOOL-2 → TOOL-3 → TOOL-4 → TOOL-5（详见 ai-tools-plan-2026-12-20.md 与 docs/modules/ai-tools.md）
6. [后续待决策]
   - 方向 A（前端暂停期间可选后端）：M5 多格式导出（TXT / Markdown / DOCX / EPUB）或 M3-4 延后的 MEM-4.4
   - 方向 B（待 v8 原型确认启动）：统一落地 v8 前端交接清单（Q3-3 / Q4-2 / Q4-4 / M3-5 / M4-3 + M5/M6 阅读/检索/看板/Provider UI + 工具进度条/深度核查开关）
```

---

## 3. 新增/修改模块的硬性开发规则

1. **先定边界再写代码**：新增模块前必须先补对应 `docs/modules/<module>.md`，明确职责、不负责什么、接口契约与验收标准。
2. **实体 API 规范**：新增或调整世界观/业务实体接口必须遵守 [实体 API 原则](entity-api-principles.md)。
3. **交互与视觉门禁**：涉及新页面入口、导航变化、AI 生成流程或复杂表单，必须先出交互说明并确认，遵守 [交互原则](interaction-principles.md)（含 §9 排版 6 条规范）、[UI 规范](ui-guidelines.md) 与 [ADR 0008](../adr/0008-frontend-style-ownership-and-feature-entries.md)。
4. **数据库与 Prompt 纪律**：Schema 变更必须走 `pnpm db:migrate` 并在 [migrations/README.md](../database/migrations/README.md) 登记；Prompt 改动必须递增语义版本号并同步更新 `docs/prompts/`（遵守 `PromptsService.getBuiltinVersion` 不可变校验）。
5. **交付前必跑门禁**：
   ```sh
   pnpm typecheck
   pnpm lint
   pnpm build
   pnpm test:web
   (cd apps/api && pnpm exec tsx --test "src/**/*.spec.ts")
   ```

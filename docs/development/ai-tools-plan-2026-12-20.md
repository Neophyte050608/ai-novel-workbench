# 内部大模型统一工具层（`AiToolsModule`）与写作篇幅放宽开发计划

> 创建日期：**2026-12-20** · 状态：**已完成（5/5 后端 Task 已实现并验证，零迁移，未修改 `apps/web/**`）**
> 模块规格：[docs/modules/ai-tools.md](../modules/ai-tools.md)
> 关联索引：[task-breakdown.md](task-breakdown.md) · [m5-m6-backend-plan-2026-12-20.md](m5-m6-backend-plan-2026-12-20.md)

---

## 0. 背景、目标与硬性约束

当前项目的 AI 生成主链路（`TracedGenerationExecutionService` + `ContextBuilderService` + `LlmProviderService`）采用纯推式单轮文本生成模式：
1. 模型无法在生成项目信息、人物/地点等 8 类世界资产、大纲规划、正文或审稿时按需查阅设定档案、检索前文或核对未收伏笔；
2. `LlmProviderAdapter` 尚未定义可选 `tools` / `toolCalls` 协议位；
3. 正文生成（场景/章节/局部改写）的 `targetWordCount` 与 `maxTokens` 上限偏紧（场景 `maxTokens <= 8192`、章节 `maxTokens <= 12000`），写长场景/大章时容易触发 `OUTPUT_TRUNCATED`。

本计划在**不推翻既有推式 `ContextBuilder`、不破坏 draft-first 原则、零数据库迁移、不改动 `apps/web/**`** 的前提下，建立面向项目内大模型的**统一 Tool 契约层与场景化白名单机制**，并同步放宽写作字数与工具阅读预算。

### 明确纳入（5 个后端 Task）

| Task | 模块 / 位置 | 数据库变更 | 核心交付 |
| --- | --- | --- | --- |
| `TOOL-1` | `shared-types/ai-tools` + `generation`（写作字数上限与错误构造器） | **零迁移** | 共享契约常量与类型、放宽场景/章节/局部改写字数与 `maxTokens` 上限（含 Provider 安全钳制）、清理 `regenerateDraft` P1 mock 误导行为、统一 `AiToolError` 构造器 |
| `TOOL-2` | `LlmProviderModule`（`types` + `MagpieAdapter` + `MockAdapter` + 对齐 `M56-4` 直连适配器） | **零迁移** | 扩展可选 `tools` / `toolChoice` / `role: 'tool'` / `toolCalls` / `LlmStreamEvent(tool_call)`，支持 SSE 分片 `tool_calls` 拼接与 `TOOLS_NOT_SUPPORTED` 自动降级 |
| `TOOL-3` | 新增独立顶层 `AiToolsModule` | **零迁移** | `ToolRegistryService`、`ToolSchemaValidator`、`ToolBriefFormatter`、隐式时空护栏（`projectId` / `asOfChapterOrder` / `povCharacterId`）与 8 个标准只读工具 |
| `TOOL-4` | `AiToolsModule`（`TOOL_PROFILES` + `ToolLoopRunnerService`）+ `GenerationModule` | **零迁移** | 声明式场景化工具白名单矩阵、有界多轮调研 + 强制无工具最终收敛、SSE `toolActivity` 进度推送与 `GenerationTraceService` 轨迹持久化 |
| `TOOL-5` | `GenerationModule` 全链路业务接入 + `PromptsModule` 版本递增 + 文档收口 | **零迁移** | 分两批接入世界资产/审稿官 → 项目修订/规划/记忆/写作深度核查；补齐生成端点对称性（`project-profile` 修订 `/stream` `/context`、`partial-edit/context`）与全量门禁验证 |

### 明确排除（严禁越界）

1. **严禁新增任何写库工具**：所有 AI 工具仅限只读查询与确定性校验，最终变更必须走 `GeneratedDraft` 待审草稿流。
2. **不修改 `apps/web/**`**：前端展示 `toolActivity` 与 `toolMode` 开关归入 v8 新工作台前端交接清单。
3. **不做开放式多 Agent 自治循环**：单任务最大调研轮数、单工具次数与总字符预算均为静态硬上限。
4. **不做外部 MCP Server**：本阶段聚焦项目内大模型调用；后续若需对外暴露 MCP，直接作为薄协议壳复用 `AiToolsModule`。
5. **不引入向量 RAG 或第三方重型 Agent 框架**（继续遵守 ADR 0004 与反过度设计原则）。

---

## 1. 写作篇幅与工具上下文预算校准标准

| 范围 | 既有设置 | 本计划目标值 | 备注 / 保护规则 |
| --- | --- | --- | --- |
| `sceneVersion` `targetWordCount` / `maxTokens` | `300..6000` 字 / `maxTokens ≤ 8192` | **`300..10000` 字** / `maxTokens ≤ 16384` | `Math.round(targetWordCount * 2.5)`，并受 Provider `config.defaultMaxTokens`（若配置）安全钳制 |
| `chapterVersion` `targetWordCount` / `maxTokens` | `500..12000` 字 / `maxTokens ≤ 12000` | **`500..20000` 字** / `maxTokens ≤ 32768` | 同步放宽未显式传 `targetWordCount` 时的 `wordsPerChapter` 推断上限至 `20000` |
| `partialEditSceneVersion` `targetWordCount` / `maxTokens` / 锚点窗 | `5..6000` 字 / `≤ 8192` / 前600后400字 | **`5..10000` 字** / `≤ 16384` / 前 **1200** 后 **800** 字 | 提升长段续写与扩写衔接稳定性 |
| `read_story_excerpt` 单次返回上限 | — | **默认 `3500` 字，硬上限 `6000` 字** | 一整章 4000~5000 字可一次精读完毕 |
| `writing.prose` 工具总字符预算（`toolMode: 'auto'`） | — | **`8000` 字**（最多 `2` 轮） | 默认 `toolMode: 'off'` 保持极速首字延迟，开启后拥有充足调研空间 |
| `writing.review` 工具总字符预算 | — | **`10000` 字**（最多 `4` 轮） | 审稿官跨章/跨设定核验证据的核心场景 |
| 资产构建 / 规划 / 记忆提炼工具总字符预算 | — | 资产构建 `4000` 字、抽取 `6000` 字、规划 `5000` 字、记忆 `4000` 字 | 固定上限防上下文雪崩 |

---

## 2. 详细任务单

### Task `TOOL-1`：共享契约、写作字数放宽与错误语义对齐

- [x] 已完成
- **共享契约**：
  - 新建 `packages/shared-types/src/ai-tools.ts`，导出 `AI_TOOL_NAMES`、`AI_TOOL_MODES`、`AI_TOOL_KINDS` 及 `AiToolName`、`AiToolMode`、`AiToolKind`、`AiToolSourceRef`、`AiToolError`、`AiToolCallTraceItem`、`AiToolActivityEvent`；
  - 在 `packages/shared-types/src/generation.ts` 中为进度事件类型补充可选 `toolActivity?: AiToolActivityEvent` 与 `toolCallCount?: number`；
  - 在 `packages/shared-types/src/index.ts` 显式具名导出，并更新 `packages/shared-types/test/contract.test.mjs`。
- **写作篇幅与 `maxTokens` 放宽**：
  - 更新 `apps/api/src/modules/generation/scene-writing-generation.service.ts`：
    - `sceneVersion`：`targetWordCount` 校验 `300..10000`，`maxTokens` 上限 `16384`；
    - `chapterVersion`：`targetWordCount` 校验 `500..20000`，`maxTokens` 上限 `32768`，推断字数钳制同步更新；
    - `partialEditSceneVersion`：`targetWordCount` 校验 `5..10000`，`maxTokens` 上限 `16384`，`beforeContext` 扩大至 `1200` 字、`afterContext` 扩大至 `800` 字；
    - 在 `LlmProviderService` 解析配置时，若 Provider 显式配置了 `config.defaultMaxTokens` 作为上限/兜底，提供清晰的上限钳制逻辑（避免小窗口网关拒收）。
  - 同步更新 `apps/api/src/modules/generation/scene-writing-generation.service.spec.ts`。
- **错误构造器与历史陷阱清理**：
  - 在 `apps/api/src/common/` 抽出统一 `AiToolError` 构造工具（含 `code`、`message`、`retryable`、`action`、`fields`，对齐 `entity-api-principles.md §9`）；
  - 排查并收口 `apps/api/src/modules/ai-drafts/ai-drafts.service.ts` 中 `regenerateDraft` 的 P1 mock 实现，避免误用（保持现有单测按最新约定同步）。

### Task `TOOL-2`：LLM Provider Tool Calling 协议扩展（与 `M56-4` 对齐）

- [x] 已完成
- **类型与接口扩展**：
  - 更新 `apps/api/src/modules/llm-provider/types/llm-provider.types.ts`：
    - `LlmMessageRole` 扩展为 `'system' | 'user' | 'assistant' | 'tool'`；
    - 定义 `LlmToolDefinition`、`LlmToolChoice`、`LlmToolCall`；
    - `GenerateTextInput` / `StreamTextInput` 增加可选 `tools?: LlmToolDefinition[]`、`toolChoice?: LlmToolChoice`；
    - `GenerateTextResult` 增加可选 `toolCalls?: LlmToolCall[]`；
    - `LlmStreamEvent` 增加 `{ type: 'tool_call'; call: LlmToolCall }`；
    - `LlmProviderErrorCode` 增加 `'TOOLS_NOT_SUPPORTED'`。
- **Adapter 适配**：
  - `MagpieAdapter`：请求体按需透传 `tools` / `tool_choice`，消息序列化兼容 `assistant.tool_calls` 与 `role: 'tool'`；响应与 SSE 流正确提取并拼接分片 `tool_calls`；识别上游“unsupported tool/function”类 400 错误并映射为 `TOOLS_NOT_SUPPORTED`；
  - `MockAdapter`：支持脚本化返回单轮/多轮 `toolCalls` 与模拟 `TOOLS_NOT_SUPPORTED`，便于端到端单测覆盖；
  - 若 `M56-4` 已合入或同步推进，`OpenAiCompatibleAdapter`、`AnthropicAdapter`、`GeminiAdapter` 按同一协议位实现对应原生工具格式转换（OpenAI `tools` / Anthropic `tools`+`tool_use`+`tool_result` / Gemini `functionDeclarations`+`functionCall`+`functionResponse`）。
- **测试**：新增/更新 `magpie.adapter.spec.ts` 与 `llm-provider.service.spec.ts`。

### Task `TOOL-3`：`AiToolsModule` 核心引擎与 8 个标准只读工具

- [x] 已完成
- **核心引擎**（`apps/api/src/modules/ai-tools/`）：
  - `tool.types.ts`：`AiToolDefinition`、`ToolExecutionContext`、`AiToolResult`、`ToolProfile`；
  - `tool-schema-validator.ts`：基于 JSON Schema（`type`、`required`、`enum`、`minimum`/`maximum`、`minLength`/`maxLength`、`items`、`additionalProperties: false`）的确定性校验器，失败返回可恢复 `AiToolError`；
  - `tool-brief-formatter.ts`：将 8 类资产、关系网、记忆、检索结果与章节片段统一格式化为高信噪比中文简报 + `[类型:名称#id]` 锚点，实现确定性截断与续查提示；
  - `tool-registry.service.ts`：
    - 工具注册与按字母序导出 `LlmToolDefinition[]`；
    - 执行前强校验工具是否在当前 `ToolProfile` 白名单内；
    - 执行前检查单工具调用次数上限、总字符余额、`alreadyPushedRefs` / `seenToolKeys` 去重短路；
    - 执行后统一执行字符硬裁切并扣减 `remainingTotalChars`。
- **8 个标准只读工具**（`apps/api/src/modules/ai-tools/tools/`）：
  1. `get-project-bible.tool.ts`（复用 `ProjectsService` + `ManuscriptService.getToc`）
  2. `list-assets-index.tool.ts`（统一查询 8 类世界资产轻量索引，上限 30 条）
  3. `get-asset-profile.tool.ts`（统一查询单资产完整档案 + 关联关系 + `asOfChapterOrder` 状态切片 + 模糊候选纠偏）
  4. `get-entity-network.tool.ts`（1 跳确认态关系网，上限 20 条）
  5. `search-story.tool.ts`（复用 `SearchService`，运行期过滤超过 `asOfChapterOrder` 的未来章/场/记忆）
  6. `read-story-excerpt.tool.ts`（复用 `ManuscriptService` + `ChaptersService` + `ScenesService`，支持 `summary / tail / range`，默认 `3500` 字、硬上限 `6000` 字，强制章序防倒灌）
  7. `query-memories.tool.ts`（复用 `MemoryRetrievalService`，强制章序防倒灌 + POV 秘密护栏）
  8. `check-continuity-rules.tool.ts`（复用 M4 确定性套话预检、`ManuscriptService.getReadiness` 与项目重名/别名冲突检测）
- **模块注册与边界测试**：
  - 新建 `ai-tools.module.ts` 并注册至 `AppModule`；
  - 全部工具与引擎配有独立 `.spec.ts`，并通过 `apps/api/src/architecture.spec.ts`。

### Task `TOOL-4`：场景化白名单 `TOOL_PROFILES` + `ToolLoopRunnerService` 接入追踪链路

- [x] 已完成
- **场景白名单注册表**：
  - 新建 `apps/api/src/modules/ai-tools/tool-profiles.ts`，落实 `docs/modules/ai-tools.md §5` 全部 8 组 Profile 配置与解析函数 `resolveToolProfile(key, overrideMode?)`。
- **有界工具循环引擎**：
  - 新建 `apps/api/src/modules/ai-tools/tool-loop-runner.service.ts`：
    - 管理 `round = 1..maxRounds` 调研循环；
    - 并发执行单轮多个 `toolCalls`，汇总 `AiToolCallTraceItem[]` 与 `sourceRefs`；
    - 到达轮数/字符预算上限或模型停止调工具时，强制进入最终收敛轮（不传 `tools`，`toolChoice: 'none'`），确保流式正文或结构化文本可靠收敛；
    - 捕获 `TOOLS_NOT_SUPPORTED` 时自动降级回原始 `baseMessages` 单轮执行，记录 `degraded` 标记。
- **无缝接入 `TracedGenerationExecutionService`**：
  - `TracedExecution` 增加可选 `toolExecution?: { profileKey: ToolProfileKey; toolMode?: AiToolMode; asOfChapterOrder?: number; povCharacterId?: string }`；
  - `GenerationProgressService` 支持在 `running` 阶段推送 `toolActivity` SSE 事件；
  - `GenerationTaskAttempt` 持久化与 `GenerationTraceService` 响应中附带 `toolCalls` 轨迹与合并后的 `toolSourceRefs`（零数据库迁移）；
  - `BaseGenerationInputDto` 增加可选 `toolMode?: 'off' | 'auto'`，纳入 `generationFingerprint` 避免不同模式误命中幂等缓存。

### Task `TOOL-5`：全链路业务场景分批接入 + 端点对称性收口 + 文档同步

- [x] 已完成
- **第一批试点接入（最高收益）**：
  1. `StoryPreparationGenerationService`：区分 `story_entities.build`（人物/地点/势力/物种/规则/能力/道具筹备、补全、新增、分类）与 `story_entities.extract`（正文/大纲抽取），默认 `toolMode: 'auto'`；
  2. `WritingReviewGenerationService`：绑定 `writing.review`（4 轮 / 10000 字），默认 `toolMode: 'auto'`。
- **第二批全链路接入**：
  3. `ProjectProfileDraftGenerationService`：新书创建绑定 `project_profile.create`（0 工具），已有项目修订绑定 `project_profile.revise`（默认 `auto`）；顺手补齐修订端点的 `/stream`、`/context` 与 `requestKey` 幂等；
  4. `PlanningGenerationService`：卷/章/场景规划绑定 `planning.structure`（默认 `auto`）；
  5. `MemoryExtractionService`：绑定 `memory.extract`（默认 `auto`）；
  6. `SceneWritingGenerationService`：场景正文、章节正文、局部改写绑定 `writing.prose`（默认 `off`，传入 `toolMode: 'auto'` 开启 2 轮 / 8000 字深度核查）；顺手补齐 `scene-version/partial-edit/context`。
- **Prompt 版本同步**：
  - 按 `docs/prompts/prompt-versioning.md` 递增对应启用工具的内置 Prompt 语义版本号，追加简短“可按需调用工具核查，不编造未核实设定”说明，并同步更新 `docs/prompts/`。
- **交付门禁与文档收口**：
  - 跑通全量验证：
    ```sh
    pnpm typecheck
    pnpm lint
    pnpm build
    pnpm test:web
    (cd apps/api && pnpm exec tsx --test "src/**/*.spec.ts")
    ```
  - 更新 `docs/development/task-breakdown.md`、`docs/modules/generation.md`、`docs/modules/llm-provider.md`、`docs/modules/generation-traceability-api.md`、`docs/development/ai-tools-plan-2026-12-20.md`。

---

## 3. 延后清单（本轮不实施）

- **外部 MCP Server 暴露**：待内部 `AiToolsModule` 运行稳定后，按需新增极薄 `apps/mcp` 协议适配层复用同一套工具。
- **单次任务跨类型联动生成多个草稿**（如生成人物时顺带创建新地点草稿）：维持“单次任务聚焦单一明确目标，工具专司只读调研与核查”，防止草稿流与事务锁定复杂度失控。
- **v8 前端工具进度可视化与开关 UI**：`toolActivity` 实时步骤条与执笔“深度核查模式（`toolMode`）”切换按钮，归入 `book-spirit-v8-desk` 前端统一落地。

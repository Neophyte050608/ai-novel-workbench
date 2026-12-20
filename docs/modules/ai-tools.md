# AI Tools 模块边界与契约（内部大模型统一工具层）

> 创建日期：**2026-12-20** · 所属路线：**内部大模型统一工具层（`TOOL-1` ~ `TOOL-5`）**
> 关联计划：[ai-tools-plan-2026-12-20.md](../development/ai-tools-plan-2026-12-20.md) · [task-breakdown.md](../development/task-breakdown.md)
> 依赖规范：[AGENT.md](../../AGENT.md) · [entity-api-principles.md](../development/entity-api-principles.md) · [ADR 0004](../adr/0004-structured-context-builder-before-vector-rag.md)

---

## 1. 模块定位与职责边界

`AiToolsModule` 是面向项目内部大模型（`GenerationModule`）的**独立顶层只读工具与编排底座**。它以**“推拉一体（Push-Index + Pull-Brief）、叙事时空沙箱、场景化白名单”**为核心范式，为项目信息补全、世界资产构建、卷章场规划、长篇正文执笔、长期记忆提炼与独立 AI 审稿官提供统一、可控、对上下文友好的按需调研能力。

### 负责什么

1. **统一工具契约与注册表（`ToolRegistryService`）**：
   - 所有给项目内大模型调用的工具必须实现同一份 `AiToolDefinition`，以 JSON Schema 作为入参唯一真相源；
   - 统一负责入参校验、单工具调用次数限制、单次任务总字符硬预算、已推内容/重复查询去重与可恢复防呆错误构造（对齐 `entity-api-principles.md §9`）。
2. **叙事时空沙箱（Runtime Context Injection）**：
   - `projectId`、`asOfChapterOrder`（当前章序）、`povCharacterId`（当前视角人物）全部由运行期 `ToolExecutionContext` 强注入，**绝不作为模型可填参数暴露**；
   - 在工具底层强制执行项目隔离、软删过滤、章序防倒灌与 POV 秘密护栏。
3. **高信噪比中文叙事简报回传（`ToolBriefFormatter`）**：
   - 复用 `prompts/context-brief-formatter.ts` 的中文简报风格，所有工具统一返回压缩后的中文简报文本与稳定引用锚点（如 `[人物:林渊#char_12]`），而非原始嵌套 Prisma JSON；
   - 超出字符预算时执行确定性截断，并附带清晰的分页或缩小范围指引。
4. **场景化工具白名单（`TOOL_PROFILES`）**：
   - 按 `GenerationTaskType` 与子模式（如 `story-entities` 的 `kind`/`mode`、写作任务的 `toolMode`）声明最小必要工具子集、最大调研轮数与字符预算；
   - 同一 Profile 下工具按固定字母序排列，配合静态 System Prompt 最大化命中模型前缀缓存（Prefix Caching）。
5. **有界工具循环引擎（`ToolLoopRunnerService`）**：
   - 在 `TracedGenerationExecutionService` 中执行严格有界的多轮调研（`round < maxRounds`），到达轮数/预算上限或模型停止调工具时强制 `toolChoice: 'none'` 收敛至最终输出（正文继续纯文本流式输出，结构化任务走既有解析与落盘）；
   - 当 Provider 不支持原生 Tool Calling（返回 `TOOLS_NOT_SUPPORTED`）或 `toolMode === 'off'` 时，自动零破坏降级为既有单轮推式生成；
   - 将工具活动事件推送到 `GenerationProgressService`（SSE），并将工具调用轨迹与新增 `sourceRefs` 写入任务追踪链。

### 不负责什么

1. **绝不直接写入或修改任何正史（`confirmed`）业务数据**：所有工具均为纯只读查询或确定性校验，严禁在工具内直接写库、激活正文版本或绕过 `GeneratedDraft` 确认流（严格遵守 `AGENT.md` 的 draft-first 红线）。
2. **不做开放式无限步自治 Agent**：不引入多 Agent 自由规划、无限递归循环或跨任务自发派生子任务；单次生成任务的工具调研轮数、单工具调用次数与总字符预算全部为静态硬上限。
3. **不替代 `ContextBuilder` 成为唯一上下文来源**：保持“推拉一体”——首轮必知上下文与轻量目录仍由 `ContextBuilder` 冻结为 `ContextSnapshot`，工具只负责按需深查与核对。
4. **不引入向量 RAG 或外部重框架依赖**：遵循 ADR 0004 与反过度设计原则，直接复用既有 `ManuscriptModule`、`SearchModule`、`NovelMemoryModule`、8 类世界资产模块与 Prisma 结构化查询，不引入 LangChain / Agent SDK 等重型框架。
5. **不引入跨业务模块循环依赖与数据库迁移**：`AiToolsModule` 位于 `GenerationModule` 下游，严禁反向依赖 `GenerationModule` 或调用 `AiDraftsModule` 写方法；整套机制零 Prisma Schema 变更。

---

## 2. 共享契约（`@ai-novel/shared-types`）

定义于 `packages/shared-types/src/ai-tools.ts`，并在 `packages/shared-types/src/index.ts` 中显式具名导出（禁止 `export *`）：

- 运行时常量（均经 `Object.freeze`）：
  - `AI_TOOL_NAMES`:
    `['get_project_bible', 'list_assets_index', 'get_asset_profile', 'get_entity_network', 'search_story', 'read_story_excerpt', 'query_memories', 'check_continuity_rules']`
  - `AI_TOOL_MODES`: `['off', 'auto']`
  - `AI_TOOL_KINDS`: `['read', 'verify']`
- 公共类型：
  - `AiToolName`、`AiToolMode`、`AiToolKind`
  - `AiToolSourceRef`：`{ type: string; id: string; label?: string }`
  - `AiToolError`：`{ code: string; message: string; retryable: boolean; action: string; fields?: string[] }`
  - `AiToolCallTraceItem`：
    `{ round: number; callId: string; toolName: AiToolName; summary: string; ok: boolean; cached?: boolean; truncated?: boolean; resultChars: number; durationMs: number; sourceRefs: AiToolSourceRef[]; errorCode?: string }`
  - `AiToolActivityEvent`：
    `{ phase: 'calling' | 'completed' | 'degraded'; round: number; toolName?: AiToolName; summary: string; ok?: boolean; durationMs?: number }`
- `packages/shared-types/src/generation.ts` 轻量扩展：
  - `GenerationSseEvent`（进度 payload）增加可选 `toolActivity?: AiToolActivityEvent` 与 `toolCallCount?: number`（向后兼容旧消费端）。

---

## 3. 内部核心契约设计

### 3.1 工具定义（`AiToolDefinition`）

```ts
export type AiToolDefinition<TInput = Record<string, unknown>> = {
  /** 稳定蛇形命名，必须属于 AI_TOOL_NAMES */
  name: AiToolName;
  kind: AiToolKind;
  /** 写给大模型的工具说明：明确“何时用 / 何时不用 / 返回内容形态” */
  description: string;
  /** 标准 JSON Schema（Object 顶层），作为模型声明与运行期校验的唯一真相源 */
  inputSchema: JsonObjectSchema;
  /** 单工具级硬预算 */
  budget: {
    defaultMaxChars: number;
    hardMaxChars: number;
    maxCallsPerRun: number;
  };
  /** 运行期叙事护栏声明 */
  guardrails: {
    enforceChapterOrder?: boolean;
    enforcePovSecrets?: boolean;
  };
  /** 面向进度条与追踪日志的简短中文动作摘要 */
  describeCall: (input: TInput) => string;
  execute: (ctx: ToolExecutionContext, input: TInput) => Promise<AiToolResult>;
};
```

### 3.2 运行期隐式上下文（`ToolExecutionContext`）

模型不可见、不可伪造，由 `TracedGenerationExecutionService` 在启动 `ToolLoopRunner` 时构造：

```ts
export type ToolExecutionContext = {
  projectId: string;
  taskId: string;
  attemptId: string;
  taskType: GenerationTaskType;
  /** 叙事时空锚点 */
  volumeId?: string;
  chapterId?: string;
  sceneId?: string;
  asOfChapterOrder?: number;
  povCharacterId?: string;
  /** 去重与预算保护状态（本次执行周期内可变） */
  alreadyPushedRefs: ReadonlySet<string>; // 格式 `${type}:${id}`，源自 ContextSnapshot.sourceRefs
  seenToolKeys: Set<string>;              // 格式 `${toolName}:${stableJson(input)}`
  callCountByTool: Map<AiToolName, number>;
  remainingTotalChars: number;
  abortSignal?: AbortSignal;
};
```

### 3.3 工具返回与防呆恢复（`AiToolResult`）

```ts
export type AiToolResult = {
  ok: boolean;
  /** 直接回传给 role='tool' 消息的中文叙事简报（失败时为简短可恢复提示） */
  content: string;
  sourceRefs: AiToolSourceRef[];
  cached?: boolean;
  truncated?: boolean;
  error?: AiToolError;
};
```

**强制防呆规则（Poka-Yoke）**：
1. **入参错误不崩溃**：Schema 校验失败时返回 `ok: false` 与明确的 `error.fields` + `error.action`，允许模型在同一轮循环中自我修正，不中断整次生成。
2. **模糊纠偏**：`get_asset_profile` 传入未知 ID 或略微偏差的名称/别名时，先做项目内精确/别名匹配，未命中则返回最多 3 个候选名称与 ID，提示模型改用准确标识或调用 `list_assets_index`。
3. **重复读取短路**：若本次查询命中的唯一实体已完整包含在 `alreadyPushedRefs`（初始上下文简报）或本轮 `seenToolKeys` 中，返回极短指针（约 30~60 字），不重复消耗字符预算。
4. **硬预算截断**：每次工具执行完由 `ToolRegistryService` 统一按 `Math.min(tool.budget.hardMaxChars, ctx.remainingTotalChars)` 裁切；当 `ctx.remainingTotalChars <= 0` 时，后续工具调用直接返回预算耗尽提示并通知 `ToolLoopRunner` 收敛至最终输出。

---

## 4. 8 个标准只读工具契约

| 工具名 | 种类 | 核心入参（JSON Schema） | 底层复用模块 | 叙事护栏与返回预算 |
| --- | --- | --- | --- | --- |
| `get_project_bible` | `read` | `section: 'profile' \| 'craft' \| 'toc'` | `ProjectsService` + `ManuscriptService.getToc` | 仅当前项目；单次上限 `2500` 字；按块读取避免整包倾倒 |
| `list_assets_index` | `read` | `assetTypes: AssetType[]`, `keyword?`, `limit?`（`1..30`，默认 `20`） | 8 类资产统一只读查询 | 仅返回 `id / name / aliases / 一句话定位 / status`；单次上限 `2000` 字 |
| `get_asset_profile` | `read` | `assetType: AssetType`, `id?`, `name?`（二选一） | 8 类资产 + `RelationshipsService` | 强制 `asOfChapterOrder` 状态切片（防剧透未来状态）；单次上限 `2500` 字 |
| `get_entity_network` | `read` | `entityType`, `entityId`, `onlyCurrent?`（默认 `true`）, `limit?`（`1..20`） | `RelationshipsService` | 返回 1 跳确认态关系网简报；单次上限 `2000` 字 |
| `search_story` | `read` | `query`（`1..100`字）, `scopes?`, `limit?`（`1..20`，默认 `10`） | `SearchService`（`M56-2`） | 强制过滤 `chapterOrder > asOfChapterOrder` 的未来章/场/记忆；单次上限 `2500` 字 |
| `read_story_excerpt` | `read` | `chapterId?`, `sceneId?`, `mode: 'summary' \| 'tail' \| 'range'`, `offset?`, `maxChars?`（默认 `3500`，上限 `6000`） | `ManuscriptService` + `ChaptersService` + `ScenesService` | 强制校验目标章节不超过 `asOfChapterOrder`；支持整章 4000~5000 字一次读完 |
| `query_memories` | `read` | `types?: ('rule'\|'thread'\|'fact'\|'state')[]`, `query?`, `entityIds?`, `limit?`（`1..15`） | `MemoryRetrievalService` | 强制复用章序防倒灌 + POV 秘密护栏；单次上限 `2500` 字 |
| `check_continuity_rules` | `verify` | `checks: ('name_conflicts'\|'cliches'\|'readiness')[]`, `candidateNames?`, `text?` | M4 确定性预检器 + `ManuscriptService.getReadiness` + 8 类资产名称表 | 纯确定性毫秒级校验（零 LLM 成本）；单次上限 `2000` 字 |

> 其中 `AssetType` 统一枚举覆盖全部 8 类世界资产：`'character' | 'location' | 'faction' | 'species' | 'story_item' | 'ability' | 'world_rule' | 'world_item'`。

---

## 5. 场景化工具白名单矩阵（`TOOL_PROFILES`）

不同生成任务按 `profileKey` 绑定唯一声明式配置，严格遵循**最小必要暴露原则**（每个场景仅暴露 2~5 个直接相关工具，工具声明列表按名称字母序固定输出）：

| `profileKey` / 适用场景 | 暴露的工具白名单 | 最大轮数 | 总字符预算 | 默认 `toolMode` |
| --- | --- | --- | --- | --- |
| `project_profile.create`（新书构思，无项目） | 无（`[]`） | `0` | `0` | `off` |
| `project_profile.revise`（已有项目基础信息补全/修订） | `get_project_bible`, `list_assets_index`, `read_story_excerpt` | `2` | `4000` | `auto` |
| `story_entities.build`（人物/地点/势力/物种/规则/能力/道具筹备、新增、补全、分类） | `check_continuity_rules`, `get_asset_profile`, `get_entity_network`, `get_project_bible`, `list_assets_index` | `3` | `4000` | `auto` |
| `story_entities.extract`（从大纲/正文抽取实体） | `check_continuity_rules`, `get_asset_profile`, `list_assets_index`, `read_story_excerpt` | `2` | `6000` | `auto` |
| `planning.structure`（分卷 / 章节大纲 / 场景计划与节拍） | `get_asset_profile`, `get_project_bible`, `list_assets_index`, `query_memories`, `read_story_excerpt` | `3` | `5000` | `auto` |
| `writing.prose`（场景正文 / 章节正文 / 局部续写改写） | `get_asset_profile`, `query_memories`, `read_story_excerpt` | `2` | **`8000`** | `off`（可按需切 `auto`） |
| `memory.extract`（章节记忆提炼） | `get_asset_profile`, `list_assets_index`, `query_memories` | `2` | `4000` | `auto` |
| `writing.review`（独立 AI 审稿官 `reviewWriting`） | `get_asset_profile`, `get_entity_network`, `query_memories`, `read_story_excerpt`, `search_story` | `4` | **`10000`** | `auto` |

> **说明**：
> - `writing.prose` 默认 `off` 以保持既有推式纯正文流式的极低首字延迟；当作者在长篇跨卷写作或复杂场景中传入 `toolMode: 'auto'` 时，最多执行 2 轮只读核查（总预算 `8000` 字），随后强制切回纯正文流式输出。
> - 若任务运行期发现当前 `LLMProvider` 不支持 Tool Calling，则所有 `auto` 场景均自动无感降级为 `off` 单轮执行，并在 `toolActivity` / 追踪记录中标记 `degraded`。

---

## 6. 有界执行与降级协议（`ToolLoopRunnerService`）

```text
输入: baseMessages[system, user], toolProfile, toolExecutionContext, llmConfig
  │
  ├─ 若 toolMode === 'off' 或 profile.tools.length === 0
  │     └─► 直接走既有单轮 generateText / streamText
  │
  └─ 否则进入有界循环 (round = 1 .. profile.maxRounds):
        ├─ 调用 LlmProvider.generateText(messages, { tools, toolChoice: 'auto' })
        ├─ 若捕获 TOOLS_NOT_SUPPORTED → 记录 degraded，立即回退原始 baseMessages 单轮执行
        ├─ 若响应无 toolCalls:
        │     ├─ 非流式任务：直接返回该轮文本进入 parse
        │     └─ 流式任务：若已完整产出正文直接推送并收敛；或进入最终流式轮
        └─ 若响应含 toolCalls:
              ├─ 推送 SSE toolActivity(phase='calling')
              ├─ 校验工具名属于当前 profile 白名单（越权调用直接返回可恢复错误）
              ├─ 并发执行本轮 toolCalls（共享 remainingTotalChars 与 abortSignal）
              ├─ 记录 AiToolCallTraceItem + 收集 sourceRefs + 推送 toolActivity(phase='completed')
              └─ 追加 assistant(toolCalls) 与 tool(result.content) 消息进入下一轮
  │
  ▼ 循环结束（达到 maxRounds 或预算耗尽）
  强制最终收敛轮：不传 tools（toolChoice: 'none'），执行 streamText / generateText 输出最终内容 → parse → GeneratedDraft
```

---

## 7. 模块依赖边界与架构约束

1. **严格单向无环**：`GenerationModule → AiToolsModule → { PrismaModule, ProjectsModule, ManuscriptModule, SearchModule, NovelMemoryModule, RelationshipsModule, ChaptersModule, ScenesModule, 8类世界资产模块 }`。
2. **保持 `NovelMemoryModule` 独立性**：`AiToolsModule` 依赖 `NovelMemoryModule`，不修改 `NovelMemoryModule` 的零外部业务依赖约束。
3. **零数据库迁移**：工具调用轨迹作为结构化字段并入 `GenerationTaskAttempt` / `GenerationTraceService` 既有追踪响应与任务元数据，不新增 Prisma 表或字段。
4. **测试覆盖验收标准**：
   - `apps/api/src/architecture.spec.ts` 通过无环依赖与模型归属校验；
   - 单元测试覆盖：8 个工具的正常路径/防呆路径/截断路径、章序防倒灌与 POV 秘密护栏、白名单越权拦截、重复查询去重短路、总预算耗尽强制收敛、`TOOLS_NOT_SUPPORTED` 自动降级；
   - `packages/shared-types` 契约测试与 CJS/ESM 导出测试全部通过。

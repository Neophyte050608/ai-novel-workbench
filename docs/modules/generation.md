# Generation 模块

`GenerationModule` 负责所有 AI 创作任务的统一编排、流式进度管理、结构化校验、草稿发布与全链路追溯。详见 [生成链路架构](../architecture/generation-flow.md)、[流式生成](streaming-generation.md)、[SSE 模块](sse.md)、[生成追溯 API](generation-traceability-api.md) 与 [内部 AI 工具层](ai-tools.md)。

## 职责边界

- **负责**：
  - 承接新书/卷宗、故事准备、卷章规划、拆场景、场景计划、场景正文（含局部选区改写）、场景摘要/交接、章节正文、章节摘要、长期记忆提炼与独立审稿官的 AI 生成请求（统一支持非流式、`/stream` 流式与 `/context` 预览，含项目卷宗修订 `/project-profile/{stream,context}` 与局部选区 `/scene-version/partial-edit/context`）；
  - 通过 `TracedGenerationExecutionService` 统一记录 `GenerationTask → ContextSnapshot → PromptVersion / PromptRender → GenerationTaskAttempt → GeneratedDraft`，并在配置 `toolExecution` 时经 `AiToolsModule` 执行有界只读工具调研循环、推送 SSE `toolActivity` 进度并持久化工具调用轨迹；
  - 管理任务幂等（`requestKey` + 含 `toolMode` 的确定性指纹）、带反馈重生成（同事务替代旧草稿）、取消（`AbortController` + 停收边界）与重启中断恢复；
  - 通过 `GenerationTraceService` 暴露任务、工具调用轨迹与新书创建的只读追溯视图。
- **不负责**：
  - 不直接拼接 Prompt（由 `PromptsModule` 负责）；
  - 不直接拼装跨模块数据库上下文（由 `ContextBuilderModule` 负责）；
  - 不直接调用具体模型 SDK（由 `LlmProviderModule` Adapter 负责）；
  - 不绕过 `GeneratedDraft` 直接覆盖正史或章节/场景正文（由 `AiDraftsModule` 经作者确认后事务应用）。

## 核心服务组成

| 文件 / 服务 | 职责 |
| --- | --- |
| `traced-generation-execution.service.ts` | 通用可追溯执行骨架（冻结输入、渲染、可选 `AiTools` 有界工具循环、调用 Provider、写入 attempt/工具轨迹与草稿、提交后推送） |
| `generation-pipeline.helper.ts` | 共享输入准备、叙事时空锚点提取（`extractNarrativeAnchor`）、上下文复用与草稿发布管道工具 |
| `generation-progress.service.ts` & `generation-progress-bus.ts` | 进程内内存总线（RxJS Subject）驱动的零轮询进度管理、SSE 订阅（含 `toolActivity`）与取消控制 |
| `project-profile-draft-generation.service.ts` | AI 构思新书（`projectId = null`，`project_profile.create`）与已有小说卷宗修订/重构（`project_profile.revise`，支持 `/stream`、`/context` 与 `requestKey` 幂等） |
| `story-preparation-generation.service.ts` | 故事准备：角色名册识别、8 类实体生成/补全、关系分类（`story_entities.build`）与材料提取（`story_entities.extract`） |
| `planning-generation.service.ts` | 分卷规划、批量章纲、单章细纲生成（`planning.structure`） |
| `scene-writing-generation.service.ts` | 拆场景与场景计划（`planning.structure`）、场景正文/整章正文/局部选区改写（`writing.prose`，默认 `off`、按需 `toolMode: 'auto'` 开启）、场景摘要/交接与章节摘要生成 |
| `memory-extraction.service.ts` | 长期记忆提炼提案（`memory.extract`）与章节摘要确认后自动空闲触发 |
| `writing-review-generation.service.ts` | 独立连续性审稿官（`writing.review`）与确定性套话预检合并 |
| `generation-trace.service.ts` & `generation.service.ts` | 追溯查询（含 `toolCalls`/`toolSourceRefs`）、项目级 Token 用量统计、审计辅助与内部任务生命周期接口 |

## 依赖

- `GenerationReferencesModule`（目标归属与引用边界集中校验，见 [ADR 0009](../adr/0009-generation-business-references.md)）
- `ContextBuilderModule`
- `PromptsModule`
- `LlmProviderModule`
- `AiToolsModule`（单向依赖：仅提供只读工具注册与有界调研循环，严禁反向依赖 `GenerationModule`）
- `AiDraftsModule`
- `ChaptersModule` / `ScenesModule`

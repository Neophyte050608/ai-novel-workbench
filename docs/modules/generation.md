# Generation 模块

`GenerationModule` 负责所有 AI 创作任务的统一编排、流式进度管理、结构化校验、草稿发布与全链路追溯。详见 [生成链路架构](../architecture/generation-flow.md)、[流式生成](streaming-generation.md)、[SSE 模块](sse.md) 与 [生成追溯 API](generation-traceability-api.md)。

## 职责边界

- **负责**：
  - 承接新书/卷宗、故事准备、卷章规划、拆场景、场景计划、场景正文、场景摘要/交接、章节正文与章节摘要的 AI 生成请求（支持非流式、`/stream` 流式与 `/context` 预览）；
  - 通过 `TracedGenerationExecutionService` 统一记录 `GenerationTask → ContextSnapshot → PromptVersion / PromptRender → GenerationTaskAttempt → GeneratedDraft`；
  - 管理任务幂等（`requestKey`）、带反馈重生成（同事务替代旧草稿）、取消（`AbortController` + 停收边界）与重启中断恢复；
  - 通过 `GenerationTraceService` 暴露任务与新书创建的只读追溯视图。
- **不负责**：
  - 不直接拼接 Prompt（由 `PromptsModule` 负责）；
  - 不直接拼装跨模块数据库上下文（由 `ContextBuilderModule` 负责）；
  - 不直接调用具体模型 SDK（由 `LlmProviderModule` Adapter 负责）；
  - 不绕过 `GeneratedDraft` 直接覆盖正史或章节/场景正文（由 `AiDraftsModule` 经作者确认后事务应用）。

## 核心服务组成

| 文件 / 服务 | 职责 |
| --- | --- |
| `traced-generation-execution.service.ts` | 通用可追溯执行骨架（冻结输入、渲染、调用 Provider、写入 attempt 与草稿、提交后推送） |
| `generation-pipeline.helper.ts` | 共享输入准备、上下文复用与草稿发布管道工具 |
| `generation-progress.service.ts` & `generation-progress-bus.ts` | 进程内内存总线（RxJS Subject）驱动的零轮询进度管理、SSE 订阅与取消控制 |
| `project-profile-draft-generation.service.ts` | AI 构思新书（`projectId = null`）与已有小说卷宗修订/重构 |
| `story-preparation-generation.service.ts` | 故事准备：角色名册识别、实体生成/补全、关系分类与材料提取 |
| `planning-generation.service.ts` | 分卷规划、批量章纲、单章细纲生成 |
| `scene-writing-generation.service.ts` | 拆场景、场景计划、场景正文、场景摘要/交接、章节正文与章节摘要生成 |
| `generation-trace.service.ts` & `generation.service.ts` | 追溯查询、审计辅助与内部任务生命周期接口 |

## 依赖

- `GenerationReferencesModule`（目标归属与引用边界集中校验，见 [ADR 0009](../adr/0009-generation-business-references.md)）
- `ContextBuilderModule`
- `PromptsModule`
- `LlmProviderModule`
- `AiDraftsModule`

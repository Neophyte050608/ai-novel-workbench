# Generation 模块

新书与故事准备已接入字段内流式生成，接口、停止与恢复规则见 [流式生成](streaming-generation.md)。

故事准备已接入可追溯生成，使用 `TracedGenerationExecutionService` 共享卷宗生成的任务、快照、PromptRender 和 attempt 记录。生成结果按人物、地点、关系拆为独立草稿，支持作者反馈和源草稿并发检查。接口与上下文规则见 [故事准备](story-preparation.md)。

## 当前状态与 A1 设计

A1 的业务引用、场景目标、冻结输入、attempt、重试与反馈、并发和追溯查询已实施，见 [交付记录](../development/generation-traceability-delivery-2026-12-03.md) 和 [内部用例/API](generation-traceability-api.md)。真实模型调用、模板渲染、SSE 与生成 UI 仍待 A2–A6；原 placeholder endpoint 保留兼容。

新增追溯关联采用普通 ID、索引、业务校验和短事务；不新增物理外键。场景结果通过 ScenePlan/SceneVersion → GeneratedDraft → Task/Attempt 查询，原始输出与可编辑草稿分开保存。A1 不调用真实模型，不新增 UI 或 SSE；相关运行能力继续按 A2–A6 推进。

## 职责

管理 AI 生成任务，包括生成章节、续写、改写、润色、任务状态和失败重试。

## 不负责

- 不直接拼 Prompt。
- 不直接查询复杂上下文。
- 不直接调用具体模型 SDK。
- 不直接覆盖章节正文。

## 依赖

- Context Builder
- Prompts
- LLM Provider
- Chapters

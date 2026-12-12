# 生成链路与追溯架构

所有 AI 创作能力共用同一套可追溯执行骨架（`TracedGenerationExecutionService`），保证任意一条 AI 草稿或已应用产物都能回溯到具体的上下文快照、渲染后的 Prompt、模型配置与尝试记录。

## 标准执行链路

```text
前端触发（AiWorkflowSheet / SpiritTracingSheet / StoryPreparation / 新书构思）
  │
  ├─ 1. （可选）POST .../context 预览本次参考资料与 token 估算（短缓存可供紧随的生成复用）
  ├─ 2. POST .../stream（带幂等 requestKey）或非流式 POST 端点
  │       ├── 校验目标归属与边界（GenerationReferencesModule）
  │       ├── 幂等检查：同归属 + 同 requestKey 复用原 GenerationTask（参数漂移报错）
  │       ├── ContextBuilderService.createSnapshot() 冻结输入上下文与 sourceRefs
  │       ├── PromptsService 渲染版本化 Prompt → 落库 PromptRender
  │       └── 落库 GenerationTask（pending）+ GenerationTaskAttempt（attemptNo）
  │
  ├─ 3. 异步/同步调用 LlmProviderService（经 Provider Adapter，带 AbortController）
  │       ├── 流式 delta 写入进程内 GenerationProgressBus（内存更新，不高频轮询/写库）
  │       └── 前端订阅 GET .../generation-tasks/:taskId/events（SSE，事件类型 progress，id=sequence）
  │
  ├─ 4. 模型输出结束 → 严格结构化解析与业务校验（端点闭合、必填字段、去重、数量规则）
  │       └── 短事务落库：
  │             - 保存 attempt.rawOutput 与 usage
  │             - 创建/替代 GeneratedDraft（status = pending，带 sourceTaskId / sourceAttemptId / sourceRefs）
  │             - 更新 GenerationTask = succeeded，写入终态 GenerationEvent
  │             - 事务提交后经 GenerationProgressBus 推送终态快照（含 active drafts）
  │
  └─ 5. 作者审阅（AiDraftsService）
          ├── 编辑（PATCH /ai-drafts/:id）
          ├── 丢弃（POST /ai-drafts/:id/discard）
          ├── 带反馈重生成（创建新任务，成功后同事务将旧源草稿标记 superseded）
          └── 应用（POST /ai-drafts/:id/apply）：行锁 pending 草稿 → 同事务写入领域表 → 标记 applied
```

## 当前已接入的生成端点族

所有业务生成统一挂在 `GenerationModule` 下（路由前缀 `/api`）：

| 业务域 | 端点族（支持非流式、`/stream`、部分含 `/context` 预览） | 产出草稿类型 |
| --- | --- | --- |
| 新书与卷宗 | `/ai-drafts/generation/project-profile[/stream]`、`/projects/:projectId/ai-drafts/generation/project-profile` | 新书候选（`projectId = null`）/ 卷宗修订草案 |
| 故事准备 | `/projects/:projectId/ai-drafts/generation/story-entities[/stream|/context]` | 角色名册、人物/地点/（扩展中 5 类世界资产）、关系草稿 |
| 卷章规划 | `/projects/:projectId/ai-drafts/generation/{volumes,chapter-plans,chapter-plan}[/stream|/context]` | 分卷、批量章纲、单章细纲草稿 |
| 章节与场景写作 | `/projects/:projectId/ai-drafts/generation/{chapter-scenes,scene-plan,scene-version,scene-recap,chapter-version,chapter-summary}[/stream|/context]` | 拆场清单、场景计划、场景正文、场景摘要/交接、章节正文、章节摘要草稿 |
| 进度、取消与追溯 | `GET /generation-tasks/:taskId/{progress,events,trace}`、`POST .../cancel`（均分全局与 `/projects/:projectId/...` 两套） | 进度快照、SSE 流、取消控制、完整追溯视图 |

## 并发、取消与恢复保证

1. **零轮询实时 SSE**：单机默认经 `GenerationProgressBus`（Map + RxJS Subject）推送，首帧校验归属后不再轮询数据库；客户端断开只解除订阅、不取消后台生成；重连时直接下发最新快照，终态自动关流。详见 [SSE 模块](../modules/sse.md)。
2. **停收边界与提交后推送**：取消或失败落库前建立任务局部 delta 停收边界，保证终态数据库记录、`attempt.rawOutput` 与推送快照一致；所有推送均在事务 `COMMIT` 之后发出。
3. **重启恢复**：API 重启时将遗留未终态任务标记为 `failed`，保留最后持久化文本快照，允许作者直接重拟而不丢失上下文。
4. **长事务禁令**：模型网络调用期间严禁持有数据库事务；执行前校验边界、落稿与应用时在短事务内再次加锁/校验基线（如 `updatedAt`）。
5. **追溯审计**：`GenerationTraceService` 与 `apps/api/scripts/generation-reference-audit.ts` 提供只读追溯查询与孤立引用审计。详见 [生成追溯 API](../modules/generation-traceability-api.md)。

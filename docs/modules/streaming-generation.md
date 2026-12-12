# 流式生成与进度恢复

全工作台核心 AI 创作流程（新书方案、故事准备、卷章规划、拆场景、场景计划/正文/摘要交接、章节正文/摘要）均已接入流式生成。作者可在生成期间实时阅读逐步解析的字段或正文，完成后自动切入标准草稿审阅与应用流程。

## 作者交互与恢复体验

1. **真实阶段展示**：预览顶栏集中呈现书灵状态、当前阶段（准备资料 / 等待模型 / 构思落笔 / 校验保存 / 待审阅）、经过时间与停止入口；不伪造步骤历史、百分比或剩余时间。
2. **字段级流式解析**：前端 `partialJson` 增量提取未闭合 JSON 字符串/对象/数组中的可读文字，供作者边生成边读；最终采纳仍严格依赖后端结构化校验落库后的 `GeneratedDraft`。
3. **停止与取消**：点击停止时立即锁定停止按钮，后端经 `AbortController` 中止模型请求并在停收边界内序列化取消状态，保留已接收预览供参考，且不发布半成品草稿。
4. **刷新/离开恢复**：离开或刷新页面不会中止服务端生成；前端持久化活跃 `taskId`，返回页面或断线重连后订阅同一 `events` 流即可立即获取当前最新快照，若任务已终态则直接加载待审草稿。
5. **纸墨规范遵守**：书灵微动效仅在 `running`、区域可见且页面前台时播放，遵守 `prefers-reduced-motion`；来源参考浮层明确区分 `confirmed` 正史与显式选择的 `candidate` 草稿。视觉细节见 [纸墨生成过程展示](../design/generation-display-paper-ink-2026-12-05.md)。

## 接口契约

### 1. 启动流式任务（统一返回 `taskId`）

- 新书方案：`POST /ai-drafts/generation/project-profile/stream`
- 故事准备：`POST /projects/:projectId/ai-drafts/generation/story-entities/stream`
- 卷章规划：`POST /projects/:projectId/ai-drafts/generation/{volumes,chapter-plans,chapter-plan}/stream`
- 章节与场景：`POST /projects/:projectId/ai-drafts/generation/{chapter-scenes,scene-plan,scene-version,scene-recap,chapter-version,chapter-summary}/stream`

启动请求携带幂等 `requestKey`：相同归属与请求键复用同一 `taskId`（请求参数漂移则拒绝报错），防止网络抖动重复下单。

### 2. 订阅、查询与取消

| 方法 | 路径（全局 / 项目级） | 用途 |
| --- | --- | --- |
| `GET` | `/generation-tasks/:taskId/events` · `/projects/:projectId/generation-tasks/:taskId/events` | 订阅 SSE 进度流（事件名 `progress`，`id` 为递增 `sequence`） |
| `GET` | `/generation-tasks/:taskId/progress` · `/projects/:projectId/generation-tasks/:taskId/progress` | 拉取当前进度快照 |
| `POST` | `/generation-tasks/:taskId/cancel` · `/projects/:projectId/generation-tasks/:taskId/cancel` | 停止运行中任务 |

## 推送机制与持久化边界

- **零轮询事件推送**：采用进程内 `GenerationProgressBus`（Map + RxJS Subject）实时分发进度快照，不再每 150ms 写库或每 200ms 轮询数据库。详细并发与停收边界规则见 [SSE 模块](sse.md)。
- **关键节点落库**：任务创建、`running`、校验保存与终态（`succeeded` / `failed` / `canceled`）仍持久化在 `GenerationTask`、`GenerationTaskAttempt`、`GenerationEvent` 与 `GeneratedDraft` 中；原始模型全文与 token usage 完整留在 `attempt`。
- **事务后通知**：成功终态在短事务提交后推送携带按 `outputIndex` 排序的 `active drafts` 快照，保证前端立即可审阅。
- **进程重启恢复**：本地 API 重启时将遗留未终态任务标为失败并保留最近持久化快照，避免前端无限悬挂。

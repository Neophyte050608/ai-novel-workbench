# 字段内流式生成

新书方案、故事准备的人物与地点生成已接入流式。作者生成时可以在字段内部逐步阅读文字，完成后进入原有审阅与采用流程。

## 作者操作

提交后显示准备资料、等待模型、生成中、校验保存等状态及经过时间。收到 JSON 字符串片段时，页面提取已可读的字段文字。完整结构由后端校验，成功保存 GeneratedDraft 后开放编辑和采用。

页面支持停止生成。停止后预览标记为未完成，模型请求通过 AbortController 终止，候选发布与取消通过任务锁串行处理。

离开或刷新页面后，服务端继续生成，浏览器保存的任务 ID 用于重新订阅。新书页恢复作者输入和候选，故事准备恢复类别、数量及参考选择。订阅断开时通过 EventSource 重连并补读最新进度。故事准备在停止或失败后可以返回待审建议。

自动滚动跟随新增内容，作者向上阅读时暂停跟随，可点击回到最新内容。失败保留已收到的预览及具体错误，重新生成创建新的任务。

生成展示沿用纸墨主题：预览顶部显示书灵小头像、当前阶段、耗时及停止入口；下方按资料分组展开字段。准备资料、构思落笔、校验保存、审阅建议只是流程位置，不代表完整执行历史或百分比。完成表示建议待审阅，不能表示已采用或正史。

停止提交期间锁定停止按钮；失败和停止后可从状态栏返回原有审阅区。状态播报不包含每秒更新的计时与字数，避免重复播报。耗时在观察到终态时冻结；返回时任务已结束且接口没有结束时间，则不显示不可靠的耗时。

故事准备的生成中来源读取任务输入快照；审阅区读取建议保存的 sourceRefs，明确区分正式资料和显式选择的草稿。来源折叠列表显示资料名与类型，未知来源不会被推断为正史。新书显示作者的创作输入，保留原有字段审阅。

书灵的小范围循环仅在 `running` 状态且区域可见、页面在前台时播放，减少动态效果时禁用；完成、停止与失败静止。实现说明见 [纸墨生成过程展示](../design/generation-display-paper-ink-2026-12-05.md)。

## 接口

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| POST | `/ai-drafts/generation/project-profile/stream` | 启动新书生成，返回 taskId |
| POST | `/projects/:projectId/ai-drafts/generation/story-entities/stream` | 启动人物或地点生成 |
| GET | `/generation-tasks/:taskId/events` | 订阅新书 SSE |
| GET | `/projects/:projectId/generation-tasks/:taskId/events` | 订阅项目内 SSE |
| GET | `/generation-tasks/:taskId/progress` | 读取新书进度 |
| GET | `/projects/:projectId/generation-tasks/:taskId/progress` | 读取项目进度 |
| POST | `/generation-tasks/:taskId/cancel` | 停止新书生成 |
| POST | `/projects/:projectId/generation-tasks/:taskId/cancel` | 停止项目内生成 |

启动参数沿用对应生成接口，增加 `requestKey`。相同小说归属和请求键复用同一任务，输入或生成参数不一致会返回错误。前端遇到启动响应丢失时，以同一请求键重试。

故事准备流式任务在重建上下文前用启动参数判断是否为重试。卷宗、正文或参考草稿后续变化时，相同请求仍返回原 `taskId`。早期未保存请求指纹的任务保留原有快照比对，可按已知 `taskId` 查询进度。

SSE 事件类型为 `progress`，事件 ID 是递增 `sequence`。每个事件包含累计 `text`、任务状态、时间及本次输入，成功终态带正式候选列表。重复收到的状态可以按 sequence 忽略。

## 持久化与边界

复用 GenerationTask、GenerationTaskAttempt、GenerationEvent、ContextSnapshot、PromptRender、GeneratedDraft。每个流式任务使用一条 `streaming_progress` 事件记录最新累计快照，约每 150 毫秒保存变化。订阅端约每 200 毫秒读取，变化后推送完整快照，重连直接读取最新快照。

原始模型输出保存在 attempt，流式方式写入 effectiveConfig 并参与请求 hash。模型长度截断、输出格式不合法、连接缺少结束信号均导致失败。

当前运行器在本地 API 进程内执行。API 重启后，未完成的流式任务标记为中断，保留最近已保存文字，作者可以重新生成。取消后的迟到响应不会发布新候选。

前端 partialJson 只负责预览，支持未结束字符串、转义、Unicode、嵌套对象和数组。最终采用仍使用后端校验后的草稿。

## 验证

针对性测试覆盖 JSON 前缀、SSE 尾部与 usage、异常断流、重复启动、取消终态、重启、返回会话、旧请求隔离和现有审阅。真实 DeepSeek 流式调用已生成完整新书候选。浏览器固定分段验收观察到同一故事字段持续增长，刷新后恢复同一 taskId，停止后保留预览且未发布候选。

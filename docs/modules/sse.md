# SSE 模块

## 职责

将生成过程中的事件单向推送给前端。

## 事件类型

- started
- context_ready
- prompt_rendered
- delta
- message
- version_created
- done
- error

## 规则

1. SSE 不承担业务状态。
2. 任务状态必须落库在 GenerationTask。
3. 重要事件必须落库在 GenerationEvent。
4. SSE 中断后，前端必须能通过 taskId 查询结果。

## 单机实时推送

单机默认使用进程内 `GenerationProgressBus`（Map + RxJS Subject）实时推送，
SSE 首帧先验证项目与任务归属，后续不轮询数据库。现有 `progress` 事件保留
`id: sequence` 与完整 `data` 快照，成功终态包含按 outputIndex 排序的 active drafts。
连接关闭只解除订阅，不取消生成；重连先读取当前快照，终态首帧发送后自动关闭流。

文本 delta 仅更新内存；建任务、开始、保存和终态仍持久化。所有通知在所属事务提交后发布，
取消与失败保存最新全文及 attempt 原始输出；服务重启将未完成任务标记失败并保留最后持久化快照。
终态内存保留 60 秒后清理，模块销毁清空通道与计时器。

当前生成链路未使用 BullMQ/ioredis，已移除 API 依赖；Compose Redis 保留给现有开发脚本。
未来多实例水平扩展时可将 `GenerationProgressBus` 替换为 Redis Pub/Sub，并配套跨实例取消与恢复，
避免不同实例各持一份活跃快照。

取消或失败持久化前建立任务局部的 delta 停收边界，直到事务提交并通知完成；
该边界内的 delta 不接受、不推送。回滚时解除边界，保留原活跃快照并恢复接收，
取消的 AbortController 仍在提交后触发。终态数据库与推送使用同一份全文和 sequence，
attempt 保存同一份 rawOutput，避免最后写入到 COMMIT 之间的文本回退。

正常 traced 成功通知直接使用已提交事务返回的完整草稿结果，过滤软删并按 outputIndex 排序，
不依赖额外的提交后草稿查询。显式 progress 查询或重连遇到 saving 缓存时会读取持久化快照，
若任务已经成功，则补齐当前 active drafts 并通知原活跃订阅；这是按请求恢复，没有后台轮询。

错误路径保留现有 Nest SSE wire：Service 的任务缺失异常为 NotFound，
`/progress` 返回 HTTP 404 JSON，`/events` 已建立 HTTP 200 SSE 后发送 `event: error`。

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

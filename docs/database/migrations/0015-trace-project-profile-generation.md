# Migration 0015 项目档案生成追溯

## 背景与变更

在 Project 创建前，新书方案也需保留任务、上下文、模型输出和待审候选。迁移新增 `GenerationTaskType.generateProjectProfile`，允许 `GenerationTask`、`ContextSnapshot` 和 `GeneratedDraft` 的 `projectId` 为 `NULL`。现有外键、索引、任务和草稿保留。

## 数据与风险

无需回填。已有小说的生成仍写明确的项目 ID。全局记录由新书入口创建，项目查询始终传非空项目 ID，确认建书通过草稿应用目标关联正式项目。旧的无追溯档案草稿继续按原规则审核。

## 回滚

暂停新路径写入后可回退应用。若需恢复数据库非空约束，应先备份并迁出全局任务、快照和草稿，再以独立迁移恢复约束。已有枚举值可保留以避免重建类型；应用层回滚后不得继续写入新任务类型。

## 验证

运行 `pnpm db:generate`、API 包的 `prisma migrate deploy` 与 `prisma migrate status`。`generation-traceability-integration.ts` 在独立 schema 覆盖先追溯后建书、项目范围、并发确认和失败原文保留。

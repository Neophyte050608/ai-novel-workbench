# Migration 0014：生成追溯业务引用

迁移目录：`20261203090000_generation_business_references`。

## 背景

A1 需区分场景任务、执行尝试与可编辑草稿，保留实际输入和原始输出。按 ADR 0009，新增关联使用普通 ID 与业务校验。

## 变更内容

- GenerationTaskType 增加 generateScenePlan / generateScene。
- GenerationTask 增加 sceneId、previousTaskId、sourceDraftId、sourceDraftUpdatedAt、requestKey、inputFrozenAt、effectiveConfig。
- GenerationTaskAttempt 增加 projectId、requestHash、rawOutputText、outputPayload、tokenUsage、diagnostic。
- GeneratedDraft 增加 sourceAttemptId、outputIndex、generationMetadata。
- 增加任务项目/场景与历史引用索引、应用结果查询索引。
- `(projectId, requestKey)` 和 `(sourceAttemptId, outputIndex)` 唯一索引用于请求和输出幂等；既有 `(taskId, attemptNo)` 约束保留。
- 新引用没有 FOREIGN KEY；不删除既有外键，不切换 relationMode。

SQL 来自 Prisma schema 差异生成，复核后纳入新迁移；没有改写历史 migration。

## 数据迁移策略

字段先 nullable，旧任务、人工草稿、项目档案专用草稿继续可读。新标准场景用例要求完整来源；旧 task-only 来源标为 legacy_incomplete，不虚构 attempt 或冻结时间。本次不自动修复旧引用或修改现有小说。

如需回填历史 Attempt.projectId，必须从真实 Task 读取并验证，不从草稿猜测；本迁移不做数据回填。

## 回滚策略

优先回滚应用版本并保留新增字段/索引。旧代码忽略新字段，但不能继续操作已用新增 enum 的任务；完整回滚前须停用新场景任务写入。不要直接删除已有输入/原始输出字段或移除 enum 值；需要回退数据结构时另写迁移并先归档新记录。

## 风险

- 输入/原始输出增加存储使用量；后续 Provider 接入应限制模型输出规模。
- 没有物理外键，导入/管理脚本绕过领域服务可能产生坏引用；通过只读审计发现，不自动修复。
- 并发写入依赖领域服务采用一致锁顺序；数据库唯一索引负责幂等竞争。
- 项目使用 PostgreSQL 16；添加多个 enum 值不兼容 PostgreSQL 11 及更早版本的同一迁移行为。

## 验证方式

- Prisma format / validate / generate。
- 新 schema 生成的迁移不包含新增 FOREIGN KEY。
- 隔离本地 PostgreSQL schema 应用全部迁移；11 组生成追溯集成检查。
- 既有后端集成与全量 spec、类型检查、构建。
- 本地业务 schema 通过 migrate deploy 应用；不生成样本或运行 seed。

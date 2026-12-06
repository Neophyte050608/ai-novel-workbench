# Migration 0017: 章节拆解场景生成任务类型

## 背景

Step 1.1 打通「AI 拆解本章场景」与「单场计划流式生成」链路。单场计划继续复用既有的 `GenerationTaskType.generateScenePlan`（保持 A1 单场景追溯契约不变），章节级多场景拆解需要独立的任务类型以区分章节目标与单场景目标。

## 变更内容

- 为枚举 `GenerationTaskType` 新增成员 `generateChapterScenes`。

## 数据迁移策略

无需 backfill，不影响已有任务、快照或草稿记录。

## 回滚策略

PostgreSQL 枚举值不支持直接 DROP；回滚时停用新增任务类型并在后续重建枚举时移除。

## 风险

- 无破坏性结构变更。

## 验证方式

- [x] Prisma migration SQL 就绪
- [x] Prisma generate 成功
- [x] 相关类型检查与单测通过
- [ ] 本地数据库 `prisma migrate deploy`（待启动本地 PostgreSQL 后执行）

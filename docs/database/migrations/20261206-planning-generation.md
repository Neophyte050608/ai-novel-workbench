# Migration 20261206160000: 卷章规划 AI 生成任务枚举扩展

## 背景

卷章规划工作台（`PlanningWorkspace`）需要完整的 draft-first 追踪式 AI 生成闭环，支持：
- 书灵排卷（批量生成 `Volume` 草案）
- 书灵拆章（按分卷或未分卷批量生成 `ChapterPlan` 草案）
- 书灵补写（对单个 `ChapterPlan` 生成细化修订草案）

为满足 `GenerationTask`、`GenerationReferencesService`、`GenerationTraceService` 的类型边界与可追踪性约束，需要为 `GenerationTaskType` 枚举补充对应任务类型。

## 变更内容

- 扩展 PostgreSQL 枚举 `"GenerationTaskType"`，新增以下三个枚举值：
  - `generateVolumes`
  - `generateChapterPlans`
  - `generateChapterPlan`
- 不新增或修改任何表结构、字段或索引。

## 数据迁移策略

- 仅追加枚举值，无需 backfill，不影响已有数据与既有任务记录。

## 回滚策略

- PostgreSQL 枚举值不支持直接 `DROP VALUE`；若需回滚代码，保留多余枚举值不影响旧版本运行；如需彻底清理，可在确认无引用记录后重建枚举类型。

## 风险

- 低风险：`ALTER TYPE ... ADD VALUE` 为轻量元数据变更，不锁表数据读写。

## 验证方式

- [x] Prisma generate 成功
- [ ] 本地数据库执行 `pnpm db:deploy` 成功（部署/启动环境应用）
- [x] API 类型检查与单元测试通过

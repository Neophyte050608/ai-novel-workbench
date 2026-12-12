# Database Migrations

这里记录重要数据库 migration 的背景、风险和验证方式。

## 模板

```md
# Migration 000X: 变更标题

## 背景

为什么需要这次变更？

## 变更内容

新增/修改/删除了哪些表、字段、索引、关系？

## 数据迁移策略

是否需要 backfill？是否影响已有数据？

## 回滚策略

如何安全回滚？

## 风险

- 

## 验证方式

- [ ] Prisma migrate 成功
- [ ] Prisma generate 成功
- [ ] 相关类型检查/测试通过
```

- `20261205030000_story_preparation_quality`：为 `Character` 新增 `aliases`（`TEXT[]`）、`roleType`、`fieldStatus`（`JSONB`），为 `Location` 新增 `fieldStatus`（`JSONB`），为 `Relationship` 新增 `label`（`TEXT`），支撑角色别名识别、缺失字段状态标记与关系具体标签展示。无破坏性修改或数据回填；回滚为 DROP 新增列。
- `20261208150918_add_hot_query_indexes`：为最新 confirmed 章节摘要与八类实体热查询新增九个复合索引；全部实体都有 importance。无字段变更或数据回填，保留已有索引；回滚只需逐一 DROP 本迁移创建的索引。普通 CREATE INDEX 会占用空间并短暂阻塞写入，上线需选择维护窗口；已在工作区隔离 PostgreSQL 上执行 migrate dev/deploy、检查 pg_indexes 与 schema 差异，并运行 generate 和相关回归。

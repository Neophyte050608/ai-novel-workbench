# Migration 0016 故事准备生成

迁移目录为 `20261204150000_story_preparation_generation`。

`GenerationTaskType` 追加 `generateStoryEntities`，承接人物、地点、关系建议的可追溯生成。草稿复用 `GeneratedDraft`，targetType 分别为 `story_character`、`story_location`、`story_relationship`。

迁移只追加 PostgreSQL 枚举值，无需数据回填。执行 `pnpm --filter @ai-novel/api exec prisma migrate deploy` 和 `pnpm --filter @ai-novel/api prisma:generate`。

PostgreSQL 枚举值的移除需要重建类型。应用回退可保留已追加的值，后续确需移除时先处理引用该值的任务数据。

2026-12-04 已在本地数据库应用迁移，并通过 Prisma 生成、API 类型检查、构建及固定输出的数据库链路验证。

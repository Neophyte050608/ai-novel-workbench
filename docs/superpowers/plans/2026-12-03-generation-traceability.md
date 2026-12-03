# A1 生成追溯实施计划

**目标：** 实现业务引用、冻结输入、任务尝试/产物原始记录、幂等与只读追溯，不接真实模型或 UI。

**设计：** [A1 规格](../specs/2026-12-03-generation-traceability-design.md)。

**执行：** 本会话逐项实施。开发分支 `feat/generation-traceability`，保留本会话进度与设计文档；用户已确认提交并推送至远程 `main`。不操作已有小说。

## 约束与决定

- 新关联不添加物理外键；现有关系不改。
- 使用既有领域服务、Prisma 事务和固定表名的参数化行锁。
- Task → Draft 模块依赖用独立 GenerationReferencesModule 隔离，避免循环依赖。
- 同输入重试复用 Render；原始输出保存在 Attempt，草稿可编辑。
- 后端内部方法承接准备/执行/完成，HTTP 仅新增项目内 trace 查询。
- 数据库测试使用本地独立 schema，结束清理；业务 schema 迁移在验证完成后再运行。

## 任务

- [x] 1. 写模型契约测试并确认失败；扩展 Prisma 字段/索引，生成迁移并校验新增引用无 FOREIGN KEY。
- [x] 2. 写冻结与归属行为测试并确认失败；实现引用读取、稳定 hash、任务创建/冻结/尝试用例。
- [x] 3. 写失败/成功/重复/反馈与取消测试并确认失败；实现产物提交与 Draft 校验，统一目标锁和应用来源保护。
- [x] 4. 写历史/跨项目/缺失追溯与只读审计测试并确认失败；实现查询、审计脚本、API 文档。
- [x] 5. 隔离 PostgreSQL 测试覆盖回滚、并发重复、取消/完成、删除/完成、反馈/编辑；跑全量测试、类型检查和构建。
- [x] 6. 复审改动并修复重要问题，更新任务与交付记录。

## 验证命令

- API：`pnpm exec tsx --test src/modules/**/*.spec.ts`（apps/api）
- 模型/集成：`pnpm exec tsx scripts/generation-traceability-integration.ts`（apps/api）
- 全仓：`pnpm typecheck`、`pnpm build`、`pnpm test:web`、`pnpm --filter @ai-novel/web lint`
- 文档链接与 `git diff --check`

## 执行记录

本轮在原工作区新建 feature 分支保留连续文档改动；不迁移工作目录和依赖。对数据库写入的验证优先在独立 schema 完成。

最终验证与独立审查修复见 [A1 交付记录](../../development/generation-traceability-delivery-2026-12-03.md)。本地迁移已应用，源码与文档按用户确认提交并推送至远程 `main`。

实施决定：使用额外 generationMetadata/diagnostic JSON 仅记录替代原因与晚到响应诊断，核心引用独立字段；Provider 投影集中在所属模块；输入 hash 同时核验快照内容；不同章节草稿应用提前取得章节更新锁。这些选择分别避免新增审核状态、跨模块直接查表、快照漂移和锁升级死锁。

# 后端架构与对抗性复审

基于 `be9b8c1` 及其之前的 A1 生成追溯和后端加固。本轮扫描 `apps/api/src` 的生产 TypeScript 依赖，沿 Nest 入口、实体生命周期、上下文、生成追溯、草稿应用和 Provider 管理检查业务状态及事务边界，并使用独立 PostgreSQL schema 复现写入竞争和失败恢复。

## 修复记录

| 优先级 | 问题 | 修复与验收 |
| --- | --- | --- |
| P1 | `generation` 与 `ai-drafts` 在业务目录层双向依赖。文件导入图及 Nest 模块图无环。 | 抽出已存在的引用校验与共用类型至 `generation-references`，两个业务模块都单向依赖该模块。架构回归覆盖文件和业务目录依赖图。 |
| P1 | A1 场景计划任务冻结输入要求 `generate_scene_plan`，正式 Context Builder 入口却拒绝该 purpose。集成脚本直接写库准备快照。 | 支持已有 Scene 的计划快照，复用场景资料组装，校验章景归属与归档状态。场景计划和正文任务集成均使用正式快照服务。 |
| P1 | 应用项目档案 AI 建议可能覆盖生成期间的手动编辑，也能通过空白字符串绕过清空限制。 | 已采用字段与生成时原值逐项比较，冲突返回 409 并保留 pending。未采用字段的同期变化保留。清空需要原始建议授权，旧草稿继续兼容。 |
| P1 | 草稿事务打开后使用外层 Prisma 客户端读项目。在 `connection_limit=1` 时复现 `P2024`。 | 初次读取、加锁后重读及后续写入共用事务连接。 |
| P1 | 章节装配先提交版本再单独激活，第二步失败会留下额外版本。 | 章节版本写入与激活使用短事务，并校验组装参数类型。真实数据库故障注入后版本计数保持一致。 |
| P1 | 同一项目下三个并发 Provider 创建都可成为默认项。 | 全局和每个项目各使用事务级锁，统一创建、修改、设为默认和删除的竞争规则。不同作用域保留各自配置。 |
| P2 | 归档或删除父章节会阻止生成与应用，追溯只检查场景自身状态。 | 追溯同时检查父章节并返回 `target_unavailable`，继续提供历史场景。 |

## 剩余边界

随后一轮已修复下面前两项。当前状态与验证见 [后端架构债交付](backend-architecture-debt-delivery-2026-12-04.md)。

- Context Builder 仍通过 Prisma 直接读取多个领域的数据，尚未迁移到各领域的查询服务。章节装配也直接读取场景及场景正文；移动读取职责时需保留事务客户端与项目范围。
- 新建和已有小说的项目档案 AI 路径仍使用专用流程。完整的 `GenerationTask → ContextSnapshot → PromptRender → Attempt → GeneratedDraft` 追溯目前主要覆盖内部场景用例。
- 场景任务的模型编排、后台恢复和 SSE 属于后续阶段。Provider 默认项由当前应用写入路径保证，既有重复数据与绕过应用的数据库写入仍需单独处理。

## 验收

- `pnpm --filter @ai-novel/api exec tsx --test 'src/**/*.spec.ts'`，39 项通过。
- 在 `apps/api` 使用 `node --env-file=.env --import tsx` 运行 `scripts/backend-hardening-integration.ts` 和 `scripts/generation-traceability-integration.ts`，分别通过 19 组和 12 组数据库检查。
- `pnpm test:web`，286 项通过。`pnpm typecheck`、`pnpm build` 与 Web lint/架构检查通过。API lint 仍是占位脚本，Web 构建保留大 chunk 提示。
- 编译后的 Nest 应用在临时端口启动，health 返回 200，场景计划预览对不存在的项目返回 404。

数据库集成仅写临时 schema 并在退出时删除。此次复审未修改业务 schema、迁移或现有小说，未调用真实模型。

# A1 生成追溯交付（2026-12-03）

开发分支：`feat/generation-traceability`。用户已确认本轮改动提交并推送至远程 `main`。

## 已实现

- 新增场景任务类型、sceneId、反馈来源、冻结输入和执行尝试/草稿来源字段；新增关联没有物理外键，现有外键保留。
- 内部任务创建、输入冻结、递增尝试、失败/完成/取消；同条件重试复用输入，成功任务返回原成功尝试。
- Attempt 保存原始输出、解析产物、错误与用量；草稿编辑不会修改原始输出。
- requestKey 和 attempt/outputIndex 幂等；重复完成不重复创建草稿，晚到成功/失败响应不改终态或覆盖已有原文。
- 反馈任务复制源草稿内容；完成时只替代仍 pending 且未被编辑的旧稿，否则保留独立候选。
- 草稿应用走目标领域服务与同一事务；拒绝归档目标、来源伪造、跨项目/错误尝试；正文人工修订保留父版本追溯。
- Project → Chapter → Scene → Task → Draft 锁顺序；章节正文应用提前取得章节更新锁，避免共享锁升级死锁。
- 项目内 trace API、草稿/正式场景结果反查、分页只读引用审计。缺失节点报告；跨项目读取拒绝；离线审计可检查已软删除项目。

接口和命令见 [Generation trace API](../modules/generation-traceability-api.md)，迁移见 [Migration 0014](../database/migrations/0014-generation-business-references.md)。

## 验证

- API 全量 spec：34/34 runner 项通过。
- Web 全量测试：266/266。
- 新增隔离 PostgreSQL 集成：12 组通过。包括输入/变量校验、原条件重试、重复/晚到回调、取消竞争、反馈编辑、正文修订、应用回滚、不同章节草稿并发激活、删除/归档、跨项目边界与只读审计。
- 既有后端隔离集成：15 组通过。
- 前后端 typecheck、完整 build 通过；Web lint 0 errors、32 条既有 warning，架构检查通过。
- Nest 初始化与实际 trace 路由检查：非法 expand 400、缺失项目 404。
- 本地 `prisma migrate deploy` 已应用 `20261203090000_generation_business_references`；migrate status 显示 schema up to date，实际字段检查通过。
- 临时集成 schema 已清理；未创建或修改既有小说，不运行 seed，不调用真实模型。

## 审查修复

独立只读审查发现并修复：归档目标仍可应用、空格/PATCH 来源伪造、章节共享锁升级死锁、冻结变量凭据遗漏、重复完成跨项目产物、晚到解析失败原文未保留、正式结果引用审计遗漏、软删除项目审计误报、跨项目快照使审计中止。相应反例已复现失败，修复后全量/集成检查通过。

## 边界与残余事项

A1 是可测试的内部追溯底座；没有生成写接口、真实模型编排、Prompt 模板 seed、SSE 或作者端生成按钮。它们继续按 A2–A6 推进。

本轮不移除旧数据外键、不切换全局 relationMode、不修复历史脏引用。审计仅报告；旧数据没有来源记录时不伪造。

构建保留既有 chunk 提示；Prisma package.json 配置有弃用提示。根目录既有 `pnpm db:deploy` 因缺少 prisma script 没有实际执行，本轮使用 `cd apps/api && pnpm exec prisma migrate deploy` 完成迁移；根快捷命令修复另列工程项。

外部模型输出规模、Provider SDK 执行及凭据读取、Prompt 质量、UI/SSE 和负载测试未在 A1 验收；后续接入时按对应模块规则验证。

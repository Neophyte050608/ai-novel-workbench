# 0018 Scene Recap Generation (`summarizeScene`)

## 变更背景

在场景正文完稿后，支持基于当前激活 `SceneVersion` 通过 AI 流式提炼结构化的 `scene_summary`（场景摘要）与 `scene_handoff`（场景交接）待审草案，并沿用完整的 `GenerationTask → ContextSnapshot → PromptVersion / PromptRender → GenerationTaskAttempt → GeneratedDraft` 追溯链路。

## 变更内容

- 枚举 `GenerationTaskType` 新增成员 `summarizeScene`（用于区分场景正文生成 `generateScene` 与完稿摘要/交接提炼 `summarizeScene`）。

## 兼容性与影响

- 仅追加 PostgreSQL enum 值，零破坏性，不影响既有表数据与查询。
- 采纳生成的 `scene_summary` / `scene_handoff` 草案仅写入 `canonStatus = 'draft'`，不自动确认正史。

## 验证清单

- [x] Prisma migration SQL 就绪
- [x] Prisma generate 成功
- [x] 相关类型检查与单测通过
- [ ] 本地数据库 `prisma migrate deploy`（待启动本地 PostgreSQL 后执行）

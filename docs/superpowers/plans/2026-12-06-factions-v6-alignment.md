# 势力关系 v6 对齐实施计划

**Goal:** 保留组织树和路径，在纸页内维护势力基础设定，明确区分阶段状态及成员、关系和规则记录。

**Architecture:** 复用 EntityModule/useEntityModule 的原地编辑与真实势力 API，新增势力专属表单及阅读组件。修正档案 adapter，将 latestState 独立保存为只读阶段信息。新增势力保留居中窗口，已有字段保存为 partial patch。

**Tech Stack:** React、TypeScript、Semi、现有势力及子资源 API、node:test、Testing Library。

用户已授权按 v6 逐页实施，本轮验证后单独提交。

- [x] 回归：单项编辑与清空、保存后继续输入、组织树不卸载、新增居中、上级排除自身/子树、阶段信息不污染基础设定。
- [x] 势力 adapter 保留基础 status/goal/resources，latestState 独立展示；补上 parentId、aliases、orderIndex 的真实表单转换。
- [x] 势力原地表单与阅读：简介、描述、理念、目标、架构和资源可单项编辑，整页保留组织树/路径。
- [x] 表单仅含持久化基础字段，新增居中；退出提醒原位保留输入，保存快照与会话保护复用现有机制。
- [x] 保留真实成员、势力关系、规则和状态维护接口，不复制 AI 示例能力或势力图谱。
- [x] 前端完整 test/typecheck/lint/架构/build/diff；固定浏览器响应日夜主题及 1440/768/390px，无真实写入/模型调用。
- [x] 独立只读复核，交付/索引记录及本轮提交。

```sh
pnpm --filter @ai-novel/web exec tsx --test test/entityAdapters.test.ts test/entityModuleBehavior.test.tsx test/planningResourceBehavior.test.tsx
pnpm --filter @ai-novel/web test
pnpm --filter @ai-novel/web typecheck
pnpm --filter @ai-novel/web lint
pnpm --filter @ai-novel/web build
git diff --check
```

能力边界：本轮不改后端、数据库或 AI 生成。当前没有势力字段补写接口，不添加假生成按钮。正史状态不是本页基础编辑接口字段，保持只读；成员与规则使用既有专用记录。

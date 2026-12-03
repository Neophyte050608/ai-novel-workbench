# 新书方案与卷宗修改实施计划

**目标：** 已有小说按指定字段生成修改建议与必要补问；新书展示初始方案，共用项目内 UI 基础件。

**设计：** [已确认方案](../../../design-plans/project-ai-create-and-revise.md)；修改输出为 changes/note/question，note/question 只作审核说明。

**执行：** 本会话直接实施，保留工作区其他实体/地点改动，不提交或推送。

## 约束

- 不改 Prisma schema，不迁移全部项目档案生成到 A1。
- Prompt 文本由 Prompts 模块拥有并配版本说明；已有书请求必须明确字段集合。
- 使用现有 generationMetadata 保存 intent、fieldKeys、note、question 与生成时的字段值；payload 只放可应用修改。
- 没有有效修改而有补问时允许保存待处理建议；应用必须仍有合法选中字段。
- 新建页与已有书 Hook 分开，共用 profile-ai 基础件/CSS；已有书使用 EditorDialog reading。
- 未保存保护、生成/保存期间后续输入、项目和窗口生命周期隔离保持；不引入新依赖。

## 任务与验证

- [x] 1. 后端先写修改/重构/补问/范围/非法 JSON 反例并确认失败；实现明确 DTO、Prompt 分支、输出校验与审核元数据。
- [x] 2. 前端写字段范围/补问/编辑反馈与新建审阅行为测试并确认失败；修改请求类型和 Hook，重用既有保存/应用边界。
- [x] 3. 抽取 profile-ai 输入、参数、审阅和样式；建立 create/revise 两种表现；新建方案无原文列，已有书不常驻三栏。
- [x] 4. 运行全量 Web/API、typecheck/build/lint/diff；浏览器正常入口检查空态、结果态与375px窄屏；完整深色/真实模型矩阵未执行。
- [x] 5. 独立只读审查，复现并修复重要问题；同步 Prompt/API/交付文档。

## 接口

- 创建：保留 idea/userGuidance；返回原有 candidate。
- 已有书：`intent?: revise | reimagine`（默认 revise）、`instruction`、`fieldKeys`、可选 `candidate` 供反馈；保留 Provider 参数。
- 已有书返回 pending GeneratedDraft，payload 是 changes，generationMetadata 是审核信息，不写 Project。
- legacy compressedStory 草稿仍可审阅/应用；新 revise 输出禁止它。

## 命令

`pnpm test:web`；API 工作区 `pnpm exec tsx --test src/modules/**/*.spec.ts`；`pnpm typecheck`；`pnpm build`；`pnpm --filter @ai-novel/web lint`。

执行记录随每阶段更新；原型、现有小说和其他任务改动不覆盖。

2026-12-04 已完成，验证与审查修复见 [交付记录](../../development/project-ai-intents-delivery-2026-12-04.md)。源码、回归测试与文档随本轮提交；无数据库迁移或真实模型调用。

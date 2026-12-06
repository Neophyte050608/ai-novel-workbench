# 场景工坊 v6 对齐实施计划

**Goal:** 在保留场景目录的纸页内维护基础项、计划、正文、摘要和交接，支持跨章节检索与真实独立确认。

**Architecture:** 保留 SceneWorkspace、useSceneWorkspace、SceneChildSection 和资源会话边界；将章节页原地编辑容器移入共享 UI，稳定表单初值并保护保存身份。通过现有逐章节列表 API 有界并发读取全书场景；不新增后端。

**Tech Stack:** React、TypeScript、Semi、现有场景 API、node:test、Testing Library、Orca 浏览器。

用户已授权按 v6 逐页完善，本轮验证后只做一个提交。

- [x] 回归：已有场景基础项和资料原地编辑，取消提醒继续编辑保留输入，列表保留可见。
- [x] 共用原地编辑容器：吸顶保存条、错误、焦点与退出提醒，新增场景保留居中窗口。
- [x] 基础项保存：快照、同步锁、校验后范围和会话检查；迟到请求不清新编辑；继续输入留在原位。
- [x] 资料保存：未改 JSON 保留类型、显式清空、版本每次创建并独立激活、激活失败重试不重复创建。
- [x] 完整展示计划和结构化摘要/交接，正文可完整阅读；真实确认/归档/恢复独立于正文激活。
- [x] 跨章节列表使用最多四个并发读，搜索标题/目标/时间，按所属章节显示；检索不卸载编辑，失败显示重试。
- [x] 前端完整测试、typecheck、lint/架构、build、diff；固定响应浏览器 1440/768/390px、日夜主题，无真实写入/模型调用。
- [x] 独立只读复核，更新交付与索引；提交场景工坊本轮改造。

命令：

```sh
pnpm --filter @ai-novel/web exec tsx --test test/chapterWorkspaceBehavior.test.tsx test/planningResourceBehavior.test.tsx test/sceneWorkspaceModel.test.ts
pnpm --filter @ai-novel/web test
pnpm --filter @ai-novel/web typecheck
pnpm --filter @ai-novel/web lint
pnpm --filter @ai-novel/web build
git diff --check
```

边界：不复制原型的内存保存或正史按钮；使用已有真实 API。AI 拆场/起草沿用章节执笔入口；不添加无法保存的正史状态字段或模拟记忆能力。

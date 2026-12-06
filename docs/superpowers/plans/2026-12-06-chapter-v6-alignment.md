# 章节执笔 v6 对齐实施计划

**Goal:** 按已确认的 v6 原型，在章节纸页内编辑场景计划、正文、摘要、交接及章节摘要，保留目录与场景上下文。

**Architecture:** 沿用 ChapterWorkspace 组合、SceneResourceForm 和资源会话 hooks。抽取原地编辑容器与结构化输入转换；现有真实 AI 生成、审阅、采用窗口继续沿用。

**Tech Stack:** React、TypeScript、Semi、现有章节/场景 API、node:test 与 Testing Library。

用户已授权逐页实施。本轮在当前工作区执行，验证后单独提交；不拆分中间提交。

- [x] 添加回归：纸页内编辑不出现资源弹窗；原位退出保留输入；保存期间新输入保留；新增正文生成新版本；结构化字段类型保留与显式清空。
- [x] 原地编辑容器：吸顶保存条、原位退出提醒、错误提示、焦点；章节目录与场景条始终可见。
- [x] 场景计划/正文/摘要/交接嵌入当前详情；章节摘要嵌入纸页，元信息和真实 AI 审阅保留居中窗口。
- [x] 保存保护：同步重复请求锁、校验前快照、校验后会话/范围检查、迟到结果不替换新会话；新增后继续输入转为编辑已保存记录。
- [x] 结构化字段保留未改动值，包括 JSON 外观字符串；清空发 null；补齐已支持的开启/收束伏笔；正文版本独立激活选项。
- [x] 阅读区展示完整当前正文、摘要要点和交接字段，历史正文可展开；不展示原型模拟记忆能力。
- [x] 完整前端测试、typecheck、lint/架构、build、diff 检查；浏览器固定响应验证日夜主题与 1440/768/390px。
- [x] 请求独立只读复核，修正实质问题；更新交付与索引文档。
- [x] 提交本轮代码与记录。

验证命令：

```sh
pnpm --filter @ai-novel/web exec tsx --test test/chapterWorkspaceBehavior.test.tsx test/writingProgress.test.ts
pnpm --filter @ai-novel/web test
pnpm --filter @ai-novel/web typecheck
pnpm --filter @ai-novel/web lint
pnpm --filter @ai-novel/web build
git diff --check
```

能力边界：不改后端或数据库，不调用真实模型或保存现有小说；正文激活、摘要/交接正史确认及事实收录保持独立。

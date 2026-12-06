# 关系脉络 v6 对齐实施计划

**Goal:** 将人物关系图谱对齐台账双视图、关系原地编辑、阶段记录及证据回跳，复用真实关系接口。

**Architecture:** 保留完整分页加载与人物图谱；新增工作区编辑会话、关系表单和台账组件。保存按快照与会话范围保护输入，成功后合并记录并保持焦点，错误状态提供重试。新建使用居中窗口，已有关系在详情区原地编辑。

**Tech Stack:** React、Semi、TypeScript、vis-network、现有人物关系 API、node:test。

本轮在当前工作区实施并验证后单独提交。

- [x] 回归：已有关系原地编辑、保存期间新输入、单次 patch 不改端点、阶段组含反向记录、台账过滤与完整阅读。
- [x] 新编辑模型/会话：稳定初值、同步保存锁、校验后范围检查、迟到响应保护、未保存导航与原位退出。
- [x] 图谱／台账切换、关系检索、当前／历史过滤；图谱保持现有一/二度与类型筛选。
- [x] 原地关系详情与可编辑字段，展示同对人物各阶段；新增和新阶段使用居中窗口，阶段新增默认为历史草稿，不自动结束旧阶段。
- [x] 独立确认／归档／删除、图谱成功保存后更新；证据可识别为章节/场景时使用真实读取后回跳。
- [x] 完整前端 test/typecheck/lint/架构/build/diff，固定响应浏览器日夜主题与 1440/768/390px。
- [x] 独立只读复核、交付与索引记录、独立提交。

```sh
pnpm --filter @ai-novel/web exec tsx --test test/planningResourceBehavior.test.tsx test/relationshipData.test.ts
pnpm --filter @ai-novel/web test
pnpm --filter @ai-novel/web typecheck
pnpm --filter @ai-novel/web lint
pnpm --filter @ai-novel/web build
git diff --check
```

边界：现有图谱数据是人物与通用人物关系，不混入势力专表。全域因果网、势力图谱、待审候选叠加及关系 AI 补写仍需对应数据/生成能力；本轮不复制原型示例能力。时间范围为现有自由文本，不承诺按章号推算或自动阶段演进。

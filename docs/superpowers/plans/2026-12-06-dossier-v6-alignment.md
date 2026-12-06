# 小说卷宗 v6 原地执笔实施计划

**目标：** 按用户确认的 v6 原型逐页完善前端，本轮完成小说卷宗的原地编辑与字段 AI 建议。

**结构：** 页面保留目录与纸面布局。独立编辑会话管理单字段/整页编辑、原位退出提醒、请求生命周期和错误；独立字段建议会话复用真实卷宗草稿生成、保存、采用和丢弃 API。整体 AI 对比审阅继续使用现有容器。

**技术：** React、Semi Design、现有领域 API、Node test 与 Testing Library。

## 执行

- [x] 新增 `apps/web/test/dossierInlineBehavior.test.tsx`，覆盖单字段仅更新当前字段、清空 nullable 字段、失败保留输入、保存中继续输入、退出提醒不卸载输入、编辑保留目录、字段建议不覆盖原文及作者采用。
- [x] 先运行行为测试确认新增行为失败，再实现 `useDossierEditor.ts`、`DossierFieldEditor.tsx`、`useDossierFieldSuggestion.ts` 和 `DossierFieldSuggestion.tsx`。
- [x] 改造 `ProjectDossier.tsx` 与 `DossierToc.tsx`：目录持续挂载，整页编辑映射全部字段位置，阅读字段有键盘可达编辑入口和双击入口，退出/切换使用原位提醒。
- [x] 整页表单补类型与标签选择，读取 taxonomy API；保存失败保留选择；主类型按显式选定列表首位传递。
- [x] 调整 `dossier.css`：纸面、吸顶操作条、字段编辑和建议卡，检查桌面/窄屏与日夜主题。
- [x] 执行完整前端测试、typecheck、lint、build 与 diff 检查；浏览器只用固定响应测试新动作，避免改写原有小说或产生真实模型费用。
- [x] 更新页面交付记录和 v6 对照清单，明确本页完成内容及下一页范围。

## 实施判断

用户已明确批准按 v6 原型逐页实施，本轮直接执行，不再重复询问方案。使用当前工作区增量修改，不引入新的库或重做整体 AI 审阅。后续页面按同样的核对、实现、验证步骤继续。

完成记录：[小说卷宗 v6 前端对齐](../../development/dossier-v6-alignment-2026-12-06.md)。复核发现的空值基线、空保存请求、隐藏停用分类已通过回归测试修正。18 项新增测试与全量 363 项测试通过。

# UI 视觉与文案规范

## 页面结构

- 工作台宽屏导航 rail 为 `220px`；应用内容边界使用 `--spirit-page-gutter` 与 `--spirit-page-padding-block`，断点值统一定义在 tokens。
- 工作台使用 `shared/ui/workbench/WorkbenchShell` 组织导航和内容；领域模块可使用 `ModuleShell` 展示标题、描述与主操作，不再使用已移除的 `PageHeader`。
- 纸页使用 `--spirit-radius-paper`，控件和部分阅读卡使用 `--spirit-radius`。保留原型各页的布局节奏，通用间距取现有 space、panel、section tokens。
- 全局 CSS 只保留 app 外壳和主题 tokens。Semi/portal 适配、共享组件样式放在 `shared/ui`，领域入口加载对应 `features` CSS；不得由工作台组合容器代为导入。
- 以正式纸墨原型和当前交互约定为准，整合样式不新增页面流程。修改比例或覆盖关系后复查浏览器，包括深色、窄屏和弹窗。
- 不在章节主卡使用 `overflow:hidden` 掩盖布局问题；纸条列表使用内部横向滚动，筛选可以换行。

## 按钮摆放

- 页面级主操作放在对应页面/模块标题区右侧；使用 `ModuleShell` 时通过 `action` 传入，不添加旧组件的兼容入口。
- 表格行内操作后续放在最右侧操作列。
- 不在列表卡片底部放临时提示或下一步开发说明。

## 文案

- UI 文案必须走 `apps/web/src/shared/i18n`。
- 不在组件里硬编码中文或英文。
- 开发提示、技术栈说明、AI 实现提示不放在正式 UI 里；这些内容放到 README 或 docs。

## Semi Design

开发 Semi 组件时优先查询 `semi-design` MCP。组件 API 不确定时，不要凭记忆写属性。

## 信息架构

UI 必须遵守 `docs/development/interaction-principles.md`。

核心规则：

- 书架层只放小说列表和新建入口。
- 项目内资源只在小说工作台层出现。
- 新建小说不能用 Modal 表单。
- 未实现功能不显示为可执行按钮。


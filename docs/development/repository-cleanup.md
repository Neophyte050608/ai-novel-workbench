# 重构后仓库清理

## 范围与约束

用户确认第一批清理：已移除组件的 CSS、三个无消费者直接依赖、被 Git 跟踪的构建缓存、过时架构图生成收据，以及当前开发文档的失效引用。不主动兼容旧版本，不添加兼容导出、别名或兜底入口。

本任务不改变交互、实体 API、数据库、Prompt 或业务行为。不清理未接入领域 API、生成链路预留模块/队列依赖、原始插画、历史设计方案、编辑器交换文件和本地上下文/截图目录。

## 任务

- 清理已删除书灵组件和 SideSheet 的样式，保留 Modal 规则。
- 移除 `@testing-library/user-event`、`@nestjs/config`、`@nestjs/testing` 直接依赖，同步 pnpm 锁文件。
- 将 `apps/web/tsconfig.tsbuildinfo` 移出 Git 跟踪，保留本地可再生成缓存。
- 删除 `novel-memory-architecture` 的旧 delivery/browser-check/finalize/finalize-summary JSON，保留架构 HTML。
- 更新 CLAUDE.md、UI 规范和原型文档到当前实现；原型正文作为历史设计保留。

## 验收

重新执行 Web 严格类型/未使用检查、API 类型检查、API service specs、全部 Web TS/TSX 测试、生产构建及差异空白检查。不运行写数据库的 provider smoke test。本次无交互变更，不以构建/DOM 测试声称真实浏览器视觉验收。

## 执行结果

- 已移除 8 条旧书灵组件 CSS，以及 SideSheet 选择器；Modal 规则保留。
- 三个闲置直接依赖已移除，锁文件同步；未升级其余依赖或增加兼容层。
- `apps/web/tsconfig.tsbuildinfo` 已通过 `git rm --cached` 取消跟踪，本地缓存仍保留。该索引删除尚未提交。
- 当前开发文档已更新；历史原型正文保留并明确标注非当前入口/规范。
- 四份旧架构 JSON 收据在用户明确授权后已删除，架构 HTML 保留；删除后工作树与索引的空白检查通过。

验证结果：

- `pnpm typecheck`：API/Web 通过。
- Web `--noUnusedLocals --noUnusedParameters`：通过。
- API service specs + 全部 Web TS/TSX 测试：197 通过，0 失败。
- `pnpm build`：API/Web 通过。
- 工作树与索引的 `git diff --check`：通过。
- 保留既有 Semi 弃用提示和大包/混合静态动态导入构建警告。未执行数据库写入 smoke test 或真实浏览器视觉验收。

状态：第一批清理完成；未提交或推送。

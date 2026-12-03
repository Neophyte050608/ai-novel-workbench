# 前端架构硬化

## 当前分层

前端保持 `app → pages → features → shared` 分层。`app` 负责应用外壳和全局 provider，`pages` 组合页面入口，`features` 拥有领域 UI、领域 Hook 和 API 调用，`shared` 只放跨领域基础设施和通用 UI。

## 导航和编辑保护

`features/projects/workspace/useProjectNavigation.ts` 统一协调书架、创建页、工作台栏目、URL/history 和未保存编辑保护。各编辑器通过 `shared/hooks/unsavedChangesRegistry.ts` 注册脏状态，导航协调器负责确认和丢弃。

## 数据读取和缓存

服务端读取开始使用 TanStack Query。查询键集中在 `shared/query/keys.ts`，必须包含 projectId 和资源作用域。Query 缓存只保存服务端快照，不接管正文缓冲、AI 草稿编辑器或未保存保护。保存、应用和删除后由领域 Hook 失效或更新相关查询。

当前已接入项目列表和类型/标签目录读取，后续迁移其它领域时沿用同一查询键规则，不为旧入口添加兼容层。

## 领域边界

`apps/web/scripts/check-architecture.mjs` 检查基础分层和明确登记的跨领域依赖。业务组件不得随意越过领域边界访问另一个 feature 的内部实现。合法跨领域流程要么由 `ProjectWorkspace` 协调，要么在检查脚本中以具体原因登记。

## 样式归属

`app/designTokens.css` 统一主题、排版、间距、动效与 Semi 变量；`app/app.css` 只保留应用外壳和基础页面规则。Semi 控件和 portal 适配位于 `shared/ui/semi`，共享表单、书灵、工作台与对话框样式位于对应 `shared/ui`。领域入口加载自己的 CSS，`ProjectWorkspace` 不替其他领域加载样式。

删除按阶段堆叠的全局修正文件，领域规则收敛到模块自己的布局、状态与断点。`app.css` 预算和全局业务选择器检查同时生效，不能压缩行数规避归属限制。详见 [ADR 0008](../adr/0008-frontend-style-ownership-and-feature-entries.md)。

## 章节与场景职责

`useChapterWorkspaceReads` 拥有列表、详情、场景进度与人物/地点目录；正文、摘要、场景资源、AI 草稿继续由现有会话 Hook 拥有。`SceneWorkspace` 组合场景维护视图，`sceneWorkspaceModel` 管理字段和转换，`useSceneChildSession` 管理子资源读取和编辑。保存、激活和删除的完成结果必须校验当前会话。

跨领域检查按具体 API、类型与组合入口登记，并覆盖 re-export 和 dynamic import。列表响应解析统一使用 shared；场景不再为通用解析依赖章节内部模型。

## 检查命令

- `pnpm --filter @ai-novel/web lint`
- `pnpm typecheck`
- `pnpm --filter @ai-novel/web exec tsc --noEmit --incremental false --noUnusedLocals --noUnusedParameters`
- API service specs 与全部 Web TS/TSX 测试
- `pnpm build`

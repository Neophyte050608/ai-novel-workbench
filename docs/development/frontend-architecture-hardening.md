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

全局 CSS 只保留 app 外壳、基础主题和全局 Semi 修正。共享组件样式放在 `shared/ui`，领域样式放在对应 `features` 目录。`app.css` 有预算测试，避免重新变成全部业务样式的堆放处。

## 检查命令

- `pnpm --filter @ai-novel/web lint`
- `pnpm typecheck`
- `pnpm --filter @ai-novel/web exec tsc --noEmit --incremental false --noUnusedLocals --noUnusedParameters`
- API service specs 与全部 Web TS/TSX 测试
- `pnpm build`

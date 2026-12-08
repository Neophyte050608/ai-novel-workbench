# v7.2 环身灵签 Phase 1 实施计划

**目标：** 按用户已确认方案 A，收敛工作台入口，将案头书灵升级为环身灵签。

**边界：** 只修改 projects/workspace 的外壳、书灵组件、局部样式和测试；共享壳层只调整状态行样式。复用真实 ai-drafts API 与共享事件总线，不改变生成或审阅流程，不修改 Live2D 加载器、目光跟随和 Phase 2–4 页面。

- [x] 在 `apps/web/test/bookSpiritCompanion.test.tsx` 先补三签、边缘定位、入口契约和待审跳转测试，执行单文件测试确认新增断言失败。
- [x] 在 `bookSpiritCompanionModel.ts` 增加最多三签选择、真实命令匹配和视口内定位纯函数，保留位置偏好与草稿路由。
- [x] 在 `BookSpiritDeskCompanion.tsx` 以三签、折叠待审条、Semi 输入胶囊和折叠能力目录替换旧方盒；使用实际尺寸定位，保留拖拽且设定 6px 阈值。事件驱动待审同步与 6.2 秒轻语，忽略过期请求。
- [x] 在 `ProjectWorkspace.tsx` 删除顶栏重复入口与侧栏头像；增加状态行呼出、归位，保留推演台导航和快捷键。
- [x] 用 feature 自有 `bookSpiritCompanion.css` 和共享 `workbenchShell.css` 对齐原型纸墨尺寸、错落与动效；层级 160，兼容主题和减弱动效。
- [x] 执行针对性行为测试及浏览器检查，修正视口裁切和交互冲突。
- [x] 执行 `pnpm typecheck`、`pnpm lint`、`pnpm test:web`、`pnpm build`，记录真实结果并完成交付记录。

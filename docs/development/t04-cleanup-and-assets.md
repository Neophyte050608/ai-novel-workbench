# T04 场景残骸与首屏资源清理

执行基线为 `ab9663e5ad170c0e167ac1202f73f076bdba7b2a`。本次只清理闲置入口、迁移 Web 场景请求与类型，并优化原设计资源和 Vite 分包。

Web 场景请求与类型由 `features/scenes/{api,types}` 迁移到 `features/chapters/{sceneApi,sceneTypes}`。章节进度 API、场景后端 API、旧场景 URL / 存储导航转换、未保存保护和草稿流程保持原有契约。八处 Semi Form 类型使用 `shared/ui/forms/formTypes.ts`。

删除无消费者的场景 reorder / confirm / archive / restore 请求包装，以及 plan / version / summary / handoff 单项读取包装及其闲置 Detail 别名。保留仍在使用的 profile、列表、编辑、激活与摘要/交接生命周期接口。闲置 `useCharacterCompletion` 兼容包装删除，其全部业务测试转向正式入口 `useStoryEntityCompletion`；关系加载器保留，仅删除无消费者的过滤 helper 与其孤立测试，正式关系图与分页测试继续执行。

后端删除 `GET /api/generation-tasks/placeholder` 及其返回占位对象的方法、`PromptsService.getVersioningRule` 和 `AiDraftsService.listStoryCatalogs`。保留 `createSceneTask`、`auditReferences`、provider `generateText` / `generateGlobalText`，因为集成脚本、审计脚本和 hardening 测试仍使用它们。溯源查询和 T02 SSE / 终态发布代码保持原状。

原始插画保留用于美术维护，运行时不引用 full hero 或 companion。hero 从原始 1672×941 PNG 派生 900×507 与 1672×941 WebP，质量 92、method 6，保留原构图、色彩和源文件 alpha 模式；原文件为 RGB。empty 从原 512×512 优化 PNG 派生 WebP。尺寸描述、CSS 融合、布局、主题与 reduced-motion 保持原状。派生命令使用仓库外的 Pillow 工具环境，不添加项目依赖：

```python
hero.resize((900, 507), Image.Resampling.LANCZOS).save(path900, quality=92, method=6, exact=True)
hero.save(path1672, quality=92, method=6, exact=True)
empty.save(pathEmpty, quality=92, method=6, exact=True)
```

资源分别为 83,188B、204,570B 和 47,460B；portrait 283,786B、avatar 51,756B 均低于 300,000B。900w / 1672w srcSet 与 sizes 继续提供高分屏选择。删除已被替代的两个优化 PNG。Vite 输出 manifest 和 react / semi / pixi / vis chunks；共享 CommonJS helper 和 Babel runtime 放入 React chunk，避免 React 与 Semi 循环依赖造成初始化失败。

全量 typecheck、lint、build、Web 测试及 API specs 均通过。隔离 PostgreSQL 中的 generation-traceability、backend-hardening、reference-audit 脚本通过，浏览器检查使用隔离测试库和生产 dist。仓库外交付报告记录完整命令、资源清单、网络和截图。

真实可删集合不足原计划的 ≥2,200 行净减目标，因此本次不宣称完成该硬目标，最终签收由协调者按实测差距处理。

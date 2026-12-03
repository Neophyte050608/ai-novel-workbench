# 前端架构与样式整合方案

状态：用户已确认方向，已实施；具体批次与验收见 [实施计划](frontend-refactor-implementation-plan.md)。本文保留迁移前诊断，当前规则见 [ADR 0008](../adr/0008-frontend-style-ownership-and-feature-entries.md)。

基线：`bfa8b18`，2026-12-03 检查时工作区干净，`main` 与 `origin/main` 同步。

## 目标与边界

让前端的组件、会话、数据转换和样式各有明确归属，使后续页面修改能在本模块内完成，并保持当前纸墨原型效果和用户操作语义。

- 沿用 React、TypeScript、Semi Design、Vite 和当前依赖。
- 保留 `app → pages → features → shared` 分层、现有导航协调和未保存保护。
- 不改页面入口、工作台导航、创建或 AI 审阅流程。
- 不改后端 API contract、Prisma schema、数据库或 seed 数据。
- 不做 T13，不恢复 demo、fixture 切换或展示数据开关。
- 保留正式原型 `docs/design/prototypes/book-spirit-paper-ink`；实现和原型不能互相导入。
- 颜色继续使用 design tokens；不引入字体。
- `app.css` 保持不超过 900 行，同时检查全局规则归属，不能靠压缩行数绕过预算。

## 已验证的问题

以下是源代码证据，不代表全部页面行为或浏览器样式已经重新验证。

| 问题 | 证据 | 影响 |
| --- | --- | --- |
| 组合容器替其他领域加载样式 | `features/projects/workspace/ProjectWorkspace.tsx:1` 加载场景与实体 CSS | 模块独立渲染依赖上层的隐式样式副作用 |
| 全局主题承担业务页面样式 | `app/prototypeTheme.css` 包含书架、创建、规划、卷宗、AI 审阅和工作台规则 | 改一个页面可能影响其他页面，样式依赖导入次序 |
| CSS 文件名与实际职责不符 | `features/entities/entitySurfaces.css:16` 开始定义规划、章节、场景纸条、正文和摘要样式；`features/scenes/sceneWorkspace.css:3` 开始定义创建和 AI 页样式 | 无法根据目录判断规则的真正拥有者 |
| 基础规则与修正层重复叠加 | `.spirit-chapter-tab` 出现在 app、chapters、entities、scenes 四处；实体布局和 AI 审阅也分布在多份 CSS 中 | 视觉修改需要理解整条覆盖链 |
| 旧结构探测规则仍存在 | `sceneWorkspace.css:48` 使用 `div:not([class]):has(> .semi-card .semi-select)` 推断场景根节点，而当前页面已有 `.spirit-scene-studio` | DOM 细节成为隐式样式接口 |
| 通用函数形成领域反向依赖 | `scenes/useSceneWorkspace.ts:12` 从 `chapters/writingModels` 读取 `itemsFromResponse`；`shared/api/itemsFromResponse.ts` 已有同类函数 | 场景依赖章节内部模型，重复实现处理范围也不同 |
| 场景文件混合多种职责 | `scenes/SceneWorkspace.tsx` 共 693 行，包含字段配置、子资源读取与提交、表单、展示和纯转换函数 | 子资源行为难以单独理解和验证 |
| 章节组合容器仍管理大量读取状态 | `chapters/ChapterWorkspace.tsx` 共 594 行；已有四个编辑会话 Hook，但列表、详情、进度和选择协调仍在组件内 | 页面拼装和请求生命周期互相牵制 |
| 边界检查粒度过粗 | `scripts/check-architecture.mjs` 按 feature 对授权；当前检查通过 | 合法领域依赖不能保证只访问合法 API、类型和组件 |
| 部分测试绑定历史存放位置 | `bookSpiritUiContract.test.ts` 等读取固定 CSS 文件并匹配旧规则；`writingProgress.test.ts:48` 使用开发机绝对路径 | 合理迁移会触发无关失败，且测试可能只证明旧文本存在 |
| UI 规范与真实基线有差异 | `docs/development/ui-guidelines.md` 仍把 padding、间距写成固定旧值 | 新开发可能按旧规范重新引入视觉漂移 |

样式盘点：23 个 CSS 文件，按文本统计 1,313 个左花括号、158 处 `!important`；`app.css` 为 734 行。花括号数包含媒体查询和动画，不等于 CSS 选择器数量；这些指标用于记录迁移规模，不能单独衡量代码质量。不能把全部 `!important` 当成可删除规则，Semi 与 portal 的必要覆盖要逐项验证。

## 方案比较

| 方案 | 做法 | 代价与适用性 |
| --- | --- | --- |
| 分阶段整理职责，推荐 | 保留当前目录分层和普通 CSS，先迁移归属、合并覆盖，再拆领域会话与模型 | 每一批有独立验收点，可以对照当前视觉和行为验证 |
| 全面切换 CSS Modules 并同时重组组件 | 改 className、样式接口和大部分组件边界 | 迁移范围更大；仍需另行处理 Semi、portal 和共享样式；难以区分视觉回退来自哪一类变化 |

本轮推荐第一种。暂不引入新的状态库、路由方案、样式框架、全量 Query 迁移或页面懒加载；这些调整改变运行机制，应按具体收益另行设计。

## 目标职责

### 应用与页面

- `app`：应用入口、provider、主题接入、基础页面背景和应用 header。
- `pages`：组合书架、创建、工作台、设置入口及导航回调。
- `ProjectWorkspace`：项目内模块拼装、资源变更通知、跨模块导航回调。
- `ProjectWorkspace` 不替其他 feature 导入业务 CSS；每个模块入口加载自己必需的样式。

### 领域模块

- 模块组件组合领域视图，传入数据和回调。
- Hook 拥有列表和详情读取、请求作用域、保存状态、编辑会话与失效通知。
- 纯模型拥有字段转换、展示映射与进度判断，不依赖 React、DOM 或 UI 组件。
- API 文件保留当前传输封装，不改变返回值或错误语义。
- 跨领域访问只允许明确登记的 API、类型和模块入口；不得因为两个 feature 被允许互相引用就访问任意内部 Hook。
- 确有多个领域使用的无业务含义函数放入 `shared`。例如统一列表响应解析；不要将领域进度规则搬入 shared 来掩盖依赖。

章节和场景之间确有资源 API 与类型依赖，不能通过禁止全部相互引用解决；应区分正常资源调用和内部实现依赖。

### 样式归属

| 归属 | 内容 |
| --- | --- |
| `app/designTokens.css` | 语义色板、排版、间距、阴影、动效变量与 Semi token 映射 |
| `app/app.css` | reset、页面背景、应用 header 和内容容器 |
| `shared/ui` | 工作台壳、模块标题、通用表单网格、编辑对话框、纸页基础件、书灵与动效 |
| 独立共享 Semi 适配文件 | 跨模块表单、按钮和 portal 基础外观，不能包含领域页面选择器 |
| `features/*` | 本领域布局、纸条与纸页、列表、详情、响应式规则、领域特有 portal 样式 |

拟新增或收敛的文件：

- `shared/ui/semi/semiTheme.css`：当前跨页面 Semi 与 portal 适配。
- `shared/ui/workbench/formLayout.css`：当前共享表单网格和分组节奏。
- `shared/ui/book-spirit/bookSpiritPrimitives.css`：目前散落在 app 中的书灵共享组件规则。
- `features/projects/dossier/dossier.css`：卷宗目录、banner、阅读区域和卡片。
- 现有 shelf、create、AI folio、chapters、scenes、planning、entities、relationships、settings 样式分别接回自己的入口。

共享样式需要由自己的组件或明确入口加载，不能借助其他业务模块的 import 才生效。portal 样式必须以自身 class 或现有 body 主题规则定位，不能要求 `.book-spirit-app` 祖先存在。

## 第一阶段：样式归属与覆盖收敛

1. 在浏览器中记录当前代表页面的外观与布局尺寸，作为迁移基线。使用正常产品入口与持久化样本，不能引入展示开关。
2. 先整理应用壳、共享组件、Semi 和 portal 规则，再按领域迁移业务样式。每次迁移尽量保持原有级联结果，不把文件移动和视觉重设计混为一批。
3. chapters 和 scenes 优先：把 entities/scenes 文件里的章节规则归还 chapters，把创建和 AI 规则归还 projects。
4. 将字符名录、世界档案、通用实体样式按实际语义合并；保留明确的角色或实体类型变体以及必要断点。
5. 在归属稳定后合并同选择器重复声明，删除确认失效的旧布局、结构探测和修正层。不能仅凭文本搜索没有命中就删除动态 class、状态规则或 portal 样式。
6. `completion.css`、`prototypeTheme.css`、`businessLayout.css` 在内容全部迁移并验证后删除，避免继续以阶段名累积全局补丁。
7. 对迁移过的紧凑 CSS 使用可读的多行格式，不引入格式化依赖；预算检查同时关注实际规则归属。
8. 不使用主卡 `overflow:hidden` 或页面裁切掩盖宽度问题；场景纸条保持内部横向滚动，筛选允许换行。

阶段验收：

- 全局样式不再包含章节、规划、实体、书架、卷宗或 AI 页的业务布局规则。
- `ProjectWorkspace` 不再导入其他 feature 的 CSS。
- 每个已迁移模块可通过正常入口和直接挂载获得完整样式。
- 同一布局的默认、变体和断点规则能在本模块内找到。
- 当前底色、独立白色纸卡、220px 导航 rail、章节宽屏三列和正文纸页效果保持。
- 浅色、深色、窄屏、短窗口、长文本、长列表、纸条尾部和 AI/editor portal 均检查。
- `!important` 的每处保留有实际覆盖理由；不以数量清零作为完成条件。

## 第二阶段：领域组件与会话整理

1. 场景模块拆出字段配置、纯输入转换与子资源会话。`SceneChildSection` 保留视图职责，读取、保存、激活和错误恢复交给领域 Hook。
2. 章节模块将列表、详情、进度读取和选中协调收敛到内聚 Hook；保留现有正文、摘要、场景资源和 AI 草稿会话。
3. 不拆成大量只透传参数的 Hook；接口按列表、选择、编辑和动作组织，避免一个超长平铺返回值。
4. 统一通用列表解析到 `shared/api`，通过真实返回形式的契约测试证明兼容性，移除旧重复函数及其引用。
5. 将架构检查从 feature 对授权细化到实际 API、类型和组合入口；添加违规样例，证明检查会拒绝内部 Hook 和跨领域 CSS 依赖。
6. 修正测试中的开发机绝对路径。视觉契约不再要求历史 CSS 文件中存在某段声明；行为测试继续验证用户操作语义。
7. 将最终决策写入 ADR，并更新 `CLAUDE.md`、前端架构文档、UI 规范和任务状态。

阶段验收：

- 页面与模块根组件负责组合，领域请求和编辑会话可以单独测试。
- 项目/章节/场景切换时过期响应不能覆盖当前数据。
- 保存成功不能清除用户之后输入的新草稿；离开页面的未保存保护保持。
- 正文激活、摘要确认、AI 应用分别保持现有语义。
- 读取失败保留已知数据，并保留现有错误重试；正常状态不增加手动刷新。
- 架构检查同时有允许样例和拒绝样例，不能只证明当前仓库检查通过。

## 验证与交付

相关批次使用针对性行为测试、类型检查和 `git diff --check`；涉及页面样式时必须浏览器复查，不能用源码正则测试代替视觉验收。

阶段结束运行：

```sh
npx -y pnpm@9.15.0 test:web
npx -y pnpm@9.15.0 --filter @ai-novel/web lint
npx -y pnpm@9.15.0 typecheck
npx -y pnpm@9.15.0 build
git diff --check
```

每批记录改动的可见影响、行为验证和残余问题。过程截图与临时日志不加入正式提交；保留简短验收结论和可复用规范。正式原型和持久化样本不属于过程数据。

方案确认后已完成样式归属迁移、场景职责拆分、章节读取提取与边界检查。未改依赖、后端、数据库或正式原型。浏览器与自动验证结果记录在实施计划中。

# v7.2 灵光夹页 Phase 2 交付记录

日期：2026-12-08。依据用户的 Phase 2 规格和 [正式原型](../design/prototypes/book-spirit-paper-ink/README.md)，将较重 AI 生成与审阅迁移到共享宽幅夹页。

## 已实现

- `shared/ui/workbench/SpiritTracingSheet` 复用 Semi Modal 的焦点、Esc 和遮罩能力。宽度为 `min(980px, 86vw)`，纸张高度和上限为 `86vh`，居中偏上。雾纱使用宣纸 Token 与透明混色，支持昼读和夜读。
- 眉栏包含标题、语境、按需原文对照和收起动作。递笺条承载真实指令、来源摘要及生成/停止动作；数量、模式、字段选择和审稿参数仍归原业务组件所有。
- 默认单栏阅读；开启对照才显示并排原文。切换对照保持编辑组件和未保存输入挂载。小屏对照纵向排列。
- 生成与保存期间阻止误关闭。修改过的草稿通过纸内确认条保护；场景底部“稍后处理”也经过同一保护。卷宗继续使用原 `closeReview` 的未保存确认。
- 来源胶囊复用 `GenerationSources` 的真实资料与展开能力。现有接口未提供资料选择参数，因此没有伪造勾选能力或改变 Context Builder 请求。
- 夹页测量实际位置，并在 resize、尺寸变化及生成状态变化时向总线上报。同项目多夹页独立登记，关闭上层夹页后恢复下层状态。
- 案头书灵订阅强类型伴写状态，临时移动至夹页右下角，生成时呈执笔态。采纳沿用原 `happy` 活动反馈。关闭后回到作者原停靠位置，不把伴写位置写入 localStorage。
- 书灵层级为 160、夹页为 130；正常滑停为 360ms，减少动态效果时无过渡。小屏缩小书灵，底部预留安全区；伴写立绘不截获纸面按钮点击。

## 迁移范围

| 入口 | 保留的业务能力 |
| --- | --- |
| PlanningAiDialog | 排卷、拆章、单章计划补写；数量、逐卡修改、选中追加、反馈重拟、草稿保存与丢弃 |
| ChapterChapterAiDialog | 整章正文生成/润色/重写、目标字数、新版本及激活选择、章节摘要草稿提炼 |
| ChapterSceneAiDialog | 拆场、当前场景计划；人物/地点关联、卡片增删、计划激活、反馈重拟 |
| ChapterSceneBodyRecapDialog | 场景正文、摘要、交接；单份与批量采纳、范围选择、版本激活、正文后继续提炼 |
| ProjectDossier / ProjectProfileAiWorkspace | 现有卷宗弹窗审阅；字段采用/保留、原位修改、切换建议、保存/丢弃/应用、指定修改与重新构思 |

场景计划原文从已有 `selectedSceneProfile.currentPlan` 传入。新建书页面、普通新建/删除/关系编辑弹窗和 StoryPreparationWorkspace 未迁移。Live2D 加载器、目光跟随、歪头限制未修改。

## 验证

| 命令 | 真实结果 |
| --- | --- |
| `pnpm typecheck` | 退出 0；API 与 Web 通过 |
| `pnpm lint` | 退出 0；Web ESLint 0 warnings / 0 errors，Architecture checks passed |
| `pnpm test:web` | 退出 0；445 tests / 445 pass / 0 fail，24.67 秒 |
| `pnpm build` | 退出 0；API 与 Web 构建成功，Vite 4.30 秒 |

日志：`/tmp/novel-phase2-{typecheck,lint,test-web,build}-final.log`。`git diff --check` 通过。

AST 对比四类对话框共 48 处生成、预览、保存、丢弃及应用调用表达式，全部与阶段开始版本一致。没有改动 API、数据库 schema 或锁文件。

新增测试覆盖坐标 clamp、项目隔离、多个夹页关闭恢复、临时停靠与持久化偏好归位、原文对照保持编辑器身份、生成期间关闭保护、未保存确认和 resize/unmount。五种写作审阅分支的原文与编辑器测试通过；规划审阅测试验证编辑后的草稿先调用原有 PATCH，再以 `{ selectedIndexes: [0] }` 调用原有应用 POST。

构建仍有既有大于 500kB chunk 提示。测试日志有既有 Semi/React 的 `findDOMNode` 弃用提示；API lint 仍是仓库既有占位脚本，上表的静态 lint 分析覆盖 Web ESLint 和架构检查。

## 浏览器证据与限制

使用 Orca headless 浏览器访问真实本地应用和已有 PostgreSQL 数据库，没有创建测试小说、章节、seed 或迁移。

- 规划入口，1440×900：夹页约 980px 宽，纸面 774px 高；阅读区 655px，占 84.6%。书灵在右下角伴写，雾纱为宣纸色透明混合。Esc 收起后书灵恢复右下原停靠位置，localStorage 保持原值。
- 卷宗入口，1440×900：阅读区约 83.1%，沿用原字段选择和空态。无待审卷宗时不展示虚假结果。
- 卷宗入口，375×640：纸张与书灵在视口内，无横向溢出；书灵 84×104，底部取消按钮的 `elementFromPoint` 命中为 true。
- 夜读：实测系统 dark=true、应用主题 dark，夹页纸色为 `rgb(42, 39, 34)`。
- 减少动态效果：实测 reduce=true，Live2D 为 fallback，书灵 transitionDuration 为 `0s`。普通模式为 `0.36s`。

截图目录为 `/var/folders/4n/fs6lmwmx6mq9f20n1_c_27000000gn/T/orca-browser-screenshots/`：

| 内容 | 文件 |
| --- | --- |
| 昼读规划夹页 | `7f8497ec-1ecd-4dd4-afc4-d1f5b60891af-screenshot.png` |
| 夜读规划夹页 | `6ef98e9d-08e2-4fb5-b12f-8776681f713d-screenshot.png` |
| 减少动态效果 | `c01fed1c-d17b-42ea-9e0a-7d32784945f8-screenshot.png` |
| 窄屏卷宗夹页 | `a7a008a1-389f-49a2-9670-33ce5311b8ef-screenshot.png` |

当前数据库只有一部无章节小说，因此真实浏览器验证覆盖规划和卷宗入口；章节、场景与待审采纳的多状态通过组件/行为测试验证。没有发起真实模型生成或写入正史，不将这些测试等同于真实模型端到端验收。

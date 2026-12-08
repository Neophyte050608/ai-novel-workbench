# v7.2 拖放指读与划词微修 Phase 3 交付

日期：2026-12-08。依据 [实施计划](../superpowers/plans/2026-12-08-spirit-drag-to-act-phase3.md) 和正式 v7.2 原型，保持未提交 Phase 1/2 改动。

## 实现和边界

- `shared/book-spirit/bookSpiritDrop.ts` 定义项目身份、靶标种类、提示和命令 JSON 的 DOM 声明；命中辅助排除书灵自身，拒绝跨项目、断开节点、隐藏/忙碌靶标、无效载荷及被覆盖纸面。所有联动通过 `bookSpiritBus`，无跨领域业务 Hook/CSS 导入。
- 按住书灵移动超过 6px 后感应。松手再次解析实际落点；有效纸块派发一次真实命令并临时归边，夹页伴写继续遵守 Phase 2 的位置恢复规则，不写入访问纸块的位置。空白落点更新停靠偏好。取消拖动不触发业务动作，清除感应光晕。
- 卷宗字段命令由 `ProjectDossier` 校验可生成字段、编辑和建议会话后调用 `useDossierFieldSuggestion.generate`。原文保留，生成返回待审建议，采用仍需明确动作。
- 卷章规划的选中分卷参考区/章节详情分别声明拆章/章纲补写，打开现有 `PlanningAiDialog`。人物与地点概览卡片声明现有实体补全，复用补全面板的会话触发。忙碌或正在编辑时不可感应。
- 章节正文编辑器与当前场景正文阅读区接入 `SpiritSelectionSurface`。4–800 字选区浮出「请书灵润色这段」「按此段提炼摘要」；全文作为只读对照，片段作为作者要求传入真实正文或摘要接口。全文生成结果仍先保存候选草稿，无单句替换接口，也不自动激活或确认正史。
- 原生复制粘贴保持不变；选区清空、失焦、滚动、Escape 和页面卸载清除浮条。提交动作后忽略同一次残留选区事件，避免浮条穿过夹页。
- 四页顶部各有最多一个「请书灵…」主入口，规划旧重复入口移除；摘要、原位正文和待审相关微触发保留。
- 感应样式由 shared/ui 拥有，使用既有宣纸/墨色与限定 AI 语境的淡紫蓝金色 Token。没有修改 Live2D 运行时、目光跟随或头部角度限制；没有改造推演沙盘、后端、数据库 schema 或锁文件。

## Phase 4 靶标接入协议

业务纸块展开 `spiritDropAttributes(projectId, kind, label, command)` 返回的属性。命令订阅仍属于业务模块，shared 不执行保存、生成或确认正史。属性包括：

| 属性 | 用途 |
| --- | --- |
| `data-spirit-drop-target="true"` | 当前可用靶标 |
| `data-spirit-drop-project` | 当前项目身份 |
| `data-spirit-drop-kind` | 声明动作类别 |
| `data-spirit-drop-label` | 松手动作提示 |
| `data-spirit-drop-payload` | 现有总线命令 JSON |

已支持 `dossier-field`、`chapter-body`、`scene-body`、`planning-volume`、`planning-plan`、`entity`。新增沙盘纸牌种类应在 shared 校验中显式登记真实命令，不用 DOM 属性隐式执行任意代码。

## 实际验证

类型检查、lint、Web 全量测试和 API/Web 构建均从仓库根目录执行。最终 Web 452/452，0 fail，约 23.14 秒；Web ESLint 0 warnings/errors，架构检查通过；Vite 约 4.25 秒。日志保存在 `/tmp/novel-phase3-{typecheck,lint,test-web,build}-final.log`。Vite 仍提示大于 500kB 的 chunk；测试有既有 Semi/React 弃用及 act 提示，API lint 仍为原占位脚本。

新增测试验证项目隔离、载荷校验、遮挡面拒绝、有效松手只执行一次、取消拖动、停靠偏好保留、选区隐藏、要求预填、原文对照与无自动生成/采用。旧规划测试按新入口改为使用总线恢复排卷，保留勾选分卷的实际采用请求断言。

真实浏览器使用本地 API、已有 PostgreSQL 数据，不使用业务 mock：

- 在「拾星纪」卷宗拖到「一句话梗概」，实际出现感应提示并返回真实待审建议；原卷宗没有采用修改，随后该验收草稿通过真实 discard 操作清理。
- 为正文和规划 QA 建立独立临时项目、分卷、章纲及用户来源的章节版本；使用真实 API 保存并激活该临时版本。结束后项目已软删除，没有变更用户小说的正文或正史。
- 正文选区实际出现两动作；打开夹页后片段要求预填、原文对照可见、书灵伴写且浮条已消隐。没有触发正文/摘要新生成或采用。
- 规划纸块感应并打开真实补写夹页；停靠偏好保持不变。375×640 夹页无横向溢出，减弱动效状态下 Live2D 为 fallback。昼读/夜读均检查既有主题，平台 media 命令会重置其他 media 选项，因此以实测属性为准。
- Orca 鼠标命令在此宿主出现二倍坐标，已通过真实 PointerEvent 坐标记录定位；卷宗以校正后的真实鼠标拖动验收，规划补充使用页面 PointerEvent，选区使用真实 textarea 的 selectionRange/select 及控件 click。未将工具命中失败伪报为业务通过。

截图目录 `/var/folders/4n/fs6lmwmx6mq9f20n1_c_27000000gn/T/orca-browser-screenshots/`：

- `d0f8c532-3491-4ae2-8b4e-b8396f5feed9-screenshot.png`：卷宗拖动光晕与胶囊。
- `d9e5b3d4-7ea1-4870-a5d2-7d45aea1dedb-screenshot.png`：正文选区浮条。
- `0e6a32bc-5bd5-42e9-b30a-5d2df354ca24-screenshot.png`：修后片段夹页，浮条不再残留。
- `d3e9a9a4-de00-4d48-aba3-955ae52a95cd-screenshot.png`：窄屏夹页及静态书灵。
- `ae2ee7c1-9413-4621-84df-28c282e022fd-screenshot.png`：规划松手打开真实补写夹页。

限制：实体补全与场景链路复用既有行为测试及新协议/夹页测试，没有再次运行实体真实模型生成；没有声称验证了整场或整章新生成后的最终采用。章节划词摘要调用的是全文摘要能力，选中片段仅作为侧重点；未保存稿纸仍需遵守既有夹页关于服务端已保存正文的提示。

## 本轮审查修复

章节和场景夹页关闭、切换生成模式、切换章节及从草稿列表进入审阅时清空划词要求和原文对照，避免后续操作继承旧片段。`chapterWorkspaceBehavior.test.tsx` 增加关闭后恢复真实待审稿与摘要切换正文的回归测试。

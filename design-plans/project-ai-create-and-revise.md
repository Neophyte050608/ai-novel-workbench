# 区分 AI 构思新书与已有小说的卷宗修改

Written against: `4dc8f63`。用户已认可“已有小说默认只补全/修改指定内容，重新构思整本故事作为显式选项”的产品方向。本文细化交互和实施边界，尚未修改产品代码。

2026-12-04：用户已确认设计与 Prompt 契约，产品代码已实施，见 [交付记录](../docs/development/project-ai-intents-delivery-2026-12-04.md)。下文保留原设计；应用期间编辑锁定是实施时明确的会话保护选择。

## Evidence chain

- Surface：新建小说页的 AI 模式；小说卷宗内打开的 AI 弹窗。证据为用户提供的两张截图和下列运行路径。
- Problem：两个入口都要求输入小说创意、生成完整故事雏形和基础草案。已有小说看起来像再次开书；创建页也出现当前/建议对比和保留原文；空态、标题、操作重复。
- Design evidence：`docs/development/interaction-principles.md` 规定书架负责新建、工作台负责当前小说，以及 AI 流程先确认交互；`AGENT.md` 规定草稿审核后应用、极简审核动作、业务判断由后端负责；纸墨原型保持现有视觉身份。
- Owner：`ProjectCreatePage` → `ProjectProfileAiCreatePanel` → `ProjectProfileDraftReviewColumn`；`ProjectDossier` → `useProjectProfileDrafts` → `ProjectProfileAiWorkspace`。两条生成路径都调用 `ProjectProfileDraftGenerationService.buildMessages`。
- Runtime evidence：`ProjectProfileAiCreatePanel` 从已有小说工作区文件导入输入样式、参数、范围和审阅组件；两套容器样式位于 `createPaper.css` 与 `aiFolioPaper.css`。后端共用 Prompt 强制生成 compressedStory；`normalizeProjectProfileGenerationScopeIds` 强制包含它，范围仅作为自然语言重点。
- Uncertainty：本轮未启动浏览器复查；截图足以确认当前呈现问题，实现后需验证生成结果、窄屏、弹窗和长字段状态。工作区另有实体/地点等改动，本方案不得覆盖。
- Explicit exceptions：新建保持独立页面；卷宗修改保留居中弹窗，这是此前已确认的入口差异。

## Design decision

共用输入与审阅基础件、字段配置和视觉层；创建与修改保留独立流程控制、请求和最后提交动作。

“草稿”继续作为内部暂存与审核概念，用户侧用具体任务命名：新书方案、修改建议。不会因改名取消待审和应用边界。

### 新建小说：AI 构思新书

```text
新建小说                        [手动创建] [AI 构思]

故事想法、补充要求                新书方案
篇幅设置（可展开）                未生成：一处简短提示
类型与标签                       已生成：故事方向 + 基础档案
[生成新书方案]                   可编辑、选择采用
                                 [确认创建小说]
```

- 保留完整故事雏形与基础档案的初始生成能力；本轮不重新定义开书方法论。
- 新建审阅只展示方案，不显示“当前”“保留原文”或空白原文列。
- 有生成内容的字段默认采用，可编辑或取消采用；标题仍必须满足创建校验。
- 未生成时仅有一个空态，无选中数量、全部采用/跳过等无效工具栏；确认创建保留一个位置。
- 不再重复“同一份基础草案审查”“暂无基础草案”等标题。
- 最终创建仍经现有已审核字段映射和 Genre/Tag 选择，不让模型提供项目 ID 或控制状态。

### 已有小说：AI 补全 / 修改卷宗

```text
AI 补全 / 修改卷宗 · 当前书名                          [关闭]

这次想调整什么？                    修改建议
“缩短简介，突出悬疑感”              未生成：一处简短提示
                                    已生成：仅展示返回的相关字段
作用于：简介、主角简述……
[生成修改建议]                      当前内容 → 建议内容
                                    [采用建议 / 保留当前] [编辑]
更多操作：重新构思故事

待处理建议：3 份（紧凑切换）          [保存建议] [丢弃建议] [应用修改]
```

- 进入时保留当前小说资料，无“小说创意”或强制“完整故事雏形”步骤。
- 一项自然语言输入“这次想调整什么”，替代创意、补充要求、反馈三块同时铺开的表单。
- 指定字段选择来自现有档案字段，显示中文标签；空字段可预选，已有字段由用户明确选中。没有空字段且没有选择时提示选取内容，不猜测用户意图。
- 每次请求必须有可用的修改要求及非空字段集合。字段集合是实际允许更新的范围，不是“重点生成”。
- 返回的未变化字段可折叠，不把全部档案字段重新铺满审阅区。
- 篇幅只作为已有资料参与上下文；修改简介时不要求重新设置章节数和单章字数。选中篇幅相关字段才显示对应输入。
- 待处理建议保持持久化；默认使用紧凑切换/展开区，不常驻第三列空队列。
- 编辑、应用、丢弃仍是不同动作；保存建议不更新小说；关闭、切换建议与项目遵守现有未保存保护。
- 生成中继续输入不丢失；结果只属于发起请求时的项目、窗口会话和选定范围。
- 审阅区注明“以生成时的档案为参考”；本轮不增加完整历史版本/字段合并系统。

### 显式操作：重新构思故事

- 位于已有小说的“更多操作”，不作为默认模式。
- 明确说明将提出整本故事方向的替代方案，不改写现有章节、场景、人物或世界实体。
- 本轮作用于现有 Project.mainPlot，展示“当前故事主线 / 新故事方案”的比较；用户可手动另选相关档案字段。
- 仍先保存待处理建议，用户应用才修改所选档案。
- 返回正式字段 mainPlot，不同时让 compressedStory 与 mainPlot 竞争写入同一个目标。
- 不新增新书项目，不把重构建议自动升级为章节规划或正文生成。

## Approaches

| 方案 | 取舍 | 结论 |
| --- | --- | --- |
| 明确两种任务，共用必要基础组件 | 后端意图不同，审阅表现不同；视觉和字段基础复用 | 采用，符合用户认可方向 |
| 只改文案和统一 CSS | 改动较少，但已有书仍被强制重新构思整本故事 | 不采用 |
| 所有流程合为一个大组件/通用 AI 工作台 | 容器看似统一，创建、修改、队列和状态会依赖大量条件 | 不采用 |

## Reuse

- `shared/ui/workbench/EditorDialog.tsx` 的 reading 尺寸：已有小说修改继续使用居中窗口；新建保留独立页。
- `SpiritLightCard`、`SpiritSealTag`、`SpiritStamp` 与现有纸墨 token。书灵装饰保持小体量，不替代任务标题或占据主要输入空间。
- `projectProfileDraftReview.ts` 的字段定义、合法值处理与选择结果映射。
- 既有 create/apply/discard/save API 和领域服务；当前 `useProjectProfileDrafts` 的项目、窗口、编辑修订与过期响应保护。
- 将现有共享输入、审阅和样式迁至 `features/projects/profile-ai/`；不引入跨领域通用 AI 框架。
- Exemplar：现有章节和实体的 EditorDialog 使用方式；卷宗保留 paper/canvas 层级与正文阅读风格。

## Changes

1. `apps/web/src/features/projects/create/ProjectCreatePage.tsx`、`ProjectProfileAiCreatePanel.tsx`
   - Change：入口/按钮使用新书方案文案；创建审阅不依赖伪造的 emptyProject 来显示空白原文；只展示方案和采用状态。
   - Preserve：手动创建、标题校验、类型标签、已审核字段不丢失、生成中状态和失败重试。
   - Verify：确认创建只写采用字段，不生成第二个重复提交入口。

2. `apps/web/src/features/projects/dossier/ProjectDossier.tsx`、`useProjectProfileDrafts.ts`
   - Change：默认调整意图和指定字段；显式重新构思入口；紧凑建议切换；复用 EditorDialog。
   - Preserve：持久化建议、保存/应用/丢弃、close/select 未保存保护、项目切换与旧响应隔离。
   - Verify：只改简介时不出现开书表单，不修改其他档案；建议失败仍保留原书和待处理内容。

3. `apps/web/src/features/projects/ProjectProfileAiWorkspace.tsx`、新 `profile-ai/` 子目录
   - Change：迁出共享字段/输入/审阅基础件，提供 create 与 revise 明确变体；方案字段共用渲染，创建无原文列、修改有差异列。
   - Change：移除共用组件中的硬编码“基础草案”“先审完整故事”，文案由两种任务的配置定义。
   - Preserve：编辑、合法字段过滤、长文本滚动、实际值为 0/null 的处理与纸墨身份。
   - Verify：两处都通过同一基础件，业务状态依然各有所属 Hook。

4. `create/createPaper.css`、`aiFolioPaper.css`、新 `profile-ai/profileAi.css`
   - Change：共用卡片、输入、字段、工具栏、空态与响应式样式由 profileAi.css 拥有；页面和弹窗各保留容器尺寸差异。
   - Change：清理已失效或被同条件后续规则覆盖的阶段样式，避免多层 !important 继续补丁叠加。
   - Preserve：当前字体、主题 token、reduced-motion、长文本阅读和移动端布局。
   - Verify：创建页不从修改工作区导入 CSSProperties，统一基础件不会靠另一个入口的 CSS 副作用工作。

5. `apps/web/src/features/ai-drafts/types.ts`、`api.ts` 与后端项目档案生成 DTO/Service
   - Change：拆分新建候选请求和已有小说请求的类型。
   - 已有小说请求明确使用 `intent: revise | reimagine`、`instruction` 和 `fieldKeys`；fieldKeys 仅允许现有可修改 Project 档案字段。不给客户端传项目 ID 替代 URL 范围。
   - 默认 intent 为 revise；不允许字段集合为空；对 reimagine 的主线目标显式定义。
   - 编辑当前建议后反馈生成时，传已审核的候选内容作为参考，不只传草稿 ID 读取旧服务器内容；服务校验目标项目和允许字段。
   - Preserve：新建候选不先创建 Project；已有小说结果仍是 pending GeneratedDraft，应用走现有领域事务。
   - Verify：生成仅返回选中字段，模型额外输出受控字段拒绝/过滤后不能进草稿或应用。
   - 兼容：已有项目档案草稿继续可查看/保存/应用。原有 compressedStory 映射仅用于旧数据和新建；不在 revise 中自动映射到 mainPlot。
   - 旧已有书请求若无新字段，不可静默回到完整故事生成；同步更新仓库调用并提供明确输入错误。

6. `apps/api/src/modules/ai-drafts/project-profile-draft-generation.service.ts` 与 Prompt 文档/资源
   - Change：create / revise / reimagine 具有明确输入、输出、Prompt 分支；revise 以当前内容为参考并禁止未选字段。
   - Change：修改生成前就限制输出范围，解析后再次做字段交集和类型校验，不能只依赖自然语言要求。
   - Change：Prompt 改动配套版本与输入/输出说明；使用既有 prompt-spec 或 docs/prompts 入口管理文本，不扩散新 Prompt 至业务服务。
   - Scope：本轮不借界面调整顺带迁移全部项目档案请求到 A1 通用任务；新建目前没有 projectId，通用审计整合属于独立设计。
   - Verify：真实构造的 Provider 请求不要求 revise 生成 compressedStory；reimagine 只产生所选档案建议。

## Scope

- Inherit：新建页 AI 模式、卷宗内 AI 修改、共享档案字段审阅、对应项目档案生成接口。
- Verify：手动创建、卷宗人工编辑、现有待处理草稿与应用、字段选择、反馈生成、主题与弹窗。
- Exclude：章节/场景生成、记忆、规划、新导航、外键/数据库迁移、全站视觉改造。
- 工作区其他实体/地点改动不属于本方案；实施时读取最新文件，不覆盖他人修改。

## Validation

- Product：新书生成→编辑/采用→创建；已有书选简介→生成→原文对比→应用；重构故事→审阅主线→应用，均符合其命名。
- Product：默认 revise 输出不含完整故事、未选字段、ID或正史状态；模型额外字段不会生效；生成失败不修改现有数据。
- Interface：空态、生成中、错误、短/长字段、单份/多份待处理建议、375px 窄屏、1280px 与1600px、深浅主题、关闭/重开窗口和切换项目。
- System：共享组件/样式有唯一归属；创建与修改变体清楚；无两套参数/字段/CSS 复制，不增加通用 AI 平台。
- Repository：新增 UI 行为测试和后端 Prompt/字段范围测试先失败后通过。
- `pnpm test:web` → 全部通过。
- `cd apps/api && pnpm exec tsx --test src/modules/**/*.spec.ts` → 全部通过。
- `pnpm typecheck`、`pnpm build`、`pnpm --filter @ai-novel/web lint`、`git diff --check` → 通过，记录已有 warning。
- 浏览器检查必须用真实产品入口；视觉契约测试不能替代截图检查。付费模型验证在具体配置/测试小说明确后独立执行，Mock 能验证行为但不能证明生成质量。

## Stop conditions

- 具体操作扩大到重写正式章节、批量资产或新故事模型时，先重新说明范围。
- 若需要迁移 compressedStory 为独立永久资产，不用新自由 JSON 字段绕过设计，另列数据模型任务。
- 如果 EditorDialog reading 无法满足已选布局，先验证瓶颈，不再新增独立 Modal 样式壳。

## Design documentation

实现并验收后同步 `docs/development/interaction-principles.md`、`docs/modules/projects.md`、`docs/modules/ai-drafts.md`、Prompt 版本说明及任务/进度文档，记录 create / revise / reimagine 语义、范围约束与共享组件归属。

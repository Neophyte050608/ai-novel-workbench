# 创作闭环收口开发计划与任务单（2026-12-13）

> 状态：**已完成并合入 `main`（2026-12-13）**。本文件留作本轮收口的验收索引；后续写作质量与记忆演进见 [task-breakdown.md](task-breakdown.md)。
> 定位：面向现阶段「先把已有主流程彻底闭环」的可执行任务清单。覆盖 3 条收口主线、共 **14 个独立小粒度 Task**，适合逐个派发给轻量/弱模型或协作 Agent 实施并按命令验收。
> 暂不包含：导入/导出（TXT/MD/DOCX/EPUB）、M3 长期记忆册（`MemoryRecord`）、M4 连续性审查、BullMQ 队列化、多 Provider 适配器扩展。

---

## 0. 全局硬性约束（所有 Task 必须遵守）

1. **零数据库迁移**：本计划全部 14 个 Task 均复用现有 `apps/api/prisma/schema.prisma` 表与字段，**禁止**修改 `schema.prisma` 或新增 migration。
2. **禁止过度设计**：
   - 不新建抽象框架、不新建独立微服务/独立 Controller、不引入新第三方 npm 依赖。
   - UI 改动复用已验收的 `PlanningAiDialog` / `SpiritTracingSheet` / `AiWorkflowSheet` 模式；世界资产复用 `generateStoryEntities` 与 `StoryEntityCompletionPanel`；Stale 判定复用现有 `currentVersionId` 与 `sceneVersionId` / `chapterVersionId`。
3. **草稿先审后用铁律**：AI 输出只能写入 `GeneratedDraft`，应用后新建的实体与摘要一律保持 `canonStatus: 'draft'`，绝不自动确认正史（`confirmed`），也不在改正文时静默覆盖或降级作者已确认的正史记录。
4. **前端架构边界**：遵守 [ADR 0008](../adr/0008-frontend-style-ownership-and-feature-entries.md) 与 [interaction-principles.md §9](interaction-principles.md)，禁止跨 feature 导入 CSS，禁止恢复 `SideSheet` / `Drawer`，必须通过 `pnpm lint`（含 `apps/web/scripts/check-architecture.mjs`）。
5. **单次单任务**：每次只执行 1 个 Task，严禁顺手重构无关文件；未运行完该 Task 的验收命令前不得宣称完成。

---

## 1. 总进度表与依赖关系

```text
Track A（UI 排版 6 条规范 v2，纯前端，4 个任务完全独立，可任意并行）
  [x] A1  ChapterSceneAiDialog（拆场景 & 场景计划）
  [x] A2  ChapterChapterAiDialog（章节正文 & 章节摘要）
  [x] A3  ChapterSceneBodyRecapDialog（场景正文 & 摘要/交接）
  [x] A4  ProjectDossier & DossierFieldEditor（小说卷宗）

Track B（版本与前情 Stale 过期联动，零迁移）
  [x] B1  shared-types 纯函数 + 后端 Scene/Chapter Profile & Progress 派生字段
       ├── [x] B2  前端 writingModels 进度告警与场景卡灯笼联动
       ├── [x] B3  场景/章节摘要与交接面板过期提示条 + 一键刷新
       └── [x] B4  ContextBuilder 标记过期前情 + GenerationSources 轻提示

Track C（世界资产 AI 筹备扩展：势力/物种/规则/能力/道具，零迁移）
  [x] C1  shared-types 建立 7 类资产字段与元数据统一注册表
       ├── [x] C2  ContextBuilder 扩展 5 类资产预览与补全目标加载 ──┐
       └── [x] C4  AiDraftsService 扩展 5 类资产审阅与事务应用 ────┼──▶ [x] C3 Generation Service / Prompt / Parser
                                                                   │
                                                                   ├──▶ [x] C5 前端书灵推演台接入 5 类资产
                                                                   └──▶ [x] C6 5 个实体档案页接入补全与跳转入口
```

**推荐执行顺序**：`Track A`（可并行）→ `Track B`（B1 → B2/B3/B4 并行）→ `Track C`（C1 → C2/C4 并行 → C3 → C5 → C6）。

---

## 2. Track A：UI 排版 6 条规范统一（v2）

> **统一视觉与交互标杆**：
> - 规范条款：[docs/development/interaction-principles.md §9](interaction-principles.md)
> - 已验收参考实现：
>   - `apps/web/src/features/planning/PlanningAiDialog.tsx`
>   - `apps/web/src/features/planning/planningTracingSheet.css`
>   - `apps/web/src/shared/ui/workbench/spiritTracingSheet.css`
>   - `apps/web/test/spiritTracingSheet.test.tsx`

---

### Task A1：`ChapterSceneAiDialog`（拆场景 & 场景计划夹页）按 6 条规范改造

- **依赖**：无
- **目标**：消除 `chapter_scenes`（拆场景）纵向瀑布流堆叠、消除 `TextArea` 内滚、移除底部重复反馈框，使顶栏/中部/底栏职责唯一。
- **改动文件**：
  - `apps/web/src/features/chapters/ChapterSceneAiDialog.tsx`
  - `apps/web/src/features/chapters/chapterWorkspace.css`
  - `apps/web/test/chapterWorkspaceBehavior.test.tsx`（或新增/更新场景夹页测试于 `apps/web/test/spiritTracingSheet.test.tsx`）
- **具体做法**：
  1. **拆场景索引与单条聚焦（规范 2、3）**：
     - 参考 `PlanningAiDialog.tsx` 的多条目审阅布局，在 `isBreakdown` 审阅态顶部增加「场景索引条」（每项显示勾选框、`第 N 场` 序号与标题，点击切换当前聚焦条目，保留「补加一场」按钮）以及「总览阅读 / 逐条细修」视图切换。
     - 聚焦模式下中部只渲染当前选中场景的宣纸编辑区（删除原有的全量卡片垂直堆叠）；总览模式下只读展示全部候选场景标题、POV/地点、目标与大纲，点击某条可切回细修。
  2. **消除滚中滚（规范 1）**：
     - 将 `ChapterSceneAiDialog.tsx` 中所有 `TextArea` 的 `autosize={{ minRows: ..., maxRows: ... }}` 去掉 `maxRows`，改为 `autosize={{ minRows: 2 }}`（大纲 `minRows: 4`）使其自然撑开，交由 `.spirit-tracing-sheet__reading` 单轴滚动。
  3. **单一反馈入口（规范 4）**：
     - 删除审阅区底部 `.spirit-scene-ai-feedback-box`（重复的「不满意？写下修改意见…」输入框与按钮），统一使用 `ribbonSlot` 顶栏的 `AiInstructionInput` 与「按批注重拟」按钮。
  4. 保持现有 `ChapterSceneAiDialogProps`、API 调用、草稿脏检查、保存/丢弃/应用行为完全兼容。
- **不要做什么**：
  - 不要修改 `AiWorkflowSheet.tsx`、`SpiritTracingSheet.tsx` 的公共 Props 契约。
  - 不要修改后端接口或流式预览数据结构。
- **验收命令与标准**：
  - `pnpm test:web` 全绿（新增断言：拆场景审阅包含索引切换、无底部重复反馈框）
  - `pnpm lint && pnpm typecheck` 全绿

---

### Task A2：`ChapterChapterAiDialog`（章节正文 & 章节摘要夹页）按 6 条规范改造

- **依赖**：无
- **目标**：收口章节正文与章节摘要夹页的滚动轴与操作入口，消除重复反馈框与重复触发按钮。
- **改动文件**：
  - `apps/web/src/features/chapters/ChapterChapterAiDialog.tsx`
  - `apps/web/src/features/chapters/chapterWorkspace.css`
  - `apps/web/test/chapterWorkspaceBehavior.test.tsx`（或 `apps/web/test/spiritTracingSheet.test.tsx`）
- **具体做法**：
  1. **单一反馈入口（规范 4）**：
     - 删除 `inReview` 分支底部的 `.spirit-scene-ai-feedback-box`（第 222–224 行附近），反馈重生成统一走 `ribbonSlot` 顶栏。
     - 起草配置区（非审阅态）保留处理方式单选卡与目标字数设置，去掉底部与顶栏重复的主生成按钮（统一由顶栏「请书灵落笔 / 开始提炼章节摘要」触发，仅保留「返回已有待审草案」的辅助链接）。
  2. **消除滚中滚（规范 1）**：
     - 章节摘要审阅中的 `summary`、`keyEvents`、`characterChanges`、`newFacts` 四个 `TextArea` 去掉 `maxRows` 限制，改为 `autosize={{ minRows: 3 }}`（摘要 `minRows: 4`）。
     - 章节正文审阅的 `<textarea className="spirit-scene-ai-prose-textarea">` 改为随内容自然撑开（可用 Semi `TextArea` 的 `autosize={{ minRows: 14 }}` 或移除固定 `max-height` / 内部滚动条），确保与对照原稿并排阅读时无局部小滚动框。
  3. 保持「采纳章节正文后引导顺手 AI 提炼本章摘要」的 `justApplied` 卡片与所有 `props` 契约不变。
- **不要做什么**：
  - 不要引入 Diff 算法库或重构正文编辑器。
  - 不要改动 `startChapterVersionStream` / `startChapterSummaryStream` 入参。
- **验收命令与标准**：
  - `pnpm test:web && pnpm lint && pnpm typecheck` 全绿

---

### Task A3：`ChapterSceneBodyRecapDialog`（场景正文 & 摘要/交接夹页）按 6 条规范改造

- **依赖**：无
- **目标**：消除双份提炼（摘要 + 交接）长表单上下堆叠、消除 `TextArea` 内滚与底部重复反馈框。
- **改动文件**：
  - `apps/web/src/features/chapters/ChapterSceneBodyRecapDialog.tsx`
  - `apps/web/src/features/chapters/chapterWorkspace.css`
  - `apps/web/test/chapterWorkspaceBehavior.test.tsx`（或 `apps/web/test/spiritTracingSheet.test.tsx`）
- **具体做法**：
  1. **单一反馈入口（规范 4）**：
     - 删除审阅态底部重复的 `.spirit-scene-ai-feedback-box`，反馈重写/重新提炼统一通过 `ribbonSlot` 触发。
  2. **双份提炼建索引切换（规范 2、3）**：
     - 在 `scene_recap` 审阅态下，若同时存在 `recapDrafts.summary` 与 `recapDrafts.handoff`，在顶部提供轻量切换条：`场景摘要` / `下一场交接` / `双栏总览`，默认聚焦展示当前选中项，不再将两套多字段表单纵向长瀑布堆叠。
     - 当只存在单份草稿（仅摘要或仅交接）时直接展示该份表单，不显示多余切换条。
  3. **消除滚中滚（规范 1）**：
     - 移除场景正文、摘要、交接中所有 `TextArea` 的 `maxRows` 限制与固定高度内滚，改为 `autosize` 自然撑开。
  4. 保留单份保存/丢弃、全部采纳为草稿，以及「写入正文后引导提炼摘要与交接」的 `justApplied` 衔接卡。
- **不要做什么**：
  - 不要改动后端双草稿应用流程或 `SceneRecapScope` 类型定义。
- **验收命令与标准**：
  - `pnpm test:web && pnpm lint && pnpm typecheck` 全绿

---

### Task A4：`ProjectDossier`（小说卷宗）与 `DossierFieldEditor` 纸感收口

- **依赖**：无
- **目标**：消除卷宗长字段单字段编辑内滚，收敛阅读态行内操作视觉噪音，补齐「短字段不挂 AI 按钮」回归测试。
- **改动文件**：
  - `apps/web/src/features/projects/dossier/DossierFieldEditor.tsx`
  - `apps/web/src/features/projects/dossier/ProjectDossier.tsx`
  - `apps/web/src/features/projects/dossier/dossier.css`
  - `apps/web/test/dossierInlineBehavior.test.tsx`
- **具体做法**：
  1. **消除滚中滚（规范 1）**：
     - `DossierFieldEditor.tsx` 第 21 行 `TextArea` 去掉 `maxRows: 12`，改为 `autosize={{ minRows: 3 }}`。
     - `ProjectDossier.tsx` 中整页执笔态 `ProjectDossierFields` 的 `Form.TextArea`（第 94 行）同样去掉 `maxRows: 8`，改为 `autosize={{ minRows: 3 }}`。
  2. **阅读优先与轻操作显隐（规范 2、6）**：
     - 复核 `dossier.css` 中 `.spirit-dossier-field-actions` 样式：桌面宽屏下默认低对比度隐藏/半透明，hover 或 `:focus-within` 时清晰浮现；触屏/窄屏媒体查询下保持常显可点击。
  3. **回归测试（规范 6）**：
     - 在 `apps/web/test/dossierInlineBehavior.test.tsx` 中补断言：验证短字段（如 `title`、`subtitle`、`estimatedChapters`、`wordsPerChapter`、`tone`、`pov`）不会渲染 `✦ 润色` / `✦ 补写` 按钮，只有长文本叙事字段渲染。
- **不要做什么**：
  - 不要重做 `DossierToc`、目录吸顶逻辑或 `useDossierEditor` 保存流程。
- **验收命令与标准**：
  - `pnpm --filter @ai-novel/web exec tsx --test test/dossierInlineBehavior.test.tsx test/dossierDensity.test.ts`
  - `pnpm test:web && pnpm lint && pnpm typecheck` 全绿

---

## 3. Track B：版本与前情联动（Stale 过期检测与引导刷新）

> **设计原理（零迁移）**：
> - `SceneVersion` 和 `ChapterVersion` 每次修改保存都会新建版本并更新 `Scene.currentVersionId` / `Chapter.currentVersionId`。
> - `SceneSummary.sceneVersionId`、`SceneHandoff.sceneVersionId`、`ChapterSummary.chapterVersionId` 已记录其生成/确认时对应的正文版本。
> - 因此只需用统一纯函数比对版本 ID（历史数据未填版本 ID 时回退比较 `currentVersion.createdAt > record.updatedAt`），即可在服务端和前端一致判定是否过期，**无需改表**。

---

### Task B1：共享 Stale 判定纯函数 + 后端 `SceneProfile` / `ChapterProfile` / `ChapterProgress` 派生字段

- **依赖**：无
- **目标**：在 `@ai-novel/shared-types` 提供唯一 Stale 判定函数，并由后端 `ScenesService` 与 `ChaptersService` 统一返回过期标记。
- **改动文件**：
  - `packages/shared-types/src/writing.ts`
  - `packages/shared-types/src/index.ts`
  - `apps/api/src/modules/scenes/scenes.service.ts`
  - `apps/api/src/modules/chapters/chapters.service.ts`
  - `apps/api/src/modules/scenes/scenes.service.spec.ts`
  - `apps/api/src/modules/chapters/chapters.service.spec.ts`
- **具体做法**：
  1. 在 `packages/shared-types/src/writing.ts` 新增并从 `index.ts` 导出纯函数：
     ```ts
     export function isDerivedRecordStale(
       record: { versionId?: string | null; updatedAt?: string | Date | null } | null | undefined,
       currentVersion: { id: string; createdAt?: string | Date | null } | null | undefined,
     ): boolean
     ```
     判定规则：
     - `!record || !currentVersion` → `false`；
     - `record.versionId` 非空字符串 → `record.versionId !== currentVersion.id`；
     - `record.versionId` 为空且两端时间有效 → `Date.parse(currentVersion.createdAt) > Date.parse(record.updatedAt)`；其余情况 → `false`。
  2. 扩展 `packages/shared-types/src/writing.ts` 类型（均为可选字段保持向后兼容）：
     - `SceneProfile` 增加 `summaryStale?: boolean; handoffStale?: boolean;`
     - `ChapterProfile` 增加 `latestConfirmedSummary?: ChapterSummary<TDate> | null; summaryStale?: boolean;`
     - `ChapterProgressSceneItem` 增加 `isSummaryStale?: boolean; isHandoffStale?: boolean;`
     - `ChapterProgressItem` 增加 `isSummaryStale?: boolean;`
  3. `scenes.service.ts` 的 `getProfile`：使用 `isDerivedRecordStale` 计算 `summaryStale`（对比 `latestSummary` 与 `currentVersion`）和 `handoffStale`（对比 `latestHandoff` 与 `currentVersion`）并在返回对象中附带；`buildReadiness` 中若过期可追加温和 warning 文案（不把已确认状态改成未确认）。
  4. `chapters.service.ts`：
     - `getProfile`：保留 `currentSummary`（精确匹配 `currentVersionId` 的已确认摘要）不变；新增 `latestConfirmedSummary`（最新一条 `confirmed` 摘要）与 `summaryStale = isDerivedRecordStale({ versionId: latestConfirmedSummary?.chapterVersionId, updatedAt: latestConfirmedSummary?.updatedAt }, currentVersion)`。
     - `getProgress`：查出每章/每场最新一条 `confirmed` 摘要/交接的 `versionId` 与 `updatedAt`，以及当前版本的 `id` 与 `createdAt`，填入 `isSummaryStale` / `isHandoffStale`（保持现有 `hasConfirmedSummary` / `hasConfirmedHandoff` 语义不变）。
  5. 补单元测试覆盖：
     - 初始版本确认摘要/交接后 `stale === false`；
     - 编辑/新建并激活新正文版本或切换回旧版本后 `stale === true`；
     - 基于新版本确认新摘要后 `stale === false`；
     - 历史摘要无 `versionId` 时按时间戳正确回退判定。
- **不要做什么**：
  - 不要修改 Prisma schema。
  - 不要在编辑正文时自动把 `confirmed` 摘要/交接改回 `draft`。
- **验收命令与标准**：
  - `pnpm --filter @ai-novel/shared-types build`
  - `(cd apps/api && pnpm exec tsx --test "src/modules/scenes/*.spec.ts" "src/modules/chapters/*.spec.ts")`
  - `pnpm typecheck`

---

### Task B2：前端 `writingModels` 进度告警与场景卡片过期态联动

- **依赖**：Task B1
- **目标**：章节工作台的顶部进度提醒与场景卡片灯笼实时反映「摘要/交接落后于当前正文」，点击告警可直达对应面板。
- **改动文件**：
  - `apps/web/src/features/chapters/writingModels.ts`
  - `apps/web/src/features/chapters/ChapterFlowPanel.tsx`（仅改动 `SceneCard`）
  - `apps/web/test/writingProgress.test.ts`
- **具体做法**：
  1. `writingModels.ts`：
     - `buildSceneProgress`：遍历 `scenes` 时，若 `profile.summaryStale` 为 `true`，追加 `softWarnings`：`{ key: \`${scene.id}:summary-stale\`, sceneId: scene.id, target: 'summary', message: \`#${scene.orderIndex} ${title}：摘要落后于当前正文\` }`；若 `profile.handoffStale` 为 `true`，追加对应 `handoff-stale` 提醒。增加可选参数 `chapterSummaryStale?: boolean`（为 `true` 且已有章节摘要时，追加 `chapter-summary-stale` 提醒，指向 `'summaries'`）。
     - `buildSceneProgressFromSummary`：同步消费 `ChapterProgressItem` 中的 `scene.isSummaryStale`、`scene.isHandoffStale` 与章节级 `item.isSummaryStale`。
  2. `ChapterFlowPanel.tsx` 的 `SceneCard`：
     - 读取 `profile?.summaryStale` 与 `profile?.handoffStale`；
     - 当 `hasSummary && summaryStale` 时，摘要灯笼改为 `state="draft"`、`label="摘要待更新"`；交接同理 `label="交接待更新"`；
     - 卡片 `slipStatus` 在有过期项时降为 `'is-draft'`（不再显示完全收束绿态）。
  3. 在 `apps/web/test/writingProgress.test.ts` 中补单测覆盖场景级和章节级 stale 告警生成。
- **不要做什么**：
  - 不要更改现有 5 个 `sceneFilter` 枚举值（`all | blocked | no-body | no-summary | no-handoff`）。
  - 不要在本任务改动摘要/交接详情面板内部 UI（留给 Task B3）。
- **验收命令与标准**：
  - `pnpm --filter @ai-novel/web exec tsx --test test/writingProgress.test.ts`
  - `pnpm test:web && pnpm typecheck`

---

### Task B3：场景与章节摘要/交接面板增加「过期提示条 + 一键刷新」

- **依赖**：Task B1（可与 B2、B4 并行）
- **目标**：作者打开过期场景摘要、场景交接或章节摘要面板时，清楚看到“基于旧版正文”，并能一键触发 AI 重新提炼或规则重汇总。
- **改动文件**：
  - `apps/web/src/features/chapters/ChapterFlowPanel.tsx`（`SceneSummaryPanel` & `SceneHandoffPanel`）
  - `apps/web/src/features/chapters/ChapterSummaryPanel.tsx`
  - `apps/web/src/features/chapters/ChapterWorkspace.tsx`（透传 `currentVersionId`、`summaryStale`、`handoffStale` 及给 `buildSceneProgress` 传 `chapterSummaryStale`）
  - `apps/web/test/chapterWorkspaceBehavior.test.tsx`
- **具体做法**：
  1. `SceneSummaryPanel` 与 `SceneHandoffPanel` 新增 props：`currentVersionId?: string | null`、`stale?: boolean`。
     - 当 `stale` 为 `true` 时，在列表上方渲染一条克制的纸面提醒条（复用现有 `.paper-card--inset` / `SpiritSealTag tone="gold"`），文案说明「当前正文已更新，已确认摘要/交接基于旧版本」，并放置按钮：**「AI 重新提炼」**（调用现有 `onAiGenerate`）和 **「编辑当前记录」**（调用现有 `onEdit`）。
     - 每条卡片若 `item.sceneVersionId && currentVersionId && item.sceneVersionId !== currentVersionId`，显示轻量 `SpiritSealTag tone="gold"`「基于旧版正文」。
  2. `ChapterSummaryPanel` 新增 prop：`summaryStale?: boolean`。
     - 当 `summaryStale` 为 `true` 时，在列表上方显示过期提示条，提供 **「AI 重新提炼」**（调用 `onOpenSummaryAi`）与 **「重新从场景汇总」**（调用 `onRollup`）。
     - 若某条摘要的 `chapterVersionId` 与 `currentVersionId` 不一致，保留版本号标注并补充「旧版」语意提示。
  3. 补前端行为测试验证：过期时显示提示条、点击「AI 重新提炼」/「重新从场景汇总」触发正确回调；未过期时不显示提示条。
- **不要做什么**：
  - 不要新增后端端点；不要自动发起静默 AI 调用。
- **验收命令与标准**：
  - `pnpm test:web && pnpm lint && pnpm typecheck`

---

### Task B4：`ContextBuilder` 标记引入的过期前情 + `GenerationSources` 只读提醒

- **依赖**：Task B1（可与 B2、B3 并行）
- **目标**：在准备生成下一场/下一章时，如果上下文带入了落后于正文版本的旧摘要/旧交接，在「本次参考资料」里温和提示作者核对。
- **改动文件**：
  - `apps/api/src/modules/context-builder/context-builder.service.ts`
  - `apps/api/src/modules/context-builder/context-builder.service.spec.ts`
  - `apps/web/src/shared/ui/workbench/generationDisplay.ts`
  - `apps/web/src/shared/ui/workbench/GenerationSources.tsx`
  - `apps/web/src/features/chapters/sceneGenerationModel.ts`（确保 `buildSceneGenerationSources` 透传 `stale`）
  - `apps/web/test/generationDisplay.test.ts`（或 `spiritTracingSheet.test.tsx`）
- **具体做法**：
  1. `context-builder.service.ts`：
     - `SourceRef` 类型扩展为 `{ type: string; id: string; label?: string; stale?: boolean }`。
     - 在组装 `scene_summary`、`scene_handoff`、`chapter_summary` 进入上下文和 `sourceRefs` 时，利用 `@ai-novel/shared-types` 的 `isDerivedRecordStale` 对比对应场景/章节的当前激活版本；若过期，则在对应 `sourceRef` 和 payload 摘要对象上标 `stale: true`（未过期不写该字段，避免污染旧快照测试）。
  2. `generationDisplay.ts`：`GenerationSource` 增加可选字段 `stale?: boolean`。
  3. `sceneGenerationModel.ts`：`buildSceneGenerationSources` 将 payload 中带 `stale: true` 的前序摘要/交接透传给 `GenerationSource.stale`。
  4. `GenerationSources.tsx`：当某个 `source.stale === true` 时，在该纸签尾部渲染一枚小号琥珀色标签「正文已改·待核对」。
  5. 补后端与前端单元测试：过期前情会带出 `stale: true` 并渲染提示标签；未过期时与原行为一致。
- **不要做什么**：
  - 不要因为前情过期阻断预览或阻断 AI 生成。
  - 不要重做 `GenerationSources` 的多列纸签布局。
- **验收命令与标准**：
  - `(cd apps/api && pnpm exec tsx --test "src/modules/context-builder/*.spec.ts")`
  - `pnpm test:web && pnpm lint && pnpm typecheck`

---

## 4. Track C：世界资产 AI 筹备扩展（势力 / 物种 / 世界规则 / 能力 / 道具）

> **设计原则（防过度设计）**：
> - 全部复用 `generateStoryEntities`（`/projects/:projectId/ai-drafts/generation/story-entities` 与 `/stream`）、`GeneratedDraft`、`StoryPreparationWorkspace` 与 `StoryEntityCompletionPanel`。
> - 新 5 类资产只支持 **`add`（推演新增）、`complete`（补全缺失）、`extract`（从文本提取）** 3 种通用模式；**不做**人物专属的 `cast` / `prepare` / `classify` / SVG 关系连线。
> - **字段关键防坑**：Prisma `WorldRule` 的名称字段是 **`title`**（不是 `name`），且 **`WorldRule` 没有 `aliases` 字段**。所有读写、校验、标题渲染必须通过注册表的 `nameField` / `hasAliases` 驱动，禁止写死 `.name`。

---

### Task C1：在 `@ai-novel/shared-types` 建立 7 类世界资产的统一字段与元数据注册表

- **依赖**：无
- **目标**：建立前后端与 Prompt 共享的单一事实来源（Registry），一次定义 7 类资产的字段契约与映射规则。
- **改动文件**：
  - `packages/shared-types/src/story-preparation.ts`
  - `packages/shared-types/src/index.ts`
- **具体做法**：
  1. 导出类型：
     ```ts
     export const storyEntityKinds = [
       'characters', 'locations', 'factions', 'species', 'world_rules', 'abilities', 'story_items',
     ] as const;
     export type StoryEntityKind = (typeof storyEntityKinds)[number];
     ```
  2. 保留现有 `storyCharacterFields` 与 `storyLocationFields` 原封不动，新增 5 组对齐 `schema.prisma` 的精简字段定义（`*` 表示 `required: true`）：
     - `storyFactionFields`：`name*`, `aliases` (`list: true`), `factionType*`, `narrativeRole*`, `summary*`, `description*`, `ideology`, `goal*`, `structure`, `resources`, `importance*` (`numeric: true`)
     - `storySpeciesFields`：`name*`, `aliases` (`list: true`), `speciesType*`, `narrativeRole*`, `summary*`, `description*`, `appearance`, `socialStructure`, `rarity`, `importance*` (`numeric: true`)
     - `storyWorldRuleFields`：`title*`, `ruleType*`, `category`, `summary*`, `content*`, `condition`, `effect*`, `cost`, `exception`, `violationConsequence`, `importance*` (`numeric: true`)
     - `storyAbilityFields`：`name*`, `aliases` (`list: true`), `abilityType*`, `narrativeRole*`, `summary*`, `description*`, `effect*`, `cost`, `limitation`, `condition`, `importance*` (`numeric: true`)
     - `storyItemFields`：`name*`, `aliases` (`list: true`), `itemType*`, `narrativeRole*`, `summary*`, `description*`, `origin`, `function*`, `effect`, `cost`, `limitation`, `importance*` (`numeric: true`)
  3. 导出 `storyEntityRegistry: Record<StoryEntityKind, StoryEntitySpec>`，每项包含：
     - `kind`、`label`（人物 / 地点 / 势力 / 物种 / 世界规则 / 能力 / 道具）
     - `targetType`（`story_character` / `story_location` / `story_faction` / `story_species` / `story_world_rule` / `story_ability` / `story_item`）
     - `payloadKey`（`characters` / `locations` / `factions` / `species` / `worldRules` / `abilities` / `storyItems`）
     - `purpose`（`generate_characters` / `generate_locations` / `generate_factions` / `generate_species` / `generate_world_rules` / `generate_abilities` / `generate_story_items`）
     - `nameField`（`world_rules` 为 `'title'`，其余为 `'name'`）
     - `hasAliases`（`world_rules` 为 `false`，其余为 `true`）
     - `fields`（对应 `StoryField[]`）
  4. 提供小工具函数 `storyEntitySpecByTargetType(targetType)` 与 `storyEntityDisplayName(payload, kind)`，并全部从 `packages/shared-types/src/index.ts` 导出。
- **不要做什么**：
  - 不要修改现有 `storyCharacterFields` / `storyLocationFields` / `storyFieldIssues` 对人物与地点的现有行为。
  - 不要往 `WorldRule` 字段里加 `aliases` 或 `name`。
- **验收命令与标准**：
  - `pnpm --filter @ai-novel/shared-types build && pnpm typecheck`

---

### Task C2：扩展 `ContextBuilder` 支持 5 类新资产的预览与补全目标加载

- **依赖**：Task C1
- **目标**：让 `ContextBuilderService` 支持 5 类新资产的 `preview`、`storyPreparationDetails`（已有名称目录 + 缺失字段目标）与反馈源草稿读取。
- **改动文件**：
  - `apps/api/src/modules/context-builder/dto/build-context.dto.ts`
  - `apps/api/src/modules/context-builder/context-builder.service.ts`
  - `apps/api/src/modules/context-builder/context-builder.service.spec.ts`
- **具体做法**：
  1. `build-context.dto.ts`：`contextPurposes` 新增 `'generate_species'`、`'generate_abilities'`、`'generate_story_items'`（`generate_factions` 与 `generate_world_rules` 已存在）。
  2. `context-builder.service.ts` 的 `preview()`：
     - 为 5 个 purpose（`generate_factions` / `generate_species` / `generate_world_rules` / `generate_abilities` / `generate_story_items`）构建上下文：包含小说卷宗 + 已确认的核心人物/地点摘要 + 已确认的当前类别实体列表（按 `topAssetLimit` 截断）+ 显式选中的 pending 草稿；同步输出可读的 `sourceRefs`。
  3. `storyPreparationDetails()`：
     - 扩展 `existingNames`：当 `kind` 为新 5 类之一时，查对应 Prisma 表（`faction` / `species` / `worldRule` / `ability` / `storyItem`）的未删除记录，整理出 `{ id, name, aliases }`（`world_rules` 映射 `title -> name`, `aliases: []`）。
     - 扩展 `mode === 'complete'` 的 `completionTargets`：按 `kind` 查 `targetIds` 对应记录，用 `missingStoryFields(entity, spec.fields)` 计算 `missingFields`，记录 `baselineUpdatedAt`。
     - `mode === 'extract'` 复用现有 `sourceMaterial` 读取逻辑（支持从章节/场景/卷宗提取）。
  4. `getStoryFeedbackSources()`：通过 `storyEntityRegistry[kind].targetType` 校验源草稿类型，支持新 5 类草稿的反馈迭代。
  5. 在 `context-builder.service.spec.ts` 补单测覆盖新 5 类 `preview`、重名列表与 `complete` 缺失字段计算（特别测试 `world_rules` 的 `title` 字段）。
- **不要做什么**：
  - 不要改动 `generate_characters` / `generate_locations` 原有返回字段。
  - 不要引入新向量检索或复杂相关性排序。
- **验收命令与标准**：
  - `(cd apps/api && pnpm exec tsx --test "src/modules/context-builder/*.spec.ts") && pnpm typecheck`

---

### Task C3：扩展 `StoryPreparationGenerationService`、Prompt 与输出解析器

- **依赖**：Task C1、Task C2
- **目标**：打通 5 类新资产的同步/流式生成、动态 Prompt 渲染、JSON 解析与严格字段/证据校验。
- **改动文件**：
  - `apps/api/src/modules/generation/generation.types.ts`
  - `apps/api/src/modules/generation/story-preparation-generation.service.ts`
  - `apps/api/src/modules/prompts/story-entity.prompts.ts`
  - `apps/api/src/modules/generation/story-preparation-output.ts`
  - `apps/api/src/modules/generation/story-preparation-generation.service.spec.ts`
- **具体做法**：
  1. `generation.types.ts`：
     - `StoryEntityKind` 直接从 `@ai-novel/shared-types` 重导出。
     - `GENERATION_OUTPUT_RULES.generateStoryEntities.targetType` 根据 `storyEntityRegistry` 映射 7 类 `targetType`（保留 `cast -> story_cast` 与默认 `story_relationship`）。
  2. `story-preparation-generation.service.ts`：
     - `kind` 校验放开到 `storyEntityKinds`。
     - 模式校验保持 `['cast', 'prepare', 'classify']` 仅允许 `characters`，其余 6 类仅允许 `['add', 'complete', 'extract']`。
     - `purpose` 直接取 `storyEntityRegistry[kind].purpose`；`completionTargets` 的 `sourceRefs` 类型按当前类别映射（`faction` / `species` / `world_rule` / `ability` / `story_item`）。
     - `maxTokens` 沿用已调优公式 `Math.min(12000, Math.max(6000, itemCount * 1600))`。
  3. `story-entity.prompts.ts`：
     - `storyEntityPromptVersion` 升级为 `'novel.generateStoryEntities.v2.3.0'`。
     - 当 `request.kind` 是 `characters` 或 `locations` 时，**保持原有 Prompt 文本不变**（零回归风险）。
     - 当 `request.kind` 是新 5 类之一时，从 `storyEntityRegistry[kind]` 动态拼接系统 Prompt：只说明当前类别的业务目标、`add / complete / extract` 规则、字段列表与单类别 JSON 输出示例（如 `{"factions":[...]}` / `{"worldRules":[...]}`），避免塞入无关类别。
  4. `story-preparation-output.ts`：
     - 当 `kind` 为新 5 类之一时，走通用解析函数 `parseWorldEntityItems(parsed, context, spec)`：
       - 从 `parsed[spec.payloadKey]` 取数组；
       - 校验数量边界（`extract` 允许 0–10，其余按请求数量）与 `targetId`（`complete` 模式）；
       - 用 `storyFieldIssues(item, spec.fields, mode !== 'complete')` 做字段校验；
       - `extract` 模式校验 `evidence` 逐字存在于 `sourceMaterial` 且命中实体名称/别名；
       - `add` / `extract` 模式校验不与 `existingNames` 或本批内部重名；
       - `textPreview` 取 `item[spec.nameField]`（`world_rules` 取 `title`）。
  5. 补单测：覆盖 5 类新资产的 `add` / `complete` / `extract` 正常生成、非法 mode 拒接（如对 `factions` 传 `cast` 抛 400）、`world_rules` 使用 `title` 与无 `aliases` 的解析校验。
- **不要做什么**：
  - 不要拆出 5 个新 Service 或新 Controller 路由。
  - 不要修改 `characters` / `locations` 现有的 `cast` / `prepare` / `classify` 逻辑。
- **验收命令与标准**：
  - `(cd apps/api && pnpm exec tsx --test "src/modules/generation/*.spec.ts") && pnpm typecheck`

---

### Task C4：扩展 `AiDraftsService` 支持 5 类新资产草稿的审阅与事务化应用（Apply）

- **依赖**：Task C1（可与 C2 并行）
- **目标**：使 5 类新资产的 `GeneratedDraft` 支持草稿编辑/审阅与事务化应用（新建记录或补全已有记录）。
- **改动文件**：
  - `apps/api/src/modules/ai-drafts/ai-drafts.service.ts`
  - `apps/api/src/modules/ai-drafts/ai-drafts.service.spec.ts`
- **具体做法**：
  1. 将 `'story_faction'`, `'story_species'`, `'story_world_rule'`, `'story_ability'`, `'story_item'` 加入 `supportedApplyTargets` 及 `review` 允许列表。
  2. 在 `ai-drafts.service.ts` 中新增一个聚焦的私有 helper `applyStoryWorldEntity(client, draft)`，通过映射表分发到对应的 Prisma delegate（`faction` / `species` / `worldRule` / `ability` / `storyItem`）与 `storyEntitySpecByTargetType(draft.targetType)`：
     - 按 `spec.fields` 白名单清洗 payload，过滤掉不在字段列表中的任意字段；
     - **新增模式（`!draft.targetId`）**：写入 `projectId`、`canonStatus: 'draft'`、`sourceType: 'generated_draft'`、`sourceId: draft.id`，返回 `{ type: draft.targetType, id: created.id }`；
     - **补全模式（`draft.targetId` 存在）**：查询项目内未删除目标记录；校验 `generationMetadata.baselineUpdatedAt`（若存在且已变化则抛 `ConflictException`）；仅更新草稿提供的字段，保持原有 `canonStatus` 不被提升。
     - 注意：`Faction` / `Species` / `WorldRule` / `Ability` / `StoryItem` 在 Prisma schema 中当前没有 `fieldStatus` 列，写入前**不要**把 `fieldStatus` 或 `evidence` 传给 Prisma `create`/`update`（只保留于 `GeneratedDraft.payload` 供审阅查看）。
  3. 补单测：5 类各覆盖「新增应用」、「补全应用」、「`baselineUpdatedAt` 冲突抛 409」、「事务失败回滚草稿仍为 pending」。
- **不要做什么**：
  - 不要给 Prisma 模型加 `fieldStatus` 字段（零迁移约束）。
  - 不要在 apply 时自动设为 `confirmed` 或自动创建子关系表（如 `FactionRule` / `LocationFaction`）。
- **验收命令与标准**：
  - `(cd apps/api && pnpm exec tsx --test "src/modules/ai-drafts/*.spec.ts") && pnpm typecheck`

---

### Task C5：前端「书灵推演台（StoryPreparation）」接入 5 类新资产

- **依赖**：Task C1、Task C3、Task C4
- **目标**：在书灵推演台顶部支持切换全部 7 类世界资产，复用现有卡片、展开审阅、流式预览与批量落墨闭环。
- **改动文件**：
  - `apps/web/src/shared/navigation/workspaceLocation.ts`
  - `apps/web/src/features/story-preparation/storyPreparationModel.ts`
  - `apps/web/src/features/story-preparation/useStoryPreparation.ts`
  - `apps/web/src/features/story-preparation/StoryPreparationWorkspace.tsx`
  - `apps/web/src/features/story-preparation/PreparationLetter.tsx`
  - `apps/web/src/features/story-preparation/PreparationActions.tsx`
  - `apps/web/src/features/story-preparation/PreparationSandtable.tsx` & `PreparationDraftCard.tsx` & `PreparationUnfold.tsx`（按需改为通过注册表读标题与字段）
  - `apps/web/test/preparationSandtable.test.ts` & `apps/web/test/storyPreparationWorkflow.test.tsx`
- **具体做法**：
  1. `workspaceLocation.ts`：`preparationKind` 允许列表扩展为 `storyEntityKinds`（全部 7 类）。
  2. `storyPreparationModel.ts`：
     - 从 `@ai-novel/shared-types` 导入 `StoryEntityKind`、`storyEntityKinds`、`storyEntityRegistry`、`storyEntitySpecByTargetType`、`storyEntityDisplayName`；
     - `kindLabels`、`storyTargets`、`draftFields`、`groupRounds`、`draftQualityIssues` 全部由注册表驱动；
     - `defaultCount`：人物 5、地点 3、其余 5 类默认 3。
  3. `StoryPreparationWorkspace.tsx`：
     - 顶部墨尺（`.preparation-ruler-modes`）扩展为 7 类清晰切换按钮（人物、地点、势力、规则、物种、能力、道具），删除「全书脉络」下拉里的旧提示文案「法则 / 势力联动推演 · 规划中」。
     - 流式预览 `previewItems` 解析键扩展为 `['cast', 'characters', 'locations', 'relationships', 'factions', 'species', 'worldRules', 'abilities', 'storyItems']`，按对应 `targetType` 渲染标题与字段。
     - 空状态文案与主 CTA 按钮按 `kindLabels[state.kind]` 动态渲染（例如「推演关键势力」「推演世界规则」）。
  4. `useStoryPreparation.ts`、`PreparationLetter.tsx`、`PreparationActions.tsx`：
     - 新 5 类均走与 `locations` 相同的 `add / complete / extract` 模式（不显示演员表/关系整理选项）；
     - 卡片与展开面板展示标题时统一用 `storyEntityDisplayName(payload, kind)`，确保 `world_rules` 正确读写 `title` 且不渲染 `aliases`。
  5. 补前端单测：切换至 `factions` / `world_rules`、`groupRounds` 按类分组、`world_rules` 校验 `title`、批量落墨生效。
- **不要做什么**：
  - 不要给新 5 类做关系连线图（SVG edges）或演员表骨架视图。
  - 不要破坏 `StoryPreparation` 现有的单轴滚动布局（已在前期改造为无内滚）。
- **验收命令与标准**：
  - `pnpm --filter @ai-novel/web exec tsx --test test/preparationSandtable.test.ts test/storyPreparationWorkflow.test.tsx test/projectNavigation.test.ts`
  - `pnpm test:web && pnpm lint && pnpm typecheck`

---

### Task C6：5 个实体档案页接入「书灵补全缺失字段」与直达推演台入口

- **依赖**：Task C1、Task C3、Task C4、Task C5
- **目标**：在势力、物种、世界规则、能力、道具 5 个档案页接入同款的「书灵补全缺失字段」面板和「去推演台推演」直达入口。
- **改动文件**：
  - `apps/web/src/features/entities/StoryEntityCompletionPanel.tsx`
  - `apps/web/src/features/entities/useStoryEntityCompletion.ts`
  - `apps/web/src/features/entities/EntityModule.tsx`
  - `apps/web/src/features/entities/FactionDossier.tsx`（及 `AssetsModule.tsx` / `ProjectWorkspace.tsx` 导航回调透传）
  - `apps/web/test/characterCompletion.test.tsx` & `apps/web/test/entityModuleBehavior.test.tsx`
- **具体做法**：
  1. `useStoryEntityCompletion.ts` 与 `StoryEntityCompletionPanel.tsx`：
     - `kind` 类型由 `'characters' | 'locations'` 放宽为 `StoryEntityKind`；
     - 从 `storyEntityRegistry[kind]` 自动读取 `label`、`targetType`、`fields`、`nameField`；
     - 标题单行输入框判断从 `field.key === 'name'` 改为 `field.key === spec.nameField`（使 `world_rules` 的 `title` 用单行 `Input` 而非多行 `TextArea`）。
  2. 挂载补全面板：
     - 在 `FactionDossier.tsx` 与 `EntityModule.tsx`（覆盖 `species`、`rules -> world_rules`、`abilities`、`storyItems -> story_items`）的实体详情区域挂载 `StoryEntityCompletionPanel`（保持与人物/地点一致：有缺失字段或存在待审补全草稿时才显示）。
  3. 增加直达推演台入口：
     - 在这 5 个模块的顶部操作区增加一个轻量按钮「去书灵推演台 →」，点击跳转到 `section: 'preparation'` 并带上对应 `preparationKind` 参数。
  4. 补前端单测：验证势力与世界规则详情页存在缺失字段时展示补全面板、提交补全参数 `kind` 正确、无缺失字段时自动隐藏。
- **不要做什么**：
  - 不要在每个实体模块里重复手写 AI 生成弹窗（新建与抽取统一跳转到书灵推演台）。
  - 不要修改现有手工编辑表单与子资源（状态/成员/关联规则）CRUD 逻辑。
- **验收命令与标准**：
  - `pnpm test:web && pnpm lint && pnpm typecheck && pnpm build` 全绿

---

## 5. 给轻量模型派发任务的标准模板

每次只派发 **1 个 Task**，直接复制下方模板并填入对应 Task 内容即可：

```text
请严格按 docs/development/closure-tasks-plan-2026-12-13.md 中的「Task <编号>」实施：
1. 先阅读本文件第 0 节全局硬性约束，以及 Task <编号> 涉及的所有现有文件与参考实现。
2. 仅修改 Task <编号> 列出范围的文件，严禁改动 Prisma schema、严禁顺手重构无关代码、严禁触碰「不要做什么」列出的禁区。
3. 完成后必须运行 Task <编号> 指定的全部验收命令（测试 + lint + typecheck），确认全部通过后汇报修改文件列表与命令输出。
```

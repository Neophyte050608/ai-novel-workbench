# 主流程写作质量与共创升级开发计划与任务单（M2.5，已完成 · 2026-12-20 同步）

> **完成状态（2026-12-20 核验）**：全部 **8/8 个可执行 Task**（`Q1-1`～`Q1-3`、`Q2-1`～`Q2-2`、`Q3-1`、`Q4-1`、`Q4-3`）均已实现并合入 `main`（零 Prisma 迁移）。§7「v8 原型前端交接清单」（`Q3-3`、`Q4-2`、`Q4-4`）按约定继续延后至 `book-spirit-v8-desk` 前端落地阶段。
>
> 定位：面向「直接拉高小说成文质量与局部人机合写」的可执行计划（阶段代号 **M2.5**，位于已合入主分支的 Track A/B/C 之后，与 M3 长期记忆无缝衔接）。
> **策略定型（2026-12-13 已确认）**：
> 1. **后端先行，前端重交互延后至 v8 定稿**：仅保留极小的 `Q1-3`（纯正文流式预览适配，避免旧工作台损坏）；`Q3-3`（文风/红线 UI）、`Q4-2`（节拍编辑条 UI）、`Q4-4`（划词改写/Diff UI）统一归入 §7「v8 原型前端交接清单」，不在此阶段改动旧界面。
> 2. **本地项目无历史包袱**：彻底去除旧 JSON 正文回退分支，不做过度抽象的动态 Token 预算器与用户级 Prompt CRUD。
> 3. **零数据库迁移**：全部 **8 个独立小粒度 Task** 均复用现有 Prisma 表与字段，适合逐个派发给协作 Agent（含弱模型）按契约落地并跑命令验收。
>
> 关联文档：
> - 已完成闭环收口：[创作闭环收口计划（Track A/B/C）](closure-tasks-plan-2026-12-13.md)
> - 长期记忆与跨章接续：[M3 长期记忆开发计划](novel-memory-plan-2026-12-13.md)
> - 独立 AI 审稿官（后置）：[M4 连续性审查与 AI 审稿官计划](continuity-critic-plan-2026-12-13.md)

---

## 0. 全局铁律与代码防踩坑清单（所有 Task 必读）

> 以下 7 条均基于当前仓库真实测试与守卫规则整理，任何 Task 违反都会导致单测或架构门禁直接失败：

1. **零数据库迁移**：本计划禁止修改 `apps/api/prisma/schema.prisma` 或新增 migration：
   - 文风范文、去 AI 味红线与静态风格预设选型存于 `Project.metadata.writingCraft`；
   - 场景节拍（`Scene Beats`）存于 `ScenePlan.constraints.beats`；
   - 光标续写与局部划词改写复用 `GenerationTaskType.generateScene` 与 `GeneratedDraft(targetType: 'scene_version')`。
2. **`PromptsService` 不可变铁律（极易踩坑）**：
   - `apps/api/src/modules/prompts/prompts.service.ts` 中的 `getBuiltinVersion()` 会严格校验 `saved.systemPrompt === systemPrompt && saved.userPrompt === userPrompt`。
   - **因此**：① 凡修改 `systemPrompt` 或 `userPrompt` 模板，必须递增 `sceneWritingPromptVersions` / `planningPromptVersions` 的语义版本号（如 `v1.0.0 -> v1.1.0`）并同步更新 `docs/prompts/`；② **绝对不要**把项目动态数据（如 `writingCraft` 范文、风格预设正文、自定义禁词）拼进 `systemPrompt`！所有动态配置一律放在 `user` 消息（由 `context-brief-formatter.ts` 渲染），保持每个 `intent` 的 `systemPrompt` 恒定不变。
3. **`architecture.spec.ts` 机械门禁（极易踩坑）**：
   - `apps/api/src/architecture.spec.ts` 强制检查两件事：① 业务模块（`apps/api/src/modules/*`）依赖图**严格无环（DAG）**；② `context-builder.service.ts` 只能直接访问 `prisma.contextSnapshot`，`chapters.service.ts` 只能访问 `chapter / chapterVersion / chapterSummary`，`ai-drafts.service.ts` 只能访问 `generatedDraft`。
   - **因此**：跨模块复用的纯函数工具（如 `entity-mention-matcher.ts`）必须放在 `apps/api/src/common/context/`，禁止放在 `modules/context-builder/` 再被其他模块反向 import；`ContextBuilderService` 读取关系或资产必须调用对应领域 Service，禁止用 `this.prisma.relationship` 等绕过。
4. **`ContextBuilderService.canReusePreview` 缓存失效检查**：
   - `context-builder.service.ts` 对预览构建结果做短窗口缓存。凡是给写作/规划 `payload` 新增字段（`relationships`、按别名召回的资产集合、`writingCraft` 等）或给 `BuildContextDto` 新增入参，**必须**同步检查 `canReusePreview()` 与 `buildContext` 缓存键，防止修改配置后短时间内命中脏缓存。
5. **Track C 五类资产目录的 `canonStatus` 陷阱**：
   - `CharactersService` 与 `LocationsService` 的 `listNameDirectoryForContext` 已过滤 `canonStatus: 'confirmed'`，但 `factions / species / world-rules / abilities / story-items` 5 个服务的 `listNameDirectoryForContext` 返回全部未删记录（含 `draft` / `archived`）。
   - **因此**：`Q2-2` 在写作上下文里使用别名命中 ID 去 `listSelectedForContext` 回查详情后，**必须显式过滤 `row.canonStatus === 'confirmed'`**，确保草稿与归档资产绝不泄漏进正文写作上下文。
6. **`write-input.ts` 白名单校验**：
   - `apps/api/src/common/validation/write-input.ts` 的 `validateWrite(dto, writeSchemas.<name>)` 默认拒绝任何未登记字段（报 400）。若给接口 DTO 增加字段，必须同步更新对应 `writeSchemas` 条目。
7. **草稿先审后用 + 版本不覆盖**：
   - 正文起草、续写、划词改写、节拍生成全部落盘 `GeneratedDraft`，应用时事务创建新 `SceneVersion` / `ScenePlan`，绝不原地 `UPDATE` 既有 `SceneVersion.content`。

---

## 1. 总进度表与依赖关系（共 8 个可执行 Task）

```text
【P0 · 立刻拉高成文质量（零迁移，可与 M3-1 并行）】

Track Q1（正文去 JSON 化 + 叙事简报输入）
  [x] Q1-1  scene_version / chapter_version 纯正文流式输出协议（零旧 JSON 兼容）
       └──▶ [x] Q1-3  前端流式预览适配纯文本正文（仅更新 sceneGenerationModel + 单测）
  [x] Q1-2  高信噪比叙事简报格式化器（替代写作/规划 Prompt 中的原始 JSON.stringify）

Track Q2（上下文补齐关系网 + 别名优先召回与固定分类上限）
  [x] Q2-1  RelationshipsService 实体关联查询 + 写作/规划上下文注入确认态 Relationship
  [x] Q2-2  通用实体别名匹配器（common/context）+ 写作上下文「显式绑定 + 别名优先 + 固定上限」召回

Track Q3（文风范文 + 去 AI 味红线 + 静态内置风格预设）
  [x] Q3-1  shared-types WritingCraftConfig + 静态内置风格预设 + Project.metadata 校验与上下文注入
  (已裁剪 Q3-2：不做用户级 PromptTemplate/PromptVersion CRUD API)
  (已延后 Q3-3：前端配置区交由 v8 原型定稿后统一落地)

【P1 · 节奏控场与局部合写后端（零迁移，依赖 Q1 协议）】

Track Q4（Scene Beats 场景节拍 + 光标续写与局部划词改写后端）
  [x] Q4-1  ScenePlan.constraints.beats 结构化节拍契约 + 节拍生成与按拍执笔 Prompt
  [x] Q4-3  后端「光标续写 + 局部选区改写/扩写/精简」执行与选区锚点事务应用
  (已延后 Q4-2 / Q4-4：前端节拍条与划词改写/Diff 交由 v8 原型定稿后统一落地)
```

**推荐派发顺序**：
1. **第一批（可全并行，零文件冲突）**：`Q1-1`（待完成后再跑 `Q1-3`）、`Q2-1`、`Q3-1`（先沉淀契约）；
2. **第二批**：`Q1-2`（汇合 `Q1-1` / `Q2-1` / `Q3-1` 产出的 payload 结构）、`Q1-3`、`Q2-2`（依赖 `Q2-1`）；
3. **第三批（P1 后端，可并行）**：`Q4-1`（依赖 `Q1-1` / `Q1-2`）、`Q4-3`（依赖 `Q1-1` / `Q1-2`）。

---

## 2. 精确数据契约（实施前无需猜测）

### 2.1 纯正文流式输出协议（Track Q1，无旧 JSON 回退）

`scene_version`、`chapter_version` 以及 `Q4-3` 的 `scene_partial_edit` 统一使用纯正文流式输出：

```text
（此处为完整小说正文，直接自然分段流式输出，无 JSON 包裹、无 Markdown 代码块、无章节号标题）

<<<CHANGE_SUMMARY>>>
一句话概括本版写法或主要调整
```

- **解析规则（`parseProseWithOptionalSummary`）**：
  1. 去除首尾空白；若整段被 Markdown 围栏（` ```...``` `）包裹，先剥离最外层围栏；
  2. 查找 `<<<CHANGE_SUMMARY>>>`（精确标记）：
     - 命中时：前半段去首尾空白为 `content`，后半段去首尾空白为 `changeSummary`（为空则回退 `defaultChangeSummary`）；
     - 未命中时：整段直接为 `content`，`changeSummary` 回退 `defaultChangeSummary`；
  3. 校验有效字数（`countSceneWords(content) >= 20`；局部精简模式 `condense_selection` 放宽为 `>= 5`）；
  4. **不保留任何旧 JSON 解析回退分支**。

### 2.2 文风与红线配置契约（Track Q3）

定义于 `packages/shared-types/src/writing-craft.ts`，存于 `Project.metadata.writingCraft`：

```ts
export const WRITING_STYLE_PRESET_KEYS = [
  'none',
  'restrained_cold',   // 克制冷峻
  'delicate_sketch',   // 细腻白描
  'fast_webnovel',     // 网文快节奏
  'dialogue_driven',   // 对话驱动
] as const;
export type WritingStylePresetKey = (typeof WRITING_STYLE_PRESET_KEYS)[number];

export type WritingStyleExemplar = {
  id: string;
  title: string;
  excerpt: string;
  note?: string;
};

export type WritingCraftConfig = {
  /** 1–3 段作者样章/范文（最多 3 段，总字数上限 3000 字） */
  styleExemplars: WritingStyleExemplar[];
  /** 是否开启内置「去 AI 味」负向红线（默认 true） */
  antiAiClicheEnabled: boolean;
  /** 作者自定义禁用词或禁忌写法（最多 40 条，每条 <= 50 字） */
  forbiddenPhrases: string[];
  /** 叙事与对白偏好（<= 500 字，可选） */
  narrativeDirectives?: string | null;
  /** 可选内置静态风格预设（默认 'none'，由后端映射到固定风格指令文本，无 CRUD） */
  stylePreset?: WritingStylePresetKey;
};
```

### 2.3 场景节拍与局部选区契约（Track Q4）

定义于 `packages/shared-types/src/writing.ts`：

```ts
export type SceneBeatWordShare = 'short' | 'medium' | 'long';

export type SceneBeat = {
  id: string;
  orderIndex: number;
  summary: string;
  emotionShift?: string | null;
  wordShare?: SceneBeatWordShare;
};

export type ScenePartialEditMode =
  | 'continue'
  | 'rewrite_selection'
  | 'expand_selection'
  | 'condense_selection';

export type SceneTextSelectionAnchor = {
  baseVersionId: string;
  startOffset: number;
  endOffset: number;
  selectedText: string; // continue 模式时允许为空字符串，且 startOffset === endOffset
};
```

---

## 3. Track Q1：正文去 JSON 化与叙事简报输入（P0）

### Task Q1-1：`scene_version` / `chapter_version` 纯正文流式输出协议升级

- **依赖**：无
- **目标**：移除正文写作任务的 JSON 包裹约束，改为 §2.1 纯正文 + `<<<CHANGE_SUMMARY>>>` 协议，彻底消除 JSON 转义失败与文笔退化，且不留旧 JSON 回退代码。
- **改动文件**：
  - `apps/api/src/modules/prompts/scene-writing.prompts.ts`
  - `apps/api/src/modules/generation/scene-writing-output.ts`
  - `apps/api/src/modules/generation/scene-writing-output.spec.ts`
  - `apps/api/src/modules/generation/scene-writing-generation.service.spec.ts`
  - `docs/prompts/scene-writing.md`
- **具体步骤**：
  1. 在 `scene-writing.prompts.ts`：
     - 将 `sceneWritingPromptVersions.scene_version` 从 `novel.generateSceneVersion.v1.0.0` 升至 `novel.generateSceneVersion.v1.1.0`；
     - 将 `sceneWritingPromptVersions.chapter_version` 从 `novel.generateChapterVersion.v1.0.0` 升至 `novel.generateChapterVersion.v1.1.0`；
     - 修改 `sceneVersionMessages` 与 `chapterVersionMessages` 的 `system` 提示词：删除“只输出一个 JSON 对象”及其 JSON 格式示例，改为要求直接输出纯小说正文（禁止 Markdown 代码块、禁止章节号标题与作者旁白），正文结束后另起一行输出 `<<<CHANGE_SUMMARY>>>` 及一句话版本说明。
  2. 在 `scene-writing-output.ts`：
     - 新增导出纯函数 `parseProseWithOptionalSummary(text: string, defaultChangeSummary: string, minWords = 20): { content: string; changeSummary: string; wordCount: number }`；
     - 在 `parseSceneVersionOutput` 与 `parseChapterVersionOutput` 中直接调用 `parseProseWithOptionalSummary`，**移除**原有 `parseJsonObject(text)` 调用与 JSON 回退分支；
     - 保持返回结构 `{ payload: { content, wordCount, changeSummary, basedOnVersionId }, textPreview, metadata }` 与现有 `AiDraftsService` 完全一致。
  3. 同步更新 `docs/prompts/scene-writing.md` 对应版本号与输出格式说明。
  4. 更新并补充单测（`scene-writing-output.spec.ts`、`scene-writing-generation.service.spec.ts`）：
     - 标准“纯正文 + `<<<CHANGE_SUMMARY>>>` + 说明”解析成功；
     - 纯正文漏写分隔符时回退 `defaultChangeSummary` 并保留全部正文；
     - 外层误包 Markdown 代码块时正确剥离；
     - 正文字数 `< 20` 抛出 `BadRequestException`。
- **禁止事项**：
  - 不要把 `chapter_scenes`、`scene_plan`、`scene_recap`、`chapter_summary` 改成纯文本（它们仍保持严格 JSON）。
  - 不要保留旧 JSON 格式回退分支。
- **验收命令**：
  ```sh
  pnpm --filter @ai-novel/api exec tsx --test src/modules/generation/scene-writing-output.spec.ts src/modules/generation/scene-writing-generation.service.spec.ts
  pnpm typecheck
  ```

---

### Task Q1-2：高信噪比叙事简报格式化器（替代写作/规划 Prompt 中的原始 `JSON.stringify`）

- **依赖**：建议在 `Q1-1`、`Q2-1`、`Q3-1` 之后执行（或并行时按契约预留可选字段 `writingCraft` / `relationships` / `continuity` / `memory`）
- **目标**：把送入写作与规划 Prompt 的 `user` 消息从充满 `null` 与冗余键名的 `JSON.stringify(context, null, 2)` 替换为结构清晰、紧凑可读的中文叙事简报。
- **改动文件**：
  - `apps/api/src/modules/prompts/context-brief-formatter.ts`（新建）
  - `apps/api/src/modules/prompts/context-brief-formatter.spec.ts`（新建）
  - `apps/api/src/modules/prompts/scene-writing.prompts.ts`
  - `apps/api/src/modules/prompts/planning.prompts.ts`
  - `docs/prompts/scene-writing.md`
  - `docs/prompts/planning.md`（若文件存在则同步更新）
- **具体步骤**：
  1. 新建 `context-brief-formatter.ts`，实现两个纯函数：
     - `formatWritingContextBrief(context: Record<string, unknown>): string`
     - `formatPlanningContextBrief(context: Record<string, unknown>): string`
     按固定分节渲染（某节全空时整节省略，不输出空标题与 `null` 行）：
     - `【项目基调与执笔规范】`：`project` 核心字段 + `writingCraft`（内置风格预设文案、去 AI 味红线、自定义禁词、叙事偏好、样章范文）
     - `【分卷与章纲定位】`：`volume`、`chapter`、`chapterPlan`
     - `【本场目标与节拍】`：`scene`、`scenePlan`（若存在 `constraints.beats`，按 `1. / 2. ...` 有序渲染每拍摘要、情绪变化与篇幅权重）
     - `【出场人物、状态与关系】`：`related.povCharacter`、相关人物（过滤空字段，重点保留 `personality` / `voiceStyle` / `motivation` / 最新状态）与 `relationships`（`源实体 —[关系标签/类型]→ 目标实体：说明`）
     - `【地点与相关世界设定】`：`related.primaryLocation`、命中的地点/势力/物种/规则/能力/道具
     - `【紧邻前情与交接】`：兼容透传 `continuity`（`previousSceneTailText`、`crossChapterHandoff`、`earlierVolumeSummaries`）、`previousHandoff`、`previousSceneSummaries`、`previousChapterSummaries`
     - `【长期记忆与保密护栏】`：兼容透传 M3 `memory`（`facts`、`threads`、`secrets.povKnown`、`secrets.povUnawareGuard`）
     - `【当前正文与本次指令】`：`currentVersion`、`selection`（若有）、`adjustmentSource`、`selectedDrafts`（显式标明 `[候选草稿，非正史]`）、`request.userGuidance` / `request.feedback` / `request.mode` / `request.targetWordCount`
     - `【可选实体 ID 目录】`：仅在 `characterDirectory` / `locationDirectory` 存在时（如 `chapter_scenes`）以紧凑表格 `id | 名称 | 别名` 输出。
  2. 在 `scene-writing.prompts.ts` 与 `planning.prompts.ts` 中，将 `user` 消息的 `JSON.stringify(context, null, 2)` 替换为对应的 formatter 调用。
     - **重要检查**：若改动了任何 `systemPrompt` 或 `userTemplate` 占位符，必须同步升级对应版本号；若只替换了 `userTemplate.replace('{{...}}', () => formatWritingContextBrief(context))` 的运行期变量值而未改 `systemPrompt` 与 `userTemplate` 常量，则检查 `prompts.service.ts` 确认不触发不可变报错（但仍建议在 `docs/prompts/` 记录简报格式变更）。
  3. 编写 `context-brief-formatter.spec.ts`：
     - 验证 `null` / `undefined` / 空数组不产生冗余行；
     - 验证同等输入下格式化结果字符数较 `JSON.stringify(context, null, 2)` 明显更紧凑；
     - 验证 `nextSceneMust`、`povCharacter`、`relationships`、`writingCraft`、`beats`、`continuity`、`memory.secrets.povUnawareGuard` 均完整渲染不丢失。
- **禁止事项**：
  - 禁止修改 `ContextSnapshot.payload` 的结构化 JSON 存库结构（只在 Prompt 渲染层格式化）。
  - 禁止把任何动态项目数据塞进 `systemPrompt`。
- **验收命令**：
  ```sh
  pnpm --filter @ai-novel/api exec tsx --test src/modules/prompts/context-brief-formatter.spec.ts
  (cd apps/api && pnpm exec tsx --test "src/**/*.spec.ts")
  ```

---

### Task Q1-3：前端流式预览适配纯文本正文流

- **依赖**：`Q1-1`
- **目标**：配合 `Q1-1` 纯正文输出协议，更新 `sceneGenerationModel.ts` 的流式预览切分逻辑，防止现有工作台在纯正文流式生成期间显示空白预览。
- **改动文件**：
  - `apps/web/src/features/chapters/sceneGenerationModel.ts`
  - `apps/web/test/sceneGenerationModel.test.ts`（新建，或在既有 `apps/web/test/` 单测中补充）
- **具体步骤**：
  1. 在 `sceneGenerationModel.ts` 中更新 `versionPreview(text: string, chapter: boolean)`：
     - 直接按纯文本流解析（**不再调用 `readPartialJson`**）：
     - 查找 `<<<CHANGE_SUMMARY>>>`；同时处理流式尾部半截分隔符（例如文本末尾正在逐字吐出 `<<<` / `<<<CHANGE` 时，用正则 `/\s*<{1,3}(?:C(?:H(?:A(?:N(?:G(?:E(?:_(?:S(?:U(?:M(?:M(?:A(?:R(?:Y(?:>{0,3})?)?)?)?)?)?)?)?)?)?)?)?)?)?$/` 临时截掉尾部不完整标记，避免闪烁给用户看）；
     - 将前半段去首尾空白作为「正文草稿（已生成约 N 字）」，若已出现完整分隔符且后半段非空则展示「版本说明」。
  2. 编写单测覆盖：
     - 正在吐正文（无分隔符）→ 实时展示字数与正文；
     - 尾部恰好停在 `<<<CHANGE_` → 不把半截标记展示到正文里；
     - 完整正文 + `<<<CHANGE_SUMMARY>>>` + 说明 → 正确拆为两个预览字段；
     - 空字符串 → 返回 `[]`。
- **禁止事项**：
  - 不要修改任何 `.tsx` 布局组件或 CSS（重交互留待 v8 原型定稿）。
- **验收命令**：
  ```sh
  pnpm test:web && pnpm lint && pnpm typecheck
  ```

---

## 4. Track Q2：上下文补齐关系网与别名优先固定上限召回（P0）

### Task Q2-1：写作与规划上下文注入确认态 `Relationship`

- **依赖**：无
- **目标**：在规划与写作上下文中注入已确认的实体关系，使 AI 执笔时清楚出场角色/势力/地点之间的真实关系与立场。
- **改动文件**：
  - `apps/api/src/modules/relationships/relationships.service.ts`
  - `apps/api/src/modules/relationships/relationships.service.spec.ts`
  - `apps/api/src/modules/context-builder/context-builder.service.ts`
  - `apps/api/src/modules/context-builder/context-builder.service.spec.ts`
- **具体步骤**：
  1. 在 `RelationshipsService` 新增 `listConfirmedForContextByEntities(projectId: string, entityIds: readonly string[], take = 16)`：
     - 只查询 `deletedAt: null, canonStatus: 'confirmed', isCurrent: true`；
     - 复用现有端点存在性与确认态过滤逻辑（参考同文件第 79 行 `listConfirmedForContext` 的端点校验），**注意**：`Relationship` 表没有 `startChapterOrder` 列（只有 `startsAt` / `endsAt` 字符串），不要捏造不存在的数据库列；
     - 若 `entityIds` 非空：优先返回 `sourceId IN entityIds OR targetId IN entityIds` 的关系（两端都命中的排在最前，再按 `importance desc, updatedAt desc`），数量不足 `take` 时可用项目核心关系补足或直接返回命中项（推荐：最多取 `take` 条，优先两端命中 > 单端命中 > 无实体入参时回退高重要度前 `take` 条）；
     - 同步返回 `sourceName` / `targetName`（或由 `ContextBuilderService` 借助实体名录补全可读名称），确保 Prompt 里不是一堆裸 UUID。
  2. 在 `ContextBuilderService` 中为以下 5 个 purpose 注入精简后的 `payload.relationships` 并登记 `sourceRefs`（`type: 'relationship'`）：
     - `generate_chapter_plan`
     - `generate_chapter_scenes`
     - `generate_scene_plan`
     - `generate_scene`
     - `generate_chapter`
     入参实体集合取当前已知关联实体（如 `scene.povCharacterId`、`scene.primaryLocationId`，`Q2-2` 落地后会进一步并入别名命中实体）。
  3. 同步更新 `ContextBuilderService.canReusePreview()`：对于上述 5 个 purpose，确认 `relationships` 变动时不会误复用旧预览（可将关系列表纳入对比或确保关系变更可使缓存失效）。
  4. 补充单元测试覆盖：项目隔离、只取 `confirmed && isCurrent`、两端命中优先、实体已删除/归档时自动过滤、`sourceRefs` 完整。
- **禁止事项**：
  - 禁止在 `ContextBuilderService` 内直接使用 `this.prisma.relationship`（会触发 `architecture.spec.ts` 失败）。
- **验收命令**：
  ```sh
  pnpm --filter @ai-novel/api exec tsx --test src/modules/relationships/relationships.service.spec.ts src/modules/context-builder/context-builder.service.spec.ts src/architecture.spec.ts
  ```

---

### Task Q2-2：通用别名匹配器 + 写作上下文「显式绑定 + 别名优先 + 固定上限」召回

- **依赖**：`Q2-1`
- **目标**：取代当前 `findTopAssets` 对 8 张资产表无差别各取 12 条（最多 96 条）的做法，改为简洁高效的「显式绑定 + 别名命中优先 + 重要度补齐到固定分类上限」，避免无关资产淹没真正出场的配角、道具与规则。
- **改动文件**：
  - `apps/api/src/common/context/entity-mention-matcher.ts`（新建纯函数，位于 `common/context/` 以供 `context-builder` 与 M3 `novel-memory` 无环复用）
  - `apps/api/src/common/context/entity-mention-matcher.spec.ts`（新建）
  - `apps/api/src/modules/context-builder/context-builder.service.ts`
  - `apps/api/src/modules/context-builder/context-builder.service.spec.ts`
  - `docs/architecture/context-builder.md`
- **具体步骤**：
  1. 在 `apps/api/src/common/context/entity-mention-matcher.ts` 实现纯函数：
     ```ts
     export type EntityDirectoryEntry = {
       entityType: 'character' | 'location' | 'faction' | 'species' | 'world_rule' | 'ability' | 'story_item';
       id: string;
       name: string;
       aliases?: string[];
     };
     export type MatchedEntityHit = EntityDirectoryEntry & {
       matchedBy: 'explicit' | 'name' | 'alias';
       matchedTerm?: string;
     };
     export function matchMentionedEntities(input: {
       texts: Array<string | null | undefined>;
       directory: EntityDirectoryEntry[];
       explicitRefs?: Array<{ entityType: EntityDirectoryEntry['entityType']; id: string }>;
     }): MatchedEntityHit[];
     ```
     - 匹配规则：显式绑定（`povCharacterId`、`primaryLocationId` 等）优先记为 `explicit`；其余按 `name` 与 `aliases` 做大小写不敏感子串匹配；自动过滤长度 `< 2` 的单字词以防中文误命中（如“一”“林”）；按 `entityType + id` 去重。
  2. 在 `ContextBuilderService` 中为写作/规划类 purpose（`generate_scene`、`generate_scene_plan`、`generate_chapter`、`generate_chapter_scenes`、`generate_chapter_plan`）新增 `findFocusedAssetsForWriting(projectId, scanTexts, explicitRefs)`：
     - 复用各资产服务已有的 `listNameDirectoryForContext(projectId)`（人物/地点/势力/物种/规则/能力/道具 7 类）构建目录；
     - 扫描文本来自：`scenePlan`（title/goal/outline/conflict/choice/consequence/beats）、`chapterPlan`（title/goal/outline）、`previousHandoff`、`userGuidance`；
     - 对每类资产应用**固定分类上限**（不做复杂动态 Token 分配器，也不加 `budgetReport`）：
       - `characters`: 上限 `8`（显式 POV + 别名命中优先，剩余名额按 `listForContext` 重要度补足）
       - `locations`: 上限 `5`
       - `worldRules`: 上限 `8`（优先保留 `isHardRule = true` + 别名命中，剩余按重要度补足）
       - `factions`: 上限 `4`
       - `storyItems`: 上限 `6`（别名命中优先）
       - `abilities`: 上限 `6`
       - `species`: 上限 `3`
       - `worldItems`: 上限 `4`（沿用 `listForContext(projectId, 4)`）
     - **关键过滤（防草稿泄漏）**：对 Track C 5 类资产（`factions / species / worldRules / abilities / storyItems`）用 `listSelectedForContext(projectId, matchedIds)` 回查后，**必须过滤 `.filter((row) => row.canonStatus === 'confirmed')`**，避免 `draft` 或 `archived` 实体混入写作上下文！
     - 将命中的实体 ID 集合传入 `Q2-1` 的 `relationships.listConfirmedForContextByEntities`，同步拉取与出场实体直接相连的 1 度关系。
  3. 同步更新 `canReusePreview()`（或为写作资产变化做好一致性校验）与 `docs/architecture/context-builder.md`。
  4. 单测覆盖：
     - 100+ 实体场景下，低重要度配角仅在 `scenePlan` 中以别名出现 → 必定入选且排在无关高重要度角色之前；
     - 单字别名（长度 1）不误触发；
     - `draft` / `archived` 状态的 Track C 资产即使别名命中也不会进入写作上下文；
     - 各类资产数量严格不超过固定上限。
- **禁止事项**：
  - 不要构建复杂的动态 Token 预算分配器或 `budgetReport` 对象。
  - 不要把 `entity-mention-matcher.ts` 放进 `modules/context-builder/`（必须放 `apps/api/src/common/context/`）。
  - 不要引入向量检索或外部 Embedding。
- **验收命令**：
  ```sh
  pnpm --filter @ai-novel/api exec tsx --test src/common/context/entity-mention-matcher.spec.ts src/modules/context-builder/context-builder.service.spec.ts src/architecture.spec.ts
  (cd apps/api && pnpm exec tsx --test "src/**/*.spec.ts")
  ```

---

## 5. Track Q3：文风范文、去 AI 味红线与内置风格预设（P0）

> 已按 2026-12-13 决策精简：砍掉 `Q3-2`（用户级 `PromptTemplate`/`PromptVersion` CRUD API），改为 `shared-types` 静态内置风格预设常量 + `Project.metadata.writingCraft`；前端配置区 `Q3-3` 延后至 v8 原型定稿后统一实现。

### Task Q3-1：`WritingCraftConfig` 契约、静态风格预设、去 AI 味红线与上下文透传

- **依赖**：无（与 `Q1-2` 约定读取 `payload.writingCraft`）
- **目标**：让每本小说可通过 `Project.metadata.writingCraft` 持久化作者样章范文、去 AI 味红线开关、自定义禁词、叙事偏好与内置静态风格预设，并稳定注入写作上下文与叙事简报。
- **改动文件**：
  - `packages/shared-types/src/writing-craft.ts`（新建）
  - `packages/shared-types/src/index.ts`
  - `apps/api/src/modules/prompts/writing-craft.rules.ts`（新建）
  - `apps/api/src/modules/projects/projects.service.ts`
  - `apps/api/src/modules/projects/projects.service.spec.ts`
  - `apps/api/src/modules/context-builder/context-builder.service.ts`
  - `apps/api/src/modules/context-builder/context-builder.service.spec.ts`
- **具体步骤**：
  1. 在 `packages/shared-types/src/writing-craft.ts` 定义并导出：
     - `WRITING_STYLE_PRESET_KEYS`、`WritingStylePresetKey`、`WritingStyleExemplar`、`WritingCraftConfig`（见 §2.2）；
     - `WRITING_STYLE_PRESETS` 静态常量表（每个 preset 含 `key`、`label`、`summary`、`promptDirective`）；
     - `DEFAULT_WRITING_CRAFT_CONFIG`、`normalizeWritingCraftConfig(raw)` 与 `validateWritingCraftConfig(raw)`（校验规则：最多 3 段范文、范文 `excerpt` 总字数 `<= 3000`、`forbiddenPhrases` 最多 40 条且每条 `<= 50` 字、`narrativeDirectives <= 500` 字、`stylePreset` 属于合法枚举）。
  2. 在 `apps/api/src/modules/projects/projects.service.ts` 中：
     - 更新或创建项目时，若 `dto.metadata` 中包含 `writingCraft`，调用 `validateWritingCraftConfig` 校验并归一化；非法时抛出 `BadRequestException`。
  3. 在 `apps/api/src/modules/prompts/writing-craft.rules.ts` 中定义内置中文「去 AI 味负向红线」常量（约 8–10 条具体可执行的禁令，如禁“眼中闪过一丝不易察觉的 / 空气仿佛凝固 / 深吸一口气 / 嘴角勾起一抹弧度 / 心中涌起一股莫名的”、禁段尾鸡汤总结升华、禁旁白替动作说教心情），供 `context-brief-formatter.ts` 与 M4 预检器共用。
  4. 在 `ContextBuilderService` 中：
     - 在 `pickProject` 或写作上下文构建中读取 `project.metadata?.writingCraft`，归一化后注入 `payload.writingCraft`（仅当有实际生效内容或 `antiAiClicheEnabled !== false` 时提供，无 `writingCraft` 的项目使用默认 `{ antiAiClicheEnabled: true, styleExemplars: [], forbiddenPhrases: [], stylePreset: 'none' }`）；
     - 确保 `canReusePreview` 能感知 `project.metadata.writingCraft` 的变更（如果 `pickProject` 包含或单独比对 `writingCraft`，改范文后预览不会返回旧缓存）。
  5. 补充单测：覆盖配置校验越界拦截（>3 段范文、>3000 字、非法 preset）、无 `writingCraft` 项目默认值、修改 `writingCraft` 后 `ContextBuilder` 正确透传且缓存不命中旧值。
- **禁止事项**：
  - 禁止新增 `PromptTemplate` / `PromptVersion` CRUD Controller 或修改 Prisma schema。
  - 禁止把 `writingCraft` 动态拼入 `systemPrompt`（会触发 `PromptsService.getBuiltinVersion` 不可变错误）；必须放在 `payload.writingCraft` 并由 `user` 消息的简报格式化器渲染。
- **验收命令**：
  ```sh
  pnpm --filter @ai-novel/api exec tsx --test src/modules/projects/projects.service.spec.ts src/modules/context-builder/context-builder.service.spec.ts
  pnpm typecheck
  ```

---

## 6. Track Q4：Scene Beats 场景节拍与局部选区改写/续写后端（P1）

> 前端节拍编辑条（`Q4-2`）与原位划词改写/Diff UI（`Q4-4`）延后至 v8 原型定稿后落地，详见 §7。

### Task Q4-1：`ScenePlan.constraints.beats` 场景节拍契约与按拍执笔 Prompt

- **依赖**：`Q1-1`、`Q1-2`
- **目标**：在 `ScenePlan` 与场景正文之间加入 4–8 拍的结构化动作节拍（`ScenePlan.constraints.beats`），支持 AI 生成场景计划时附带节拍、作者保存节拍、AI 执笔严格按拍展开。
- **改动文件**：
  - `packages/shared-types/src/writing.ts`
  - `apps/api/src/modules/scenes/scenes.service.ts`
  - `apps/api/src/modules/scenes/scenes.service.spec.ts`
  - `apps/api/src/modules/prompts/scene-writing.prompts.ts`
  - `apps/api/src/modules/generation/scene-writing-output.ts`
  - `apps/api/src/modules/generation/scene-writing-output.spec.ts`
  - `apps/api/src/modules/ai-drafts/ai-drafts.service.ts`
  - `docs/prompts/scene-writing.md`
- **具体步骤**：
  1. 在 `packages/shared-types/src/writing.ts` 导出 `SceneBeat`、`SceneBeatWordShare` 与纯函数 `normalizeSceneBeats(raw)` / `validateSceneBeats(raw)`（最多 12 拍、每拍 `summary` 必填且 `<= 200` 字、`orderIndex` 连续归一化、缺失 `id` 自动补 `beat-1`…）。
  2. 在 `ScenesService`（`createPlan` / `updatePlan` / `createGeneratedPlan`）中：当 `dto.constraints` 包含 `beats` 时，校验并归一化 `constraints.beats`，同时无损保留 `constraints` 中的其他键值。
  3. 在 `scene-writing.prompts.ts`：
     - 将 `sceneWritingPromptVersions.scene_plan` 升至 `v1.1.0`，在 `scenePlanMessages` 的 JSON 输出格式中增加可选/推荐字段 `"beats":[{"summary":"...","emotionShift":"...","wordShare":"short|medium|long"}]`（4–8 拍）；
     - 若 `sceneVersionMessages` 的 `systemPrompt` 需要追加“当上下文包含场景节拍（beats）时严格按拍推进、不跳拍、不剧透下场”的规则，同步将 `scene_version` 版本号升至下一个版本（若与 `Q1-1` 同批则可一步到 `v1.1.0`，若分批则升至 `v1.2.0`）。
  4. 在 `scene-writing-output.ts` 的 `parseScenePlanOutput` 中解析 `parsed.beats`（若存在则归一化放入 `payload.constraints = { beats }`）；确认 `ai-drafts.service.ts:777` 的 `applyScenePlan` 已把 `payload.constraints` 原样透传给 `createGeneratedPlan`。
  5. 确认 `Q1-2` 的 `formatWritingContextBrief` 会把 `scenePlan.constraints.beats` 清晰渲染在 `【本场目标与节拍】` 节中。
  6. 补充单测：覆盖 `beats` 校验越界（>12 拍、空 summary）、`parseScenePlanOutput` 解析 `beats`、`applyScenePlan` 透传 `constraints.beats`、`ScenesService` 更新计划保留其他 constraints 键。
- **禁止事项**：
  - 禁止新增 `SceneBeat` Prisma 表。
- **验收命令**：
  ```sh
  pnpm --filter @ai-novel/api exec tsx --test src/modules/scenes/scenes.service.spec.ts src/modules/generation/scene-writing-output.spec.ts src/modules/ai-drafts/backend-hardening.spec.ts
  (cd apps/api && pnpm exec tsx --test "src/**/*.spec.ts")
  ```

---

### Task Q4-3：后端「光标续写 + 局部选区改写/扩写/精简」执行与选区锚点事务应用

- **依赖**：`Q1-1`、`Q1-2`
- **目标**：支持基于当前已激活 `SceneVersion` 在任意光标处续写，或对选中文本片段执行「改写 / 扩写 / 精简」，只生成局部替代片段并在事务应用时校验锚点防漂移、生成不可变新 `SceneVersion`。
- **改动文件**：
  - `packages/shared-types/src/writing.ts`
  - `apps/api/src/modules/prompts/scene-writing.prompts.ts`
  - `apps/api/src/modules/prompts/prompts.service.ts`
  - `apps/api/src/modules/generation/scene-writing-generation.service.ts`
  - `apps/api/src/modules/generation/scene-writing-output.ts`
  - `apps/api/src/modules/generation/generation.controller.ts`
  - `apps/api/src/modules/ai-drafts/ai-drafts.service.ts`
  - `apps/api/src/modules/generation/scene-writing-generation.service.spec.ts`
  - `apps/api/src/modules/generation/scene-writing-output.spec.ts`
  - `docs/prompts/scene-writing.md`
- **具体步骤**：
  1. **Prompt 独立意图（关键防踩坑）**：
     - 在 `scene-writing.prompts.ts` 的 `sceneWritingPromptVersions` 新增 `scene_partial_edit: 'novel.partialEditScene.v1.0.0'`，并在 `sceneWritingUserTemplates` 新增 `scene_partial_edit: '{{scenePartialEditInput}}'`；
     - 在 `prompts.service.ts` 的 `getSceneWritingVersion` 中把 `taskByIntent.scene_partial_edit` 映射到 `'generateScene'`；
     - 编写 `scenePartialEditMessages(context)`：固定不变的 `systemPrompt` 覆盖 4 种模式（`continue` / `rewrite_selection` / `expand_selection` / `condense_selection`），严令模型**只输出要插入/替换的那一段新正文**（加可选 `<<<CHANGE_SUMMARY>>>`），严禁复述 `beforeContext` 与 `afterContext`；`user` 消息使用 `formatWritingContextBrief` 渲染（含选区前 600 字 `beforeContext`、选区原文 `selectedText`、选区后 400 字 `afterContext` 及模式指令）。
     - **优势**：复用现有 `taskType: 'generateScene'` 与 `targetType: 'scene_version'`，无需修改 `GENERATION_TASK_TYPES`、`standardGenerationTaskTypes` 或 `GENERATION_OUTPUT_RULES`，且 100% 满足 `PromptsService.getBuiltinVersion` 不可变校验！
  2. **DTO 与路由**：
     - 在 `scene-writing-generation.service.ts` 新增 `PartialEditSceneVersionDto extends BaseGenerationInputDto`：`{ chapterId?: string; sceneId: string; mode: ScenePartialEditMode; selection: SceneTextSelectionAnchor; targetWordCount?: number; previousChapterCount?: number }`；
     - 在 `SceneWritingGenerationController`（`@Controller('projects/:projectId/ai-drafts/generation')`）暴露：
       - `POST scene-version/partial-edit`
       - `POST scene-version/partial-edit/stream`
     - 生成前校验：`selection.baseVersionId` 必须是当前场景的有效版本且与当前激活版本一致，`0 <= startOffset <= endOffset <= content.length`，且 `content.slice(startOffset, endOffset) === selection.selectedText`（`continue` 模式下要求 `startOffset === endOffset` 且 `selectedText === ''`）；不匹配时立即抛 `ConflictException`。
  3. **解析器与草稿载荷**：
     - 新增 `parseScenePartialEditOutput(text, context)`，调用 `parseProseWithOptionalSummary`（`condense_selection` 最小字数 5，其余 20）；
     - 产出草稿 `payload`：`{ partialEdit: true, mode, baseVersionId, startOffset, endOffset, originalText, replacementText, changeSummary, wordCount }`（不存整篇冗余正文，由应用时拼接）。
  4. **事务应用（`AiDraftsService.applySceneVersion`）**：
     - 若 `payload.partialEdit === true`：
       - 在同一事务内查询 `scene` 与 `baseVersionId` 对应 `SceneVersion`；
       - 严格校验 `scene.currentVersionId === baseVersionId` 且 `baseVersion.content.slice(startOffset, endOffset) === originalText`；若正文已被人工修改导致漂移，抛出 `ConflictException('当前正文已变更，请基于最新正文重新选区')`；
       - 拼接 `mergedContent = baseVersion.content.slice(0, startOffset) + replacementText + baseVersion.content.slice(endOffset)`；
       - 调用 `scenesService.withClient(client).createGeneratedVersion(...)` 创建不可变新 `SceneVersion`（带 `basedOnVersionId: baseVersionId`），`dto.activate === true` 时激活。
  5. 补充单测：覆盖 4 种模式、光标末尾与中间续写、区间文本不匹配/版本切换报 `ConflictException`、应用后前后文分毫不差且生成了带 `basedOnVersionId` 的新版本。
- **禁止事项**：
  - 禁止原地 `UPDATE` 现有 `SceneVersion.content`。
  - 禁止在 `AiDraftsService` 中直接用 `tx.sceneVersion` 查表，必须通过 `this.scenesService.withClient(client)` 读取（遵守 `architecture.spec.ts`）。
- **验收命令**：
  ```sh
  pnpm --filter @ai-novel/api exec tsx --test src/modules/generation/scene-writing-output.spec.ts src/modules/generation/scene-writing-generation.service.spec.ts src/modules/ai-drafts/backend-hardening.spec.ts src/architecture.spec.ts
  (cd apps/api && pnpm exec tsx --test "src/**/*.spec.ts")
  ```

---

## 7. v8 原型前端交接清单（本阶段不实施，待 `book-spirit-v8-desk` 定稿后统一落地）

以下 3 项前端能力依赖的后端契约已全部在 M2.5 就绪，待新 UI 原型定稿后直接对接，**无需返工旧页面**：

1. **`Q3-3` 文风范文、去 AI 味红线与风格预设配置区**：对接 `Project.metadata.writingCraft`（`PATCH /api/projects/:projectId`）与 `@ai-novel/shared-types` 中的 `WRITING_STYLE_PRESETS`；在 v8 的「设定集 / 小说卷宗」中落地。
2. **`Q4-2` 场景节拍轻编辑条（`SceneBeatsEditor`）**：对接 `ScenePlan.constraints.beats`；在 v8「推演蓝图 / 执笔长卷」场景计划面板中落地。
3. **`Q4-4` 原位划词改写/续写与块级 Diff 采纳**：对接 `POST /api/projects/:projectId/ai-drafts/generation/scene-version/partial-edit(/stream)` 与 `apply` 锚点校验；实施时优先复用现有 `apps/web/src/shared/ui/book-spirit/SpiritSelectionSurface.tsx`，不重复造第二个选区浮层原语。

# M4 独立 AI 审稿官与连续性审查开发计划与任务单（2026-12-20 细化定稿）

> 定位：面向 **M4 连续性审查（Writer-Critic 独立审稿质检环）** 的可执行后端计划。所有前置依赖（M2.5 8/8、M3 后端 9/9）均已合入 `main`，本计划拆分为 **4 个串行可执行后端 Task（`CRIT-1.1` → `CRIT-1.2` → `CRIT-2.1` → `CRIT-2.2`）**，全程**零 Prisma 迁移**，且**不改动 `apps/web` 旧前端界面**。
>
> 前置依赖（已全部合入 `main`）：
> - [M2.5 主流程写作质量计划](writing-quality-plan-2026-12-13.md)（`Q2-1` 关系网、`Q2-2` 别名召回、`Q3-1` `WritingCraftConfig` 与 `ANTI_AI_CLICHE_RULES`、`Q4-1` `ScenePlan.constraints.beats`、`Q4-3` 局部选区改写后端）；
> - [M3 长期记忆开发计划](novel-memory-plan-2026-12-13.md)（`MEM-2.1` 已在 `GenerationTaskType` 预增 `reviewWriting`；`MEM-3.1/3.2` 提供活账本、POV 秘密护栏 `povUnawareGuard` 与活跃伏笔；`MEM-4.1~4.3` 提供 `extractFacts` 激活范本）。

---

## 0. 全局铁律与代码防踩坑清单（所有 Task 必读）

> 以下 7 条均核验自当前 `main` 源码与机械门禁，任何 Task 违反都将导致单测或架构门禁直接失败：

1. **Writer-Critic 严格分离**：
   - 审稿任务始终独立运行、默认低温度（`0.25`），只产出带原文引文 `quote`、段落索引 `paragraphIndex`、上游依据 `evidenceRef` 与修改建议 `suggestion` 的结构化诊断清单；
   - **绝不自动修改正文**：`GeneratedDraft(targetType: 'writing_review')` 不得通过 `applyDraft` 改写任何正文版本（`writing_review` 不加入 `supportedApplyTargets`，调用 `applyDraft` 必须抛 `BadRequestException`）。
2. **零额外数据库迁移 & 正确字段名 `generationMetadata`**：
   - 禁止修改 `apps/api/prisma/schema.prisma` 或新增 migration；`GenerationTaskType.reviewWriting` 已存在于 Prisma schema。
   - `GeneratedDraft` 的元数据列在 Prisma schema 中的真实字段名为 **`generationMetadata`**（不是 `metadata`）。被审版本锚点 `baseVersionId`、目标类型 `targetKind`（`'scene' | 'chapter'`）、`chapterId`、`sceneId` 与单条批注状态映射 `itemStatuses` 统一写入 `GeneratedDraft.generationMetadata`。
3. **激活 `GenerationTaskType.reviewWriting` 的 8 处必改同步清单（缺一不可）**：
   1. `packages/shared-types/src/generation.ts`：`GENERATION_TASK_TYPES` 数组末尾加入 `'reviewWriting'`（同步更新 `packages/shared-types/test/contract.test.mjs`）；
   2. `apps/api/src/modules/generation-references/generation.contracts.ts`：`standardGenerationTaskTypes` 加入 `'reviewWriting'`；
   3. `apps/api/src/modules/generation-references/generation-references.service.ts`：`validateDraftSource()` 增加 `if (task.type === 'reviewWriting')` 分支（校验 `projectId`、`task.inputFrozenAt`、`task.status`、`task.chapterId`、`draft.targetType === 'writing_review'`、`draft.targetId === (task.sceneId ?? task.chapterId)`、`draft.outputIndex === 0`，并按 `task.sceneId ? this.target(...) : this.chapterTarget(...)` 校验目标存在且未归档）；
   4. `apps/api/src/modules/generation/generation.types.ts`：`GENERATION_OUTPUT_RULES` 加入 `reviewWriting: { targetType: 'writing_review', targetId: (scope) => scope.sceneId ?? scope.chapterId!, draftType: 'reviewWriting', previous: true }`；
   5. `apps/api/src/modules/generation/generation-trace.service.ts`：
      - `assembleTrace()` 第 50 行章节目标检查数组加入 `'reviewWriting'`；
      - `assembleTrace()` `satisfies GenerationTaskType[]` 列表加入 `'reviewWriting'`；
      - `auditReferences()` 核对 `task.type === 'reviewWriting'` 时 `draft.targetType === 'writing_review'`、`draft.draftType === 'reviewWriting'`、`draft.targetId === (task.sceneId ?? task.chapterId)`（以及 `task.sourceDraftId` 一致性检查）；
   6. `apps/api/src/modules/prompts/prompts.service.ts`：新增 `getWritingReviewVersion(intent, systemPrompt, userPrompt, client)`，调用 `getBuiltinVersion('builtin:writing-review:review_writing', 'writing-review', 'reviewWriting', writingReviewPromptVersions[intent], systemPrompt, userPrompt, 'Writing review', client, undefined, true)`（开启严格身份校验）；
   7. `apps/api/src/modules/generation/traced-generation-execution.service.ts`：`TracedExecution.intent` 联合类型加入 `WritingReviewPromptIntent`；`requireTarget()` 增加 `reviewWriting` 分支（有 `sceneId` 锁场景，否则锁章节）；`promptVersion()` 增加 `reviewWriting` 分支；
   8. `apps/api/src/modules/generation/generation.controller.ts` & `generation.module.ts`：注册 `WritingReviewGenerationService` 与 `WritingReviewGenerationController`（`@Controller('projects/:projectId/ai-drafts/generation')`），暴露 `writing-review` / `writing-review/stream` / `writing-review/context`。
4. **`PromptsService` 不可变铁律**：
   - `writing-review.prompts.ts` 的 `systemPrompt` 必须完全静态固定（版本号 `novel.reviewWriting.v1.0.0`），严禁拼入任何项目动态数据（如 `writingCraft` 禁词、章节正文、角色名）；所有审稿上下文通过 `user` 消息渲染，并同步新增 `docs/prompts/writing-review.md`。
5. **`architecture.spec.ts` 机械门禁（DAG + Prisma 模型归属）**：
   - 业务模块依赖必须严格无环；
   - `context-builder.service.ts` 只能直接访问 `prisma.contextSnapshot`；
   - `ai-drafts.service.ts` 只能直接访问 `prisma.generatedDraft` — 因此 `CRIT-2.2` 计算 `isStale` 时，**严禁**在 `AiDraftsService` 中调用 `this.prisma.scene` / `this.prisma.chapter`，必须通过已注入的 `this.scenesService` 与 `this.chaptersService` 读取目标当前 `currentVersionId`！
6. **`ContextBuilderService.canReusePreview` 缓存失效检查**：
   - `canReusePreview()` 中必须对 `dto.purpose === 'review_writing'` 直接 `return false`（与 `extract_memory` 同策略），避免正文、记忆、规则或文风刚修改就命中旧预览缓存。
7. **`write-input.ts` 白名单校验**：
   - 凡新增写接口（如 `CRIT-2.2` 更新单条批注状态）或新 DTO 字段，必须走 `validateWrite(...)` 白名单校验，拒绝未登记字段并校验枚举合法性。

---

## 1. 总进度表与依赖关系（4 个后端可执行 Task）

```text
【M4-1 · 审稿契约 + 确定性预检 + Critic 上下文与版本化 Prompt】
  [x] CRIT-1.1  packages/shared-types/src/writing-review.ts 契约 + 确定性套话/禁词/字数预检器
       └──▶ [x] CRIT-1.2  ContextBuilder review_writing + writing-review.prompts.ts + 段落回溯与证据锚定解析器

【M4-2 · 审稿执行流水线 + 批注状态管理与 Stale 派生】
       └──▶ [x] CRIT-2.1  激活 reviewWriting（8 处同步）+ WritingReviewGenerationService/Controller（含 SSE 流式）
            └──▶ [x] CRIT-2.2  单条批注状态接口（open/ignored/resolved）+ isStale 派生 + 4 类穿帮闭环测试

【M4-3 · 前端审稿批注侧栏与划词修复闭环（已延后，本次不实施）】
  (已延后 CRIT-3：归入 §4「v8 原型前端交接清单」，等待 book-spirit-v8-desk 正式落地)
```

---

## 2. 精确数据契约

### 2.1 `packages/shared-types/src/writing-review.ts`

```ts
export const WRITING_REVIEW_CATEGORIES = Object.freeze([
  'canon_conflict', // 与已确认正史 / M3 既定事实矛盾
  'world_rule',     // 违背已确认世界律令（WorldRule）或代价条款
  'pov_leak',       // 越出 POV 视角或泄露 povUnawareGuard 秘密
  'ooc',            // 人物言行与人设 / voiceStyle / Relationship 冲突
  'beat_drift',     // 偏离 ScenePlan / SceneBeats 或漏接 nextSceneMust
  'pacing_cliche',  // 重复句式、命中去 AI 味套话/自定义禁词或字数严重偏差
] as const);
export type WritingReviewCategory = (typeof WRITING_REVIEW_CATEGORIES)[number];

export const WRITING_REVIEW_SEVERITIES = Object.freeze([
  'blocker',
  'warning',
  'suggestion',
] as const);
export type WritingReviewSeverity = (typeof WRITING_REVIEW_SEVERITIES)[number];

export const WRITING_REVIEW_ITEM_STATUSES = Object.freeze([
  'open',
  'ignored',
  'resolved',
] as const);
export type WritingReviewItemStatus = (typeof WRITING_REVIEW_ITEM_STATUSES)[number];

export const WRITING_REVIEW_EVIDENCE_SOURCE_TYPES = Object.freeze([
  'world_rule',
  'memory_record',
  'character',
  'relationship',
  'scene_handoff',
  'scene_plan',
  'writing_craft',
] as const);
export type WritingReviewEvidenceSourceType = (typeof WRITING_REVIEW_EVIDENCE_SOURCE_TYPES)[number];

export type WritingReviewEvidenceRef = {
  sourceType: WritingReviewEvidenceSourceType;
  sourceId?: string;
  label: string;
};

export type WritingReviewIssue = {
  id: string;
  category: WritingReviewCategory;
  severity: WritingReviewSeverity;
  title: string;
  quote: string;                  // 命中的正文原文片段（非空）
  paragraphIndex?: number | null; // 后端按 quote 对齐的 0-based 段落索引（未命中时为 null）
  startOffset?: number | null;    // 后端按 quote 对齐的原文字符起止偏移，供 Q4-3 局部改写直接锚定
  endOffset?: number | null;
  reason: string;
  evidenceRef?: WritingReviewEvidenceRef | null;
  suggestion: string;             // 可直接传给 Q4-3 局部选区改写的指令
  origin: 'deterministic' | 'llm';
};

export type WritingReviewDraftPayload = {
  targetKind: 'scene' | 'chapter';
  chapterId: string;
  sceneId: string | null;
  baseVersionId: string;
  summary: string;
  issues: WritingReviewIssue[];
};

export type WritingReviewDraftMetadata = {
  intent: 'review_writing';
  schemaVersion: 1;
  targetKind: 'scene' | 'chapter';
  chapterId: string;
  sceneId: string | null;
  baseVersionId: string;
  deterministicCount: number;
  llmCount: number;
  totalCount: number;
  itemStatuses: Record<string, WritingReviewItemStatus>;
};
```

> **重要**：`packages/shared-types/src/index.ts` 必须显式命名导出上述常量与类型（遵循 `index.ts` 顶部注释：不要使用 `export *`，确保 ESM 消费者可静态发现 CJS 导出）。

### 2.2 API 路由契约

| 方法与路径 | 归属控制器 | 作用 |
| --- | --- | --- |
| `POST /api/projects/:projectId/ai-drafts/generation/writing-review/context` | `WritingReviewGenerationController` | 预览 `review_writing` 审稿上下文（不入库） |
| `POST /api/projects/:projectId/ai-drafts/generation/writing-review` | `WritingReviewGenerationController` | 同步执行独立审稿并返回 `GeneratedDraft(targetType: 'writing_review')` |
| `POST /api/projects/:projectId/ai-drafts/generation/writing-review/stream` | `WritingReviewGenerationController` | 异步流式启动审稿（返回 `{ taskId, created }`，走现有 SSE 进度总线） |
| `GET /api/projects/:projectId/ai-drafts?targetType=writing_review&targetId=...` | `AiDraftsController`（已有） | 列出审稿草稿，响应中对 `writing_review` 草稿附加派生字段 `isStale: boolean` 与补全后的 `itemStatuses` |
| `GET /api/projects/:projectId/ai-drafts/:draftId` | `AiDraftsController`（已有） | 读取单条审稿草稿，附加派生字段 `isStale: boolean` |
| `PATCH /api/projects/:projectId/ai-drafts/:draftId/review-items/:issueId` | `AiDraftsController`（`CRIT-2.2` 新增） | 更新指定 `issueId` 状态 `{ status: 'open' \| 'ignored' \| 'resolved' }`，持久化至 `generationMetadata.itemStatuses` |

---

## 3. 详细可执行任务单

### Task `CRIT-1.1`：`shared-types` 审稿契约 + 确定性套话/禁词/字数预检器

- **目标**：建立 M4 的共享类型契约，并实现零 LLM 成本的确定性文本预检函数（套话、自定义禁词、字数偏差），同时提供统一的段落切分与原文引文偏移定位工具供 `CRIT-1.2` 复用。
- **涉及文件**：
  - 新增 `packages/shared-types/src/writing-review.ts`
  - 修改 `packages/shared-types/src/index.ts`（显式导出新常量与类型）
  - 修改 `packages/shared-types/test/contract.test.mjs`（覆盖新增导出契约）
  - 修改 `packages/shared-types/src/drafts.ts`（补充 `GenerateWritingReviewInput` 与 `UpdateWritingReviewItemStatusInput`、`GeneratedDraft` 可选派生字段 `isStale?: boolean`）
  - 修改 `apps/api/src/modules/prompts/writing-craft.rules.ts`（**不修改已有 `ANTI_AI_CLICHE_RULES` 的任何字符串**，额外导出结构化字面短语常量 `ANTI_AI_CLICHE_PHRASES` 供预检器复用，确保单源维护且不破坏既有 Prompt 不可变校验）
  - 新增 `apps/api/src/modules/generation/writing-review-precheck.ts`
  - 新增 `apps/api/src/modules/generation/writing-review-precheck.spec.ts`
- **实现要求**：
  1. 在 `writing-craft.rules.ts` 保留 `ANTI_AI_CLICHE_RULES` 逐字不变，新增：
     ```ts
     export const ANTI_AI_CLICHE_PHRASES = Object.freeze([
       '眼中闪过一丝不易察觉的',
       '空气仿佛凝固',
       '深吸一口气',
       '嘴角勾起一抹弧度',
       '心中涌起一股莫名的',
       '殊不知',
       '命运的齿轮开始转动',
     ] as const);
     ```
  2. 在 `writing-review-precheck.ts` 实现纯函数：
     - `splitReviewParagraphs(content: string): Array<{ index: number; text: string; startOffset: number; endOffset: number }>`：按连续换行切分非空段落并精确计算每段在原文 `content` 中的字符 `startOffset` / `endOffset`（0-based `index`），同时供 `CRIT-1.2` 生成 `[P1] / [P2]` 编号正文与解析器偏移回溯复用。
     - `locateQuoteInContent(content: string, quote: string): { paragraphIndex: number; startOffset: number; endOffset: number } | null`：先精确 `indexOf(quote)`；若未命中，尝试修剪首尾空白和常见中文引号包裹后再精确匹配；命中后换算为对应 0-based `paragraphIndex`、`startOffset`、`endOffset`。
     - `runDeterministicWritingPrecheck(input: { content: string; writingCraft?: WritingCraftConfig | null; targetWordCount?: number | null }): WritingReviewIssue[]`：
       - 当 `writingCraft?.antiAiClicheEnabled !== false` 时，扫描 `ANTI_AI_CLICHE_PHRASES`；每条命中的套话按首次出现位置产出 `WritingReviewIssue`（`id` 确定性生成如 `det_cliche_${index}`，`category: 'pacing_cliche'`，`severity: 'warning'`，`origin: 'deterministic'`，带命中的真实原句片段 `quote`、`paragraphIndex`、`startOffset`、`endOffset`、`evidenceRef: { sourceType: 'writing_craft', label: '内置去 AI 味红线' }` 与具体替换建议）；
       - 扫描 `writingCraft?.forbiddenPhrases ?? []`（去重后）：命中则产出 `category: 'pacing_cliche'`、`severity: 'blocker'`、`origin: 'deterministic'`、`evidenceRef: { sourceType: 'writing_craft', label: '作者自定义禁词表' }`；
       - 当 `targetWordCount` 为正整数（>= 200）时，计算非空白字数 `actualWordCount = Array.from(content.replace(/\s/g, '')).length`：若 `actualWordCount < targetWordCount * 0.55` 或 `actualWordCount > targetWordCount * 1.65`，产出一条字数严重偏差提示（`category: 'pacing_cliche'`，`severity: 'suggestion'`，`quote` 取首段或末段前 60 字以保证非空可定位，`origin: 'deterministic'`）；
       - 单次预检最多返回 20 条（优先保留 `forbiddenPhrases` > `cliche` > `wordCount`），防止极端文本刷屏。
  3. 编写 `writing-review-precheck.spec.ts`，覆盖：
     - 内置套话命中与 `antiAiClicheEnabled: false` 关闭生效；
     - 自定义禁词命中升级为 `blocker`；
     - 字数严重偏短/偏长触发 `suggestion`，正常区间不误报；
     - 干净正文返回空数组 `[]`；
     - `splitReviewParagraphs` 与 `locateQuoteInContent` 在 `\n\n` / `\r\n\r\n` 下 `content.slice(startOffset, endOffset) === quote` 分毫不差。
- **禁止事项**：
  - 禁止修改 `ANTI_AI_CLICHE_RULES` 现有 9 条字符串的任何字符（会导致既有 `PromptsService` 不可变测试失败）。
  - 禁止修改 `apps/api/prisma/schema.prisma` 或 `apps/web/**`。
- **验收命令**：
  ```sh
  pnpm --filter @ai-novel/shared-types build
  node --test packages/shared-types/test/contract.test.mjs
  pnpm --filter @ai-novel/api exec tsx --test src/modules/generation/writing-review-precheck.spec.ts src/architecture.spec.ts
  ```

---

### Task `CRIT-1.2`：`review_writing` 审稿上下文 + 版本化 Critic Prompt + 证据锚定与偏移回溯解析器

- **目标**：在 `ContextBuilderService` 中新增 `review_writing` 用途组装完整审稿依据包；编写不可变版本化的 Critic Prompt（`novel.reviewWriting.v1.0.0`）并注册到 `PromptsService`；实现严格且抗幻觉的审稿输出解析器。
- **涉及文件**：
  - 修改 `apps/api/src/modules/context-builder/dto/build-context.dto.ts`（`contextPurposes` 追加 `'review_writing'`）
  - 修改 `apps/api/src/modules/context-builder/context-builder.service.ts`（新增 `buildReviewWriting`，`canReusePreview` 对 `review_writing` 返回 `false`）
  - 修改 `apps/api/src/modules/context-builder/context-builder.service.spec.ts`（覆盖 scene 与 chapter 两种目标的 `review_writing` 上下文、无正文报 400、防未来记忆倒灌、`povUnawareGuard` 与 `WorldRule` 注入、无缓存脏读）
  - 新增 `apps/api/src/modules/prompts/writing-review.prompts.ts`
  - 修改 `apps/api/src/modules/prompts/prompts.service.ts`（新增 `getWritingReviewVersion`）
  - 新增 `docs/prompts/writing-review.md`（遵循 `docs/prompts/prompt-versioning.md`）
  - 新增 `apps/api/src/modules/generation/writing-review-output.ts`
  - 新增 `apps/api/src/modules/generation/writing-review-output.spec.ts`
- **实现要求**：
  1. **`ContextBuilderService` (`purpose: 'review_writing'`)**：
     - 入参要求：必填 `chapterId`，可选 `sceneId`（传入 `sceneId` 时审场景当前激活正文 `SceneVersion`，否则审章节当前激活正文 `ChapterVersion`）；归档章/场或跨章 `sceneId` 按 `buildExtractMemory` 同标准抛错。
     - 目标正文校验：必须存在非空激活正文（`currentVersion` 且 `content.trim().length > 0`），否则抛 `BadRequestException('目标章/场尚无非空激活正文，无法进行审稿')`。
     - 组装审稿上下文 `payload`（全部通过既有领域 Service，严禁绕过 `architecture.spec.ts` 直接读非拥有表）：
       - `targetKind`: `'scene' | 'chapter'`、`chapterId`、`chapterOrder`、`sceneId: scene?.id ?? null`、`baseVersionId: currentVersion.id`；
       - `manuscript`: `{ versionId: currentVersion.id, wordCount, content: currentVersion.content, numberedParagraphs: Array<{ index: number; label: string; text: string }> }`（`label` 为 `[P1]`, `[P2]`, ...，使用 `splitReviewParagraphs` 生成）；
       - `project`: `pickProject(project)`；
       - `writingCraft`: `pickWritingCraft(project)`（若有）；
       - `chapter`: `pickChapter(chapter)`；
       - 若为场景目标：`scene`、`scenePlan`（含 `constraints.beats`）、`previousHandoff`（含 `nextSceneMust` / `readerKnows` / `riskNotes`）；若为章节目标：`chapterPlan`、`scenes` 摘要列表；
       - 实体与规则依据：复用 `ContextBuilderService` 现有写作目录/别名匹配与 `listSelectedForContext` 路径（**切记过滤 `row.canonStatus === 'confirmed'`**），召回与正文/计划相关的确认态 `characters`、`locations`、`worldRules`（优先全量包含 `isHardRule: true` 的确认态世界律令，最多 12 条）、`relationships`（1 度确认态关系，最多 16 条）；
       - 长期记忆依据：调用 `this.memoryRetrieval.retrieveForWriting(...)`（传入 `chapterOrder: chapter.orderIndex`、`povCharacterId: scene?.povCharacterId ?? null`、`scanText` 包含正文与计划、`excludedMemoryIds: dto.excludedMemoryIds`），注入 `memory`（含 `facts`、`threads`、`secrets.povUnawareGuard`、`secrets.povAware` 等）；
       - 同步登记完整 `sourceRefs`（`project` / `chapter` / `scene` / `scene_version` or `chapter_version` / `scene_plan` / `scene_handoff` / `world_rule` / `character` / `relationship` / `memory_record` 等）。
     - `canReusePreview()` 首行改为 `if (dto.purpose === 'extract_memory' || dto.purpose === 'review_writing') return false;`。
  2. **`writing-review.prompts.ts` & `PromptsService.getWritingReviewVersion`**：
     - 导出：
       ```ts
       export const writingReviewPromptVersions = { review_writing: 'novel.reviewWriting.v1.0.0' } as const;
       export const writingReviewUserTemplates = { review_writing: '{{writingReviewInput}}' } as const;
       export type WritingReviewPromptIntent = keyof typeof writingReviewPromptVersions;
       ```
     - `systemPrompt` 严格静态、清晰传达 Writer-Critic 原则：
       - 你是独立的长篇小说连续性审稿官（Critic），只输出诊断 JSON，不重写全文；
       - 审查 6 类问题：`canon_conflict` / `world_rule` / `pov_leak` / `ooc` / `beat_drift` / `pacing_cliche`；
       - **宁缺毋滥**：没有真实穿帮或明确问题时直接返回 `{"summary":"未发现明显连续性或设定问题","issues":[]}`；
       - 每条 issue 必须引用待审正文中**逐字存在的原文片段 `quote`**（用于定位），以及可追溯的 `evidenceRef`（`sourceId` 必须取自输入上下文中的真实 ID，严禁编造）；
       - `povUnawareGuard` 中的秘密若被 POV 角色知晓或提及，必报 `pov_leak`（`blocker`）；违背 `isHardRule` 世界律令或忽略代价，必报 `world_rule`（`blocker`）；
       - 只输出严格 JSON 对象：`{"summary":"...","issues":[{category,severity,title,quote,paragraphIndex,reason,evidenceRef,suggestion}]}`。
     - `writingReviewMessages(context)` 将上下文以清晰可读的中文审稿简报形式渲染进 `user` 消息（含 `[P1] ...` 编号段落、已知世界律令/人物/关系/记忆/POV 秘密护栏、本场计划/节拍与上场 `nextSceneMust`，并标注每条依据的 `[id:...]` 供模型精确引用 `sourceId`）。
     - 在 `PromptsService` 新增 `getWritingReviewVersion(intent, systemPrompt, userPrompt, client)`，复用 `getBuiltinVersion(..., true)`。
     - 编写 `docs/prompts/writing-review.md` 记录 `novel.reviewWriting.v1.0.0`。
  3. **`writing-review-output.ts`（严格输出解析器 + 偏移回溯 + 证据校验 + 去重合并）**：
     - 实现 `parseWritingReviewOutput(rawText: string, context: unknown, deterministicIssues?: WritingReviewIssue[]): GenerationDraftOutput`：
       - 严格 JSON 解析（与 `memory-extraction-output.ts` 同规范：仅允许完整外层围栏或纯 JSON，不做任意子串抽取）；
       - 从可信 `context` 提取 `targetKind` / `chapterId` / `sceneId` / `baseVersionId` / `manuscript.content` 以及合法的 `evidenceIdSet`（来自上下文中的 `worldRules` / `memory` / `characters` / `relationships` / `sceneHandoff` / `scenePlan`）；
       - 逐条校验 LLM `issues`：
         - 校验 `category` / `severity` / 非空 `title` / 非空 `quote` / 非空 `reason` / 非空 `suggestion`；
         - 调用 `locateQuoteInContent(manuscript.content, issue.quote)` 回溯真实的 `paragraphIndex`、`startOffset`、`endOffset`；
         - 校验 `evidenceRef`：若提供了 `sourceId` 但不在 `evidenceIdSet` 中，剥离无效 `sourceId`（若该条属于硬伤类别 `canon_conflict / world_rule / pov_leak` 且既无法定位原文 `quote` 又无合法 `evidenceRef`，直接过滤丢弃以防幻觉；仅无法定位 `quote` 但有合法 `evidenceRef` 的高危条目降级为 `warning` 并保留 `paragraphIndex: null`）；
       - 合并 `deterministicIssues` 与解析后的 LLM `issues`：
         - 去重规则：若同 `category === 'pacing_cliche'` 且 `startOffset` 重叠，优先保留确定性条目；
         - 分配稳定唯一 `id`（确定性条目保留 `det_*`，LLM 条目分配 `llm_1`, `llm_2`, ...）；
         - 按严重度排序：`blocker` > `warning` > `suggestion`（同级保持 `deterministic` 与段落靠前者优先）；
         - 产出 `WritingReviewDraftPayload`、`textPreview`（如 `审稿发现 3 项问题（致命 1 / 警告 1 / 建议 1）` 或 `审稿通过：未发现明显问题`）与初始 `metadata`（`WritingReviewDraftMetadata`，`itemStatuses` 默认全为 `'open'`）。
  4. 编写 `writing-review-output.spec.ts`，覆盖合法 JSON / 围栏 JSON / 空 issues / 幻觉 quote+无依据剔除 / 合法 quote 自动对齐偏移 / 非法 sourceId 清洗 / 确定性与 LLM 去重及排序。
- **禁止事项**：
  - 禁止在 `context-builder.service.ts` 中直接调用非 `contextSnapshot` 的 Prisma 模型。
  - 禁止把动态内容写进 `writing-review.prompts.ts` 的 `systemPrompt`。
- **验收命令**：
  ```sh
  pnpm --filter @ai-novel/api exec tsx --test src/modules/context-builder/context-builder.service.spec.ts src/modules/generation/writing-review-output.spec.ts src/architecture.spec.ts
  ```

---

### Task `CRIT-2.1`：激活 `reviewWriting`（8 处同步）+ `WritingReviewGenerationService` 与流式审稿端点

- **目标**：完成 `GenerationTaskType.reviewWriting` 在全链路（类型、引用校验、输出规则、追溯审计、执行引擎、Prompt 注册、REST/SSE 路由）的完整激活，接入确定性预检与低温度 Critic 执行，落盘 `GeneratedDraft(targetType: 'writing_review')`。
- **涉及文件**：
  - 修改 `packages/shared-types/src/generation.ts`（`GENERATION_TASK_TYPES` 加入 `'reviewWriting'`）
  - 修改 `packages/shared-types/test/contract.test.mjs`
  - 修改 `apps/api/src/modules/generation-references/generation.contracts.ts`（`standardGenerationTaskTypes` 加入 `'reviewWriting'`）
  - 修改 `apps/api/src/modules/generation-references/generation-references.service.ts`（`validateDraftSource()` 增加 `reviewWriting` 分支）
  - 修改 `apps/api/src/modules/generation/generation.types.ts`（`GENERATION_OUTPUT_RULES` 加入 `reviewWriting`）
  - 修改 `apps/api/src/modules/generation/generation-trace.service.ts`（`assembleTrace()` 与 `auditReferences()` 补充 `reviewWriting`）
  - 修改 `apps/api/src/modules/generation/traced-generation-execution.service.ts`（`TracedExecution.intent`、`requireTarget()`、`promptVersion()` 补充 `reviewWriting`）
  - 新增 `apps/api/src/modules/generation/writing-review-generation.service.ts`
  - 修改 `apps/api/src/modules/generation/generation.controller.ts`（新增 `WritingReviewGenerationController`）
  - 修改 `apps/api/src/modules/generation/generation.module.ts`（注册 Service 与 Controller）
  - 新增 `apps/api/src/modules/generation/writing-review-generation.service.spec.ts`
  - 按需补充 `apps/api/src/modules/generation/generation-trace.service.spec.ts`（或现有 trace spec）覆盖 `reviewWriting` 追溯与审计零告警
- **实现要求**：
  1. 严格对照 §0 第 3 条的 **8 处必改同步清单**，逐项补齐 `reviewWriting`，确保：
     - `GENERATION_OUTPUT_RULES.reviewWriting = { targetType: 'writing_review', targetId: (scope) => scope.sceneId ?? scope.chapterId!, draftType: 'reviewWriting', previous: true }`；
     - `validateDraftSource()` 支持场景级（`task.sceneId != null`，`draft.targetId === task.sceneId`）与章节级（`task.sceneId == null`，`draft.targetId === task.chapterId`）两种审稿目标；
     - `GenerationTraceService.auditReferences()` 对两种目标均无误报 `target_mismatch`。
  2. 实现 `WritingReviewGenerationService`（参考 `MemoryExtractionService` 架构）：
     - `WritingReviewDto extends BaseGenerationInputDto`：`{ chapterId: string; sceneId?: string; excludedMemoryIds?: string[]; targetWordCount?: number }`；
     - `normalize(raw)`：使用 `validateCommonGenerationInput`，校验 `chapterId` 非空、`sceneId` 可选非空、`excludedMemoryIds` 去重非空、`targetWordCount` 可选正整数；
     - 默认 `temperature = 0.25`、`maxTokens = 4000`；
     - `prepare()`：
       - 构建 `review_writing` 上下文；
       - 运行 `runDeterministicWritingPrecheck({ content, writingCraft, targetWordCount })` 得到确定性预检列表；
       - 查询同目标（`targetType: 'writing_review'`, `targetId: dto.sceneId ?? dto.chapterId`, `status: 'pending'`）已有待处理审稿草稿，传入 `sourceDrafts`（`supersede: true`），使新审稿完成后自动将旧待审报告置为 `superseded`（不丢历史记录）；
       - 调用 `prepareGenerationExecution(...)`，`parse: (text) => parseWritingReviewOutput(text, payload, deterministicIssues)`；
       - 返回草稿的 `generationMetadata` 包含完整 `WritingReviewDraftMetadata`（含 `baseVersionId`、`targetKind`、`chapterId`、`sceneId`、`itemStatuses` 等）。
     - 暴露 `review(projectId, dto, streaming)` 与 `preview(projectId, dto)`。
  3. 在 `generation.controller.ts` 新增 `WritingReviewGenerationController`（`@Controller('projects/:projectId/ai-drafts/generation')`）：
     - `@Post('writing-review')`
     - `@Post('writing-review/stream')`
     - `@Post('writing-review/context')`
  4. 编写 `writing-review-generation.service.spec.ts`，覆盖：
     - 场景级与章节级同步审稿 + 流式审稿；
     - 确定性套话/禁词与 LLM 穿帮诊断正确合并排序并落盘 `GeneratedDraft(targetType: 'writing_review')`；
     - 再次审稿同一场景时自动 `supersede` 旧 pending 审稿报告；
     - `GenerationTraceService.getTrace` 与 `auditReferences` 对场景/章节审稿任务均返回 0 告警；
     - 无非空激活正文时返回 400。
- **禁止事项**：
  - 禁止自动修改或覆盖任何 `SceneVersion` / `ChapterVersion`。
  - 禁止修改 `apps/web/**`。
- **验收命令**：
  ```sh
  pnpm --filter @ai-novel/shared-types build
  node --test packages/shared-types/test/contract.test.mjs
  pnpm --filter @ai-novel/api exec tsx --test src/modules/generation/writing-review-generation.service.spec.ts src/architecture.spec.ts
  ```

---

### Task `CRIT-2.2`：单条批注状态管理、`isStale` 派生判定与 4 类穿帮闭环验收测试

- **目标**：在 `AiDraftsController` / `AiDraftsService` 提供单条审稿批注状态更新接口、基于 `currentVersionId` 的 `isStale` 派生判定与 `applyDraft` 防误用守卫，并补齐 M4 终局 4 类穿帮场景的后端集成单测（含与 `Q4-3` 局部选区改写的联动闭环）。
- **涉及文件**：
  - 新增 `apps/api/src/modules/ai-drafts/dto/update-writing-review-item-status.dto.ts`
  - 修改 `apps/api/src/modules/ai-drafts/ai-drafts.controller.ts`（新增 `@Patch(':draftId/review-items/:issueId')`）
  - 修改 `apps/api/src/modules/ai-drafts/ai-drafts.service.ts`：
    - 新增 `updateWritingReviewItemStatus(projectId, draftId, issueId, dto)`；
    - 在 `getDraft` 与 `listDrafts` 中为 `targetType === 'writing_review'` 草稿派生 `isStale: boolean`（通过 `this.scenesService` / `this.chaptersService` 批量/按需读取当前 `currentVersionId`，绝不直连 `prisma.scene` / `prisma.chapter`）；
    - 确保 `writing_review` 不在 `supportedApplyTargets` 中，调用 `applyDraft` 返回 `BadRequestException`（提示审稿报告仅用于诊断，请基于建议编辑或局部改写正文）。
  - 修改 `apps/api/src/modules/scenes/scenes.service.ts` / `apps/api/src/modules/chapters/chapters.service.ts`（仅当缺少按 ID 列表批量查 `currentVersionId` 的只读方法时，各新增轻量 `findCurrentVersionIdsForDrafts(projectId, ids)`，严格遵守各自 Prisma 模型归属）
  - 新增 `apps/api/src/modules/ai-drafts/writing-review-drafts.spec.ts`（覆盖单条状态更新、`isStale` 派生、禁止 `applyDraft`、4 类终局穿帮闭环）
- **实现要求**：
  1. **单条批注状态更新（`PATCH /api/projects/:projectId/ai-drafts/:draftId/review-items/:issueId`）**：
     - 请求体仅允许 `{ status: 'open' | 'ignored' | 'resolved' }`（用 `validateWrite` 严格校验，拒绝多余字段或非法状态值）；
     - 校验目标草稿存在、属于当前 `projectId`、未软删、`draft.targetType === 'writing_review'` 且状态为 `'pending'`（非 `writing_review` 报 400，非 `pending` 报 `ConflictException`）；
     - 校验 `issueId` 必须存在于 `draft.payload.issues` 中（不存在报 `NotFoundException`）；
     - 在行锁事务（`changePendingDraft`）内将状态合并写入 `generationMetadata.itemStatuses[issueId] = status`，返回带派生 `isStale` 的最新草稿对象。
  2. **`isStale` 派生判定（沿用 Track B `isDerivedRecordStale` 语义）**：
     - 读取 `generationMetadata.baseVersionId`（fallback 到 `payload.baseVersionId`）与目标类型 `targetKind`（`'scene' | 'chapter'`）；
     - 若 `targetKind === 'scene'`：读取对应 scene 的 `currentVersionId`；若 `targetKind === 'chapter'`：读取对应 chapter 的 `currentVersionId`；
     - 判定规则：
       - 若查不到有效（未软删、未归档）目标或目标 `currentVersionId` 为空且 `baseVersionId` 非空 → `isStale = true`；
       - 否则调用 `@ai-novel/shared-types` 的 `isDerivedRecordStale({ versionId: baseVersionId, updatedAt: draft.updatedAt }, { id: currentVersionId })`；
     - `listDrafts` 中若结果集包含多条 `writing_review` 草稿，须按 `sceneIds` / `chapterIds` 分别最多 1 次批量查询，禁止循环 N+1 查询；非 `writing_review` 草稿保持原返回结构不变。
  3. **4 类终局穿帮 + 修复闭环测试（`writing-review-drafts.spec.ts`）**：
     - 场景 1（**世界律令违背**）：含硬规则 `WorldRule` 的上下文 → 检出 `world_rule`（`blocker`）并带真实 `quote` / `startOffset` / `endOffset` / `evidenceRef`；
     - 场景 2（**POV 秘密泄密**）：含 `povUnawareGuard` 秘密的上下文 → 检出 `pov_leak`（`blocker`）；
     - 场景 3（**人物 OOC / 关系错位**）：言行违背人设或既定关系 → 检出 `ooc`（`warning`），支持将单条标记为 `ignored` / `resolved` / `open`；
     - 场景 4（**局部修复闭环**）：利用第 1 条审稿意见返回的 `quote` + `startOffset` + `endOffset` + `suggestion` 直接调用 `Q4-3` 局部选区改写并激活新 `SceneVersion` → 原正文仅选区片段被替换，再次查询旧审稿草稿时自动返回 `isStale === true`！
- **禁止事项**：
  - 禁止在 `AiDraftsService` 中直接访问 `prisma.scene` 或 `prisma.chapter`（必须遵守 `architecture.spec.ts`）。
  - 禁止允许 `applyDraft` 对 `writing_review` 生效。
  - 禁止修改 `apps/web/**`。
- **验收命令（全量门禁）**：
  ```sh
  pnpm typecheck
  pnpm lint
  pnpm build
  pnpm test:web
  (cd apps/api && pnpm exec tsx --test "src/**/*.spec.ts")
  ```

---

## 4. v8 原型前端交接清单（原 `M4-3`，本次不实施，待 `book-spirit-v8-desk` 正式落地）

以下前端能力所需后端契约在 `CRIT-2.2` 完成后已 100% 就绪，待 v8 新工作台正式落地时一次性对接：

1. **执笔长卷审稿批注面板**：调用 `POST /api/projects/:projectId/ai-drafts/generation/writing-review/stream` 发起审稿，按 `blocker / warning / suggestion` 分组展示 `payload.issues` 与 `evidenceRef`，并在 `isStale === true` 时显示「正文已更新，审稿报告已过期」提示条与「重新审稿」入口。
2. **原文引文高亮与状态标记**：利用 `paragraphIndex` / `startOffset` / `endOffset` 在正文区定位高亮 `quote`，调用 `PATCH /api/projects/:projectId/ai-drafts/:draftId/review-items/:issueId` 切换 `open / ignored / resolved`。
3. **一键带入局部改写闭环**：点击某条审稿意见的「按建议改写」，将 `{ baseVersionId, startOffset, endOffset, selectedText: issue.quote }` 与 `instruction: issue.suggestion` 直接送入 `Q4-3` `POST .../scene-version/partial-edit/stream`，采纳后自动标记该条 `resolved` 并刷新审稿 `isStale` 状态。

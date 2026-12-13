# M4 独立 AI 审稿官与连续性审查开发骨架（2026-12-13 纠偏精简版）

> 定位：面向 **M4 连续性审查（Writer-Critic 独立审稿质检环）** 的精简骨架计划。待 M2.5 与 M3 后端跑通后再展开细化，当前重点是确保契约与真实代码完全对齐、零过时假设。
>
> 前置依赖：
> - [M2.5 主流程写作质量计划](writing-quality-plan-2026-12-13.md)（`Q2-1` 关系网、`Q2-2` 别名召回、`Q3-1` `WritingCraftConfig` 与去 AI 味红线、`Q4-3` 局部选区改写后端）；
> - [M3 长期记忆开发计划](novel-memory-plan-2026-12-13.md)（`MEM-2.1` 已在 `GenerationTaskType` 预增 `reviewWriting`；`MEM-3.1/3.2` 提供活账本、POV 秘密护栏 `povUnawareGuard` 与活跃伏笔）。

---

## 0. 核心原则与代码契约约束

1. **Writer-Critic 严格分离**：审稿任务始终独立运行、默认低温度（`0.25`），只产出带原文引文 `quote` 与上游依据 `evidenceRef` 的结构化诊断清单，**绝不擅自改稿**。
2. **零额外数据库迁移**：
   - `GenerationTaskType.reviewWriting` 已由 M3 `MEM-2.1` 随迁预增；
   - 审稿报告直接复用 `GeneratedDraft(targetType: 'writing_review')`，单条批注的 `open | ignored | resolved` 状态存于草稿 `metadata.itemStatuses`，暂不新建独立审稿表。
3. **激活 `GenerationTaskType.reviewWriting` 的 5 处必改同步清单**：
   - `packages/shared-types/src/generation.ts`：`GENERATION_TASK_TYPES` 加入 `'reviewWriting'`；
   - `apps/api/src/modules/generation-references/generation.contracts.ts`：`standardGenerationTaskTypes` 加入 `'reviewWriting'`；
   - `apps/api/src/modules/generation/generation.types.ts`：`GENERATION_OUTPUT_RULES` 加入 `reviewWriting: { targetType: 'writing_review', targetId: (scope) => scope.sceneId ?? scope.chapterId!, draftType: 'reviewWriting', previous: true }`；
   - `apps/api/src/modules/prompts/prompts.service.ts`：新增 `getWritingReviewVersion(...)` 调用不可变 `getBuiltinVersion(...)`；
   - `apps/api/src/modules/generation/traced-generation-execution.service.ts`：`TracedExecution.intent`、`requireTarget()` 与 `promptVersion()` 补充 `reviewWriting`。
4. **前端延后至 v8 定稿**：本计划当前仅规划后端两批（`M4-1` / `M4-2`）；原 `M4-3` 审稿批注侧栏与「按建议局部改写」联动 UI 统一归入 v8 原型前端交接清单。

---

## 1. 阶段骨架（M4-1 ～ M4-2 后端，M4-3 归入 v8 交接）

```text
M4-1（审稿契约 + 确定性预检 + Critic 上下文与版本化 Prompt）
  [ ] CRIT-1.1  packages/shared-types/src/writing-review.ts 契约 + 确定性套话/禁词/字数预检器（复用 Q3-1 writing-craft.rules.ts）
  [ ] CRIT-1.2  ContextBuilder 新增 review_writing purpose + writing-review.prompts.ts + 证据锚定与段落回溯解析器

M4-2（后端审稿执行与批注状态）
  [ ] CRIT-2.1  WritingReviewGenerationService（激活 reviewWriting + SSE 流式端点 /ai-drafts/generation/writing-review/stream）
  [ ] CRIT-2.2  单条批注状态标记（open/ignored/resolved）与基于 currentVersionId 的 isStale 派生判定

M4-3（已延后至 v8 原型定稿后统一落地）
  [ ] CRIT-3    执笔长卷审稿批注面板 + 原文引文定位高亮 + 一键带入 Q4 局部选区改写闭环
```

---

## 2. 核心诊断条目契约（`packages/shared-types/src/writing-review.ts`）

```ts
export type WritingReviewCategory =
  | 'canon_conflict'  // 与已确认正史 / M3 既定事实矛盾
  | 'world_rule'      // 违背已确认世界律令（WorldRule）或代价条款
  | 'pov_leak'        // 越出 POV 视角或泄露 povUnawareGuard 秘密
  | 'ooc'             // 人物言行与人设 / voiceStyle / Relationship 冲突
  | 'beat_drift'      // 偏离 ScenePlan / SceneBeats 或漏接 nextSceneMust
  | 'pacing_cliche';  // 重复句式或命中去 AI 味套话/自定义禁词

export type WritingReviewSeverity = 'blocker' | 'warning' | 'suggestion';

export type WritingReviewIssue = {
  id: string;
  category: WritingReviewCategory;
  severity: WritingReviewSeverity;
  title: string;
  quote: string;                  // 命中的正文原文片段
  paragraphIndex?: number | null; // 后端按 quote 对齐的 0-based 段落索引
  reason: string;
  evidenceRef?: {
    sourceType: 'world_rule' | 'memory_record' | 'character' | 'relationship' | 'scene_handoff' | 'scene_plan' | 'writing_craft';
    sourceId?: string;
    label: string;
  } | null;
  suggestion: string;             // 可直接传给 Q4-3 局部选区改写的指令
  origin: 'deterministic' | 'llm';
};
```

---

## 3. 后端任务要点速览

- **`CRIT-1.1`**：导出 `WritingReviewIssue` 契约；实现 `runDeterministicWritingPrecheck({ content, writingCraft, targetWordCount })`，复用 `apps/api/src/modules/prompts/writing-craft.rules.ts` 的内置套话清单与 `writingCraft.forbiddenPhrases`，零 LLM 成本标出字面套话与字数严重偏差。
- **`CRIT-1.2`**：
  - 在 `apps/api/src/modules/context-builder/dto/build-context.dto.ts` 的 `contextPurposes` 追加 `'review_writing'`；
  - `ContextBuilderService` 组装带 `[P1] / [P2]` 段落编号的待审正文、本场 `ScenePlan`（含 `beats`）、上场 `nextSceneMust`、出场人物与 1 度 `Relationship`、命中 `WorldRule`、以及 M3 `MemoryRetrievalService` 返回的 `facts / threads / povUnawareGuard`；
  - `writing-review.prompts.ts`（`novel.reviewWriting.v1.0.0`）强调**“无问题即输出空数组 `[]`，宁缺毋滥，硬伤必须附 `quote` 与 `evidenceRef`”**；解析器对 `quote` 做原文偏移回溯，无法定位且无依据的条目自动降级或剔除。
- **`CRIT-2.1`**：按 §0 第 3 条激活 `reviewWriting`，在 `generation.controller.ts` 的 `@Controller('projects/:projectId/ai-drafts/generation')` 暴露 `writing-review` / `writing-review/stream` / `writing-review/context`；合并确定性预检与 LLM 诊断并按 `blocker > warning > suggestion` 排序落盘 `GeneratedDraft(targetType: 'writing_review')`，`metadata.baseVersionId` 记录被审正文版本 ID。
- **`CRIT-2.2`**：在 `AiDraftsController` / `AiDraftsService` 提供轻量接口更新 `writing_review` 草稿中单条 `issueId` 状态（`open | ignored | resolved`）；读取时对比 `metadata.baseVersionId` 与当前 `Scene.currentVersionId` / `Chapter.currentVersionId` 派生 `isStale: boolean`（沿用 Track B 的 Stale 语义）。

---

## 4. 终局 4 类穿帮验收用例

待 M4-2 完成后，在含 M3 活账本与世界律令的测试小说中构造 4 类样本验证：
1. **世界律令违背**：无代价违背硬 `WorldRule` → 检出 `world_rule`（`blocker`）并给出规则依据与原句 `quote`；
2. **POV 秘密泄密**：主角在 `povUnawareGuard` 条件下说出反派秘密 → 检出 `pov_leak`（`blocker`）；
3. **人物 OOC / 关系错位**：言行违背人设或既定敌对关系 → 检出 `ooc`（`warning`）；
4. **局部修复闭环**：将第 1 条审稿意见的 `quote` 与 `suggestion` 传入 `Q4-3` `rewrite_selection` 并应用 → 正文仅该片段更新、旧审稿报告自动变为 `isStale = true`。

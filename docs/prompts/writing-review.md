# 独立连续性审稿官 Prompt

版本：`novel.reviewWriting.v1.0.1`。实现位于 `apps/api/src/modules/prompts/writing-review.prompts.ts`，内置模板 ID 为 `builtin:writing-review:review_writing`，版本 ID 为 `builtin:novel.reviewWriting.v1.0.1`，注册入口为 `PromptsService.getWritingReviewVersion`。

目标是以独立 Critic 视角对目标场景或章节的非空激活正文执行连续性与设定审查，只输出结构化诊断 JSON，绝不自动重写、改写或续写正文。若未发现真实穿帮、规则违背或明确质量问题，直接输出 `{"summary":"未发现明显连续性或设定问题","issues":[]}`，严禁凑数编造。

## 变量与消息边界

- 输入模板变量唯一：`{{writingReviewInput}}`。
- `systemPrompt` 严格静态，不含任何动态字段或项目数据，负责定义 Writer-Critic 原则、6 类审查范围、硬伤红线、原文逐字引文要求、依据 `[id:...]` 锚定要求与严格 JSON 结构。
- 所有动态审稿依据均渲染进 `user` 消息的高信噪比中文简报：
  - 审稿目标与作品设定（`targetKind`、`chapter`、`scene`、`related.povCharacter`、`project`、`writingCraft`）；
  - 目标计划与场景交接（场景级含 `scenePlan` 与有序 `beats`、`previousHandoff` 的 `nextSceneMust/readerKnows/riskNotes`；章节级含 `chapterPlan` 与 `scenes` 摘要）；
  - 确认态世界律令（`worldRules`，优先全量包含 `isHardRule: true` 硬规则，最多 12 条，标注 `[id:...]` 与 `[硬规则]`）；
  - 长期记忆与信息差护栏（`memory.secrets.povUnawareGuard`、`memory.secrets.povKnown`、`memory.facts`、`memory.threads`，按当前章序严格截断，禁止未来章记忆倒灌，均标注 `[id:...]`）；
  - 相关确认态人物、地点与 1 度确认态关系网（`characters`、`locations`、`relationships`，均标注 `[id:...]`）；
  - 可选 `userGuidance` / `userInput` 审稿聚焦说明；
  - 待审激活正文：通过共享段落切分器渲染为 `[P1]`、`[P2]` 编号段落（`[P1]` 对应 0-based `paragraphIndex = 0`）。

## 6 类审查范围与硬伤红线

1. `canon_conflict`：与已确认正史、既定事实记忆（`facts`）、时间线、场景交接或人物既有状态矛盾。
2. `world_rule`：违背已确认世界律令（`WorldRule`），违背 `isHardRule: true` 硬规则或忽略代价/限制时必报 `blocker`。
3. `pov_leak`：视角越界或信息差泄密，`povUnawareGuard` 中 POV 未知秘密被 POV 角色知晓、回忆、推理得出或提及必报 `blocker`。
4. `ooc`：人物言行、性格、动机、说话风格或立场明显偏离已确认人物档案与关系设定。
5. `beat_drift`：明显偏离本场计划（`scenePlan` / `beats`）、章纲目标或上一场交接 `nextSceneMust`。
6. `pacing_cliche`：严重节奏拖沓、重复注水、模板化套话或违背写作工艺禁忌。

## 输出契约与解析校验

输出必须为单个严格 JSON 对象（解析器 `parseWritingReviewOutput` 仅接受纯 JSON 或完整外层 JSON 围栏，禁止截取中间片段）：

```json
{
  "summary": "发现 1 处硬规则违背与 1 处 POV 信息差泄密",
  "issues": [
    {
      "category": "world_rule",
      "severity": "blocker",
      "title": "施法未支付记忆代价",
      "quote": "林眠抬手推开星门，神色如常，未觉任何异样。",
      "paragraphIndex": 0,
      "reason": "硬规则要求每次开启星门必失去一段重要记忆，正文中林眠毫发无损且无代价表现。",
      "evidenceRef": {
        "sourceType": "world_rule",
        "sourceId": "rule-stargate-cost",
        "label": "星门记忆代价"
      },
      "suggestion": "在推开星门后补充林眠瞬间遗忘某段具体记忆的感官细节与代价后果。"
    }
  ]
}
```

- `quote` 必须为待审正文中逐字存在的连续原文片段，由 `parseWritingReviewOutput` 调用 `locateQuoteInContent` 回溯精确的 `paragraphIndex`、`startOffset`、`endOffset`。
- `evidenceRef.sourceId` 按 `sourceType` 对照审稿上下文白名单校验；非法或编造的 `sourceId` 会被剥离。
- 抗幻觉策略：属于硬伤类别（`canon_conflict` / `world_rule` / `pov_leak`）且既无法在正文中定位 `quote` 又无合法实体依据 ID 的条目直接丢弃；仅无法定位 `quote` 但具备合法依据的 `blocker` 降级为 `warning` 且 `paragraphIndex/startOffset/endOffset` 置为 `null`。
- 确定性预检与 LLM 结果合并时，同为 `pacing_cliche` 且 `startOffset` 重叠的条目优先保留确定性条目；最终按 `blocker > warning > suggestion`（同级确定性与段落靠前者优先）排序并初始化 `itemStatuses` 为 `'open'`。

## 缓存与追踪约定

- `ContextBuilderService.canReusePreview` 对 `review_writing` 恒返回 `false`，且不写入 `previewCache`，确保同 ID 正文、记忆、规则修改后热预览、冷构建与快照始终一致。
- `PromptsService.getWritingReviewVersion` 开启严格不可变身份校验；任何 `systemPrompt` / `userPrompt` / 元信息变更必须同步升级版本号并更新本文档。

## 变更记录

- `v1.0.1`（2026-12-20，TOOL-5）：在固定 `systemPrompt` 中追加只读/校验工具按需调用指引（对应 `writing.review` Profile），不改变 JSON 诊断契约。
- `v1.0.0`：首次定义独立连续性审稿官固定 `systemPrompt`、单模板 `{{writingReviewInput}}` 中文审稿简报、6 类审查维度、硬伤红线与严格 JSON 输出契约。

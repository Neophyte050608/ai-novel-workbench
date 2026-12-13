# 章节拆解与场景写作 Prompt 版本

源码：`apps/api/src/modules/prompts/scene-writing.prompts.ts`。

## 当前版本

| 模板 ID | 版本号 | 任务 | 输出契约 |
| --- | --- | --- | --- |
| `builtin:scene-writing:chapter_scenes` | `novel.generateChapterScenes.v1.0.0` | 章节拆解多场景与初始计划 | `{"scenes":[{title, goal, storyTimeLabel, povCharacterId, povCharacterName, primaryLocationId, primaryLocationName, outline, conflict, choice, consequence, readerPromise, readerPayoff, nextHook}]}` |
| `builtin:scene-writing:scene_plan` | `novel.generateScenePlan.v1.0.0` | 单场场景计划生成/细化 | `{title, goal, outline, conflict, choice, consequence, readerPromise, readerPayoff, nextHook}` |
| `builtin:scene-writing:scene_version` | `novel.generateSceneVersion.v1.1.0` | 单场正文起草 / 润色 / 定向改写 | 纯正文 + `<<<CHANGE_SUMMARY>>>` + 一句话版本说明 |
| `builtin:scene-writing:scene_recap` | `novel.summarizeScene.v1.0.0` | 完稿后提炼场景摘要与交接草案 | `{summary?: {summary, keyEvents, characterChanges, locationChanges, factionChanges, worldRuleChanges, newFacts, readerVisibleInfo}, handoff?: {readerKnows, actualChanges, openQuestions, promisesOpened, promisesClosed, nextSceneMust, riskNotes}}` |
| `builtin:scene-writing:chapter_version` | `novel.generateChapterVersion.v1.1.0` | 章节正文过渡衔接 / 润色 / 定向改写 / 按章纲起草 | 纯正文 + `<<<CHANGE_SUMMARY>>>` + 一句话版本说明 |
| `builtin:scene-writing:chapter_summary` | `novel.summarizeChapter.v1.0.0` | 基于当前章节正文与已确认场景摘要提炼章节摘要草案 | `{summary, keyEvents, characterChanges, newFacts}` |

## 正文输出协议

`scene_version` 与 `chapter_version` 直接输出完整小说正文，自然分段，无 JSON 包裹、Markdown 代码块、章节编号标题、大纲提要或作者旁白。正文末尾另起一行输出精确标记及一句话版本说明：

```text
林砚推开货栈的门，雨水从肩上落下来。他把货单摊在桌边，等着门外的人走近。
铜钟响了两下，脚步声停在了窗下。

<<<CHANGE_SUMMARY>>>
强化动作节奏并保留剧情事实
```

解析器 `parseProseWithOptionalSummary(text, defaultChangeSummary, minWords = 20)` 去除首尾空白，容错剥离包住整段输出的最外层 Markdown 围栏，再按第一个精确标记切分。缺标记时整段作为正文；说明为空或缺失时使用当前模式的默认说明。正文沿用 `countSceneWords` 的非空白字符计数，场景与章节均至少 20 字；版本说明不计入字数。旧 JSON 正文解析回退已删除，不再提取旧 JSON 的 `content` / `changeSummary` 字段，也不额外识别或拒绝包含 JSON 字样、花括号的合法纯正文。

发布载荷仍为 `{content, wordCount, changeSummary, basedOnVersionId}`，正文预览、模式元数据和版本来源保持原合同，生成结果先进入待审草稿。其余四类结构化任务继续使用原 JSON 协议。所有动态上下文仍放在 user 消息中，system 固定，user 模板占位符不变。

本变更仅交付后端协议；旧工作台流式预览须由 Q1-3 适配，与 Q1-1 成组发布，不代表旧 UI 已兼容。

## 叙事简报输入

六个写作入口的 user 占位符运行期值由 `formatWritingContextBrief(context)` 渲染，取代原始 JSON。`ContextSnapshot.payload` 仍保存完整结构化 JSON；本变更只改变发给模型的 user 文本。system、userTemplate 常量及版本身份全部保持，正文仍使用现有 `v1.1.0` 纯正文协议，其余结构化输出仍为 JSON。

简报按以下顺序输出有内容的节，空节、null、undefined、空数组不输出；有意义的 false 和 0 保留：

1. `【项目基调与执笔规范】`：项目档案、题材标签、项目显式提供的 writingCraft。按官方预设 key 读取静态 directive；仅 `antiAiClicheEnabled === true` 时加入九条红线。禁词、叙事偏好与范文保留原文。
2. `【分卷与章纲定位】`：当前卷章/章纲，以及规划入口的已有分卷、全书分卷、已有章纲、同卷章纲和关联章节。
3. `【本场目标与节拍】`：本场、ScenePlan、同章位置、已有/本章场景、下一场及其计划。节拍按输入数组顺序输出，保留 ID、顺序、情绪变化与篇幅权重。计划明确标为非既成事实；场景当前正文、已确认摘要/交接分别注明来源。
4. `【出场人物、状态与关系】`：POV、人物性格/声线/动机/状态、一度关系及真实端点 ID。
5. `【地点与相关世界设定】`：主要地点、地点/势力/物种/规则/世界物件/道具/能力；世界规则的标题、硬规则标记和原文保留。
6. `【紧邻前情与交接】`：前场/前章已确认摘要、各前场交接与当前章摘要。陈旧来源明确提示核对。兼容可选 continuity 尾段、尾段来源/缺失标记、跨章交接和前卷摘要。
7. `【长期记忆与保密护栏】`：兼容可选 memory facts、threads、POV 已知/未知秘密及召回理由；未知秘密明确禁止写成 POV 已知。
8. `【当前正文与本次指令】`：正文、模式/数量/目标字数、作者输入/指导/反馈、选区和锚点，以及编辑来源和显式选中草稿。候选统一标为 `[候选草稿，非正史]`，不因选中而确认。
9. `【可选实体 ID 目录】`：人物/地点使用 `id | 名称 | 别名`，模型可选择真实 ID。

正文、证据、反馈、引文、范文和连续性尾段不截断、不改写，保留换行和 Unicode。未知顶层字段不自动倾倒；局部开放状态/约束袋保留作者内容。没有 writingCraft 的目的不生成动态配置。

Q4 选区（beforeContext/selectedText/afterContext/mode，以及基准版本与偏移）和 M3 continuity/memory 目前仅有渲染兼容 fixture；本任务不实现其业务、召回、保密判断或锚点校验。

## 变更记录

- 叙事简报输入（2026-12-14，Q1-2）：
  - 六个 user 位置改用中文简报，覆盖真实 ContextBuilder 的场景、整章及摘要载荷。
  - system 与 userTemplate 固定常量未改，因此保持现有语义版本；不同项目配置通过真实 PromptsService 的同版本不可变检查。
  - 输入展示变化不改变结构化快照、输出解析或草稿确认流程。本次独立交付待审，尚未主集成或部署。

- 正文模板 `v1.1.0`（2026-12-13）：
  - `generateSceneVersion` 与 `generateChapterVersion` 改为纯正文与可选版本说明标记，移除旧 JSON 正文解析回退。
  - 统一场景与章节正文的最低有效字数为 20；保留模式、版本来源、预览、草稿发布与追溯合同。
  - 其余四类模板版本、system 与 JSON 输出格式不变。

- `v1.0.0`（2026-12-06）：
  - 发布章节拆解（`generateChapterScenes`）与单场计划（`generateScenePlan`），支持已有场景增量补全、前序章节摘要与同章交接承接、POV 人物/地点目录引用及基于待审草案的定向反馈重写。
  - 发布场景正文起草/润色/改写（`generateSceneVersion`）与完稿摘要/交接提炼（`summarizeScene`），正文支持基于当前激活版本润色改写，摘要与交接严格忠实于已写正文且采纳后落为 `draft` 草稿态。
  - 发布章节正文衔接/润色/改写/起草（`generateChapterVersion`）与章节摘要提炼（`summarizeChapter`），默认以 `transition` 模式顺滑多场装配后的过渡与文风统一，章节摘要采纳后落为 `draft` 草稿态等待作者手动确认。

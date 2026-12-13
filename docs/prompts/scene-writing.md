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

## 变更记录

- 正文模板 `v1.1.0`（2026-12-13）：
  - `generateSceneVersion` 与 `generateChapterVersion` 改为纯正文与可选版本说明标记，移除旧 JSON 正文解析回退。
  - 统一场景与章节正文的最低有效字数为 20；保留模式、版本来源、预览、草稿发布与追溯合同。
  - 其余四类模板版本、system 与 JSON 输出格式不变。

- `v1.0.0`（2026-12-06）：
  - 发布章节拆解（`generateChapterScenes`）与单场计划（`generateScenePlan`），支持已有场景增量补全、前序章节摘要与同章交接承接、POV 人物/地点目录引用及基于待审草案的定向反馈重写。
  - 发布场景正文起草/润色/改写（`generateSceneVersion`）与完稿摘要/交接提炼（`summarizeScene`），正文支持基于当前激活版本润色改写，摘要与交接严格忠实于已写正文且采纳后落为 `draft` 草稿态。
  - 发布章节正文衔接/润色/改写/起草（`generateChapterVersion`）与章节摘要提炼（`summarizeChapter`），默认以 `transition` 模式顺滑多场装配后的过渡与文风统一，章节摘要采纳后落为 `draft` 草稿态等待作者手动确认。

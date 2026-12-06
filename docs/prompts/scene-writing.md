# 章节拆解与场景写作 Prompt 版本

源码：`apps/api/src/modules/prompts/scene-writing.prompts.ts`。

## 当前版本

| 模板 ID | 版本号 | 任务 | 输出契约 |
| --- | --- | --- | --- |
| `builtin:scene-writing:chapter_scenes` | `novel.generateChapterScenes.v1.0.0` | 章节拆解多场景与初始计划 | `{"scenes":[{title, goal, storyTimeLabel, povCharacterId, povCharacterName, primaryLocationId, primaryLocationName, outline, conflict, choice, consequence, readerPromise, readerPayoff, nextHook}]}` |
| `builtin:scene-writing:scene_plan` | `novel.generateScenePlan.v1.0.0` | 单场场景计划生成/细化 | `{title, goal, outline, conflict, choice, consequence, readerPromise, readerPayoff, nextHook}` |
| `builtin:scene-writing:scene_version` | `novel.generateSceneVersion.v1.0.0` | 单场正文起草 / 润色 / 定向改写 | `{changeSummary, content}` |
| `builtin:scene-writing:scene_recap` | `novel.summarizeScene.v1.0.0` | 完稿后提炼场景摘要与交接草案 | `{summary?: {summary, keyEvents, characterChanges, locationChanges, factionChanges, worldRuleChanges, newFacts, readerVisibleInfo}, handoff?: {readerKnows, actualChanges, openQuestions, promisesOpened, promisesClosed, nextSceneMust, riskNotes}}` |
| `builtin:scene-writing:chapter_version` | `novel.generateChapterVersion.v1.0.0` | 章节正文过渡衔接 / 润色 / 定向改写 / 按章纲起草 | `{changeSummary, content}` |
| `builtin:scene-writing:chapter_summary` | `novel.summarizeChapter.v1.0.0` | 基于当前章节正文与已确认场景摘要提炼章节摘要草案 | `{summary, keyEvents, characterChanges, newFacts}` |

## 变更记录

- `v1.0.0`（2026-12-06）：
  - 发布章节拆解（`generateChapterScenes`）与单场计划（`generateScenePlan`），支持已有场景增量补全、前序章节摘要与同章交接承接、POV 人物/地点目录引用及基于待审草案的定向反馈重写。
  - 发布场景正文起草/润色/改写（`generateSceneVersion`）与完稿摘要/交接提炼（`summarizeScene`），正文支持基于当前激活版本润色改写，摘要与交接严格忠实于已写正文且采纳后落为 `draft` 草稿态。
  - 发布章节正文衔接/润色/改写/起草（`generateChapterVersion`）与章节摘要提炼（`summarizeChapter`），默认以 `transition` 模式顺滑多场装配后的过渡与文风统一，章节摘要采纳后落为 `draft` 草稿态等待作者手动确认。

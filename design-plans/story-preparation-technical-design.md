# 故事准备技术设计

Written against: `8b14e35`。业务与交互已确认，见 [业务方案](../docs/development/story-preparation-business-flow-2026-12-04.md) 和 [交互设计](story-preparation-interaction.md)。2026-12-04 技术决策已确认：一轮建议拆成多份草稿；关系随人物一起生成并作为独立草稿；修改已有对象放到下一步。本文其余内容按此执行。

## 现状

- 生成链路已有 `GenerationTask → ContextSnapshot → PromptVersion/PromptRender → GenerationTaskAttempt → GeneratedDraft` 的完整追溯，`ProjectProfileExecutionService` 是目前唯一走完这条链的服务，但任务类型和用途写死为卷宗。
- `GeneratedDraft.targetType` 是字符串，`AiDraftsService.applyDraft` 按 targetType 分发，目前支持章节、场景和卷宗五类。
- `Context Builder` 已声明 `generate_characters`、`generate_locations` 用途，但没有构建逻辑。`BuildContextDto` 只有章节、场景和草稿选择字段。
- 人物、地点、关系表都有 `canonStatus`、`sourceType`、`sourceId`，可以记录草稿来源。
- 前端 `profile-ai` 已有输入区、建议切换、纸墨样式和编辑会话保护，可复用。

## 数据模型

不新增表。

| 对象 | 变更 |
| --- | --- |
| `GenerationTaskType` | 新增 `generateStoryEntities`，通过一条 migration 追加枚举值。修改已有对象的任务类型随下一步追加 |
| `GeneratedDraft.targetType` | 新增 `story_character`、`story_location`、`story_relationship` |
| `GeneratedDraft.generationMetadata` | 记录 `kind`、`count`、`instruction`、`roundId`（等于 sourceTaskId）、`sourceRefs` |
| `GeneratedDraft.payload` | 人物和地点为对应表的字段；关系为 `{ sourceKey, targetKey, sourceId?, targetId?, relationType, description, ... }`，端点用本轮候选的 key 或已有对象 id |

一轮生成对应一个 `GenerationTask`，一次 attempt 按输出顺序产生多份草稿，每份草稿是一张卡片。这样“采用所选”“丢弃”“按意见调整单张卡片”直接复用现有按草稿的操作，部分采用不需要在一份草稿里记录子项状态。

## 上下文

`BuildContextDto` 增加 `count`。新增两个构建器：

| 用途 | 读取 |
| --- | --- |
| `generate_characters` | 当前小说档案、类型标签、本次数量与要求、已确认人物（按重要度）、已确认关系、已确认地点与规则的摘要、作者选中的手动草稿和其他待审建议、已有姓名与别名目录 |
| `generate_locations` | 当前小说档案、本次数量与要求、已确认人物的目标与行动摘要、已确认地点、势力与规则、作者选中的候选 |

候选在 payload 中带 `candidate: true` 和所属 `roundId`，正式资料带 `confirmed`。来源列表写入 `sourceRefs`，供页面“查看本次使用的资料”展示。

## 生成链路

把 `ProjectProfileExecutionService.execute` 的任务类型和用途改为参数，改名为 `TracedGenerationExecutionService`，卷宗调用方传入原值。新增 `StoryPreparationGenerationService`：

- `generate(projectId, { kind, count, instruction, selectedDraftIds, providerId, model, temperature })`：构建上下文，渲染 Prompt，执行，解析为多份草稿。
- 解析时按 kind 校验字段，只接受对应表的可写字段，丢弃多余字段。数量不足时按实际数量创建草稿，task output 记录 `expected` 和 `actual`。

Prompt 使用 `novel.generateStoryEntities.v1.0.0`，人物、地点及待审候选的反馈调整共享结构化输入与输出，放在 prompts 模块。已有资料的修改 Prompt 随下一步加入。

## 采用

`AiDraftsService.applyToTarget` 增加三个分支：

- `story_character`、`story_location`：创建记录，`canonStatus` 为 `confirmed`，`sourceType` 为 `generated_draft`，`sourceId` 为草稿 id。
- `story_relationship`：`ApplyAiDraftDto` 增加 `endpointMap`，把候选 key 映射到已有对象 id。两端都解析成功才创建关系，否则返回明确错误，由页面提示选择。

`GenerationReferencesService.validateDraftSource` 增加故事准备任务类型与三个 targetType 的对应关系。

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/projects/:projectId/ai-drafts/generation/story-entities` | 生成人物或地点，返回本轮草稿列表 |
| GET | `/projects/:projectId/ai-drafts?targetType=story_character&status=pending` | 已有接口，恢复待审建议 |
| PATCH | `/projects/:projectId/ai-drafts/:id` | 已有接口，保存编辑 |
| POST | `/projects/:projectId/ai-drafts/:id/apply` | 已有接口，body 增加 `endpointMap` |
| POST | `/projects/:projectId/ai-drafts/:id/discard` | 已有接口 |
| GET | `/projects/:projectId` | `_count.generatedDrafts` 返回待审故事建议数量，页面通过现有人物、地点接口计算已确认数量 |

## 前端

| 位置 | 变更 |
| --- | --- |
| `workspaceLocation.ts` | `WorkspaceSection` 增加 `preparation` |
| `workspaceNavigation.ts` | 在“小说卷宗”后加“故事准备”，count 为待审建议数 |
| `ProjectWorkspace.tsx` | 懒加载 `StoryPreparationWorkspace` |
| `features/story-preparation/` | `StoryPreparationWorkspace.tsx`、`useStoryPreparation.ts`、`storyPreparationModel.ts`、`storyPreparation.css`。输入区复用 `ProfileAiInput`，建议切换复用 `ProjectProfileDraftPicker` 的样式 |
| `EntityModule.tsx` | 增加 `onAiCompose` 属性，人物和地点页头部显示按钮。“AI 补充 / 修改”随下一步加入 |
| `NovelWorkspacePage.tsx` | 从 AI 候选创建成功后进入 `preparation`，手动创建仍进 `info` |
| `ProjectDossier.tsx` | 未填写提示区加跳转 |
| `projects/types.ts`、`projects.service.ts` | `_count.generatedDrafts` 统计待审故事建议 |

跳转通过 location 的 `preparationKind`、`preparationQuickEntry` 携带类别及快捷入口状态，AI 新书创建增加 `preparationFromAiCreate`。目标对象修改随下一步加入。

## 实施顺序

| 步骤 | 内容 | 验收 |
| --- | --- | --- |
| 1 | migration、上下文构建器、Prompt、生成服务、草稿解析 | 单元测试覆盖上下文来源、字段过滤、数量不足 |
| 2 | 采用分支、关系端点映射 | 集成测试覆盖部分采用、端点缺失 |
| 3 | 故事准备页面、导航、快捷入口、新书去向 | 页面检查空态、生成、编辑、采用、窄屏 |
| 4 | 接口文档、模块文档、Prompt 版本文档 | 文档链接检查 |

## 下一步

修改已有对象：新增任务类型、`story_entity_revision` 草稿、字段范围选择、baseline 校验和资料页的“AI 补充 / 修改”入口。

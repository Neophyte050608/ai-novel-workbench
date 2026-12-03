# 当前项目状态分析：ai-novel-workbench（2026-11-28）

> 历史状态快照。最新进度与计划见 [2026-12-03 项目进度与开发计划](project-progress-and-plan-2026-12-03.md)；本文中的事务、关系 UI、前端拆分和测试缺口已有后续交付，不能直接当作当前待办。

> 目的：结合当前代码、已有文档和历史规划，判断项目实际完成度、差距和后续制作重点。

## 1. 技术栈

### 前端

- React 18
- TypeScript
- Vite
- Semi Design
- React Query
- Zustand 已引入，但多数状态仍在页面组件内处理

### 后端

- NestJS
- TypeScript
- Prisma ORM
- PostgreSQL
- Redis / BullMQ 依赖已在项目中出现，但生成任务队列尚未真正启用
- Magpie-first LLM Provider

### 数据层

- `apps/api/prisma/schema.prisma`
- PostgreSQL 关系模型
- 预留 `KnowledgeChunk` / 向量相关能力
- 迁移较完整，覆盖项目、章节、场景、实体、关系、AI Draft、ContextSnapshot、GenerationTask 等

---

## 2. 关键目录

```text
apps/api/src/modules/
  projects/
  taxonomy/
  planning/
  chapters/
  scenes/
  characters/
  locations/
  factions/
  species/
  story-items/
  abilities/
  world-items/
  world-rules/
  relationships/
  ai-drafts/
  context-builder/
  llm-provider/
  prompts/
  generation/

apps/web/src/features/
  projects/
  planning/
  chapters/
  scenes/
  ai-drafts/
  llm-provider/
  settings/
```

---

## 3. 已实现能力

### 3.1 小说项目 / Project

已实现较完整的项目基础模型，包括：

- title / subtitle
- status
- logline / summary / premise / coreIdea / mainPlot / intro / storySeed
- worldview / eraBackground
- targetLength / estimatedChapters / wordsPerChapter
- language / writingStyle / tone / pov / protagonist
- Genre / Tag 关联
- 软删除

前端已具备：

- 书架
- 手动创建小说
- 项目信息编辑
- 进入小说工作台
- AI 创建小说 / AI 补全小说基础草案

已有一条项目基础草案生成链路：

```text
用户输入创意
  -> ProjectProfileDraftGenerationService
  -> ContextBuilder preview 或 global 空上下文
  -> LlmProvider.generateText / generateGlobalText
  -> 解析 JSON
  -> 生成 project_profile draft / candidate
  -> 用户审查字段
  -> apply 到 Project
```

注意：这条链路是项目基础信息专用链路，不是通用 GenerationTask 链路。

---

### 3.2 大纲规划 / Planning

已实现：

- Volume
- ChapterPlan
- 分卷 / 故事单元
- 章节计划
- 从 ChapterPlan 创建 Chapter
- confirm / archive / restore
- 前端 `PlanningWorkspace`

链路：

```text
Project -> Volume -> ChapterPlan -> Chapter
```

---

### 3.3 章节 / Chapter

已实现：

- Chapter
- ChapterVersion
- ChapterSummary

能力：

- 章节 CRUD
- 章节正文保存为版本
- 激活 ChapterVersion
- 章节摘要 CRUD
- 章节摘要 confirm / archive / restore
- 从场景正文装配 ChapterVersion
- 从已确认场景摘要汇总 ChapterSummary

`ChapterWorkspace.tsx` 已经把“章节 + 本章场景 + 场景计划 + 场景正文 + 摘要 + 交接 + 装配”整合到一起，基本兑现了之前“章节工作台应成为日常写作主入口”的方向。

---

### 3.4 场景 / Scene

后端实体：

- Scene
- ScenePlan
- SceneVersion
- SceneSummary
- SceneHandoff

能力：

- 场景基础信息 CRUD
- 场景计划 CRUD / activate
- 场景正文版本 CRUD / activate
- 场景摘要 CRUD / confirm / archive / restore
- 场景交接 CRUD / confirm / archive / restore
- profile / readiness 聚合
- 全局 SceneWorkspace
- 章节工作台内嵌场景写作流程

这是当前项目最有小说工作台特色、也最接近长期方向的部分。

---

### 3.5 实体资产

已实现大量基础资产模型与模块：

- Character / CharacterState / CharacterIdentity
- Location / LocationState / LocationRule / LocationFaction
- Faction / FactionState / FactionMembership / FactionRelation / FactionRule
- Species / SpeciesTrait / SpeciesAbility / SpeciesRule
- StoryItem / StoryItemState / StoryItemRule
- Ability / AbilityRule
- WorldRule
- WorldItem

前端 `ProjectList.tsx` 集中了大量实体工作台逻辑，能完成较多人工维护操作。

问题：`ProjectList.tsx` 文件过大，后续需要拆分。

---

### 3.6 通用关系 / Relationships

已实现后端通用关系模型：

- sourceType / sourceId
- targetType / targetId
- relationType
- description
- strength
- importance
- isCurrent
- startsAt / endsAt
- direction
- evidenceType / evidenceId
- canonStatus

后端能力：

- list / create / get / update / delete
- confirm / archive
- project 边界校验
- endpoint 校验
- 弱重复检测

差距：

- 前端关系 Tab 没有完全产品化。
- 通用关系与专用关系没有统一展示。
- 缺目标对象选择器和图谱视图。

---

### 3.7 AI Draft / Proposal

已实现 `GeneratedDraft`。

状态：

```text
pending
applied
discarded
superseded
```

API：

```text
GET    /projects/:projectId/ai-drafts
POST   /projects/:projectId/ai-drafts
GET    /projects/:projectId/ai-drafts/:draftId
PATCH  /projects/:projectId/ai-drafts/:draftId
POST   /projects/:projectId/ai-drafts/:draftId/discard
POST   /projects/:projectId/ai-drafts/:draftId/apply
POST   /projects/:projectId/ai-drafts/:draftId/regenerate
```

P1 apply 支持：

- chapter_version
- scene_version
- scene_plan
- chapter_summary
- project_profile

问题：

- regenerate 目前还是 mock。
- apply 部分路径缺少完整事务。
- GeneratedDraft 尚未和 GenerationTaskAttempt / PromptRender / ContextSnapshot 强绑定。

---

### 3.8 Context Builder

已实现 `ContextBuilderService`。

支持 purpose：

- generate_project_profile
- generate_chapter
- generate_scene

能力：

- preview
- create snapshot
- list snapshots
- get snapshot
- sourceRefs
- tokenEstimate
- metadata
- 默认读取 confirmed 基础资产
- pending drafts 默认不进上下文，除非显式选择

已读取来源包括：

- Project
- Genre / Tag
- Chapter / Volume / ChapterPlan
- previous ChapterSummary
- Scene / ScenePlan / SceneSummary / SceneHandoff
- POV Character
- primary Location
- confirmed top assets
- selected drafts

这是后续 AI 生成链路的关键地基。

---

### 3.9 LLM Provider

已实现：

- LLMProvider
- SecretCredential
- MagpieAdapter
- MockAdapter
- LlmProviderService
- Magpie discover / models / test
- provider CRUD
- 默认 provider
- gateway key SecretStore 保存
- 非流式 generateText
- adapter 层 streamText

前端已有 `LlmProviderSettings.tsx`。

但通用 GenerationService 尚未接入。

---

### 3.10 Generation / 生成任务

当前最大缺口。

虽然表和文档存在：

- GenerationTask
- GenerationTaskAttempt
- GenerationEvent
- PromptTemplate
- PromptVersion
- PromptRender
- ContextSnapshot

但 `GenerationService` 仍是 placeholder。

也就是说，当前真正调用 LLM 的是项目基础草案服务，而不是通用生成编排。

---

## 4. 和长期规划的差距

### 4.1 AI 生成闭环未完成

缺少完整链路：

```text
GenerationTask
  -> ContextSnapshot
  -> PromptVersion / PromptRender
  -> LLMProvider
  -> GenerationEvent / SSE
  -> GeneratedDraft
  -> 用户确认
  -> SceneVersion / ChapterVersion / Summary / Memory
```

### 4.2 小说记忆还未成为一等模块

已有：

- ChapterSummary
- SceneSummary
- SceneHandoff
- Fact
- KnowledgeChunk
- CharacterState
- Relationship

缺少：

- MemoryRecord / EvidenceRef
- 记忆页面
- 从章节/场景摘要抽取记忆
- 正文证据定位
- reader visibility / character knowledge
- 记忆进入 Context Builder 的解释策略

### 4.3 关系产品化不足

后端地基好，但还缺：

- EntityRelationsPanel
- 目标对象选择器
- 动态关系类型
- generic + 专用关系统一展示
- 图谱
- AI 关系建议

### 4.4 缺创作首页 / 小说仪表盘

需要展示：

- 当前写到哪章哪场
- 缺正文的章节
- 未确认摘要
- 缺交接场景
- pending AI 草稿
- 下一步建议
- 最近编辑

### 4.5 Prompt 管理未真正落地

schema 有 PromptTemplate / PromptVersion / PromptRender，但实际 prompt 仍写在业务服务中。

需要尽快从代码中抽出，进入 Prompt 模块。

### 4.6 SSE / 流式生成缺失

已有 adapter 能力和 GenerationEvent 表，但还缺：

- SSE endpoint
- 事件落库
- 前端 generation feature
- 中断恢复
- 流式展示

### 4.7 成稿 / 导出缺失

缺：

- 全书阅读预览
- 分卷/章节合并
- 缺失检查
- Markdown / TXT / DOCX / EPUB 导出
- 完稿状态

---

## 5. 工程风险

### 5.1 文档与代码状态漂移

部分文档仍显示待做，但代码已有实现。后续开发前需要同步状态，避免误判。

### 5.2 GenerationTask 表存在但 Service 未落地

如果后续业务继续直接调用 LLM，会绕过任务、上下文、prompt render、事件、attempt、审计链路。

### 5.3 Prompt 散落在业务代码

`ProjectProfileDraftGenerationService` 中直接拼 prompt，长期必须迁移到 Prompt 模块。

### 5.4 AiDraft apply 事务风险

正式目标写入和 draft 状态更新应在同一事务内完成。

### 5.5 前端核心文件过大

重点拆：

- ProjectList.tsx
- ChapterWorkspace.tsx

建议拆出：

- ProjectWorkspaceShell
- ProjectInfoPanel
- EntityModulePanel
- EntityRelationsPanel
- ChapterWritingFlow
- SceneResourcePanel
- AiDraftReviewPanel

### 5.6 作者界面仍暴露过多 ID / JSON

长期应改成版本选择器、实体选择器、关系卡片、事实卡片、证据片段。

### 5.7 状态语义分散

需要统一解释：

- status
- canonStatus
- isCurrent
- currentVersionId
- currentPlanId
- deletedAt
- sourceType / sourceId

### 5.8 Context Builder 后续可能 token 失控

需要补：

- context budget
- source selection reason
- relevance ranking
- visibility rules
- open thread filter

### 5.9 测试与 lint 不完整

尤其需要补：

- GenerationService 单测
- PromptRender 快照测试
- AiDraft apply 事务测试
- ContextBuilder 大上下文测试
- 前端章节工作台交互测试
- SSE 契约测试

---

## 6. 状态判断

当前项目已经具备扎实的结构化小说工作台地基：

- 小说项目
- 分卷 / 章节计划
- 章节版本
- 场景计划 / 正文 / 摘要 / 交接
- 实体设定
- 通用关系
- Context Builder
- LLM Provider
- AI Draft
- 项目基础草案 AI 生成

但它还没完成真正的 AI 小说生成闭环。

下一步最关键的是跑通：

```text
当前 Scene
  -> Context Builder
  -> PromptRender
  -> LLM Provider
  -> GeneratedDraft(scene_version)
  -> 用户 apply
  -> SceneVersion
```

这条链路一旦成立，项目就会从“结构化小说工作台”进入真正的“AI 生成工作台”。

# 数据库 Schema 总览

> 权威定义见 `apps/api/prisma/schema.prisma`（当前共 52 个 Prisma Model）。所有结构变更必须通过 `pnpm db:migrate` 生成并应用新迁移，禁止改写已应用迁移（[ADR 0005](../adr/0005-use-prisma-migrate.md)）。MEM-2.1 前实际为 51 个模型，旧概览误记为 50；新增两表、移除一表后净增一个模型，已用 schema 正则与 Prisma DMMF 双重核实。

## 通用表约束

- 所有业务表包含 `id`、`createdAt`、`updatedAt`。
- 项目内资源统一包含 `projectId`，优先使用 `deletedAt` 软删除。
- 世界观实体与摘要/交接使用 `canonStatus`（`draft` / `confirmed` / `archived`）区分待确认与正史。
- 生成追溯关联采用标量 ID + 复合索引 + 应用层 `GenerationReferencesModule` 集中校验（[ADR 0009](../adr/0009-generation-business-references.md)）。

---

## 1. 立项与分类域（Project & Taxonomy）

- `Project`：小说顶层档案（标题、简介、题材方向、篇幅、风格约束、状态等）。
- `Genre` / `Tag`：受控题材与标签字典表（经 `pnpm db:seed` 初始化，禁用自由文本长期替代）。
- `ProjectGenre` / `ProjectTag`：项目与题材/标签关联表。

## 2. 规划与写作域（Planning / Chapters / Scenes）

- `Volume`：分卷结构与排序。
- `ChapterPlan`：章节规划（目标、冲突、出场、大纲说明、状态与归属分卷）。
- `Chapter`：章节元信息与 `currentVersionId` 指针。
- `ChapterVersion`：章节正文不可变快照（装配或 AI/人工写入均生成新版本）。
- `ChapterSummary`：章节摘要（含 `chapterVersionId` 与独立 `canonStatus`）。
- `Scene`：章节下属场景（排序、故事时间签 `storyTimeLabel`、`currentVersionId` 等）。
- `ScenePlan`：场景计划（目标、POV、地点、冲突、节拍等）。
- `SceneVersion`：场景正文不可变快照。
- `SceneSummary`：场景摘要（含 `sceneVersionId` 与独立 `canonStatus`）。
- `SceneHandoff`：场景交接卡（含 `sceneVersionId` 与承接要点，用于下一场/下一章衔接）。

## 3. 世界观与故事资产域（Story Assets & Relationships）

所有 8 类资产均建有 `(projectId, deletedAt, canonStatus, importance)` 热查询复合索引：

- **人物**：`Character`（含 `aliases`、`roleType`、`fieldStatus`）、`CharacterState`、`CharacterIdentity`。
- **地点**：`Location`（含 `fieldStatus`）、`LocationState`、`LocationRule`、`LocationFaction`。
- **势力**：`Faction`、`FactionState`、`FactionMembership`、`FactionRelation`、`FactionRule`。
- **物种**：`Species`、`SpeciesTrait`、`SpeciesAbility`、`SpeciesRule`。
- **道具**：`StoryItem`、`StoryItemState`、`StoryItemRule`。
- **能力**：`Ability`、`AbilityRule`。
- **规则与通用条目**：`WorldRule`、`WorldItem`（窄化为通用杂项设定）。
- **统一关系网络**：`Relationship`（跨实体有向/双向关系，含标准类型、`label`、说明与证据引用）。

## 4. AI 编排、草稿与追溯域（Generation / Prompts / Context / Drafts）

- `PromptTemplate` / `PromptVersion` / `PromptRender`：Prompt 资产版本化与单次生成渲染留痕。
- `ContextSnapshot`：某次生成冻结的结构化上下文 `payload`、`sourceRefs` 与 token 估算。
- `LLMProvider` / `SecretCredential`：模型供应商配置与加密密钥存储（`DatabaseSecretStore`）。
- `GenerationTask`：持久化生成任务（归属、目标 ID、任务类型、状态、幂等 `requestKey` / hash）。
- `GenerationTaskType`：数据库共 16 个值；`reviewWriting` 在 MEM-2.1 中仅预增，留给 M4 激活。当前运行时仍为原 13 个任务，`continueChapter` / `extractFacts` / `reviewWriting` 均未加入 active registry、标准任务或 outputs；`extractFacts` 留给 MEM-4.2 激活。
- `GenerationTaskAttempt`：每次模型调用尝试（`attemptNo`、`rawOutput`、有效配置、`tokenUsage`、错误）。
- `GenerationEvent`：关键阶段与终态事件记录（流式中间 delta 由内存 `GenerationProgressBus` 推送，不再高频写库）。
- `GeneratedDraft`：AI 审阅草稿统一载体（`projectId?`、`targetType`、`targetId?`、`payload`、`status`、`sourceTaskId`、`sourceAttemptId`、`sourceRefs`、`appliedTargetType`/`appliedTargetId`）。

## 5. 记忆与检索预留域（Memory）

- `MemoryEntry`：项目内长期叙事活账本，`type` 为 `fact` / `thread` / `secret`，`status` 为 `active` / `closed`，`trustState` 为 `auto` / `confirmed` / `pinned`；默认 `active`、`confirmed`、重要度 `3`。包含章序快照、出处摘要、来源标量、扩展 JSON、审计和软删除字段；`supersededBy` 自引用删除时 `SetNull`，项目删除时 `Cascade`。
- `MemoryEntityLink`：条目与故事实体的关联及秘密知情关系，`role` 为 `about` / `knows`，默认 `about`；`(memoryEntryId, entityType, entityId, role)` 唯一，项目或条目删除时 `Cascade`。含审计字段，无独立软删除字段。
- 上述两表使用 **四个**枚举（`MemoryEntryType` / `MemoryEntryStatus` / `MemoryTrustState` / `MemoryEntityRole`）；计划 §2.1 的“三个”是计数笔误，以具体 schema 为准。已在唯一迁移中替代并删除旧 `Fact` / `FactType`，删除风险与验证见 [迁移说明](migrations/README.md)。
- 数据库只校验两个独立的项目/条目外键，不保证 link 与 entry 同项目，也不保证自引用取代链同项目。实体类型/ID、章场 ID、来源 ID 均为标量；重要度范围、秘密角色适用性、章序同步及软删除过滤由后续领域服务负责，MEM-2.1 尚未实现这些业务能力（见 [novel-memory.md](../modules/novel-memory.md)）。
- `KnowledgeChunk`：远期向量检索 / pgvector 预留表。

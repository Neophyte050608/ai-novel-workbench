# Novel Memory 模块

## 职责

维护长篇小说的一致性记忆。

## 核心实体

- ChapterSummary
- Fact
- CharacterState
- Relationship
- KnowledgeChunk，后续 RAG 预留

## 作用

Novel Memory 解决：

- 前文发生过什么
- 哪些事实是正史
- 角色当前状态
- 角色/势力/物品之间的关系
- 哪些内容可进入后续上下文

## 规则

1. Fact 必须有 canonStatus。
2. CharacterState 必须可追溯来源。
3. ChapterSummary 是后续章节生成的重要输入。
4. Relationship 使用通用 source/target 模型，先支撑角色关系，后续支撑组织、地点、物品关系。
5. KnowledgeChunk 只做预留，不在 MVP 强依赖向量检索。

## 轻量化「编年年表」子视角与反过度设计边界（2026-12-06 确认）

为解决长篇创作中的“前史年代顺序记忆、倒叙/插叙核对与 AI 上下文时空一致性”痛点，同时避免增加作者心智负担，时间线收敛为 **记忆册内的「编年年表」子视角**：

- **明确不做**：不单开重型一级时间线模块；不做复杂历法系统或精确日期计算器；不做横向甘特图/多泳道排期表。
- **90% 自动投影（零维护）**：正文事件默认从已确认的 `ChapterSummary.keyEvents`、`Scene.storyTimeLabel`、`*State` 阶段变迁与 `Relationship` 关键转折自动汇总，作者无需重复录入。
- **10% 极简前史补录**：仅针对正文开篇之前的书外大事件，后续在排期落地时引入极简 `TimelineEvent`（复用 `DraftTargetType.timeline_event`），只需 `title`、`timeLabel`（自由文本如“三十年前·深秋”）、`sortOrder`（相对顺序微调）、`summary` 与可选关联实体/章号；正文对白提及的前史线索亦可由书灵提炼为灵光候选等待收录。
- **核心阅读能力**：竖向宣纸古书年表，提供 **「按故事时间（编年）」/「按写作章序（叙事）」** 双轨切换（自动还原倒叙/插叙的真实发生位置与出场位置）以及 **单人物 / 单势力轨迹过滤**。
- **落地节奏**：本边界仅先锁定设计与产品方向，暂不提前新增 Prisma schema / migration，待记忆册里程碑启动时再落地持久化。

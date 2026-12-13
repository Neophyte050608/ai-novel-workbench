# Novel Memory 与上下文连贯性模块

> 2026-12-13 架构定型：结合仓库内 15+ 外部 AI 小说项目调研（见 [行业与竞品调研结论汇总](../research/summary.md)）与反过度设计复盘，正式收敛为 **「三层连贯性上下文栈 + 极简 2 表长期活账本 + 半自动整章收工」** 架构。实施任务单见 [M3 开发计划与任务拆分](../development/novel-memory-plan-2026-12-13.md)。

---

## 1. 模块定位与核心原则

长篇小说创作的核心痛点不是“缺一个庞大的事实数据库”，而是**换场/换章不断档、写到几十章后不吃书、不丢伏笔、不提前剧透、同时不把作者拖进“每章审 20 次”的创作 ERP**。

本模块遵循五条刚性原则：

1. **短期连贯与长期记忆统一治理**：不仅沉淀跨章长期记忆，同时打通“贴身接续（尾段 + Handoff）→ 卷章压缩 → 长期活账本”的三层上下文栈。
2. **结构化 + 名称/别名触发优先于 RAG**：遵循 [ADR 0004](../adr/0004-structured-context-builder-before-vector-rag.md)，不把向量检索当作第一记忆源；优先通过章节位置裁剪、出场实体与 `aliases` 扫描实现零成本精准召回。
3. **不兼容废弃旧壳**：作为本地项目，正式落地时直接以 `MemoryEntry` / `MemoryEntityLink` 替代当前零引用的旧 `Fact` 表，不维护双轨写入路径。
4. **低打扰半自动 + 铁律不可静默覆盖**：正文定稿后后台半自动提炼增量记忆，汇总为**每章 1 次「本章收工单」**批量确认；仅**冲突 / 推翻旧设定 / 伏笔收束 / 触碰作者钉死铁律（`pinned`）**时高亮提醒。
5. **所见即所喂（写作页内联为主）**：作者日常 90% 的查看与控制发生在「章节执笔」侧栏的「本场记忆简报」（展示本次注入项、入选原因与单次开关），独立「记忆册」作为轻量总览视图存在。

---

## 2. 职责与不负责边界

### 负责什么

- 维护项目内**当下仍有效**的长期叙事活账本（`MemoryEntry`）及其与故事实体的关联（`MemoryEntityLink`）：
  - `fact`：已发生或已确立的剧情定论、世界既定细节与持续生效约束（例如角色持续伤势、规则实证、物件归属变化）。
  - `thread`：尚未了结的伏笔、悬念与承诺（支持可选的计划收束章提醒）。
  - `secret`：秘密与信息差账本，显式区分**作者掌握的真相、读者是否已知（`readerKnows`）、以及哪些角色已知（`knows`）**。
- 面向 `ContextBuilderService` 提供**按当前写作章序切片**的精准召回服务（`MemoryRetrievalService`），输出结构化记忆载荷、每条入选原因（`reason`）与 `sourceRefs`。
- 提供章节/场景正文或摘要定稿后的半自动提炼链路，生成待审 `GeneratedDraft(targetType: 'memory_proposal')` 并在作者确认后事务化写入或更新正史记忆。
- 提供「本场记忆简报」「本章收工单」「悬着伏笔」「秘密账本」「按实体查经历」等聚合读模型，以及旧章重开时的派生记忆复核提示。

### 不负责什么

- **不替代 `*State` 与 `Relationship`（D4 边界）**：人物/地点/势力/道具的阶段属性快照仍归各实体 `*State` 表；实体间关系仍归 `Relationship` 表。Novel Memory 不重复录入实体档案字段。
- **不替代 `ChapterSummary` / `SceneSummary` / `SceneHandoff`**：摘要与交接单是记忆提炼的上游输入和 L1/L2 上下文来源，不属于长期活账本本体。
- **不做重型状态机与独立多对多证据表**：不做四态伏笔工单流转，不存 `unaware` 反向关系，不为每条记忆维护独立的 `MemoryEvidenceRef` 多对多关系表。
- **不直接调用 LLM、不拼核心 Prompt、不绕过 `GeneratedDraft` 直接写入 `confirmed` / `pinned` 正史**。
- **不在 M3 首版引入 pgvector 向量检索、多 Agent 自动审稿、复杂历法时间线或独立 Continuity Review 系统**。

---

## 3. 三层连贯性上下文架构

在规划与写作生成（`generate_chapter_plan` / `generate_chapter_scenes` / `generate_scene_plan` / `generate_scene` / `generate_chapter`）时，上下文按严格位置边界组装（所有长期记忆与实体状态均按 `<= 当前章序` 过滤，防止回改旧章时未来剧透倒灌）：

| 层级 | 组成内容 | 审核成本 | 解决的问题 |
| --- | --- | --- | --- |
| **L1 贴身接续层** | • 同章上一场（或**跨章上一章最后一场**）的末尾正文片段（400–600 字）<br>• 对应上一场的 `SceneHandoff` | **0 审核**（程序自动截取定稿正文与交接） | 消除同章换场及**跨章首场**的动作、场景、情绪与对话断档 |
| **L2 卷章压缩层** | • 最近 3–5 章已确认 `ChapterSummary`<br>• 更早分卷的 `Volume.summary`（直接复用现有字段，不新增表） | 随章摘要轻确认 | 保住中程剧情推进与全书主线节奏，不因滑动窗口截断而失忆 |
| **L3 长期活账本层** | • **实体/别名自动触发**：用本场 `ScenePlan` + 上场 `Handoff` 扫描全书实体 `name` 与 `aliases`，命中后带出该章序及之前的最新 `*State` 与关联 `fact`<br>• **POV 信息差护栏**：围绕本场 POV 与出场人物切片 `secret`，显式输出 `[作者真相 / 读者已知 / 当前人物已知与未知]`<br>• **伏笔牵引**：命中出场实体 **或** 临近 `payoffHintChapterOrder` 的 `active` `thread`<br>• **作者铁律**：常驻有效的 `pinned` 核心条目 | **半自动 + 每章 1 次「本章收工单」**；仅冲突/收束/铁律高亮 | 写到 50–200 章不吃书、不提前剧透、不遗忘伏笔，同时无噪音稀释注意力 |

---

## 4. 极简数据模型（2 表核心，替代废弃 `Fact`）

落地时在 Prisma migration 中新增 `MemoryEntry` 与 `MemoryEntityLink`，同时移除零引用的旧 `Fact` 模型及 `FactType` 枚举；`KnowledgeChunk` 继续保留作为未来语义检索预留层。

### 4.1 `MemoryEntry`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` / `projectId` | `String` | 主键与项目边界 |
| `type` | `MemoryEntryType` | `fact`（既定事实与持续约束）\| `thread`（伏笔/悬念/承诺）\| `secret`（秘密与信息差） |
| `title` | `String` | 简短标题（用于侧栏简报与收工单一眼扫读） |
| `content` | `String` | 精炼叙事表述（面向作者与模型直接可读） |
| `status` | `MemoryEntryStatus` | `active`（当下有效 / 仍悬着）\| `closed`（已收束 / 已失效 / 已放弃） |
| `trustState` | `MemoryTrustState` | `auto`（书灵半自动摘录）\| `confirmed`（作者收工确认正史）\| `pinned`（作者钉死铁律，AI 不可自动覆盖） |
| `readerKnows` | `Boolean?` | `secret` 专用：读者截至当前是否已经知晓 |
| `importance` | `Int` (`1–5`, default `3`) | 重要度，用于预算裁剪排序 |
| `originChapterId` / `originSceneId` | `String?` | 首次确立的章/场引用（普通业务 ID + 索引） |
| `originChapterOrder` | `Int?` | 首次确立时的章序快照，用于 `<= 当前章序` 防倒灌切片（章重排时同步维护） |
| `lastChapterId` | `String?` | 最近推进、补充或收束的章节 ID |
| `payoffHintChapterOrder` | `Int?` | `thread` 可选字段：计划收束的目标章序，用于临期提醒 |
| `evidenceSummary` | `String?` | 轻量出处摘录（如“第 3 章 #2 阿雾提到灯灭名册自改”），替代重型独立证据表 |
| `supersededById` | `String?` | 自引用：被新事实推翻或替换时指向新 `MemoryEntry` |
| `sourceType` / `sourceId` | `String?` | 来源追溯（如 `generated_draft` / `manual`） |
| `metadata` | `Json?` | 扩展槽位（如历史演化简记、旧章重开复核标记等） |
| `createdAt` / `updatedAt` / `deletedAt` | `DateTime` | 审计与软删除字段 |

### 4.2 `MemoryEntityLink`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` / `projectId` | `String` | 主键与项目边界 |
| `memoryEntryId` | `String` | 外键关联 `MemoryEntry`（Cascade） |
| `entityType` | `String` | `character` \| `location` \| `faction` \| `species` \| `world_rule` \| `story_item` \| `ability` |
| `entityId` | `String` | 对应实体 ID |
| `role` | `MemoryEntityRole` | `about`（关联实体，用于出场/别名精准召回）\| `knows`（仅 `secret` 使用：已掌握该秘密的人物/势力；**默认未关联即不知道，不存 `unaware`**） |
| `createdAt` / `updatedAt` | `DateTime` | 审计字段 |

---

## 5. 半自动提炼与人机分工规则

1. **触发机制**：
   - 当章节定稿（或确认章节/场景摘要）时，后端可半自动创建 `GenerationTask(type: extractFacts)` 执行记忆提炼，结果统一落为 `GeneratedDraft(targetType: 'memory_proposal')`；也支持作者随时通过 `POST /api/projects/:projectId/ai-drafts/generation/memory-extraction(/stream)` 手动触发“重新提炼本章”。
2. **提案动作类型**：
   - 单次提炼返回结构化变更包，每项操作明确为：`create`（新增条目）、`update`（补充描述或新增知情人）、`close`（收束伏笔或标明失效）、`supersede`（以新事实取代旧条目）、`conflict`（仅告警，发现与已有正史或 `pinned` 铁律矛盾）。
   - M3 首版收工单聚焦 `MemoryEntry` / `MemoryEntityLink` 单域写入，不混入 `CharacterState` / `Relationship` 跨三域自动反哺（留待后续按需扩展）。
3. **审核与写入规则**：
   - **整章一次批处理**：前端以「本章收工单」集中展示本章所有待审变更，常规新增项默认勾选，作者只需取消不需要的项，通过 `POST /api/projects/:projectId/ai-drafts/:draftId/apply`（传入 `selectedIndexes` 与可选 `allowPinnedOverride`）即可在单事务内幂等写入 `MemoryEntry` / `MemoryEntityLink`（`trustState = confirmed`）。
   - **高风险强提示**：`conflict`、`supersede`、`close` 以及任何试图修改 `pinned` 条目的提案默认展开标红，绝不静默应用。
   - **未确认不阻塞写作**：`trustState = confirmed | pinned` 默认进入后续写作上下文；若作者选择暂不处理收工单，可在写作侧栏显式勾选参考某条待审/自动摘录项（严格保留 `candidate` 标记，不会自动转正）。
   - **旧章回改提示**：当作者修改并激活了已有章节的新正文版本时，若该章下存在派生 `MemoryEntry`，后端自动标记 `metadata.needsReview = true`，界面温和提示“本章正文已变更，可重新提炼记忆”，由作者决定是否触发重抽。

---

## 6. 写前简报与轻量总览边界（前端交互规则，归入 v8 原型统一落地）

> 2026-12-13 决策：M3 先行交付完整后端 API 与上下文注入（`M3-1`～`M3-4`），以下前端界面待 `book-spirit-v8-desk` 正式定稿后统一落地，避免旧页面二次返工。

- **主入口（执笔长卷右栏 · 本场记忆简报）**：
  - 展示本次生成即将注入的 L1/L2/L3 摘要，每条 L3 记忆附带极短**入选原因**（如 `本场POV`、`别名命中`、`临期伏笔`、`秘密边界`、`作者铁律`）。
  - 支持对单条记忆做**单次生成的显式排除**（传入 `excludedMemoryIds`），不修改底层正史数据。
- **辅入口（独立「记忆册」轻量总览）**：
  - 仅聚焦 3 个高频查询抽屉：**悬着伏笔**（按临期排序）、**秘密账本**（一眼看清真相/读者/知情人矩阵）、**按人物/实体查经历**，避免千条流水账式大表格。
- **交互确认前置**：按 `AGENT.md §13.9`，正式开发前端前需确认 v8 原型中的侧栏简报、收工单与「记忆册」导航落位。

---

## 6.1 已实施后端边界（MEM-2.2）

`NovelMemoryModule` 仅依赖 `PrismaModule`，领域服务直接校验项目、七类实体及来源章场的项目范围，不依赖 Chapters、Scenes、ContextBuilder、AiDrafts 或 Generation 的业务服务。Chapter → NovelMemory 是单向依赖，架构测试同时约束文件依赖、业务模块无环和原有 Prisma 属主边界。

所有接口以 `/api/projects/:projectId/memories` 为根，Controller 仅转交 DTO：

| 方法与路径 | 行为 |
| --- | --- |
| `GET /` | 返回 `{ items, total, page, pageSize }`，包含 `entityLinks`；`page` 默认 1，`pageSize` 默认 30、上限 100 |
| `GET /overview` | 返回 `{ openThreads, secrets, counts: { activeFacts, openThreads, activeSecrets, pinnedCount, needsReviewChapters } }` |
| `GET /:entryId` | 读取本项目未软删除条目及 links |
| `POST /` | 手动创建，默认 `active / confirmed / importance=3 / sourceType=manual` |
| `PATCH /:entryId` | 更新白名单 scalar、metadata 和显式提供的 `entityLinks` |
| `DELETE /:entryId` | 软删除，保留 links 与取代链历史 |
| `POST /:entryId/close` | 关闭；pinned 需要 `allowPinnedOverride: true` |
| `POST /:entryId/reopen` | 作者显式重新开启，保留 pinned 与正文；已被取代的条目返回 409 |
| `POST /:entryId/pin` | 作者显式钉住，保留状态与正文 |

列表支持 `type / status / trustState / entityType+entityId / originChapterId / needsReview / search`。实体类型和 ID 必须一起提供；`needsReview` 接受布尔值或查询串 `true / false`，字符串 `false` 不会变成真。搜索按标题或正文忽略大小写匹配。thread 列表和总览伏笔按 `payoffHintChapterOrder asc nulls last / importance desc / id asc` 排序；其他列表按 `importance desc / id asc`。总览仅展示 active 条目，伏笔、秘密数组各最多 100 条，但 counts 覆盖全部匹配条目。`needsReviewChapters` 对全部未删且待复核的条目按非空 `originChapterId` 去重计数。

创建必须提供非空 `type / title / content`，更新不能为空或只有 override 标志，也不能清空标题、正文。type、status、trustState、importance、JSON、布尔值与章序严格校验，Prisma 操作对象、客户端主键、项目重写及取代指针不在写入白名单。links 仅允许七类实体与 `about / knows`，引用必须同项目且未删；`knows` 仅用于 secret。links 按 `(projectId, entityType, entityId, role)` 去重，更新省略 links 时保留，显式数组替换，`[]` 清空；从 secret 改为其他类型时清除原 knows links。非 secret 的 `readerKnows` 和非 thread 的 `payoffHintChapterOrder` 规范化为 null。

指定 `originChapterId` 时查询真实 `orderIndex` 回填，显式非空 order 不匹配返回 400；没有来源章不能单独写章序。`originSceneId` 必须属于对应来源章，`lastChapterId` 也须同项目有效。来源业务 ID 保持普通 scalar，没有新增数据库外键。metadata 对象按顶层键合并，保留未提供键；同名键整体替换，显式 null 清空整个 metadata，省略则保留。章序与收束序为合法非负整数或 null，来源章存在时实际章序优先。

创建与 links、更新与 links、取代新条目与旧项 `closed + supersededById` 均在同一事务中完成。项目共享行锁保护软删除边界；现有 chapter-order advisory lock 串行化来源章序读取与重排；条目 `FOR UPDATE` 行锁在读取真实 pinned 状态之前取得。update、close、supersede、delete 对 pinned 默认返回 409，只有严格布尔 `allowPinnedOverride: true` 可继续，且不会自动解 pin。pin/reopen 是作者显式快捷动作，reopen 只改状态；PATCH 同样受 pinned 保护。取代始终创建全新的同项目 ID，客户端不能指定旧目标指针，因此不能引入自指、跨项目或循环；已取代旧项不可再次取代或重新开启。

后继 MEM-4.3 可用以下稳定 Service 接口。`withClient(client: Prisma.TransactionClient): NovelMemoryService` 返回事务绑定实例，全部查询、校验、锁和写入复用该 client，不另开事务：

```ts
createEntry(projectId: string, dto: CreateMemoryEntryDto)
updateEntry(projectId: string, entryId: string, dto: UpdateMemoryEntryDto)
closeEntry(projectId: string, entryId: string, dto?: MemoryEntryActionDto)
reopenEntry(projectId: string, entryId: string, dto?: MemoryEntryActionDto)
pinEntry(projectId: string, entryId: string)
deleteEntry(projectId: string, entryId: string, dto?: MemoryEntryActionDto)
supersedeEntry(projectId: string, entryId: string, dto: CreateMemoryEntryDto)
listEntries(projectId: string, dto?: ListMemoryEntriesDto)
getEntry(projectId: string, entryId: string)
overview(projectId: string)
syncOriginChapterOrders(projectId: string, orderedChapters: Array<{ id: string; orderIndex: number }>)
markChapterEntriesForReview(projectId: string, chapterId: string, versionId: string)
```

`MemoryEntryActionDto` 仅含可选布尔 `allowPinnedOverride`。取代仅提供 Service 方法，无额外 REST 端点。该层支持后续作者 apply 时的 confirmed 写入；当前没有记忆 AI 直接写入或自动确认通路。

Chapters 的全章重排及单章 PATCH orderIndex 在原事务中同步所有未删来源记忆的真实章序。显式激活不同 current 版本、当前版本修订的指针切换、场景组装且 `activate=true`，都在同一事务里设置派生条目 `metadata.needsReview=true` 与 `metadata.reviewChapterVersionId`，保留其他 metadata、正文、trustState/pinned、旧正文版本。激活相同 current 不重复标记，非当前版本修订与未激活组装不标记。所有标记写入先按 id 锁定派生条目，联动失败回滚章节指针/章序/新修订。Chapters 未提供 `createGeneratedVersion`，GeneratedDraft 的 chapter apply 复用 `createVersion + activateVersion` 并保留外层事务。

MEM-3 检索与 Context 注入、MEM-4 提炼/批量草稿应用及记忆册 UI 尚未实施，以下未来规划继续保留。

## 7. 暂缓能力与未来演进（不做空 TODO）

1. **轻量化「编年年表」子视角（2026-12-06 已确认边界，延后至 M3 之后独立批次）**：
   - 明确不做重型独立时间线模块、历法计算器或横向甘特图。
   - 90% 由已确认的 `ChapterSummary.keyEvents`、`Scene.storyTimeLabel`、`*State` 与 `Relationship` 自动投影；仅 10% 书外前史引入极简 `TimelineEvent`（`title`、`timeLabel`、`sortOrder`、`summary`、`entityRefs`），支持「按故事时间 / 按写作章序」双轨切换与单人物/势力过滤。
2. **向量语义召回增强（`KnowledgeChunk` + pgvector）**：
   - 当真实长篇超过 150 章、出现“未提及实体名/别名但需要回捞远期伏笔细节”的实测痛点时，将 `MemoryEntry` 与正文切片异步索引到 `KnowledgeChunk`，在 `MemoryRetrievalService` 内部叠加第 4 路语义召回，对外契约零变更。
3. **独立连续性审稿（Continuity Review / M4）**：
   - 依托 `MemoryEntry`（尤其是 `pinned` 铁律与 `secret` 账本）构建写后审稿检查，输出带原文定位的 `ContinuityIssue` 供作者定向修订。

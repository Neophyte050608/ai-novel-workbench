# Context Builder 架构

`ContextBuilderModule` 独立于 `GenerationModule`，负责按业务用途（`purpose`）从各领域服务组装结构化上下文、估算 token、产出可解释的 `sourceRefs`，并持久化不可变的 `ContextSnapshot`（遵循 [ADR 0004](../adr/0004-structured-context-builder-before-vector-rag.md)）。

## 核心职责与边界

- **只读不写业务数据**：仅通过其他模块的查询服务读取领域数据；自有写操作仅限于保存 `ContextSnapshot`。
- **正史默认、候选显式**：默认仅采纳 `canonStatus = 'confirmed'` 的世界资产与摘要；草稿与 `pending` 候选仅在请求显式传入 `selected*Ids` / `selectedDraftIds` 时进入上下文，并带 `candidate` 来源标记。
- **预览与生成复用**：`preview()` 与 `createSnapshot()` 共享同一构建管线；批处理查询消除场景 N+1，并在短时间窗口内对未变更输入复用预览构建结果，避免“先预览、立刻点生成”重复查库。
- **工作计划区分**：未归档的当前 `ChapterPlan` / `ScenePlan` 作为作者当前工作计划进入上下文，并在 `sourceRefs` 中与已确认正史明确区分。

## 写作资产召回（Q2-2）

`generate_scene`、`generate_scene_plan`、`generate_chapter`、`generate_chapter_scenes`、`generate_chapter_plan` 在计划、场景集合和交接加载完成后召回资料。扫描当前场景计划及本章场景计划的 `title/goal/outline/conflict/choice/consequence/constraints.beats`、章节计划和补写 `targetPlan` 的 `title/goal/outline`、前场及本章确认交接、场景标题/目标和请求 `userInput/userGuidance`。补写章纲关联章节的场景集合也参与扫描；当前场景或整章场景集合的 POV、主要地点作为显式绑定。

公共纯函数 `common/context/entity-mention-matcher.ts` 只接受七种 singular `entityType` 的 `{ entityType, id, name, aliases? }` 目录和显式引用，返回带 `matchedBy: explicit | name | alias` 及自动命中的 `matchedTerm` 的实体。顺序为显式、姓名、别名，同组保持目录顺序；按类型与 ID 去重。姓名/别名 trim 后少于两个字符不自动命中，匹配采用大小写不敏感子串；显式单字名合法，不存在于目录的 ID 不产生命中，不修改输入。`world_rule` 目录由世界规则属主把 `title` 映射为 `name` 且 aliases 为空，输出详情仍保留真实 `title`。

七类完整目录先匹配，再以命中 ID 调用属主 `listSelectedForContext` 批量读详情，明确过滤 `canonStatus === 'confirmed'`。Track C 五类目录可以包含 draft/archived，命中不能改变确认态；各属主查询保证项目和软删除隔离。每类先保留实际确认命中，剩余由原确认态 `listForContext` 的重要度顺序补齐，去重后严格截断：

| 资产 | 固定上限 |
| --- | ---: |
| characters | 8 |
| locations | 5 |
| worldRules | 8 |
| factions | 4 |
| storyItems | 6 |
| abilities | 6 |
| species | 3 |
| worldItems | 4 |

世界规则在“命中详情 + 有上限的确认态 top”候选集合内依次选择显式、命中硬规则、其他命中、top 硬规则、其他 top；同组保持 matcher 或原 top 顺序。worldItems 沿用确认态 top4，不进入七类 matcher。超出 cap 的命中不会产生 asset refs 或成为关系查询种子。关系属主 Q2-1 方法接收实际确认且入选的显式/姓名/别名 ID，拉一度确认关系；无种子时保持原核心关系语义。场景 `related.povCharacter/primaryLocation` 保持原“显式绑定且确认”的详情语义，未确认绑定不进入 related、assets 或 refs，作者的原场景绑定 ID 和生成目标仍保留。

十秒、最多五十条的 preview cache 和返回 clone 保留。写作 preview 的一致性验证读取本请求完整目录、确认态 top、命中详情、真实计划/交接/绑定、关系和 Q3 writingCraft，并比较完整构建结果；校验 miss 直接消费同一次构建，避免第二套查询。目录和关系读、场景聚合、构建结果只按本请求 project 对象复用并在 finally 清理，不跨请求保留资料 Map。同 ID 姓名/别名、确认态、详情、重要度、硬规则以及新增/删除、扫描源或绑定变化由这些属主读重新确认；未影响实际输出的目录变化可以继续复用相同快照内容。每类最多一套目录、命中详情、top 批量读，关系属主仍保留其有界候选查询及端点批量验证。生成或保存 snapshot 前同样验证资料，不能把旧 preview 直接作为正史快照。

其他 purpose（卷规划、故事筹备、摘要等）保持原 top12 / 显式候选语义与估算、来源引用；不添加动态 token 预算报告或向量检索。MEM-3.1 可直接复用公共 matcher 的七类型签名，自行负责记忆确认态、章序和 POV 权限；本次未接入 memory retrieval 或增加 schema。

## 当前支持的 `ContextPurpose`

定义位于 `apps/api/src/modules/context-builder/dto/build-context.dto.ts`：

| 类别 | Purpose | 典型输入与组装内容 |
| --- | --- | --- |
| 立项与卷宗 | `generate_project_profile` | 作者创作输入、修改意图、已有项目档案与类型/标签 |
| 故事准备 | `generate_characters`、`generate_locations`、`generate_factions`、`generate_species`、`generate_world_rules`、`generate_abilities`、`generate_story_items` | 项目卷宗、按重要度筛选的已确认资产、全量姓名/别名目录（防重名）、关联关系、补全目标或提取来源材料 |
| 卷章规划 | `generate_volume`、`generate_chapter_plan` | 项目卷宗、已确认核心人物/地点/规则、已有分卷与章纲、前序章节确认摘要 |
| 章节写作 | `generate_chapter_scenes`、`generate_chapter`、`summarize_chapter` | 章节计划、本章各场景计划/摘要/交接/正文（批量加载）、前序章节摘要、显式选择的候选草稿 |
| 场景写作 | `generate_scene_plan`、`generate_scene`、`summarize_scene` | 所属章纲、本章前序场景计划/摘要/交接、当前场景计划与版本、核心已确认资产 |
| 长期记忆（M3 预留） | `extract_memory` | 目标章/场定稿正文与摘要、相关活跃记忆、活跃伏笔、实体名录 |

## 输出结构（`ContextSnapshot`）

每份快照落库保存：
- `purpose`、`targetType`、`targetId`、`chapterId`、`sceneId`
- `payload`：结构化 JSON，供 `PromptsModule` 渲染为最终 messages
- `sourceRefs`：所有入选资料的 `{ type, id, label, status/candidate, ... }` 清单，驱动前端参考资料浮层展示与事后追溯
- `estimatedTokens`：用于监控上下文体积

## 演进路线

1. **已完成收口（Track B / C）**：已支持全 7 类世界资产筹备上下文，并在上下文与 `sourceRefs` 中标记过期（`stale`）摘要/交接提示，便于作者在生成前刷新前情。
2. **M2.5 写作质量升级（Track Q2）**（见 [writing-quality-plan-2026-12-13.md](../development/writing-quality-plan-2026-12-13.md)）：写作/规划上下文补充确认态 `Relationship`，引入通用实体别名匹配器（`common/context/entity-mention-matcher.ts`）与“显式绑定 + 别名优先 + 固定分类上限”召回策略。
3. **M3 长期记忆与连贯性**（见 [novel-memory.md](../modules/novel-memory.md)）：
   - 补齐 `payload.continuity`（L1 同章/跨章尾段原文与 `SceneHandoff`、L2 早期分卷摘要与按章状态切片）；
   - 接入 `payload.memory`（L3 按章序防倒灌切片 + 实体 `name`/`aliases` 零成本触发 + 临期伏笔 + POV 秘密护栏 + 入选 `reason` 与 `excludedMemoryIds` 单次排除）。
4. **远期扩展**：保留 `StructuredContextRetriever` / `VectorContextRetriever` / `HybridContextRetriever` 接口演进空间，仅在结构化召回被实测证明不足时启用 `KnowledgeChunk` 向量检索。

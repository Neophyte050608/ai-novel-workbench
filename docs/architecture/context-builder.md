# Context Builder 架构

`ContextBuilderModule` 独立于 `GenerationModule`，负责按业务用途（`purpose`）从各领域服务组装结构化上下文、估算 token、产出可解释的 `sourceRefs`，并持久化不可变的 `ContextSnapshot`（遵循 [ADR 0004](../adr/0004-structured-context-builder-before-vector-rag.md)）。

## 核心职责与边界

- **只读不写业务数据**：仅通过其他模块的查询服务读取领域数据；自有写操作仅限于保存 `ContextSnapshot`。
- **正史默认、候选显式**：默认仅采纳 `canonStatus = 'confirmed'` 的世界资产与摘要；草稿与 `pending` 候选仅在请求显式传入 `selected*Ids` / `selectedDraftIds` 时进入上下文，并带 `candidate` 来源标记。
- **预览与生成复用**：`preview()` 与 `createSnapshot()` 共享同一构建管线；批处理查询消除场景 N+1，并在短时间窗口内对未变更输入复用预览构建结果，避免“先预览、立刻点生成”重复查库。
- **工作计划区分**：未归档的当前 `ChapterPlan` / `ScenePlan` 作为作者当前工作计划进入上下文，并在 `sourceRefs` 中与已确认正史明确区分。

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

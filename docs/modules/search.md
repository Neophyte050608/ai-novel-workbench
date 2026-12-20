# Search 模块边界与契约（全书统一检索）

> 创建日期：**2026-12-20** · 所属里程碑：**M6（Task `M56-2`）**
> 关联计划：[m5-m6-backend-plan-2026-12-20.md](../development/m5-m6-backend-plan-2026-12-20.md) · [task-breakdown.md](../development/task-breakdown.md)

---

## 1. 模块定位与职责边界

`SearchModule` 是独立顶层只读检索模块，基于 PostgreSQL 结构化字段与当前激活正文为作者提供低延迟的全书统一检索、上下文摘要片段提取与相关度排序能力。

### 负责什么

1. **全书多域统一检索**：按项目隔离（`projectId`）并行检索章节、场景、8 类世界资产、长期记忆与卷章场计划 5 个业务域，支持按 `scopes` 精确筛选与 `limit` 上限截断。
2. **激活正文限定检索**：章节与场景正文仅检索 `Chapter.currentVersionId` / `Scene.currentVersionId` 指向的当前激活版本，批量按 `id IN (...)` 读取并过滤大小写不敏感命中，避免历史过期正文污染检索结果。
3. **数组别名 / 标签子串检索**：对 `aliases` 与 `tags` 等 PostgreSQL `String[]` 字段执行大小写不敏感子串匹配，确保搜索角色/实体别名片段（例如搜“老陈”命中“陈老先生”）稳定召回。
4. **上下文摘录与相关度排序**：围绕首次大小写不敏感命中位置提取约 80~140 字符的上下文摘录（截断处补 `...`），并按固定四档相关度权重与 `updatedAt` 降序输出统一结果及各已选域命中统计。

### 不负责什么

1. **不做向量 RAG / 语义检索**：严禁引入向量 embedding、pgvector 相似度查询或 `KnowledgeChunk` 语义检索（遵循 [ADR 0004](../adr/0004-structured-context-builder-before-vector-rag.md)）。
2. **不修改任何数据库数据**：所有端点与服务方法均为纯只读查询，不创建、更新或删除任何业务记录。
3. **不检索软删或过期历史版本**：严格过滤 `deletedAt: null`，绝不检索软删记录与非当前激活的 `ChapterVersion` / `SceneVersion`。
4. **不引入数据库迁移**：完全基于既有 Prisma 表结构查询，零 Schema 变更。
5. **不引入跨业务模块循环依赖**：仅依赖 `PrismaModule` 与 `@ai-novel/shared-types`，不注入其他业务模块 Service。

---

## 2. 共享契约（`@ai-novel/shared-types`）

定义于 `packages/shared-types/src/search.ts`，并在 `packages/shared-types/src/index.ts` 中显式具名导出（禁止 `export *`）：

- 运行时常量（均经 `Object.freeze`）：
  - `SEARCH_SCOPES`: `['chapters', 'scenes', 'entities', 'memories', 'plans']`
  - `SEARCH_HIT_TYPES`:
    `['chapter', 'scene', 'character', 'location', 'faction', 'species', 'story_item', 'ability', 'world_rule', 'world_item', 'memory', 'volume', 'chapter_plan', 'scene_plan']`
- 公共类型：
  - `SearchScope`、`SearchHitType`
  - `SearchHitItem`：`{ scope, hitType, id, title, subtitle, chapterId, sceneId, volumeId, matchedField, snippet, score, updatedAt }`
  - `ProjectSearchResponse`：`{ projectId, query, scopes, limit, total, totalsByScope, items }`

---

## 3. REST 端点契约

Controller 路由前缀：`@Controller('projects/:projectId/search')`（全局挂载前缀 `/api`）。

### `GET /api/projects/:projectId/search`

#### 查询参数与校验规则

| 参数 | 是否必填 | 默认值 | 校验规则 |
| --- | --- | --- | --- |
| `q` | 必填 | 无 | 必须为字符串；去除首尾空白后长度必须为 `1..100`，否则返回 `400 BadRequestException` |
| `scopes` | 可选 | 全部 5 域 | 逗号分隔的 `SearchScope` 列表（亦兼容重复 query 参数数组）；去重并校验每项均属于 `SEARCH_SCOPES`，遇到空段或非法值返回 `400 BadRequestException` |
| `limit` | 可选 | `20` | 必须为 `1..50` 范围内的整数，否则返回 `400 BadRequestException` |

项目校验：先校验参数合法性，再校验 `Project(id: projectId, deletedAt: null)` 存在，不存在或已软删时返回 `404 NotFoundException`。

#### 5 个检索域覆盖的精确 Prisma 模型与字段

所有模型均严格过滤 `projectId` 与 `deletedAt: null`（`ChapterVersion` 无 `deletedAt`/`projectId` 列，通过当前项目未删 `Chapter.currentVersionId` 集合 `id: { in: currentVersionIds }` 严格限定并核验 `version.chapterId === chapter.id`）。

| 检索域 (`scope`) | Prisma 模型 | `hitType` | 检索字段 | 导航定位字段 |
| --- | --- | --- | --- | --- |
| `chapters` | `Chapter` + 当前激活 `ChapterVersion` | `chapter` | `title`, `plannedTitle`, `summary`, 当前激活 `ChapterVersion.content` | `chapterId = chapter.id`, `volumeId = chapter.volumeId`, `sceneId = null` |
| `scenes` | `Scene` + 当前激活 `SceneVersion` | `scene` | `title`, `goal`, 当前激活 `SceneVersion.content`（过滤 `projectId` + `deletedAt: null`） | `chapterId = scene.chapterId`, `sceneId = scene.id`, `volumeId = null` |
| `entities` | `Character` | `character` | `name`, `aliases`（子串）, `role`, `roleType`, `personality`, `motivation`, `background`, `appearance`, `arc`（无 `summary` 字段） | 均为 `null` |
| `entities` | `Location` | `location` | `name`, `aliases`（子串）, `summary`, `description` | 均为 `null` |
| `entities` | `Faction` | `faction` | `name`, `aliases`（子串）, `summary`, `description`, `ideology`, `goal` | 均为 `null` |
| `entities` | `Species` | `species` | `name`, `aliases`（子串）, `summary`, `description` | 均为 `null` |
| `entities` | `StoryItem` | `story_item` | `name`, `aliases`（子串）, `summary`, `description` | 均为 `null` |
| `entities` | `Ability` | `ability` | `name`, `aliases`（子串）, `summary`, `description`, `effect` | 均为 `null` |
| `entities` | `WorldRule` | `world_rule` | `title`, `summary`, `content`, `condition`, `effect` | 均为 `null` |
| `entities` | `WorldItem` | `world_item` | `name`, `summary`, `content`, `tags`（子串） | 均为 `null` |
| `memories` | `MemoryEntry` | `memory` | `title`, `content`, `evidenceSummary` | `chapterId = originChapterId`, `sceneId = originSceneId`, `volumeId = null` |
| `plans` | `Volume` | `volume` | `title`, `summary`, `goal` | `volumeId = volume.id`, `chapterId = null`, `sceneId = null` |
| `plans` | `ChapterPlan` | `chapter_plan` | `title`, `goal`, `outline` | `volumeId = plan.volumeId`, `chapterId = plan.chapterId`, `sceneId = null` |
| `plans` | `ScenePlan` | `scene_plan` | `title`, `goal`, `outline`, `conflict` | `chapterId = plan.chapterId`, `sceneId = plan.sceneId`, `volumeId = null` |

#### 摘录提取与打分排序口径

- **去重**：同一记录在多个字段命中时仅输出一条 `SearchHitItem`，保留最高分字段作为 `matchedField` 与 `snippet` 来源。
- **四档打分**：
  1. `100`：主标题 / 名称 / 别名（`title`、`plannedTitle`、`name`、`aliases` 中任一项）去除首尾空白后与 `q` 大小写不敏感完全相等；
  2. `80`：主标题 / 名称 / 别名大小写不敏感包含 `q`；
  3. `60`：摘要 / 定位 / 目标 / 大纲 / 冲突 / 标签（`summary`、`goal`、`outline`、`conflict`、`role`、`roleType`、`evidenceSummary`、`tags`）大小写不敏感包含 `q`；
  4. `40`：正文 / 详情（激活正文 `content`、`description`、`personality`、`motivation`、`background`、`appearance`、`arc`、`ideology`、`effect`、`condition`、`MemoryEntry.content`、`WorldRule.content`、`WorldItem.content`）大小写不敏感包含 `q`。
- **排序**：按 `score desc` → `updatedAt desc` → 域序 → `id asc` 稳定排序，然后截断至 `limit`。
- **摘录（`buildSnippet`）**：压缩连续空白为单空格；若文本不超过窗口长度直接返回；否则围绕首次大小写不敏感命中位置前后截取约 80~140 字符窗口，前端/后端截断处补 `...`。
- **统计汇总**：`totalsByScope` 记录本次每个已选域的总命中数（截断前），`total` 为所有已选域总命中数之和，`items` 为截断至 `limit` 的全局排序结果。

---

## 4. 验收标准

1. `@ai-novel/shared-types` 构建与契约测试通过（CJS/ESM 具名导出、冻结常量、无 `export *`）。
2. `SearchModule` 仅依赖 `PrismaModule`，注册至 `AppModule`，通过 `apps/api/src/architecture.spec.ts` 无环依赖检测。
3. 单元测试覆盖：
   - 参数校验（空 `q`、纯空白 `q`、超长 `q`、非法 `scopes`、非法 `limit`、不存在或已软删项目 404）；
   - 5 个检索域全部命中、严格过滤跨项目与软删数据、且仅检索当前激活 `ChapterVersion` / `SceneVersion`（绝不命中过期历史正文）；
   - 8 类世界资产检索以及 `aliases` / `tags` 大小写不敏感子串命中；
   - 相关度排序（标题/别名精确 > 标题/别名包含 > 摘要/目标/大纲包含 > 正文/详情包含，同分按 `updatedAt desc`）、`buildSnippet` 上下文截取与 `totalsByScope` / `total` / `limit` 截断汇总。
4. 全仓 `pnpm typecheck` 通过，零 Prisma 迁移，零向量 RAG / `KnowledgeChunk` 依赖，零前端改动。

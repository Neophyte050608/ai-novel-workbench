# M5 & M6 后端能力建设计划（不含多格式导出与前端改造）

> 创建日期：**2026-12-20** · 状态：**已完成（4/4 后端任务）**
> 关联索引：[task-breakdown.md](task-breakdown.md)

## 0. 范围与硬性约束

在 M0–M4 后端主链路全部落地且 v8 新工作台前端仍未正式启动期间，本计划补齐 **M5（成稿阅读与完备度检查）** 与 **M6（全书检索、Token 用量统计、多模型直连 Provider）** 的核心后端能力。

### 明确纳入（4 个后端 Task）

| Task | 里程碑 | 模块 / 位置 | 数据库变更 | 核心交付 |
| --- | --- | --- | --- | --- |
| `M56-1` | M5 | 新增 `ManuscriptModule` + `shared-types/manuscript` + `docs/modules/manuscript.md` | **零迁移** | 全书分卷目录（`toc`）、连续阅读（`read`，支持场景正文只读回退）、全书完备度检查（`readiness`） |
| `M56-2` | M6 | 新增 `SearchModule` + `shared-types/search` + `docs/modules/search.md` | **零迁移** | 全书统一检索（`GET /api/projects/:projectId/search`），覆盖章节、场景、8 类世界资产、长期记忆、卷章场计划 |
| `M56-3` | M6 | `GenerationModule` 新增 `GenerationAnalyticsService` + `shared-types/generation` | **零迁移** | 项目级 Token 用量、成功率、重试次数与耗时多维统计（`GET /api/projects/:projectId/generation-tasks/analytics`） |
| `M56-4` | M6 | `LlmProviderModule` 多协议直连适配 + 轻量枚举迁移 + 全局文档收口 | **唯一轻量迁移**（仅扩展 `LLMProviderType` 枚举） | 新增 `openai_compatible` / `anthropic` / `gemini` 直连 Adapter、通用测试/模型列表端点、安全密钥与 SSRF/超时加固、文档同步 |

### 明确排除（严禁越界）

1. **不做 TXT / Markdown / DOCX / EPUB 文件导出**（M5 导出能力按确认延后）。
2. **不修改 `apps/web/**`**（保持与 v8 前端统一落地计划隔离）。
3. **不引入向量 RAG / `KnowledgeChunk` embedding**（遵循 [ADR 0004](../adr/0004-structured-context-builder-before-vector-rag.md)）。
4. **不引入多实例 Redis Pub/Sub 或 BullMQ 任务队列**（单机架构下当前 `GenerationProgressBus` 零轮询方案已完备）。
5. **不引入外部云厂商 SDK 重依赖**：直连 Adapter 统一基于 Node 原生 `fetch` + 共享 HTTP/SSE 底层实现，零额外 npm 包。

---

## 1. 任务单详情

### Task `M56-1`：M5 成稿全书阅读与完备度检查（`ManuscriptModule`）

- [x] 已完成
- **设计边界文档**：新建 `docs/modules/manuscript.md`。
- **共享契约**：新建 `packages/shared-types/src/manuscript.ts` 并在 `packages/shared-types/src/index.ts` 显式具名导出，同步更新 `packages/shared-types/test/contract.test.mjs`：
  - `MANUSCRIPT_READINESS_ISSUE_TYPES`：`empty_chapter`、`unassembled_chapter`、`stale_assembly`、`missing_scene_content`、`missing_chapter_summary`、`stale_chapter_summary`、`open_review_blockers`、`unclosed_high_priority_threads`
  - `MANUSCRIPT_READINESS_SEVERITIES`：`blocker`、`warning`、`info`
  - `ManuscriptContentSource`：`chapter_version`、`scenes_fallback`、`empty`
  - `ManuscriptTocResponse`、`ManuscriptReadResponse`、`ManuscriptReadinessResponse`
- **接口契约**（`@Controller('projects/:projectId/manuscript')`）：
  1. `GET /api/projects/:projectId/manuscript/toc?includeArchived=false`
     - 按 `Volume.orderIndex` 与 `Chapter.orderIndex` 组装分卷目录（无卷归属章节归入 `id: null` 的未分卷组）；
     - 批量读取章节当前激活 `ChapterVersion`、未删 `Scene` 与当前激活 `SceneVersion`、最新 `confirmed` `ChapterSummary`；
     - 统计每章 `hasContent`、`contentSource`、`wordCount`（按去空白字符数）、`sceneCount`、`completedSceneCount`、`hasConfirmedSummary`、`isSummaryStale`（复用 `isDerivedRecordStale`）、`needsAssembly`，及全书总计。
  2. `GET /api/projects/:projectId/manuscript/read?volumeId=&chapterId=&offset=0&limit=20&fallbackToScenes=true&includeArchived=false`
     - `limit` 校验范围 `1..50`（默认 `20`），`offset >= 0`（默认 `0`）；
     - 若章节有当前激活 `ChapterVersion` 则直接输出（`contentSource: 'chapter_version'`）；否则在 `fallbackToScenes=true` 且存在带激活正文的场景时按 `scene.orderIndex` 以 `\n\n` 拼接返回（`contentSource: 'scenes_fallback'`），绝不写入数据库；
     - 返回分卷/章节列表与分页元信息（`totalChapters`, `offset`, `limit`, `hasMore`, `totalWordCount`）。
  3. `GET /api/projects/:projectId/manuscript/readiness?includeArchived=false`
     - 全部批量查询（零 N+1）并聚合 8 类确定性检查项：
       - `empty_chapter`（`blocker`）：既无章节激活正文也无任何场景激活正文；
       - `unassembled_chapter`（`warning`）：存在含激活正文的场景，但章节 `currentVersionId` 为空尚未拼装；
       - `stale_assembly`（`warning`）：章节已有当前激活版本，但存在未删场景的当前激活版本 `createdAt > currentChapterVersion.createdAt`；
       - `missing_scene_content`（`warning`）：章节存在未删场景但无当前激活 `SceneVersion` 或正文为空白；
       - `missing_chapter_summary`（`info`）：已有正文的章节尚无 `confirmed` 的 `ChapterSummary`；
       - `stale_chapter_summary`（`warning`）：最新 `confirmed` `ChapterSummary` 相对章节当前激活版本已过期（`isDerivedRecordStale`）；
       - `open_review_blockers`（`blocker`）：章节或其场景最新一条未删 `GeneratedDraft(targetType: 'writing_review')` 中仍有 `severity === 'blocker'` 且状态为 `'open'`（缺省视为 `'open'`）的问题；
       - `unclosed_high_priority_threads`（`info`）：项目级存在 `MemoryEntry(type: 'thread', status: 'active', importance >= 4, deletedAt: null)`。
     - 返回 `summary`（`totalChapters`, `writtenChapters`, `totalWords`, `blockerCount`, `warningCount`, `infoCount`, `readyForPublication: blockerCount === 0 && writtenChapters > 0`）与按严重级别及章序排序的 `issues[]`。
- **架构要求**：独立顶层 `ManuscriptModule`，仅依赖 `PrismaModule`，注册至 `AppModule`，通过 `architecture.spec.ts`。

### Task `M56-2`：M6 全书统一检索（`SearchModule`）

- [x] 已完成
- **设计边界文档**：新建 `docs/modules/search.md`。
- **共享契约**：新建 `packages/shared-types/src/search.ts` 并在 `packages/shared-types/src/index.ts` 显式具名导出，同步更新 `packages/shared-types/test/contract.test.mjs`：
  - `SEARCH_SCOPES = ['chapters', 'scenes', 'entities', 'memories', 'plans'] as const`
  - `SearchScope`、`SearchHitType`、`SearchHitItem`、`ProjectSearchResponse`
- **接口契约**（`@Controller('projects/:projectId/search')`）：
  - `GET /api/projects/:projectId/search?q=<query>&scopes=chapters,scenes,entities,memories,plans&limit=20`
  - 参数校验：
    - `q` 去除首尾空白后长度 `1..100`（非法抛 `BadRequestException`）；
    - `scopes` 逗号分隔去重，缺省全 5 域；遇到未知 scope 抛 `BadRequestException`；
    - `limit` 整数 `1..50`（默认 `20`），非法抛 `BadRequestException`。
  - 检索范围（严格 `projectId` 隔离 + `deletedAt: null`）：
    1. `chapters`：`Chapter`（`title`, `plannedTitle`, `summary`）+ 仅当前激活 `ChapterVersion.content`（过滤过期历史版本）；
    2. `scenes`：`Scene`（`title`, `goal`）+ 仅当前激活 `SceneVersion.content`；
    3. `entities`：全部 8 类世界资产（`Character`、`Location`、`Faction`、`Species`、`StoryItem`、`Ability`、`WorldRule`、`WorldItem`），支持别名数组 `aliases` 匹配；
    4. `memories`：`MemoryEntry`（`title`, `content`, `evidenceSummary`）；
    5. `plans`：`Volume`、`ChapterPlan`、`ScenePlan` 标题/目标/大纲/冲突字段。
  - 返回 `query`, `scopes`, `total`, `totalsByScope`, `items`（每项含 `scope`, `hitType`, `id`, `title`, `subtitle`, `chapterId`, `sceneId`, `volumeId`, `matchedField`, `snippet`, `score`, `updatedAt`）；围绕首次命中位置生成约 80~140 字上下文摘录，按标题精确/标题包含/正文包含 + `updatedAt desc` 排序。
- **架构要求**：独立顶层 `SearchModule`，仅依赖 `PrismaModule`，注册至 `AppModule`，通过 `architecture.spec.ts`。

### Task `M56-3`：M6 Token 用量与生成成本分析（`GenerationAnalyticsService`）

- [x] 已完成
- **共享契约**：更新 `packages/shared-types/src/generation.ts`、`packages/shared-types/src/index.ts` 与 `packages/shared-types/test/contract.test.mjs`，导出 `GenerationTokenUsageTotals`、`GenerationAnalyticsByTaskTypeItem`、`GenerationAnalyticsByModelItem`、`GenerationAnalyticsByDayItem`、`GenerationAnalyticsByChapterItem`、`ProjectGenerationAnalyticsResponse`。
- **接口契约**：
  - `GET /api/projects/:projectId/generation-tasks/analytics?days=30`
  - `days` 支持 `1..365` 的正整数或 `'all'`（默认 `30`），非法值抛 `BadRequestException`；校验项目存在且未软删。
- **统计口径**：
  - 优先聚合任务关联的所有 `GenerationTaskAttempt.tokenUsage`；仅当任务下无任何 attempt 记录时回退到 `GenerationTask.tokenUsage`，避免与 attempt 重复双倍统计；
  - 若某条 `tokenUsage` 缺少 `totalTokens`，自动以 `promptTokens + completionTokens` 补算；
  - 聚合维度：
    1. `summary`：`totalTasks`, `completedTasks`, `failedTasks`, `cancelledTasks`, `runningTasks`, `pendingTasks`, `totalAttempts`, `retryAttempts`, `successRate`（`completed / (completed + failed)`，分母为 0 返回 `null`）, `avgDurationMs`（基于 `finishedAt - startedAt` 有效值均值，取整）, `tokenUsage`；
    2. `byTaskType`：按 `GenerationTaskType` 分组统计；
    3. `byModel`：按 `(providerId, model)` 分组并补齐 Provider 名称与类型；
    4. `byDay`：按 UTC 日期 `YYYY-MM-DD` 升序聚合每日任务数与 Token；
    5. `topChapters`：按章节聚合 Token 消耗降序前 10 章（补齐章节标题与 `orderIndex`）。
- **文档更新**：同步补充 `docs/modules/generation-traceability-api.md`。

### Task `M56-4`：M6 多模型直连 Provider 适配 + 唯一轻量迁移 + 全局收口

- [x] 已完成
- **唯一 Prisma 迁移**：
  - 先确保本地数据库通过 `pnpm db:deploy` 应用既有待执行迁移；
  - 在 `apps/api/prisma/schema.prisma` 扩展 `enum LLMProviderType`：新增 `openai_compatible`、`anthropic`、`gemini`；
  - 执行 `pnpm db:migrate --name add_direct_llm_provider_types` 与 `pnpm db:generate`，登记至 `docs/database/migrations/README.md`。
- **Adapter 与服务实现**：
  - 抽取 `apps/api/src/modules/llm-provider/adapters/http-transport.ts` 共享底层（`redirect: 'error'`、JSON 与 SSE 全程超时、`AbortSignal.any`、统一状态码→`LlmProviderErrorCode` 映射、SSE 行缓冲解析与 reader 释放）；
  - 新增 `OpenAiCompatibleAdapter`（默认 `https://api.openai.com/v1`，Bearer 鉴权，兼容 OpenAI / DeepSeek / Moonshot / 硅基流动 / OpenRouter / 本地 Ollama `/v1`）；
  - 新增 `AnthropicAdapter`（默认 `https://api.anthropic.com`，`x-api-key` + `anthropic-version: 2023-06-01`，原生 Messages API 非流式 + SSE 流式 + `/v1/models`）；
  - 新增 `GeminiAdapter`（默认 `https://generativelanguage.googleapis.com/v1beta`，`x-goog-api-key` 请求头鉴权、绝不写入 URL query，`generateContent` + `streamGenerateContent?alt=sse` + `/v1beta/models`）；
  - `LlmProviderService` / `LlmProviderController`：
    - 用户可创建/更新类型开放为 `magpie | openai_compatible | anthropic | gemini`（`mock` 保持仅限后端测试）；
    - 兼容 `gatewayKey` / `clearGatewayKey` 同时支持 `apiKey` / `clearApiKey` 别名，统一加密写入 `DatabaseSecretStore`，响应同时返回 `hasGatewayKey` 与 `hasApiKey`（绝不返回明文密钥，继续拦截 `config` 敏感键）；
    - `magpie` 继续强制仅允许本地 host；直连类型允许合法 `http(s)` URL（禁止 userinfo/query/hash），非本地远端直连强制要求提供密钥；
    - 保留全部 `/api/llm-providers/magpie/*` 端点完全兼容；新增通用端点 `POST /api/llm-providers/models`、`POST /api/llm-providers/test`、`POST /api/llm-providers/:id/models`；`POST /api/llm-providers/:id/test` 按实际 `provider.type` 路由。
- **文档与收口同步**：
  - 更新 `docs/modules/llm-provider.md`、`docs/database/migrations/README.md`、`docs/database/schema-overview.md`、`docs/architecture/overview.md`、`docs/architecture/novel-writing-flow.md`、`docs/development/m5-m6-backend-plan-2026-12-20.md`、`docs/development/task-breakdown.md`。

---

## 2. 延后清单（本轮不实施）

- **M5 多格式导出**（TXT / Markdown / DOCX / EPUB）：待阅读与审稿体验稳定后按需单独立项。
- **v8 前端工作台汇合**：含 M2.5/M3/M4/M5/M6 全部新前端视图（成稿阅读器、完备度面板、全书检索框、Token 看板、多 Provider 设置页等），统一待 `book-spirit-v8-desk` 正式落地。
- **向量 RAG（`KnowledgeChunk`）与多实例队列**：按 ADR 0004 与单机定位继续延后。

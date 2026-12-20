# Manuscript 模块边界与契约（成稿全书阅读与完备度检查）

> 创建日期：**2026-12-20** · 所属里程碑：**M5（Task `M56-1`）**
> 关联计划：[m5-m6-backend-plan-2026-12-20.md](../development/m5-m6-backend-plan-2026-12-20.md) · [task-breakdown.md](../development/task-breakdown.md)

---

## 1. 模块定位与职责边界

`ManuscriptModule` 是独立顶层只读聚合模块，为作者提供“全书成稿视角”的分卷目录、连续阅读与发布前完备度诊断能力。

### 负责什么

1. **全书分卷目录（`toc`）**：按项目分卷与章节顺序汇总每章正文来源、去空白字数、场景进度、已确认摘要状态与过期状态、拼装提醒状态及全书统计摘要。
2. **全书连续阅读（`read`）**：按全书分卷→章节顺序提供分页连续阅读正文；章节存在有效当前激活 `ChapterVersion` 时直接返回，缺失时支持只读回退拼接未删场景的当前激活 `SceneVersion`（绝不写入数据库）。
3. **全书完备度检查（`readiness`）**：以零 N+1 批量查询执行 8 类确定性检查，识别空章、未拼装章、过期拼装、缺失场景正文、缺失/过期章节摘要、未处理审稿阻塞项与高优未收束伏笔，输出结构化诊断列表与 `readyForPublication` 汇总结论。

### 不负责什么

1. **不负责任何文件导出**：不提供 TXT / Markdown / DOCX / EPUB 等格式转换或文件下载端点。
2. **不负责写入或修改数据**：绝不修改或创建 `ChapterVersion`、`SceneVersion`、`ChapterSummary`、`GeneratedDraft`、`MemoryEntry` 或任何其他数据库记录（`scenes_fallback` 仅在内存中只读拼接）。
3. **不负责 LLM 调用与 Prompt 渲染**：全部检查项均为确定性规则计算，不触发 AI 生成任务。
4. **不引入数据库迁移**：完全基于既有 Prisma 表结构只读查询。
5. **不引入跨业务模块循环依赖**：仅依赖 `PrismaModule` 与 `@ai-novel/shared-types`，不注入其他业务模块 Service。

---

## 2. 共享契约（`@ai-novel/shared-types`）

定义于 `packages/shared-types/src/manuscript.ts`，并在 `packages/shared-types/src/index.ts` 中显式具名导出：

- 运行时常量（全部 `Object.freeze`）：
  - `MANUSCRIPT_CONTENT_SOURCES`: `['chapter_version', 'scenes_fallback', 'empty']`
  - `MANUSCRIPT_READINESS_SEVERITIES`: `['blocker', 'warning', 'info']`
  - `MANUSCRIPT_READINESS_ISSUE_TYPES`:
    1. `empty_chapter`
    2. `unassembled_chapter`
    3. `stale_assembly`
    4. `missing_scene_content`
    5. `missing_chapter_summary`
    6. `stale_chapter_summary`
    7. `open_review_blockers`
    8. `unclosed_high_priority_threads`
- 公共类型：
  - `ManuscriptContentSource`、`ManuscriptReadinessSeverity`、`ManuscriptReadinessIssueType`
  - `ManuscriptTocChapter`、`ManuscriptTocVolume`、`ManuscriptTocResponse`
  - `ManuscriptReadChapter`、`ManuscriptReadVolume`、`ManuscriptReadResponse`
  - `ManuscriptReadinessIssue`、`ManuscriptReadinessSummary`、`ManuscriptReadinessResponse`

---

## 3. REST 端点契约

Controller 路由前缀：`@Controller('projects/:projectId/manuscript')`（全局挂载前缀 `/api`）。

所有端点均先校验 `project` 存在且 `deletedAt: null`，否则返回 `404 NotFoundException`。

### 3.1 `GET /api/projects/:projectId/manuscript/toc`

**查询参数**：

| 参数 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `includeArchived` | `'true' \| 'false'` | `'false'` | 是否包含 `status === 'archived'` 章节；非法值返回 `400` |

**计算口径**：

- 分卷按 `orderIndex asc, createdAt asc, id asc` 排序；章节过滤 `deletedAt: null`（默认排除 `archived`），按 `orderIndex asc, createdAt asc, id asc` 排序。
- 有效 `volumeId` 匹配项目内未删分卷的章节归入对应分卷；无 `volumeId` 或原分卷已软删的章节归入末尾 `volumeId: null, title: '未分卷', orderIndex: null` 分组（仅在存在未分卷章节时输出）。
- 字数统一使用 `countManuscriptWords(content)`：`content.replace(/\s+/g, '').length`。
- `contentSource`：
  - `'chapter_version'`：存在当前激活 `ChapterVersion` 且去空白后非空；
  - `'scenes_fallback'`：否则存在至少一个未删场景具有非空且未删的当前激活 `SceneVersion`（字数为这些场景正文去空白字数之和）；
  - `'empty'`：否则为空（字数为 `0`）。
- `needsAssembly`：`contentSource === 'scenes_fallback'`，或 `contentSource === 'chapter_version'` 且存在未删场景的当前激活版本 `createdAt > currentChapterVersion.createdAt`。
- `isSummaryStale`：存在最新 `confirmed` `ChapterSummary`（按 `createdAt desc, id desc`）且存在当前激活 `ChapterVersion` 时，调用 `isDerivedRecordStale({ versionId: summary.chapterVersionId, updatedAt: summary.updatedAt }, { id: currentChapterVersion.id, createdAt: currentChapterVersion.createdAt })` 判定。

**响应结构（`ManuscriptTocResponse`）**：

```json
{
  "projectId": "proj_1",
  "projectTitle": "书名",
  "includeArchived": false,
  "summary": {
    "totalVolumes": 2,
    "totalChapters": 12,
    "writtenChapters": 10,
    "assembledChapters": 8,
    "confirmedSummaryChapters": 7,
    "totalWordCount": 32500
  },
  "volumes": [
    {
      "volumeId": "vol_1",
      "title": "第一卷",
      "orderIndex": 0,
      "chapterCount": 6,
      "writtenChapterCount": 6,
      "wordCount": 18000,
      "chapters": [
        {
          "chapterId": "ch_1",
          "volumeId": "vol_1",
          "orderIndex": 0,
          "title": "第一章",
          "status": "done",
          "currentVersionId": "cv_1",
          "hasContent": true,
          "contentSource": "chapter_version",
          "wordCount": 3100,
          "sceneCount": 3,
          "completedSceneCount": 3,
          "hasConfirmedSummary": true,
          "isSummaryStale": false,
          "needsAssembly": false,
          "updatedAt": "2026-12-20T00:00:00.000Z"
        }
      ]
    }
  ]
}
```

### 3.2 `GET /api/projects/:projectId/manuscript/read`

**查询参数**：

| 参数 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `volumeId` | `string` | 省略 | 限定某个未删分卷；若指定且该项目下不存在该未删分卷返回 `404` |
| `chapterId` | `string` | 省略 | 限定某章；若指定且该项目下不存在该未删章节返回 `404` |
| `offset` | 整数 `>= 0` | `0` | 分页偏移量；非法值返回 `400` |
| `limit` | 整数 `1..50` | `20` | 单页返回章节数；越界或非整数返回 `400` |
| `fallbackToScenes` | `'true' \| 'false'` | `'true'` | 无有效当前章节正文时是否按场景顺序以 `\n\n` 只读拼接回退；非法值返回 `400` |
| `includeArchived` | `'true' \| 'false'` | `'false'` | 是否包含 `archived` 章节；非法值返回 `400` |

**响应结构（`ManuscriptReadResponse`）**：

- 按全书阅读序（有效分卷序 → 未分卷，卷内按章序）切片分页；
- `totalChapters` 与 `totalWordCount` 统计过滤范围内的总章数与总字数（受 `fallbackToScenes` 与 `includeArchived` 口径一致约束）；
- `hasMore` 为 `offset + pageChapters.length < totalChapters`；
- `volumes` 仅包含当前页实际涉及的分卷及其章节（含 `content`、`contentSource`、`wordCount`、`sceneCount`、`usedSceneIds`）。

### 3.3 `GET /api/projects/:projectId/manuscript/readiness`

**查询参数**：

| 参数 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `includeArchived` | `'true' \| 'false'` | `'false'` | 是否包含 `archived` 章节；非法值返回 `400` |

**8 类确定性检查口径**：

| 序号 | `type` | `severity` | `targetType` | 触发条件 |
| --- | --- | --- | --- | --- |
| 1 | `empty_chapter` | `blocker` | `chapter` | 章节既无非空当前激活 `ChapterVersion`，也无任何未删场景的非空当前激活 `SceneVersion` |
| 2 | `unassembled_chapter` | `warning` | `chapter` | 章节无非空当前激活 `ChapterVersion`，但存在至少一个未删场景具有非空当前激活 `SceneVersion` |
| 3 | `stale_assembly` | `warning` | `chapter` | 章节有非空当前激活 `ChapterVersion`，但存在未删场景的当前激活 `SceneVersion.createdAt > currentChapterVersion.createdAt` |
| 4 | `missing_scene_content` | `warning` | `chapter` | 章节存在未删场景尚无非空当前激活 `SceneVersion`（消息与 `detail` 注明缺失场景数量与名称） |
| 5 | `missing_chapter_summary` | `info` | `chapter` | 有正文（`contentSource !== 'empty'`）的章节缺少 `confirmed` `ChapterSummary` |
| 6 | `stale_chapter_summary` | `warning` | `chapter` | 最新 `confirmed` `ChapterSummary` 相对章节当前激活 `ChapterVersion` 已过期（`isDerivedRecordStale`） |
| 7 | `open_review_blockers` | `blocker` | `chapter` / `scene` | 按 `targetId`（章节 ID 或章内未删场景 ID）取最新一条未删 `GeneratedDraft(targetType: 'writing_review')`，`payload.issues` 中存在 `severity === 'blocker'` 且 `generationMetadata.itemStatuses[issue.id]` 既非 `'resolved'` 也非 `'ignored'` 的未处理阻塞项 |
| 8 | `unclosed_high_priority_threads` | `info` | `memory` | 项目内每条 `MemoryEntry(type: 'thread', status: 'active', importance >= 4, deletedAt: null)` 输出一条项目级提醒 |

**排序与汇总**：

- 问题列表按严重级别 `blocker` > `warning` > `info` 排序；同级内章节/场景类按全书章序、场景序稳定排序，伏笔提醒按 `importance desc` 稳定排序。
- `summary`：`{ totalChapters, writtenChapters, totalWordCount, blockerCount, warningCount, infoCount, readyForPublication }`，其中 `readyForPublication = blockerCount === 0 && writtenChapters > 0`。

---

## 4. 验收标准

1. `@ai-novel/shared-types` 构建与契约测试通过（CJS/ESM 具名导出、冻结常量、无 `export *`）。
2. `ManuscriptModule` 仅依赖 `PrismaModule`，注册至 `AppModule`，通过 `apps/api/src/architecture.spec.ts` 无环依赖检测。
3. 单元测试覆盖：
   - `toc`：分卷与未分卷排序、字数、场景进度、`needsAssembly`、`isSummaryStale`、归档过滤、404；
   - `read`：`chapter_version` 优先、`scenes_fallback` 拼接开关、`volumeId`/`chapterId`/分页与参数校验；
   - `readiness`：全部 8 类检查项（含 `open_review_blockers` 忽略 `resolved`/`ignored`、高优伏笔、`readyForPublication`）及零 N+1 查询次数断言。
4. 全仓 `pnpm typecheck` 通过，零 Prisma 迁移，零前端改动，零文件导出逻辑。

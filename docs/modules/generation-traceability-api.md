# Generation A1：内部用例与追溯 API

## 项目档案生成

- `POST /api/ai-drafts/generation/project-profile` 保存全局任务、快照、实际 Prompt、尝试和待审候选。返回原有候选字段以及 `id`、`sourceTaskId`、`sourceAttemptId`。
- `POST /api/projects/:projectId/ai-drafts/generation/project-profile` 使用同一追溯模型保存项目内修订草稿。同步提供对称的 `POST /api/projects/:projectId/ai-drafts/generation/project-profile/stream`（支持 `requestKey` 幂等重放与含 `toolMode` 的指纹校验）与只读预览端点 `POST /api/projects/:projectId/ai-drafts/generation/project-profile/context`。草稿来源指向成功的任务和尝试，编辑和应用沿用已有字段范围与冲突检查。
- `POST /api/ai-drafts/project-profile/:draftId/create-project` 接收审阅后的 `CreateProjectDto`。在同一事务内创建项目并登记候选的应用目标，相同候选重试返回已创建的项目。
- `GET /api/generation-tasks/:taskId/trace?expand=true|false` 仅查询全局新书任务。`GET /api/projects/:projectId/generation-tasks/project-creation/trace?expand=true|false` 从正式项目反查新书来源。已有项目修订继续走下面的项目任务追溯。
- 模型调用前已经保存实际消息、快照和非敏感模型配置。解析失败保留已收到的模型文本。已经创建并记录终态的失败任务通过响应中的 `error.details.taskId` 查询。

## 读接口

`GET /api/projects/:projectId/generation-tasks/:taskId/trace?expand=true|false`

- 默认 `expand=false`。
- 返回 task、target、input、attempts、drafts、warnings。
- 默认输入返回快照来源与 token 估算、PromptRender ID/hash、有效模型参数；不返回完整 Prompt、快照正文、原始输出或草稿 payload。
- `expand=true` 返回完整快照、实际 PromptRender、Attempt 原始输出/解析结果及草稿 payload。
- 当任务启用内部 `AiTools` 调研循环时，每个 `attempt` 同时投影结构化的 `toolCalls`（轮次、工具名、参数摘要、状态、耗时、引用数）与聚合去重后的 `toolSourceRefs`（无需新增数据库表，零迁移复用于 `GenerationTaskAttempt` 持久化结构）。
- 返回只含非敏感 Provider 配置；不包含 gatewayKey、secretRef 或密钥。
- 项目或任务不可见/不存在返回 404；不合法 expand 返回 400。
- 错误跨项目输入引用被拒绝；同项目缺失历史节点通过 warnings 说明，不生成虚假记录。
- 软删除场景保留历史 trace。场景或父章节已归档、已删除或缺失时返回 `target_unavailable`；已删除项目返回 404。
- 项目档案和故事准备的执行失败使用稳定的阶段码，例如 `parse_error`、`provider_failed`。适配器返回的具体原因在可用时记录为 `reason`。
- 新任务对日期使用与快照持久化一致的 ISO 时间格式计算输入校验值。早期任务保留原始校验值。

warnings 包括 missing_reference、legacy_incomplete、target_unavailable、input_integrity_mismatch、reference_cycle。ID 是诊断字段，不是未来作者 UI 的展示文案。

## 项目级 Token 用量与生成统计（Analytics）

`GET /api/projects/:projectId/generation-tasks/analytics?days=30`

### 查询参数与校验

- `days`：可选，默认 `30`。
  - `'all'`：查询项目全部历史生成任务（返回 `range.days = null, range.from = null`）。
  - 正整数字符串（`1..365`）：按 `GenerationTask.createdAt >= now - days * 86_400_000` 过滤。
  - 其他非法值（如 `0`、负数、`366`、小数或非数字字符串）返回 `400 BadRequestException`。
- 项目不存在或已软删（`deletedAt != null`）返回 `404 NotFoundException`。

### Token 防重复统计口径

- 每个 `tokenUsage` JSON 仅提取有限非负整数 `promptTokens`、`completionTokens`、`totalTokens`（兼容 `prompt_tokens` / `completion_tokens` / `total_tokens` 历史键名）；当 `totalTokens` 缺失或为 `0` 且 `promptTokens + completionTokens > 0` 时自动按两者之和补算。
- **严防任务与尝试双倍计数**：
  - 当任务存在任意 `GenerationTaskAttempt` 记录（`attempts.length > 0`）时，该任务的 Token 消耗仅累加其全部 `attempts` 的 `tokenUsage`（完整覆盖失败/重试尝试消耗），不再叠加 `GenerationTask.tokenUsage`。
  - 仅当任务下无任何 `attempt` 记录（`attempts.length === 0`）时，回退读取 `GenerationTask.tokenUsage`。
- 统计仅基于实际记录的 Token 用量与任务执行指标，不硬编码外部云厂商价格表。

### 响应字段说明（`ProjectGenerationAnalyticsResponse`）

| 字段 | 说明 |
| --- | --- |
| `projectId` | 目标项目 ID |
| `range` | `{ days: number \| null, from: string \| null, to: string }`，ISO 时间范围 |
| `summary` | 项目汇总：`totalTasks`、`completedTasks`（`succeeded`）、`failedTasks`、`cancelledTasks`（`canceled`）、`runningTasks`、`pendingTasks`、`totalAttempts`、`retryAttempts`（各任务 `max(0, attempts.length - 1)` 之和）、`successRate`（`completed / (completed + failed)`，保留 4 位小数，分母为 0 时为 `null`）、`avgDurationMs`（具备有效 `startedAt <= finishedAt` 的任务耗时均值四舍五入，无样本为 `null`）、`tokenUsage` |
| `byTaskType` | 按 `GenerationTaskType` 聚合（含各状态计数、尝试次数、平均耗时、Token 用量），按 `totalTokens desc, taskCount desc` 排序 |
| `byModel` | 按 `(providerId, model)` 聚合（`model` 缺失时回退 `'unknown'`），批量关联 `LLMProvider` 补齐 `providerName` 与 `providerType`（包含已软删的历史 Provider 以便追溯），按 `totalTokens desc, taskCount desc` 排序 |
| `byDay` | 按任务 `createdAt` 的 UTC 日期（`YYYY-MM-DD`）聚合每日任务数、成功/失败数与 Token 用量，按 `date asc` 升序 |
| `topChapters` | 仅统计 `chapterId != null` 的任务，批量关联 `Chapter` 补齐标题与 `orderIndex`（章节缺失或标题为空时回退 `'未命名章节'`、`orderIndex: 0`），按 `totalTokens desc, taskCount desc` 取前 10 章 |

## 内部用例

这些方法由后续编排调用，本轮没有对应公开写接口：

| 用例 | 结果 |
| --- | --- |
| `createSceneTask(projectId, input)` | 目标与反馈来源校验，记录任务意图；requestKey 按项目幂等 |
| `freezeInput(projectId, taskId, input)` | 校验 snapshot/version/provider，写 Render 和冻结的配置/引用 |
| `beginAttempt(projectId, taskId)` | 同 task 创建递增 attempt，复验冻结输入；成功 task 返回原成功 attempt |
| `failAttempt(projectId, taskId, attemptId, error, rawOutputText?)` | 当前执行失败，保留错误及可选原始输出 |
| `completeAttempt(projectId, taskId, attemptId, output)` | 原始输出/解析产物与 pending 草稿同事务提交；重复完成返回已有产物 |
| `cancelTask(projectId, taskId)` | 与完成串行竞争；取消先完成则不再产出草稿 |

模型与输出解析接入属于 A2–A6。调用方先解析并校验输出；解析错误调用 failAttempt 保存原文。无效 completion 入参被拒绝，不假装生成成功。

场景计划和正文任务均通过 `ContextBuilderService.createSnapshot` 获取快照，分别使用 `generate_scene_plan`、`generate_scene`，并传入目标 `sceneId`。

输入 hash 规范为 `generation-input.v1`：递归按对象键排序的 JSON，数组顺序保留，以 SHA-256 计算 messages、有效配置和 ContextSnapshot.payload。它用于审计一致性，不是缓存键或输出确定性承诺。

新场景草稿来源只由完成用例写入。通用 Draft POST 不接受标准场景任务来源；通用 ScenePlan/SceneVersion POST 不允许声明 generated_draft 来源。应用通过内部事务入口创建正式记录；编辑源自 AI 的计划不允许篡改其创建来源。正文修订仍生成新版本并记录父版本。

## 只读审计

在 `apps/api` 运行：

```sh
pnpm exec tsx scripts/generation-reference-audit.ts <projectId>
```

按 100 条分页扫描 retained 草稿、任务和新尝试的引用；不修改数据。发现非 legacy_incomplete 的问题退出码为 1，便于人工检查。支持软删除项目历史的离线审计；只报告请求项目的记录，不输出其他项目正文。

## 验证命令

```sh
node --env-file=.env --import tsx scripts/generation-traceability-integration.ts
pnpm exec tsx --test 'src/**/*.spec.ts'
```

集成脚本只允许本地 PostgreSQL，建立独立 schema，执行全部迁移，运行测试后删除临时 schema；不调用真实模型、不写既有小说。

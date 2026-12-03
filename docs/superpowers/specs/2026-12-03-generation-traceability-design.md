# A1：生成追溯与业务引用设计

状态：用户已授权实施，A1 代码与本地迁移已完成，见 [交付记录](../../development/generation-traceability-delivery-2026-12-03.md)。本文保留设计依据；字段命名和下列生命周期细节为本轮设计选择。

依据：[ADR 0009](../../adr/0009-generation-business-references.md)、[进度与计划](../../development/project-progress-and-plan-2026-12-03.md)。

## 1. 本轮目标

为场景 AI 写作建立可验证的追溯底座：任意新生成草稿以及应用后的场景计划/正文，都能查询它的目标、来源任务、具体尝试、实际模型输入和原始输出；重试、编辑、删除和重复回调不破坏历史。

A1 交付模型、内部用例、追溯查询和验证，不调用真实模型，不新增生成按钮，不实现 SSE。作者实际点击“生成场景计划”的完整闭环属于 A2–A6。

## 2. 方案选择

| 方案 | 取舍 | 结论 |
| --- | --- | --- |
| 普通 ID、索引、业务校验和短事务 | 服务负责项目归属、生命周期与并发；跨表引用不依赖数据库 FOREIGN KEY | 按用户选择采用 |
| 新增物理外键 | 数据库可检查存在性，但仍需业务校验；增加关系与删除策略的数据库耦合 | 本轮不采用 |
| 核心来源全部放 JSON | 早期字段少，但难查询、审计和约束关键引用 | 不采用；JSON 只用于冻结参数/输出及辅助元数据 |

现有外键与 Prisma 关系保留，不切换全局 relationMode。新增来源引用只声明标量、索引及必要唯一约束，不声明会生成 FOREIGN KEY 的 `@relation`。

## 3. 唯一追溯链

```text
ScenePlan / SceneVersion
  sourceType=generated_draft, sourceId
    → GeneratedDraft
        sourceTaskId + sourceAttemptId + outputIndex
          → GenerationTaskAttempt
              → GenerationTask
                  projectId / chapterId / sceneId / type
                  → ContextSnapshot
                  → PromptRender → PromptVersion
                  → 冻结的模型与参数
```

已有场景应用服务会写 `sourceType=generated_draft` 和 `sourceId=draft.id`，保留此入口。不为 ScenePlan / SceneVersion 再复制 taskId、attemptId、promptId 等多套来源指针。

草稿已有 `appliedTargetType/appliedTargetId/appliedAt`，继续承担应用结果记录。Task 的 `resultVersionId` 仅保留旧章节兼容用途；新场景任务从来源草稿查询结果，不把场景产物塞进该字段。

后续人工修订的 SceneVersion 通过 `basedOnVersionId` / 既有修订来源追溯父版本，再回到原生成草稿；展示应说明正文已被人工修改，不能称当前正文等于模型原输出。ScenePlan 当前可原地编辑，其来源只表明创建来源；计划编辑版本化不在 A1 范围。

新标准生成记录的来源字段不允许通过通用 PATCH 改为另一个草稿/任务。ScenePlan 的内容可按现有流程编辑，但创建来源保持；人工 SceneVersion 修订沿已验证的父版本链记录来源。历史来源编辑兼容性应在接口说明中区分，不能借此伪造完整新来源。

## 4. 最小模型增量

以下为本轮采用的模型增量；诊断另使用 Attempt.diagnostic 与 Draft.generationMetadata，不替代核心引用。

| 模型 | 新增/明确字段 | 规则 |
| --- | --- | --- |
| GenerationTask | `sceneId?`、`previousTaskId?`、`sourceDraftId?`、`sourceDraftUpdatedAt?` | sceneId 用于新场景任务；其余用于反馈生成的历史引用与编辑冲突检查 |
| GenerationTask | `requestKey?` | 可选提交幂等键；非空时按 `(projectId, requestKey)` 唯一；键重复且请求意图不同返回冲突 |
| GenerationTask | `inputFrozenAt?`、`effectiveConfig?` | effectiveConfig 保存已解析的模型/采样/输出参数和非敏感 provider 类型及 endpoint；不存密钥 |
| GenerationTaskType | `generateScenePlan`、`generateScene` | 与现有章节类型并存；purpose 分别映射 generate_scene_plan / generate_scene |
| GenerationTaskAttempt | `projectId?`、`requestHash?`、`rawOutputText?`、`outputPayload?`、`tokenUsage?` | projectId 对新记录必填，历史先兼容；原始输出与解析结果保存于 attempt，不能仅保存在可编辑草稿 |
| GeneratedDraft | `sourceAttemptId?`、`outputIndex?` | 新标准生成必须同时有 taskId/attemptId/outputIndex；人工草稿可全部为空；旧 task-only 草稿不伪造 attempt |

Task 的既有 `contextSnapshotId / promptVersionId / providerId / model / temperature` 和 PromptRender 的 task 唯一关系继续使用。新标准任务冻结后不得更换这些输入字段；状态、错误、时间和聚合用量可以更新。

必要索引：Task `(projectId, sceneId, createdAt)`、`previousTaskId`、`sourceDraftId`；Draft `(sourceTaskId, createdAt)`、`sourceAttemptId`、`(projectId, appliedTargetType, appliedTargetId)`。保留 Attempt `(taskId, attemptNo)` 唯一约束；新增 Draft `(sourceAttemptId, outputIndex)` 唯一约束，不按 taskId 唯一，以容纳未来一任务多个输出。

这些唯一约束防止重复编号和重复产物，不负责目标表存在性，与物理外键不同。nullable 来源组合应由服务保证全有或全无；历史兼容例外只供旧数据读取。

## 5. 输入和输出的冻结

Prompts 模块负责后续渲染及其内容；A1 定义冻结契约，不在 Generation 中拼 Prompt。

任务准备阶段可以填充输入。首次执行前通过短事务验证并固定：上下文快照、PromptVersion、实际 PromptRender、模型与有效参数，再写 inputFrozenAt。后续标准重试复用这些数据，不重新读取最新人物资料或当前默认模型。

`requestHash` 由实际 messages、有效模型/参数及输出协议按稳定序列化计算；密钥不参与 hash。协议规范和序列化版本须写入实现契约；hash 用于核对输入一致性，不是唯一键，也不保证随机生成结果一致。

Provider 的密钥在执行时由 SecretStore 获取；不复制到快照。Provider 删除/禁用或协议不可兼容时重试报明确错误，不静默换模型。凭据可更新，但不能把“原输入重试”解释为可完整复现外部模型环境。

LLM 返回文本先形成 Attempt 原始输出；解析成功的结构结果另存 outputPayload。解析失败保存原文及结构错误，Task/Attempt 标为 failed，不创建草稿。草稿之后被编辑时，Attempt 原输出不变化。

快照/Render/完成后的 Attempt 不提供通用 PATCH；审计检查发现历史变更时报告输入 hash 不一致。超大原始输出需按 Provider 输出上限控制；长期归档另行设计，不新增存储系统。

## 6. 生命周期与重试

| 场景 | 行为 |
| --- | --- |
| 首次生成 | 新 Task；准备并冻结输入；创建 Attempt 1；调用模型；提交结果为 pending 草稿 |
| 同输入重试 | failed Task 新建 Attempt N+1，并回到 running；复用冻结输入；旧 attempt 错误和输出不变化 |
| 更换模型、上下文或追加反馈 | 创建新 Task；记录 previousTaskId；反馈场景还记录 sourceDraftId 及其 updatedAt；冻结新输入 |
| 成功回调重复到达 | 校验 task/attempt/hash；已成功且载荷相同返回已存在输出；载荷不同返回冲突，不覆盖 |
| 已成功任务再次“重试” | 返回已有结果，不创建新 attempt；希望重新生成应显式新建 Task |
| 已取消或已被新 attempt 接管的旧执行返回 | 不创建草稿；保留终态；仅在该 attempt 原始输出尚为空时追加保存晚到文本并标记原因，不改已有输出或当前任务结果 |

同 Task 同时最多一个 running Attempt；创建 attempt 和终态提交以 Task 行锁串行化。Task 当前 attempt 从最高 attemptNo 推导，不能用“某 attempt 属于该 task”作为接受旧回调的充分条件。

取消是 Task 锁下的终态迁移；取消先提交则后续完成不得创建草稿，完成先提交则后续取消返回已有成功状态。A1 定义内部用例，取消按钮和传输事件留到 A6。

## 7. 反馈期间的旧草稿

发起反馈生成时复制用户反馈和旧草稿内容为新任务输入，不提前把旧草稿标为 superseded；失败后用户仍可使用旧稿。

新结果成功后检查旧草稿仍 pending 且 updatedAt 与任务记录相同：

- 条件满足：在一个事务中创建新 pending 草稿，并将旧稿标为 superseded。
- 旧稿已被编辑、应用或丢弃：保留原状态；新稿作为独立 pending 候选保存，记录“不替代旧稿”的原因。previousDraftId 表示谱系，不能单凭它推导旧稿已 superseded。
- 两个反馈任务同时完成：首个符合条件的任务替代旧稿；另一份结果保留为候选，不再次迁移旧稿。

UI 反馈提示在 A6 实现。本设计不新增审核状态枚举。源草稿失效与目标场景失效不同：前者不阻止保留候选，后者按下一节阻止创建可应用草稿。

## 8. 业务校验与并发

Generation 用例只通过模块服务获得领域有效性，Controller 处理 DTO；不能将任意 projectId/sceneId/sourceAttemptId 从前端直接写成可信来源。

| 时机 | 必须检查 |
| --- | --- |
| 创建任务 | Project 有效；Chapter/Scene 同项目且相互归属；场景允许生成，archived/deleted 拒绝；反馈来源同项目同目标 |
| 冻结/开始执行 | 目标仍有效；snapshot purpose/target 与 task 匹配；render 的 task/version 匹配；provider 为该项目或全局且可用 |
| 写生成草稿 | 当前 task/attempt 仍 running 且输入匹配；目标有效；唯一输出未存在；来源由任务推导 |
| 应用草稿 | 目标有效、draft pending；新标准来源链完整；正文/计划创建与 draft applied 同事务 |
| 历史追溯 | 按 projectId 防止串项目；允许返回软删除来源并标明不可操作；缺失节点报告，不补造 |

统一锁顺序为 Project → Chapter → Scene → Task → Draft；同级多个 ID 按稳定顺序。更新 attempt 由已持有的 Task 锁串行化。历史只读不加这些写锁。

生成写路径在短事务内对 Project/Chapter 取共享行锁，对 Scene/Task/操作中的 Draft 取更新锁。项目/章节/场景软删除或归档须在对应领域服务取相容的更新锁，再复验和迁移状态，不能只修改 deletedAt。草稿应用需调整为先锁目标再锁草稿；不能在原先 draft→scene 顺序后叠加新规则。

事务连接经现有 withClient 等方式传到领域服务。共享锁由基础设施提供，领域有效性由所属服务检查。相同场景的短写入会串行，不同章节/场景共享祖先锁可并行；不在全项目持有排他锁执行生成。

模型请求在事务外执行。完成时目标已删除/归档：保留 attempt 响应并以 target_unavailable 失败，不创建可应用草稿；用户恢复目标后可以按规则重试或新建任务。历史删除与任务来源物理清理不在本轮执行。

## 9. 模块职责与查询

- Generation：任务目标/尝试/冻结输入引用、生命周期、幂等与历史追溯；编排模块服务。
- Prompts：模板、渲染与不可变实际 messages，A2 实现。
- Context Builder：结构化资料与不可变快照契约；通过所属模块只读接口供 Generation 校验。
- AI Draft：生成产物接收、谱系、审核/应用；来源信息由受控内部用例提供。
- Scenes / Chapters / Projects：本领域归属、有效性、删除/归档和统一锁协调。
- Prisma infrastructure：事务与行锁工具；不承担业务状态判断。

A1 增加项目内只读追溯接口：`GET /projects/:projectId/generation-tasks/:taskId/trace`。按任务批量读取 attempt、来源草稿与应用结果；核心输入/来源摘要默认返回，完整 Prompt/原始输出显式展开；不返回密钥。UI 留后续。

内部查询支持从草稿和场景计划/正文反查同一 trace。缺失旧节点返回结构化 warnings；跨项目来源返回边界错误，不沿错误引用读取另一项目的内容。项目已软删除时普通 API 仍拒绝访问，离线只读审计可检查保留历史。

## 10. 迁移与审计

新增字段先 nullable，保留旧章节任务与人工/项目档案草稿；新标准场景用例严格要求完整引用。能确定的 attempt projectId 可由 task 回填；没有依据的 attempt、冻结时间与 hash 不伪造。

扫描现有来源、目标与应用结果，报告 missing_reference、project_mismatch、target_mismatch、legacy_incomplete 等分类；旧草稿无 task 不是一律错误。检查只读、支持 projectId 范围和分页，不自动清空 sourceId 或修复历史。

使用新增 Prisma migration，检查迁移没有为新增引用产生 FOREIGN KEY。既有外键不删除；回滚须避免丢弃已产生的新追溯数据，优先应用版本兼容并保留字段。

## 11. 验收与边界

用测试构造任务、冻结输入和模拟模型响应，验证：

1. ScenePlan / SceneVersion → Draft → Task/Attempt → Context/Render/配置可查；人工草稿与旧数据可以明确区分。
2. 不存在、跨项目、错章/错场景、失效目标和伪造 attempt 被拒绝。
3. failed Attempt 1 后 Attempt 2 输入不变，两个记录完整保留；改变 Prompt/模型/资料必须新 Task。
4. 编辑草稿不改变原始模型输出；应用仅产生一个正式结果，失败整体回滚。
5. 重复完成、旧 attempt 晚到、取消/完成、删除/完成、并发反馈和反馈期间编辑均遵守前述规则。
6. 审计发现预置坏引用但不修改数据库；新增引用无物理外键；类型检查、相关测试及真实隔离 PostgreSQL 并发测试通过。

A1 完成意味着追溯底座可在内部测试和查询中验证，不能据此宣称真实生成、Prompt seed、SSE 或作者端按钮已完成。它为 M1 场景计划 AI 闭环提供第一块可验收交付。

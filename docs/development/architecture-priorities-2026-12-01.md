# AI 小说工作台架构优先级与文档索引（2026-12-01）

> 2026-12-03 状态更新：最新进度、排期与验收条件见 [项目进度与开发计划](project-progress-and-plan-2026-12-03.md)。草稿应用事务化、前后端加固和前端职责拆分已交付；本文保留 12 月 1 日的优先级依据，下文旧状态应结合顶部更新阅读。

> 目的：把当前项目里的历史规划、真实代码状态、Persona / AI 工作操作系统启发，收敛成一个可执行的优先级入口。  
> 本文不是替代所有模块文档，而是作为“下一步看什么、先做什么、哪些暂缓”的导航页。

---

## 1. 当前文档现状判断

项目不是缺文档，而是文档分散在几类目录里：

```text
docs/modules/       模块设计与边界
docs/development/   阶段计划、代码状态、执行记录
docs/research/      外部项目/相邻项目调研
docs/design/        交互原型与视觉/产品参考
docs/adr/           架构决策记录
docs/superpowers/   较重的实施计划/规格草稿
```

当前问题：

1. 很多核心思想已经被记录，但入口不明显。
2. 模块文档、阶段计划、调研结论之间有重复。
3. 旧计划按日期沉淀，后续阅读者不容易判断哪个是当前主线。
4. Persona / AI 工作操作系统启发尚未形成项目内可追踪文档。
5. “下一步优先做什么”需要一个新的轻量总入口。

---

## 2. 目前已有的关键文档在哪里

### 2.1 当前项目状态与后续路线

- `docs/development/project-progress-and-plan-2026-12-03.md`
  - 当前代码状态、最近交付、开发计划表与里程碑。
- `docs/development/ai-novel-workbench-current-state-2026-11-28.md`
  - 11 月 28 日代码状态快照。
  - 覆盖 Project、Planning、Chapter、Scene、实体、Relationships、AI Draft、Context Builder、LLM Provider、Generation 等。
  - 核心结论：项目已有结构化工作台地基，但真正 AI 生成闭环尚未完成。

- `docs/development/ai-novel-production-plan-review-2026-11-28.md`
  - 原有后续制作计划。
  - 阶段从最小 AI 生成闭环到 Prompt、ChapterWorkspace AI 动作、Memory、Continuity Review、导出、多 Agent 等。
  - 可作为较完整路线参考。

- `docs/development/ai-novel-research-and-plan-index-2026-11-28.md`
  - 2026-11-28 那轮调研与计划的总索引。
  - 汇总开源项目调研、本地相邻项目分析、当前项目代码状态、后续计划。

### 2.2 Chapter Workspace / 日常写作主入口

- `docs/modules/chapter-writing-workspace.md`
  - 章节工作台模块定位、职责边界、信息架构。
  - 已明确：日常写作主入口应该在章节工作台，不是让作者在 Chapter / Scene / Memory 多个孤岛之间跳转。

- `docs/modules/chapters.md`
  - Chapter / ChapterVersion / ChapterSummary 边界。
  - 包含从 Scene 装配 ChapterVersion 的规则。

- `docs/modules/scenes.md`
  - Scene / ScenePlan / SceneVersion / SceneSummary / SceneHandoff 的完整方法论和边界。
  - 说明 Scene 是叙事结构线、故事资产线、读者体验线的交汇点。

### 2.3 AI Draft / Proposal

- `docs/modules/ai-drafts.md`
  - AI 输出进入草稿/建议态，用户确认后才写正式领域表。
  - 已明确 GeneratedDraft / Proposal 的产品语义与 P1 边界。
  - 关键原则：AI 不能绕过用户确认直接污染 confirmed/canon 数据。

### 2.4 Context / Prompt / Generation / Provider

- `docs/modules/context-builder.md`
  - Context Builder 职责、Purpose Matrix、P1 读取范围、sourceRefs。

- `docs/modules/generation.md`
  - Generation 模块职责说明。
  - 当前文档较薄，需要随真实闭环实现补充。

- `docs/modules/prompts.md`
  - Prompt 模块职责和渲染链路。
  - 当前文档较薄。

- `docs/modules/llm-provider.md`
  - LLM Provider 模块定位和接入方式。

- `docs/prompts/prompt-versioning.md`
  - Prompt 版本规范。

### 2.5 Novel Memory / 记忆地基

- `docs/modules/novel-memory.md`
  - 当前较薄，只记录基本职责和规则。
  - 后续应更新为 Memory foundation v1 正式设计。

- `docs/modules/novel-memory-architecture.html`
  - 可视化架构图，适合查看整体抽象和边界。

记忆相关长期结论目前也保存在持久记忆里，核心方向是：

```text
MemoryRecord
EvidenceRef
MemoryRecordEntity
```

但代码层尚未真正落 schema / API / Service。

### 2.6 Relationships / 实体关系

- `docs/modules/relationships.md`
  - Relationships P1、关系页签、AI 关系建议边界。
  - 已明确 AI 关系建议需要先进入 draft / suggestion，由用户确认。

### 2.7 外部参考与调研

- `docs/research/ai-novel-open-source-landscape-2026-11-28.md`
  - 开源 AI 小说项目调研。

- `docs/research/local-ai-novel-generator-analysis-2026-11-28.md`
  - 本地相邻项目 `AI_NovelGenerator` 分析。

- `docs/research/open-source-ai-novel-projects.md`
  - 更早/更广的开源长文与小说项目调研。

### 2.8 产品与交互参考

- `docs/design/prototypes/book-spirit-paper-ink/README.md`
  - 当前正式「纸上有灵」UI 原型来源；保留原型目录。

- `docs/development/interaction-principles.md`
  - 当前工作台交互原则。

---

## 3. Persona / AI 工作操作系统思想的吸收结论

Persona 最值得吸收的不是具体技术，而是产品架构思想：

```text
把 AI 产品当成长期运转的工作系统，
而不是一次性聊天生成工具。
```

对应到小说工作台，应吸收：

1. 从聊天框升级成创作工作台。
2. Chapter Workspace 作为日常写作主入口。
3. AI 输出先进 Draft / Proposal，不直接改正史。
4. 业务判断尽量 server-first，不丢给前端临时拼。
5. 页面使用后端 projection，而不是前端到处聚合表。
6. 模型能力抽象成 Creative Runtime / Generation pipeline。
7. Memory 是可追溯资产，不是塞进 prompt 的文本堆。
8. Needs Review / Needs You 集中呈现用户待处理事项。
9. 用轻量架构测试守住关键边界。

不建议现在吸收：

1. 完整插件市场。
2. 多端 shared native core。
3. 复杂 runtime.sock 协议。
4. 过度 DDD / 过细 value object。
5. 团队权限大系统。

---

## 4. 与当前真实代码的契合度

基于当前代码检查后的判断：

| 方向 | 当前状态 | 判断 |
|---|---|---|
| Chapter Workspace | 已有较完整 UI 工作流 | 方向正确，应继续收敛为主入口 |
| Scene Workspace | 已有全局场景管理 | 应保留为全局维护面，不作为日常写作主入口 |
| GeneratedDraft | 已有 schema / service / UI 审阅，应用事务与并发保护已交付 | 需要补任务/尝试业务引用与生成审计链；反馈重生成仍为 mock |
| Context Builder | 已有结构化上下文与 ContextSnapshot | purpose 覆盖少，需要按真实生成入口扩展 |
| Generation | schema 有，service 仍偏 placeholder | 必须打通最小闭环 |
| Prompt | schema 有，service 较薄 | 需要 PromptRenderService 与默认 prompt seed |
| LLM Provider | 已有 provider 服务 | 可作为 Generation pipeline 的模型调用层 |
| MemoryRecord | 已有设计方向，代码未落 | P2 先补正式设计，再落 schema / API / listForContext |
| Needs Review | 局部有 AI Draft 面板 | 后续做轻量统一入口 |
| shared-types / contracts | 较薄 | 后续只搬稳定契约，不要变共享垃圾桶 |

---

## 5. 当前建议优先级

### P0：地基补洞，马上该做

#### P0-1. `GeneratedDraft.apply` 事务化

**2026-12-03 已完成**：同事务领域写入、草稿行锁、pending 状态校验和失败回滚；见 [后端修复记录](backend-review-fixes-2026-12-03.md)。后续复用并守住此边界。

目标：

```text
用户应用草稿
  -> 写入目标领域表
  -> 更新 GeneratedDraft 状态
  -> 记录 appliedTarget
```

必须在同一个 transaction 中完成。

涉及：

```text
apps/api/src/modules/ai-drafts/ai-drafts.service.ts
apps/api/src/modules/ai-drafts/ai-drafts.service.spec.ts
```

#### P0-2. 明确 AI 不能直接写 canonical

**边界已落实于现有草稿应用路径**：生成链新增时继续补对应服务/架构测试，不将已有应用事务重复排为开发任务。

需要通过 service 测试/架构约束守住：

```text
AI 输出 -> GeneratedDraft / Proposal -> 用户确认 -> 正式领域表
```

#### P0-3. 完善生成来源业务引用与校验

**2026-12-03 方案修正**：sourceTaskId 已有普通字段、索引与项目归属校验，不要求补数据库外键。待补场景目标、具体 attempt、输入/结果来源及所有写入路径的统一校验；按用户偏好采用业务引用方案，见 [ADR 0009](../adr/0009-generation-business-references.md)。

最小补：

```text
GeneratedDraft.sourceTaskId -> GenerationTask.id
```

用于追溯草稿来源。

---

### P1：主线，打通 AI 写作生产链

#### P1-1. 做最小 Generation 闭环

建议先选一个入口：

```text
generate_scene_plan
```

或：

```text
generate_scene
```

更推荐先做 `generate_scene_plan`，因为计划更容易评估，也更不容易污染正文。

目标链路：

```text
ChapterWorkspace 点击生成
  -> GenerationTask 创建
  -> ContextBuilder 构造上下文
  -> PromptRender 保存 prompt
  -> LlmProvider 调模型
  -> GeneratedDraft 创建
  -> 用户审阅
  -> 事务 apply 到 ScenePlan
```

#### P1-2. 扩展 ContextBuilder：先补 `generate_scene_plan`

上下文应包括：

```text
project profile
chapter info
前序场景摘要 / handoff
当前 scene 基础信息
相关角色 / 地点 / 世界规则
显式选择的 pending draft
```

#### P1-3. ChapterWorkspace 接生成入口

在当前场景附近加轻量入口：

```text
生成场景计划
生成场景正文草稿
```

生成结果进入现有 AI 草稿/建议面板，不直接写正式内容。

#### P1-4. 做 `ChapterWorkspaceView` 后端 projection

服务端提供：

```ts
ChapterWorkspaceView {
  chapter
  scenes
  sceneStatuses
  blockers
  warnings
  draftQueue
  assembleState
  recommendedActions
}
```

前端展示 projection，不再自己拼大量业务判断。

---

### P2：中期，支撑长篇连续写作

#### P2-1. 落 Memory foundation v1

最小模型：

```text
MemoryRecord
EvidenceRef
MemoryRecordEntity
```

注意：

```text
ChapterSummary / SceneSummary 是记忆形成入口，不是长期记忆本体。
KnowledgeChunk 是 RAG/检索块预留，不替代 MemoryRecord。
```

#### P2-2. 做 MemoryProposal

AI 抽取记忆不直接写 confirmed memory：

```text
章节/场景摘要
  -> AI 抽取
  -> MemoryProposal / GeneratedDraft
  -> 用户确认
  -> MemoryRecord
```

#### P2-3. 做轻量 Needs Review

先聚合：

```text
pending GeneratedDraft
chapter blockers
scene missing body / summary / handoff
```

未来再加：

```text
MemoryProposal
RelationProposal
ContinuityIssue
```

#### P2-4. Continuity Review P1

等 MemoryRecord 有了，再做连续性审稿。

第一版只做：

```text
检测问题 -> ContinuityIssue draft -> 用户接受 / 忽略 / 标记已修
```

---

### P3：后期平台化，暂缓

1. 完整 CreativeRuntime 抽象。
2. Prompt Pack / Style Profile。
3. 插件 / Extension Point。
4. 完整 Arch Guard 体系。
5. DAG pipeline / 多 Agent / 图谱 / RAG 增强。
6. 导出 / 发布平台。

---

## 6. 最现实的执行路线

当前推荐路线：

```text
已完成：GeneratedDraft.apply 事务与并发保护、前端职责整理和前后端加固。

接下来：
1. 补草稿任务关系、场景目标与 attempt/render 追溯
2. 实现 PromptRender 与 generate_scene_plan 上下文
3. 实现 generate_scene_plan 任务与章节内审阅入口
4. 接事件/SSE、终态查询与真实反馈重生成
5. 扩展 generate_scene 正文、摘要与交接草稿
6. 做 ChapterWorkspaceView projection
7. 落 MemoryRecord / EvidenceRef / MemoryRecordEntity
8. 做 MemoryProposal 与轻量 Needs Review
9. 做 Continuity Review
```

核心策略：

```text
P0 修地基
P1 打穿生成链
P2 再上记忆和审稿
P3 再平台化
```

不要反过来。否则容易变成漂亮架构压在松土上。

---

## 7. 建议整理文档的方式

后续文档建议分三层：

### 7.1 当前入口文档

保留本文作为：

```text
docs/development/architecture-priorities-2026-12-01.md
```

用途：看当前项目主线、优先级、文档导航。

### 7.2 模块权威文档

每个模块只保留一个权威模块文档：

```text
docs/modules/ai-drafts.md
docs/modules/chapter-writing-workspace.md
docs/modules/context-builder.md
docs/modules/generation.md
docs/modules/prompts.md
docs/modules/novel-memory.md
```

历史讨论沉淀后，要回填到这些模块文档里。

### 7.3 历史调研 / 执行记录

保留在：

```text
docs/research/
docs/development/*-2026-*.md
docs/superpowers/
```

这些不作为当前入口，只作为证据和历史参考。

---

## 8. 下一步文档清理建议

建议后续做一个小整理，不必大迁移：

1. 更新 `docs/README.md`，把本文设为当前入口。
2. 给 `docs/development/ai-novel-production-plan-review-2026-11-28.md` 顶部加“历史计划，当前入口见本文”的提示。
3. 补强 `docs/modules/generation.md`，写入 GenerationTask -> ContextSnapshot -> PromptRender -> LLMProvider -> GeneratedDraft 链路。
4. 补强 `docs/modules/prompts.md`，写入 PromptRenderService / PromptTemplate / PromptVersion 的 P1 责任。
5. 补强 `docs/modules/novel-memory.md`，把 Memory foundation v1 写成正式模块文档。
6. `docs/superpowers/` 保持为执行计划归档，不作为产品/架构主入口。

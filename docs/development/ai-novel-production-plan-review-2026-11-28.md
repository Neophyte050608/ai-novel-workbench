# AI 小说工作台后续制作计划与审查点（2026-11-28）

> 历史制作计划。当前开发顺序与验收条件见 [2026-12-03 项目进度与开发计划](project-progress-and-plan-2026-12-03.md)：先补追溯、Prompt 和场景计划生成，再接正文；本文保留原有路线与审查思路。

> 依据：当前代码状态、历史规划、外部开源项目调研、本地 `AI_NovelGenerator` 参考分析。
>
> 目标：形成后续制作路线，并把每个阶段的注意点、可借鉴思路、审查判断标准写清楚。

## 1. 总原则

后续不建议继续横向堆实体，而应围绕一条主闭环推进：

```text
写作目标
  -> 构建上下文
  -> 渲染 Prompt
  -> 调用模型
  -> 生成草稿
  -> 用户审查
  -> 应用为正式版本
  -> 抽取摘要 / 记忆 / 关系 / 问题
  -> 下一场继续
```

项目的核心定位应从“结构化小说资料库”升级为“AI 主导、人审核的长篇小说工作台”。

---

## 2. 推荐阶段路线

## 阶段 A：跑通最小 AI 生成闭环

### 目标

让当前场景正文可以通过标准链路生成，不再绕过 GenerationTask。

### 范围

只做一个入口：

```text
生成当前 Scene 正文
```

暂不同时做章节生成、润色、续写、摘要、审稿。

### 实现链路

```text
POST /projects/:projectId/generation-tasks
  targetType = scene_version
  sceneId = 当前场景
  purpose = generate_scene

GenerationTask
  -> ContextBuilder.createSnapshot
  -> PromptRenderService.render
  -> LlmProvider.generateText / streamText
  -> parse result
  -> GeneratedDraft(targetType=scene_version)
  -> GenerationEvent
  -> 前端显示 pending draft
  -> 用户 apply
  -> SceneVersion
```

### 需要新增 / 补齐

- `PromptRenderService`
- 默认 prompt seed
- `GenerationService.generateScene`
- `GenerationController`
- `GenerationTaskAttempt`
- `GenerationEvent`
- 失败重试基础状态
- 前端生成按钮
- 前端生成中状态
- GeneratedDraft 与 task / attempt / snapshot / prompt render 关联

### 借鉴点

- NovelGenerator：scene handoff 参与生成。
- AI_NovelGenerator：AI 候选确认后落库。
- ai-novel-studio：生成文本不等于提交事实。

### 审查标准

完成后应满足：

- 可以在一个 Scene 中点击生成正文。
- 生成前能看到 ContextSnapshot 来源。
- 生成时有 task 状态。
- 生成结果进入 GeneratedDraft，不直接覆盖正文。
- 应用后创建新的 SceneVersion。
- task / attempt / prompt / context / model 参数可追溯。
- 失败时能看到错误状态，不会产生半截正式版本。

---

## 阶段 B：补齐 Prompt 模块

### 目标

Prompt 不再散落在业务代码中。

### 范围

先覆盖：

- generate_project_profile
- generate_scene

### 实现内容

- `PromptTemplate` seed
- `PromptVersion` seed
- `PromptRenderService`
- prompt variable schema
- output schema
- render preview
- render snapshot 测试
- PromptRender 落库

### 借鉴点

- Novel-Claude：命令化 prompt 能力，但不照搬插件执行。
- AI_NovelGenerator：AI 请求预览。

### 审查标准

- 项目基础草案 prompt 不再硬编码在 service 里。
- scene generation prompt 可在数据库版本化。
- 每次生成都有 PromptRender。
- prompt 变更不会影响历史任务复现。

---

## 阶段 C：章节工作台接入 AI 写作动作

### 目标

让章节工作台成为真实 AI 写作入口。

### 动作优先级

1. 生成场景正文。
2. 续写当前场景。
3. 改写当前场景。
4. 生成场景摘要。
5. 生成场景交接。
6. 从场景摘要生成章节摘要。

### 原则

所有 AI 输出先进入 `GeneratedDraft`。

不要直接写：

- SceneVersion
- SceneSummary
- SceneHandoff
- ChapterSummary

### 借鉴点

- NovelGenerator：Scene → Summary → Handoff → 下一 Scene。
- novel_writer_agent：每章规划、正文、检查、记忆更新。
- Plot Bunni：scene-by-scene writing。

### 审查标准

- 作者能在同一个章节工作台完成一章内所有场景草稿。
- 场景生成结果、摘要、交接都可审查。
- 不同 AI 结果可以丢弃、编辑、应用。
- 装配章节时能提示缺正文、缺摘要、缺交接。

---

## 阶段 D：小说记忆 P1 / P2

### 目标

把“摘要”升级为“可确认、可追溯、可检索、可注入上下文的小说记忆”。

### 推荐模型

最小建议：

```text
MemoryRecord
EvidenceRef
MemoryRecordEntity
```

如果短期不新增表，也至少增强 `Fact`，但长期建议独立 `MemoryRecord`。

### MemoryRecord 必要字段

- projectId
- memoryType
- content
- summary
- canonStatus
- confidence
- importance
- visibility
- sourceType / sourceId
- createdAt / updatedAt / deletedAt

### EvidenceRef 必要字段

- projectId
- memoryRecordId
- sourceType / sourceId
- chapterId?
- chapterVersionId?
- sceneId?
- sceneVersionId?
- quote?
- locator?
- startOffset? / endOffset?
- confidence?

### 工作流

```text
SceneSummary / ChapterSummary / SceneVersion
  -> AI 抽取候选记忆
  -> GeneratedDraft(targetType=memory_record)
  -> 用户确认
  -> 写入 MemoryRecord
  -> Context Builder 后续可读取
```

### 借鉴点

- graphify-novel：bible source of truth。
- scrivener-mcp：evidence-backed review。
- Morpheus：memory browser。
- MythPen：旧稿导入抽取。

### 审查标准

- 用户可以看到某条记忆来自哪章哪段。
- AI 抽取的记忆不会自动进入正典。
- Context Builder 可以解释为什么选择某条记忆。
- 记忆能区分作者知道、读者知道、角色知道、世界公开/隐藏。

---

## 阶段 E：关系页产品化

### 目标

把 Relationship 从后端能力变成作者可用的实体关系页。

### 优先范围

先做 Character 详情页关系 Tab。

### 实现内容

- `EntityRelationsPanel`
- 目标类型选择器
- 目标对象搜索选择器
- relationType 选择器
- canonStatus 操作
- confirm / archive
- source evidence 绑定入口

### 后续扩展

- Location / Faction / Species / StoryItem / Ability / WorldRule。
- generic Relationship + 专用关系统一展示。
- 局部图谱。
- AI 关系建议。

### 借鉴点

- AI_NovelGenerator：entity graph。
- graphify-novel：关系图谱用于审稿。
- NovelClaw：memory bank 与实体关系结合。

### 审查标准

- 用户不需要手填 ID。
- 关系能跨实体类型创建。
- 关系能确认 / 归档。
- 关系能显示来源证据。
- 不会绕过 project 边界。

---

## 阶段 F：创作首页 / 小说仪表盘

### 目标

进入小说后先看到“下一步该做什么”，而不是一堆资料页。

### 内容

展示：

- 当前写到哪章哪场。
- 字数与完成度。
- 缺正文的章节 / 场景。
- 未确认摘要。
- 缺交接场景。
- pending AI 草稿。
- 最近编辑。
- 推荐下一步。

### 借鉴点

- NovelClaw：runs / progress log。
- Morpheus：chapter workbench dashboard。
- AI_NovelGenerator：写作台与章后记录。

### 审查标准

- 用户打开项目后 5 秒内知道下一步。
- 所有提示都可点击跳转。
- 不展示工程 ID。
- 对“今天继续写”这个场景友好。

---

## 阶段 G：审稿与连续性检查

### 目标

写完场景 / 章节后能检查问题，并形成可处理的 issue / draft。

### 检查类型

- 人物状态矛盾。
- 地点 / 时间线矛盾。
- 世界规则矛盾。
- 关系变化未记录。
- 伏笔没有推进。
- 提前揭示秘密。
- 节奏过快 / 过早收束。
- 文风漂移。

### 工作流

```text
SceneVersion / ChapterVersion
  -> Reviewer
  -> ContinuityIssue Drafts
  -> 用户处理
  -> 修正文稿或修正记忆
```

### 借鉴点

- scrivener-mcp：evidence-backed findings。
- LiPu Openwrite：六域审稿 DAG。
- NovelForge：reader panel。
- novel-copilot：premature ending detection。

### 审查标准

- 每个问题都有证据片段。
- 每个问题可确认 / 忽略 / 标记 intentional。
- 能区分“正文错了”和“记忆错了”。
- 不把模型自评当最终结论。

---

## 阶段 H：成稿预览与导出

### 目标

让项目能从“工作台”走到“成稿”。

### 实现内容

- 全书预览。
- 分卷 / 章节合并当前版本。
- 缺失检查。
- Markdown / TXT 导出。
- DOCX / EPUB 后置。
- 完稿状态。

### 审查标准

- 导出的正文只使用当前激活版本。
- 缺正文 / 缺摘要 / 未确认草稿会被提示。
- 导出前能预览。

---

## 3. 近期最小执行建议

不要同时开太多线。建议最近只做这 5 件：

1. **GenerationTask generate_scene 最小闭环**。
2. **PromptRenderService + scene prompt seed**。
3. **GeneratedDraft apply 事务化**。
4. **ChapterWorkspace 加“生成场景正文”入口**。
5. **生成结果可追溯到 ContextSnapshot / PromptRender / Attempt**。

这五件完成后，再进入摘要、交接、记忆抽取。

---

## 4. 需要先修的工程卫生

### 4.1 同步文档状态

`task-breakdown.md` 和实际代码有漂移。需要更新：

- 已完成实体。
- 已完成 ContextBuilder purpose。
- AI Draft 当前能力。
- GenerationService 真实状态。

### 4.2 拆前端巨型文件

优先拆：

- `ProjectList.tsx`
- `ChapterWorkspace.tsx`

### 4.3 强化 Draft apply 事务

所有 apply 必须：

```text
transaction {
  create / update target
  update draft status
  create event / audit log
}
```

### 4.4 统一状态语义

写一份生命周期文档：

- draft status
- canonStatus
- isCurrent
- active/current version
- archived vs deleted
- generated vs confirmed

---

## 5. 关键判断问题，供用户审查

### Q1：优先做“场景正文生成”，还是“项目基础草案生成完善”？

建议：优先场景正文生成。项目基础草案已经有专用链路，价值不如进入日常写作闭环。

### Q2：记忆系统是新增 `MemoryRecord`，还是增强 `Fact`？

建议：新增 `MemoryRecord`。`Fact` 可以作为兼容层或旧事实台账，长期记忆本体应独立。

### Q3：是否现在做 DAG 画布？

建议：不要。先做声明式 pipeline + 调试面板，画布后置。

### Q4：是否现在做多 Agent？

建议：不要。先把单任务生成链路做到可追溯、可审查、可应用。Agent 后续只是编排角色。

### Q5：是否现在做向量 RAG？

建议：不要优先。先用结构化上下文、摘要、handoff、MemoryRecord、EvidenceRef。向量作为 P2/P3 检索增强。

### Q6：是否让 AI 直接写正式表？

建议：不允许。所有 AI 产物先进 `GeneratedDraft`，用户确认后才 apply。

---

## 6. 最终推荐路线图

```text
0. 文档状态同步 + apply 事务风险修复
1. Scene generation 最小闭环
2. PromptRender / PromptVersion 真正落地
3. ChapterWorkspace AI 写作动作
4. SceneSummary / SceneHandoff AI draft
5. MemoryRecord / EvidenceRef
6. Relationship panel 产品化
7. 创作首页 / 小说仪表盘
8. Continuity review / issue workflow
9. 全书预览与导出
10. DAG pipeline / 多 Agent / 图谱 / RAG 增强
```

---

## 7. 审查建议

建议用户先审这四个点：

1. 是否认可下一阶段先做 **Scene generation 最小闭环**。
2. 是否认可 AI 输出必须先进入 **GeneratedDraft**。
3. 是否认可记忆系统新增 **MemoryRecord / EvidenceRef**，而不是继续扩大 `Fact`。
4. 是否暂缓 DAG 画布、多 Agent、向量 RAG，先完成可追溯生成链路。

如果这四点确认，后续可以进入具体实现计划。

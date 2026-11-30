# 本地相邻项目分析：AI_NovelGenerator（2026-11-28）

> 目标：分析 `/Users/bytedance/bits/My` 目录下除当前项目外的 AI 小说生成项目，提取可参考设计。

## 1. 找到的项目

路径：

```text
/Users/bytedance/bits/My/AI_NovelGenerator
```

这是一个完整的本地 AI 小说创作工作台，不是零散脚本。

判断依据：

- 包含 `README.md`、`README.zh-CN.md`、`ARCHITECTURE.zh-CN.md`。
- 包含完整 `backend/`、`frontend/`、`desktop_launcher/`。
- README 明确描述为“AI 小说生成器”“本机运行的小说创作工作台”。
- 架构文档描述 FastAPI、Next.js、MongoDB、DAG 工作流、LLM Provider、写作上下文裁剪、候选确认。
- 代码中存在大量小说生成相关模块：
  - `backend/api/llm_routers/`
  - `backend/services/task_flows/`
  - `backend/services/novel/`
  - `backend/services/assistant/`
  - `frontend/src/components/writing/`
  - `frontend/src/components/task-flows/`

未发现其他同等明确的本地 AI 小说生成项目。`.alma-snapshots` 属于快照目录，不是独立项目。

---

## 2. 项目结构

```text
AI_NovelGenerator
├── README.md
├── README.zh-CN.md
├── ARCHITECTURE.zh-CN.md
├── requirements.txt
├── compose.mongodb.yaml
├── main.py
├── launcher.py
├── backend/
│   ├── app.py
│   ├── api/
│   │   ├── default_routers/
│   │   └── llm_routers/
│   ├── db/
│   │   └── repositories/
│   ├── llm/
│   ├── services/
│   │   ├── assistant/
│   │   ├── llm/
│   │   ├── novel/
│   │   └── task_flows/
├── frontend/
│   ├── package.json
│   └── src/
│       ├── app/
│       ├── components/
│       │   ├── task-flows/
│       │   └── writing/
│       ├── hooks/
│       ├── lib/
│       └── types/
├── desktop_launcher/
└── user_data/
```

---

## 3. 技术栈对比

| 维度 | AI_NovelGenerator | 当前 ai-novel-workbench |
|---|---|---|
| 后端 | Python FastAPI | NestJS TypeScript |
| 前端 | Next.js 16 + React 19 | Vite + React 18 |
| UI | HeroUI | Semi Design |
| 数据库 | MongoDB 8 副本集 | PostgreSQL + Prisma |
| 工作流 | DAG 画布与执行引擎 | GenerationTask / Prompt / Context Builder 规划中 |
| AI 接入 | OpenAI / Claude / Gemini / Responses | Magpie-first + LLMProvider |
| 本地交付 | PySide6 桌面启动器 | Web monorepo 脚本 |
| 候选确认 | 已有较成熟 UI | GeneratedDraft 初步实现 |
| 图谱 | 人物 / 势力 / 关系图谱 | 关系模型有，图谱未完成 |

---

## 4. 关键模块与可参考点

### 4.1 DAG 工作流引擎

路径：

```text
backend/services/task_flows/
frontend/src/components/task-flows/
```

重要文件：

```text
engine.py
graph.py
registry.py
node_handlers.py
store.py
TaskFlowCanvas.tsx
TaskFlowEditor.tsx
TaskFlowPreviewPanel.tsx
TaskFlowAIRequestPreview.tsx
```

核心思想：AI 小说生成不是一次 prompt，而是可编辑、可预览、可复用的任务图。

可参考设计：

- 节点分为数据读取、Prompt 构造、AI 调用、JSON 解析、条件分支、foreach、子流程。
- 前端可以预览节点输入输出、AI 请求、端口数据。
- 内置流程可版本化，用户可复制修改。

对当前项目的落地建议：

1. 先做后端声明式 pipeline。
2. 再做 GenerationTask 调试面板。
3. 最后再考虑可视化画布。

不要一开始照搬完整画布，复杂度太高。

---

### 4.2 结构化写作上下文裁剪

路径：

```text
backend/services/novel/writing_context.py
```

设计方向：

- 不靠向量库作为第一记忆来源。
- 用结构化事实和位置规则裁剪上下文。
- 按卷、章节、场景位置决定模型可见内容。
- 根据可见性规则避免提前暴露伏笔。

这与当前项目的 `ContextBuilder` 高度一致。

当前项目可以吸收：

- 当前章节之前发生的事实。
- 当前角色已知事实。
- 当前地点可见规则。
- 不应提前暴露的秘密。
- 来源引用和裁剪理由。

---

### 4.3 AI 候选结果确认后落库

该项目强调：

```text
AI 输出
  -> 候选结果
  -> 用户确认 / 修改
  -> 幂等写入
  -> 回执 / 事件
```

相关前端：

```text
frontend/src/lib/aiCandidate.ts
frontend/src/components/writing/characters/CharacterFactConfirmationDialog.tsx
frontend/src/components/writing/items/ItemFactConfirmationDialog.tsx
frontend/src/components/writing/chapter-records/ChapterRecordConfirmationParts.tsx
frontend/src/components/writing/assistant/ChangeReview.tsx
```

对当前项目的启发：

- `GeneratedDraft` 应继续作为 AI 输出承接层。
- AI 生成不能直接覆盖正文、人物、设定、关系。
- apply 操作需要事务和幂等。
- 草稿应用后保留来源：ContextSnapshot、PromptRender、GenerationTaskAttempt、模型参数。

---

### 4.4 章节后检查 / 连续性检查

相关模块：

```text
frontend/src/components/writing/chapter-records/
ChapterCheckReview.tsx
WorldRuleCheckReview.tsx
PsychologicalStateCheck.tsx
ChapterRecords.tsx
ChapterRecordsArchive.tsx
```

可参考方向：

- 每章写完后触发 extractor / reviewer。
- 提取新事实、人物状态变化、物品状态变化、世界规则影响、时间线变化。
- 用户确认后写入 canonical facts。
- 检查结果应该成为可追踪问题，而不是一次性提示。

---

### 4.5 实体关系图谱

路径：

```text
frontend/src/components/writing/entity-graph/
```

关键能力：

- 角色节点。
- 势力节点。
- 人物关系边。
- 势力关系边。
- 人物-势力绑定边。
- 图谱过滤。
- snapshot hash。
- diagnostics。

对当前项目的启发：

- 先做 `EntityRelationsPanel`。
- 再做人物 / 势力 / 关系局部图谱。
- 最后将图谱用于 Context Builder 可解释来源。

---

### 4.6 常驻助手 Agent

路径：

```text
backend/services/assistant/
frontend/src/components/writing/assistant/
```

设计特点：

- 助手可以调用受控工具。
- 变更先进入暂存区。
- 用户在 `ChangeReview` 审阅。
- 助手复用 DAG 工作流，不另起黑盒 prompt。

对当前项目的启发：

- 未来 `AgentProfile` 不应直接写库。
- Agent 应输出 draft / proposal / task event。
- 用户确认后才进入正式领域表。

---

### 4.7 桌面启动器

路径：

```text
desktop_launcher/
```

能力：

- 启动前后端进程。
- 管理端口。
- 查看日志。
- 检查服务状态。
- 打开浏览器。

对当前项目的启发：

- 短期不必做。
- 未来面向非技术作者交付时可参考。

---

## 5. 和当前项目的核心差异

### AI_NovelGenerator 更成熟的地方

- DAG 工作流画布。
- AI 生成接口更多。
- 候选确认 UI 更丰富。
- 章节后检查更产品化。
- 关系图谱更成熟。
- 本地启动体验更完整。

### 当前项目更有长期优势的地方

- PostgreSQL + Prisma 强类型模型。
- 模块边界更规范。
- `GenerationTask / PromptVersion / PromptRender / ContextSnapshot / GeneratedDraft` 设计更适合审计。
- `ScenePlan / SceneVersion / SceneSummary / SceneHandoff` 分层清楚。
- 文档驱动和架构约束更强。

---

## 6. 不建议直接迁移的点

- 技术栈差异太大，不适合搬代码。
- MongoDB 事务设计不能直接套到 PostgreSQL。
- DAG 画布功能复杂，当前阶段直接做会拖慢核心闭环。
- PySide6 启动器不是当前 MVP 关键。

---

## 7. 建议吸收路线

### P1：吸收“候选确认 + 幂等 apply”

当前已有 `GeneratedDraft`，应补：

- apply 事务。
- 幂等键。
- apply 回执。
- sourceRefs。
- GeneratedDraft 与 GenerationTaskAttempt / PromptRender / ContextSnapshot 关联。

### P2：吸收“写作上下文裁剪”

增强当前 Context Builder：

- 加 source selection reason。
- 加 visibility / reader knowledge / character knowledge。
- 加 open thread / foreshadowing。
- 加 token budget。

### P3：吸收“章节后检查”

实现：

```text
SceneVersion / ChapterVersion
  -> extract facts
  -> continuity review
  -> GeneratedDraft(memory / issue / relation)
  -> 用户确认
```

### P4：吸收“关系图谱”

先做关系页，再做图谱。

### P5：吸收“工作流 DAG”

在 GenerationTask 稳定后，再考虑声明式 pipeline 和可视化画布。

---

## 8. 结论

`AI_NovelGenerator` 是当前目录下最值得参考的相邻项目。它已经把很多“AI 小说生成产品机制”做成了可运行形态，尤其值得参考：

1. DAG 生成工作流。
2. 结构化上下文裁剪。
3. AI 候选确认后落库。
4. 章节后连续性检查。
5. 实体关系图谱。
6. 助手 Agent 的受控工具调用。
7. 本地桌面启动器。

但当前项目不应迁移代码，而应吸收机制，并落在现有 TypeScript / PostgreSQL / Prisma / GenerationTask / ContextSnapshot 架构上。

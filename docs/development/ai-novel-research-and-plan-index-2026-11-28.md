# AI 小说工作台调研与后续制作计划总索引（2026-11-28）

> 本文档用于把本轮目标的产物、覆盖范围、完成证据和待用户审查点集中到一处，方便判断“是否已经收集好并形成文档”。

## 1. 本轮目标

原始目标：

```text
收集目前开源的 AI 生成小说的项目；
本地同一个 My 目录下还有另一个 AI 生成小说项目，也要分析；
结合我们项目中记录的规划以及目前代码；
分析后续制作计划、需要注意的点、合适的思路点；
各部分都收集好并记录成文档；
之后每个部分完成后给用户审查判断。
```

---

## 2. 已完成文档清单

### 2.1 开源 / source-available 项目调研

文档：

```text
docs/research/ai-novel-open-source-landscape-2026-11-28.md
```

覆盖内容：

- NovelGenerator
- NovelClaw
- AIStoryWriter
- StoryCraftr
- OpenWrite / ilrein
- Openwrite / LiPu-jpg
- Plot Bunni
- MythPen
- Morpheus
- graphify-novel
- scrivener-mcp
- ai-novel-studio
- Novel-Claude
- novel-copilot
- AI-Web-Novel-Assistant
- novel_writer_agent
- NovelForge / novel_agent
- NOVA / ai_novel_agent
- The Novelist’s Atelier

已记录：

- 项目链接
- 产品形态
- 核心能力
- 可借鉴点
- 注意点 / 不适合照搬处
- 能力矩阵
- 可吸收设计模式
- 我们项目的外部参考优先级

---

### 2.2 本地相邻项目分析

文档：

```text
docs/research/local-ai-novel-generator-analysis-2026-11-28.md
```

分析对象：

```text
/Users/bytedance/bits/My/AI_NovelGenerator
```

已记录：

- 项目路径
- 判断依据
- 技术栈对比
- 关键模块
- DAG 工作流引擎
- 结构化写作上下文裁剪
- AI 候选结果确认后落库
- 章节后检查 / 连续性检查
- 实体关系图谱
- 常驻助手 Agent
- 桌面启动器
- 与当前项目差异
- 可吸收路线
- 不建议直接迁移的点

---

### 2.3 当前项目代码状态分析

文档：

```text
docs/development/ai-novel-workbench-current-state-2026-11-28.md
```

已记录：

- 技术栈
- 关键目录
- 已实现能力
- 项目 / Project
- 大纲规划 / Planning
- 章节 / Chapter
- 场景 / Scene
- 实体资产
- 通用关系 / Relationships
- AI Draft / Proposal
- Context Builder
- LLM Provider
- Generation / 生成任务
- 与长期规划差距
- 工程风险
- 当前状态判断

核心结论：

```text
当前项目已经具备结构化小说工作台地基，
但真正的 AI 小说生成闭环尚未完成。
```

---

### 2.4 后续制作计划与审查点

文档：

```text
docs/development/ai-novel-production-plan-review-2026-11-28.md
```

已记录阶段：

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

已记录：

- 每阶段目标
- 范围
- 实现链路
- 需要新增 / 补齐内容
- 可借鉴项目
- 审查标准
- 近期最小执行建议
- 关键判断问题

---

## 3. 覆盖矩阵

| 目标要求 | 对应文档 | 状态 |
|---|---|---|
| 收集开源 AI 小说项目 | `ai-novel-open-source-landscape-2026-11-28.md` | 已完成 |
| 分析本地同目录另一个 AI 小说项目 | `local-ai-novel-generator-analysis-2026-11-28.md` | 已完成 |
| 结合当前项目规划 | `ai-novel-workbench-current-state-2026-11-28.md`、`ai-novel-production-plan-review-2026-11-28.md` | 已完成 |
| 结合当前代码 | `ai-novel-workbench-current-state-2026-11-28.md` | 已完成 |
| 分析后续制作计划 | `ai-novel-production-plan-review-2026-11-28.md` | 已完成 |
| 分析注意点 | 四份文档均包含注意点，计划文档集中记录工程风险 | 已完成 |
| 分析合适思路点 | 开源调研、本地项目分析、计划文档均有“借鉴点” | 已完成 |
| 各部分记录成文档 | 4 份主题文档 + 本索引 | 已完成 |
| 给用户审查判断 | 本文档第 5 节列出审查入口 | 待用户审查 |

---

## 4. 当前推荐判断

我建议下一步以这个判断为主线：

```text
先做 Scene generation 最小闭环，
不要先做完整 DAG 画布、多 Agent 或向量 RAG。
```

原因：

1. 当前已有 Context Builder、LLM Provider、GeneratedDraft、SceneVersion 地基。
2. GenerationTask / PromptRender / GenerationEvent 还没有真正串起来。
3. 场景正文生成是章节工作台进入 AI 工作流的最小可验证入口。
4. 一旦这条链路跑通，摘要、交接、记忆抽取、审稿都可以沿同一机制扩展。

推荐最小闭环：

```text
Scene
  -> ContextSnapshot
  -> PromptRender
  -> LLMProvider
  -> GeneratedDraft(scene_version)
  -> 用户审查
  -> SceneVersion
```

---

## 5. 请用户优先审查的 6 个判断点

### 判断点 1：下一阶段是否优先做 Scene generation？

建议：是。

理由：这是最贴近日常写作入口、也最能验证现有地基的能力。

---

### 判断点 2：AI 输出是否必须先进入 GeneratedDraft？

建议：是。

理由：避免模型直接污染正文、记忆、人物、关系和正典。

---

### 判断点 3：Prompt 是否必须版本化并落 PromptRender？

建议：是。

理由：否则生成结果无法审计、无法复现、无法比较 prompt 版本差异。

---

### 判断点 4：小说记忆是否新增 MemoryRecord / EvidenceRef？

建议：是。

理由：`Fact` 可以保留，但长期记忆本体需要可确认、可追溯、可检索、可注入上下文。

---

### 判断点 5：是否暂缓 DAG 画布、多 Agent、向量 RAG？

建议：是。

理由：这些能力都依赖稳定的 GenerationTask / ContextSnapshot / PromptRender / GeneratedDraft 链路。

---

### 判断点 6：是否先修 Draft apply 事务风险？

建议：是。

理由：AI 草稿应用必须保证目标写入和 draft 状态更新一致，否则会产生重复应用和脏状态。

---

## 6. 如果用户确认后的下一步

如果以上判断通过，下一步可以拆成实现任务：

```text
A. 更新 task-breakdown 状态
B. 实现 PromptRenderService
C. seed generate_scene PromptTemplate / PromptVersion
D. 实现 GenerationService.generateScene
E. 实现 GenerationTask API
F. GeneratedDraft 关联 task / attempt / promptRender / contextSnapshot
G. GeneratedDraft apply 事务化
H. ChapterWorkspace 添加“生成场景正文”入口
I. 增加基础测试
```

---

## 7. 审查建议顺序

建议按这个顺序审：

1. `docs/development/ai-novel-production-plan-review-2026-11-28.md`
2. `docs/development/ai-novel-workbench-current-state-2026-11-28.md`
3. `docs/research/local-ai-novel-generator-analysis-2026-11-28.md`
4. `docs/research/ai-novel-open-source-landscape-2026-11-28.md`

因为最终要做什么，比调研细节更需要先确认。

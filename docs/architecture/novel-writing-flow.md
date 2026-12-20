# AI 小说创作主流程

本项目采用**完整领域边界、分阶段演进**（[ADR 0006](../adr/0006-full-boundaries-incremental-implementation.md)）：规划、资产、正文版本、摘要交接、长期记忆与 AI 草稿各自独立建模，避免把整个创作过程压扁成单一文本字段。

## 端到端创作主链

```text
[书架层] Project（手动创建 或 AI 构思新书草稿 → 审阅创建）
   │
   ▼
[小说卷宗] Project 基本信息、主线设定、风格约束（支持字段级原地修订与 AI 补全/重构）
   │
   ▼
[故事准备] StoryPreparation（识别角色名册 → 生成/补全人物、地点及世界资产与关系 → 审阅应用）
   │
   ▼
[卷章规划] Volume / ChapterPlan（排卷、拆章、单章细纲，支持 AI 流式起草与确认）
   │
   ▼
[章节执笔] Chapter
   ├── 拆场景：Scene + ScenePlan
   ├── 写场景：SceneVersion（每次保存/应用生成新版本，激活 currentVersionId）
   ├── 场后收口：SceneSummary + SceneHandoff（草稿 → 独立确认 canonStatus = confirmed）
   ├── 章节成稿：从当前场景版本装配 或 AI 整章起草 → ChapterVersion
   └── 章后收口：从场景摘要汇总 或 AI 起草 → ChapterSummary（草稿 → 独立确认）
   │
   ▼
[长期连贯与记忆（M3 后端已落地）]
   ├── L1 贴身接续：同章上场 / 跨章尾段原文 + SceneHandoff
   ├── L2 卷章压缩：近章摘要 + 早期分卷压缩摘要 + 按章状态切片
   └── L3 长期活账本：MemoryEntry + MemoryEntityLink（每章收工单批量入册 + 别名召回与 POV 秘密护栏）
   │
   ▼
[审稿、成稿阅读与全局扩展（M4 / M5 / M6 后端已落地）]
   ├── M4 独立 AI 审稿官：确定性预检 + reviewWriting 流式审稿批注 + 单条批注状态与过期派生
   ├── M5 成稿阅读与完备度：全书分卷目录（toc）、连续阅读（read，支持场景回退）、8 项完备度检查（readiness）；多格式导出延后
   └── M6 扩展能力：全书统一检索（search）、项目 Token 用量分析（analytics）、多模型直连 Provider（Magpie + OpenAI-compatible / Anthropic / Gemini）
```

## 五条核心状态分离原则

1. **AI 草稿 ≠ 正式数据**：所有 AI 输出先落为 `GeneratedDraft（status: pending）`，只有作者执行 **应用 / 编辑后应用** 才在单事务内写入目标领域表；丢弃或带反馈重生成不污染正式记录。
2. **创建版本 ≠ 设为当前**：新建 `SceneVersion` 或 `ChapterVersion` 不自动覆盖历史正文，是否激活为 `currentVersionId` 由独立操作或明确策略控制，历史版本始终可回滚。
3. **正文激活 ≠ 正史确认**：激活某版正文不会自动把对应 `SceneSummary` / `ChapterSummary` 标为 `confirmed`；确认摘要也不会静默写入实体状态或长期记忆。
4. **正文更新后的过期联动（Stale）**：修改或切换 `currentVersionId` 后，旧版本生成的摘要/交接保持作者原有 `canonStatus` 不被静默降级，而是通过版本 ID 比对标记过期提示，引导作者一键重拟或复核。
5. **默认仅正史进入上下文**：`ContextBuilder` 默认只读取 `canonStatus = 'confirmed'` 的资产与摘要；草稿与 `pending` 候选仅在作者显式勾选时作为 `candidate` 参考参与本次生成，且绝不因此自动转正。

## 领域职责分层

| 分层 | 包含模块 | 职责边界 |
| --- | --- | --- |
| **立项与档案层** | `projects`、`taxonomy` | 书架、小说基础档案、受控类型/标签（`Genre`/`Tag`） |
| **故事资产层** | `characters`、`locations`、`factions`、`species`、`story-items`、`abilities`、`world-rules`、`world-items`、`relationships` | 世界观实体主档、子状态/规则记录、跨实体关系网络与图谱 |
| **规划与写作层** | `planning`、`chapters`、`scenes`、`manuscript` | 分卷与章纲、章节与场景编排、正文版本、摘要、场景交接与装配、全书成稿阅读与完备度检查（多格式导出延后） |
| **AI 编排与追溯层** | `context-builder`、`prompts`、`generation`、`generation-references`、`ai-drafts`、`llm-provider` | 上下文预览与快照、版本化 Prompt 渲染、流式任务执行与 SSE、独立审稿官（`reviewWriting`）、项目级 Token 用量分析、草稿审阅与事务应用、Magpie + 多协议直连适配 |
| **记忆与全局检索层** | `novel-memory`、`search` | 跨章连贯上下文、活账本/伏笔/秘密护栏与收工单入册、全书跨五域统一检索（前端 v8 工作台汇合延后） |

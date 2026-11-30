# 开源 AI 小说生成 / 写作工作台项目调研（2026-11-28）

> 目的：收集目前可参考的开源 / source-available AI 小说生成、AI 写作工作台、长篇叙事记忆与审稿项目，为 `ai-novel-workbench` 后续制作计划提供外部参照。

## 1. 调研结论速览

目前相关项目大致分为五类：

1. **一键长篇生成型**：从 premise / seed 出发，自动完成世界观、大纲、章节、正文、审稿。
2. **写作工作台型**：接近 Scrivener / NovelCrafter / Sudowrite，强调章节、场景、人物、世界观、AI 辅助。
3. **记忆 / 图谱 / 上下文基础设施型**：重点解决长篇创作的状态保持、矛盾检测、检索、人物/伏笔追踪。
4. **互动叙事 / 状态机型**：模型提出文本或状态 patch，系统校验后提交。
5. **研究 / 学术原型型**：关注 RAG、多 Agent、动态记忆写回、协同生成。

对我们最有价值的不是“照搬一个项目”，而是抽取这些机制：

- Scene handoff / 下一场交接卡
- Story bible / canon / memory bank
- Generated draft / candidate confirmation
- Evidence-backed continuity review
- Writer / editor / reviewer 多角色分工
- Context builder 的来源、预算和裁剪理由
- Chapter workbench 里的写作闭环
- Open threads / foreshadowing / promise-payoff 管理

---

## 2. 重点项目列表

### 2.1 NovelGenerator

- 链接：https://github.com/KazKozDev/NovelGenerator
- 类型：本地浏览器小说生成器。
- 关键词：chapter-by-chapter、causal planning、persistent story memory、scene handoffs、continuity checks。
- 关键能力：
  - premise → design → plan review → chapter plan → scene → handoff → rebase → audit。
  - writer / editor 双模型分工。
  - 持久 story memory。
  - 每个 scene 写完后形成 handoff。
  - continuity review / construction review。
- 借鉴点：
  - `SceneHandoff` 不只是摘要，而是下一场写作约束。
  - editor model 不直接写正文，负责规划、审稿、记忆抽取。
  - 写前先审结构，避免生成大量不可用正文。
- 注意点：
  - source-available / license 需确认。
  - 多轮生成成本高。
  - IndexedDB 适合轻量本地，不适合长期版本审计。

### 2.2 NovelClaw

- 链接：https://github.com/iLearn-Lab/NovelClaw
- 类型：dynamic-memory-first collaborative AI fiction workspace。
- 关键能力：
  - session-based workspace。
  - manuscript / storyboard / memory banks / runs / logs。
  - chapter output、progress log、worker log、downloads。
  - editable memory banks。
- 借鉴点：
  - 长篇创作是持续工作区，不是一次 prompt。
  - 生成过程需要可观察、可回看、可恢复。
  - memory bank 应允许作者校正。
- 注意点：
  - 工作区概念偏重。
  - 需要区分 README 愿景和实际完成度。

### 2.3 AIStoryWriter

- 链接：https://github.com/datacrystals/AIStoryWriter
- 类型：CLI 长文本小说生成器。
- 关键能力：
  - 初始大纲、章节大纲、正文可用不同模型。
  - 支持 Ollama、Gemini、本地模型等组合。
- 借鉴点：
  - 不同阶段可配置不同模型。
  - CLI 适合批量实验和质量评测。
- 注意点：
  - 写作工作台、审稿、记忆状态管理较弱。

### 2.4 StoryCraftr

- 链接：https://github.com/raestrada/storycraftr
- 类型：AI 写作 CLI / chat 工具。
- 关键能力：worldbuilding、outline、chapters、chat commands。
- 借鉴点：
  - 命令式创作接口：`!outline`、`!worldbuilding`、`!chapters`、`!iterate`。
  - chat + structured command 的混合交互适合 power user。
- 注意点：
  - 不是完整长篇连续性系统。

### 2.5 OpenWrite / ilrein

- 链接：https://github.com/ilrein/openwrite
- 产品页：https://ilrein.github.io/openwrite/
- 类型：开源 AI writing platform。
- 关键能力：chapters、characters、story canvas、AI assistant、实时协作。
- 借鉴点：
  - 产品形态接近 NovelCrafter / Sudowrite。
  - “章节 + 角色 + canvas + AI assistant” 是自然信息架构。
- 注意点：
  - 功能完成度需实际验证。
  - 协作、AI 成本、权限会推高复杂度。

### 2.6 Openwrite / LiPu-jpg

- 链接：https://github.com/LiPu-jpg/Openwrite
- 类型：DeepSeek Harness 原生小说工作台。
- 关键能力：
  - 创作 / 资料 / 任务页签。
  - 角色、世界观、分卷大纲、研究、图谱。
  - 连续写章 `/write-next`。
  - 六域审稿 DAG `/review-chapter`。
  - 伏笔、正典、文风记忆。
  - 多模型横评、候选稿隔离。
- 借鉴点：
  - 审稿 DAG 可以拆成结构、人物、文风、设定连续性等域。
  - 动态上下文槽位：按预算选择大纲、正典、前文、伏笔、作者偏好。
  - 多模型候选稿不能直接污染主手稿。
- 注意点：
  - 强依赖特定生态。
  - 对普通作者可能太工程化。

### 2.7 Plot Bunni

- 链接：https://github.com/KalmaroRauls/plotbunni
- 产品页：https://plotbunni.com/
- 类型：FOSS Novel Writing Suite with AI Assistance。
- 关键能力：
  - Acts → Chapters → Scenes。
  - Concept Cache：角色、地点、物品、lore。
  - scene synopsis、tags、concept linking。
  - AI Story Chat。
  - context generation utilities / truncation strategies。
- 借鉴点：
  - Acts / Chapters / Scenes 层级 UI 值得参考。
  - Concept linking 到 scene 很实用。
  - 批量生成 selected scenes 适合从规划进入草稿。
- 注意点：
  - 记忆体系偏轻量。
  - IndexedDB 对长期项目备份、迁移、多人协作不友好。

### 2.8 MythPen

- 链接：https://github.com/niyongsheng/mythpen
- 类型：Tauri 中文 AI 小说创作驾驶舱。
- 关键能力：
  - 角色、关系、伏笔、爽点、记忆、大纲、世界观、时间线、审稿、定稿、导出。
  - TXT / EPUB 导入后自动识别卷章并抽取角色、世界观、时间线、伏笔。
- 借鉴点：
  - 旧稿导入 → 自动抽取资产，是很强的迁移路径。
  - 中文网文概念更贴近目标用户。
- 注意点：
  - GPL-3.0，不能直接复用代码。
  - 需验证各模块实际完成度。

### 2.9 Morpheus

- 链接：https://github.com/papysans/Morpheus
- 类型：AI-native 多 Agent 写作工作室。
- 关键能力：
  - 导演 / 设定 / 连续性 / 文风 / 裁决等多 Agent。
  - Chapter-first workflow。
  - L1/L2/L3 三层记忆。
  - Memory Browser、Knowledge Graph、Trace Replay。
  - Review / Consistency / Metrics / Trace。
- 借鉴点：
  - Trace Replay 可以解释 AI 为什么这样写。
  - open threads 适合管理伏笔、悬念和未解决冲突。
  - 章节工作台比一键生成更真实。
- 注意点：
  - 架构复杂，容易成本高、延迟高。

### 2.10 graphify-novel

- 链接：https://github.com/Anshler/graphify-novel
- 类型：知识图谱 AI 写作助手。
- 关键能力：
  - premise → story bible scaffold。
  - 从已有 chapters 初始化 bible。
  - 知识图谱抽取人物、地点、事件、主题关系。
  - review draft 检查矛盾、连续性缺口、thread opportunities。
- 借鉴点：
  - bible 是 source of truth。
  - 图谱用于跨章节查询和审稿，不替代正文。
  - 从已有章节初始化 bible 适合导入旧稿。
- 注意点：
  - 图谱抽取质量依赖模型。
  - bible 和正文冲突时需要权威规则。

### 2.11 scrivener-mcp

- 链接：https://github.com/writerslogic/scrivener-mcp
- 类型：Scrivener MCP server。
- 关键能力：
  - document management、writing analysis、semantic search、character/plot tracking。
  - check_consistency、continuity_findings。
  - analyze_foreshadowing_local。
  - measure_voice_drift_local。
  - review_changes 支持预览、选择性接受/拒绝、undo。
- 借鉴点：
  - Evidence-backed review。
  - 本地分析 + AI 解释分离。
  - approve/reject 工作流很成熟。
- 注意点：
  - AGPL-3.0。
  - 依赖 Scrivener 生态。

### 2.12 ai-novel-studio

- 链接：https://github.com/weike-zhang/ai-novel-studio
- 类型：互动叙事 / 状态机平台。
- 关键能力：
  - world building。
  - persistent character state。
  - frozen world snapshots。
  - 模型提出 action / patch，server 校验后提交。
- 借鉴点：
  - “生成文本”和“提交事实”必须分离。
  - 正典变更需要 validation。
- 注意点：
  - 偏 interactive fiction，不是传统长篇工作台。

### 2.13 Novel-Claude

- 链接：https://github.com/wzxsph/Novel-Claude
- 类型：实验性长篇网文生成框架。
- 关键能力：
  - 世界构建、分卷规划、章节写作。
  - ChromaDB RAG。
  - MCP-inspired skills。
  - 微内核 + 插件。
  - `world`、`plan`、`write`、`audit`、`track`、`review`。
- 借鉴点：
  - 微内核 + skill 插件适合扩展题材、审稿规则、写作套路。
  - audit / track 单独命令化。
- 注意点：
  - 实验性强。
  - 自动生成 skill 存在代码安全风险。

### 2.14 novel-copilot

- 链接：https://github.com/doctoroyy/novel-copilot
- 类型：Cloudflare Workers 小说助手。
- 关键能力：
  - outline generation。
  - single / batch chapter generation。
  - character relationship graph。
  - Story Bible + Recent Chapters + Character State + Semantic Cache。
  - chapter QC。
  - premature ending detection。
- 借鉴点：
  - 上下文分层清楚。
  - premature ending detection 很贴合网文问题。
- 注意点：
  - Worker 对长任务、流式输出、存储有平台限制。

### 2.15 AI-Web-Novel-Assistant

- 链接：https://github.com/XZQINSYSU/AI-Web-Novel-Assistant
- 类型：PyQt6 中文网文辅助创作工具。
- 关键能力：
  - 全局故事梗概。
  - 核心角色卡。
  - 卷宗梗概。
  - 章节细纲。
  - 逐章正文生成。
  - Auto-Pilot。
- 借鉴点：
  - 卷宗 → 章节细纲 → 正文，是网文生产常见链路。
- 注意点：
  - Auto-Pilot 如果缺少人工 checkpoint，后期质量风险高。

### 2.16 novel_writer_agent

- 链接：https://github.com/nonever2109/novel_writer_agent
- 类型：中文 AI 小说创作工具。
- 关键能力：
  - 选题、大纲、章节写作、故事记忆管理。
  - 每章：规划 → 正文 → 修订 → 连续性检查 → 体验评估 → 风险检查 → 记忆更新。
- 借鉴点：
  - 每章写完后的评估和记忆更新很关键。
  - 章节不是一次生成，而是完整闭环。
- 注意点：
  - 上下文和故事记忆压缩仍是难点。

### 2.17 NovelForge / novel_agent

- 链接：https://github.com/onlysyz/novel_agent
- 类型：Tauri desktop app，dual-agent autonomous novel writing。
- 关键能力：
  - rough concept → 80,000+ word novel。
  - Writer Agent + Review Agent。
  - world / characters / outline / canon / voice 五件套。
  - 9 维评分。
  - Reader Panel。
- 借鉴点：
  - foundation docs 五件套清晰。
  - reader panel 可模拟不同读者视角。
- 注意点：
  - 模型自评有伪客观问题。
  - 一键长篇生成容易中后段崩。

### 2.18 NOVA / ai_novel_agent

- 链接：https://github.com/dession-wu/ai_novel_agent
- 项目页：https://dession-wu.github.io/ai_novel_agent/
- 类型：Novel Origination & Visualization Assistant。
- 关键能力：
  - 续写。
  - 世界观管理。
  - 智能校对。
  - 可视化世界圣经。
  - 一致性守护。
  - 时间线管理。
- 借鉴点：
  - 可视化世界圣经适合作为长篇项目中控。
- 注意点：
  - 需验证模块完成度。

### 2.19 The Novelist’s Atelier

- 链接：https://github.com/f5alcon/The-Novelists-Atelier
- 类型：本地 AI-powered writing assistant。
- 关键能力：
  - Series / Book / Chapter 三级上下文。
  - context inclusion modes。
  - scene-level craft checklist。
  - Smart context auto-toggling。
- 借鉴点：
  - 上下文开关给作者控制权。
  - scene-level craft checklist 比泛泛润色更有用。
- 注意点：
  - 偏编辑辅助，不是完整自动生成系统。

---

## 3. 能力矩阵

| 项目 | 形态 | 长篇生成 | 记忆/上下文 | 角色/世界观 | 章节/场景 | 审稿/连续性 | 最值得借鉴 |
|---|---|---:|---:|---:|---:|---:|---|
| NovelGenerator | 本地生成器 | 强 | 强 | 中 | 强 | 强 | scene handoff + editor model |
| NovelClaw | 工作区 | 强 | 强 | 强 | 强 | 中强 | runs 可观察 + memory banks |
| AIStoryWriter | CLI | 强 | 中 | 中 | 强 | 弱中 | 分阶段模型配置 |
| StoryCraftr | CLI/chat | 中 | 弱中 | 中 | 中 | 弱 | 命令式创作 |
| OpenWrite | 写作平台 | 中 | 中 | 强 | 强 | 中 | NovelCrafter 式产品架构 |
| LiPu Openwrite | Harness 工作台 | 强 | 强 | 强 | 强 | 强 | 六域审稿 DAG |
| Plot Bunni | 浏览器套件 | 中 | 中 | 中强 | 强 | 弱中 | Acts/Chapters/Scenes |
| MythPen | 桌面中文工具 | 中强 | 强 | 强 | 强 | 中 | 旧稿导入抽取 |
| Morpheus | 多 Agent 工作室 | 强 | 强 | 强 | 强 | 强 | Trace Replay + 分层记忆 |
| graphify-novel | 图谱助手 | 弱中 | 强 | 强 | 中 | 强 | bible source of truth |
| scrivener-mcp | MCP | 中 | 强 | 强 | 强 | 强 | 证据绑定审稿 |
| ai-novel-studio | 互动叙事 | 中 | 强 | 强 | 中 | 强 | fact commit validation |
| Novel-Claude | CLI/插件 | 强 | 强 | 中强 | 强 | 中强 | 微内核 + skill |
| novel-copilot | Worker app | 中强 | 强 | 中强 | 强 | 中 | Story Bible + Character State |
| NovelForge | 桌面生成器 | 强 | 中强 | 强 | 强 | 强 | Writer/Reviewer loop |
| NOVA | 可视化辅助 | 中 | 中强 | 强 | 中 | 中强 | 世界圣经 + 时间线 |
| Novelist’s Atelier | 编辑辅助 | 弱中 | 中 | 中强 | 强 | 中 | 上下文开关 |

---

## 4. 可吸收的设计模式

### 4.1 上下文分层

推荐上下文包结构：

```text
Context Pack =
  Canon hard constraints
  + Current chapter objective
  + Current scene objective
  + Relevant character states
  + Relevant location/world rules
  + Open threads to advance / avoid
  + Recent chapter summaries
  + Previous scene handoff
  + Style / voice guide
  + Explicit exclusions
```

### 4.2 生成文本与提交事实分离

推荐流程：

```text
Draft prose
  -> Extract proposed facts
  -> Validate against canon / timeline / character state
  -> Human review
  -> Commit to memory / canon
```

### 4.3 章节生成小闭环

```text
chapter intent
  -> chapter blueprint
  -> scene list
  -> scene draft
  -> scene handoff
  -> memory extraction
  -> continuity review
  -> revision
  -> author approval
  -> memory writeback
```

### 4.4 审稿必须有证据定位

每条审稿问题至少包括：

- 问题类型
- 证据来源
- 原文片段
- 冲突事实
- 建议修法
- 是否修改正文或 bible
- 置信度
- 用户操作：确认 / 忽略 / 标记 intentional / 修正记忆 / 修正文稿

### 4.5 Open threads / 伏笔要一等化

推荐最小结构：

```json
{
  "type": "foreshadowing",
  "introducedIn": "ch03.sc02",
  "description": "主角听到钟声后短暂失忆",
  "status": "open",
  "expectedPayoffWindow": "ch12-ch18",
  "relatedCharacters": ["protagonist", "mentor"],
  "lastAdvancedIn": "ch07.sc01",
  "constraints": ["不能在 ch10 前揭示真相"]
}
```

---

## 5. 对我们项目的外部参考优先级

优先深入研究：

1. **NovelGenerator**：scene handoff、persistent memory、writer/editor 分工。
2. **Morpheus**：多 Agent、三层记忆、Trace Replay、章节工作台。
3. **NovelClaw**：workspace、runs、memory banks、manuscript review。
4. **LiPu-jpg/Openwrite**：动态上下文槽位、六域审稿 DAG、多模型候选稿隔离。
5. **graphify-novel**：知识图谱、bible source of truth、跨章节 review。
6. **scrivener-mcp**：证据绑定审稿、approve/reject、离线分析。
7. **Plot Bunni**：Acts / Chapters / Scenes、concept linking。
8. **ai-novel-studio**：生成文本与 committed state 分离。

---

## 6. 不能照搬的地方

- GPL / AGPL 项目只能参考思想，不能直接复用代码。
- 一键生成完整长篇很吸引人，但不适合作为当前项目核心体验。
- 多 Agent 不应先上，应该等 GenerationTask / PromptRender / ContextSnapshot / Draft apply 稳定后再拆角色。
- RAG / 向量检索不能替代结构化记忆。
- 模型自评不能当作真实质量保证，必须有证据和用户确认。

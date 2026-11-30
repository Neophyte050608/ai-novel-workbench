# AI 小说工作台交互参考原型：因果织机

## 目标

这份原型不是最终 UI，也不是普通后台换皮。它用一个明确产品主题重组现有功能：

> 因果织机：把 Project 当作织机框架，把 Chapter 当作经线，把 Scene 当作纬线，把 Summary / Handoff 当作当前结点，并为 MemoryRecord〔规划〕 正史结点预留路径，把 AI 生成当作穿梭器。作者不是在管理表格，而是在编织一张不会断线的长篇叙事。

## 历史参考状态

本文保留因果织机原型的历史设计说明，不是当前产品规范或可运行入口。原 `design-prototypes/causal-loom/` 已从当前工作树移除，因此不再提供本地启动命令，也不增加兼容入口。

以下页面结构、动效和 Semi 迁移建议描述当时的探索，不代表当前功能均已接线。当前产品交互以 [interaction-principles.md](../development/interaction-principles.md) 为准；编辑表单使用 [统一居中编辑窗口](../development/centered-editor-dialogs.md)，不沿用下文历史 Drawer 建议。

## 覆盖的已有功能链路

- Project
- Chapter
- Scene
- ScenePlan
- GeneratedDraft
- SceneVersion
- SceneSummary
- SceneHandoff
- MemoryRecord〔规划〕
- Character
- Relationship
- Continuity Review〔规划〕
- ChapterVersion
- ChapterSummary

## 多页面结构

### 1. 织机总览 / Project Loom

对应：`Project / Chapter / Character / Relationship / ChapterSummary / MemoryRecord〔规划〕`

目标：回答这部小说织到哪里、哪里快断，而不是展示管理统计。

交互：
- 章节织幅从左到右过梭生成。
- 不同状态的 Chapter 有不同纹理：稳定、活跃、散线、断线。
- 主动作根据状态变化，比如继续织第 7 章、补摘要、处理断线。

### 2. 章节织幅 / Chapter Weave

对应：`Chapter / Scene / ScenePlan / SceneVersion / SceneSummary / SceneHandoff / ChapterVersion / ChapterSummary`

目标：作为日常写作主入口，把多个 SceneVersion 装配成 ChapterVersion。

交互：
- Scene 是梭子节点，不是表格行。
- 点击装配章节时，线从第一场穿到最后一场。
- 缺 Summary / Handoff 时，线停在缺口处。

### 3. 场景铸梭 / Scene Shuttle

对应：`Scene / ScenePlan / GeneratedDraft / SceneVersion / SceneSummary / SceneHandoff / MemoryRecord〔规划〕`

目标：完成单个 Scene 的闭环。

交互：
- 四段式穿梭轨：走线 → 出梭 → 定纹 → 打结。
- AI 草稿从草稿池汇入 SceneVersion。
- SceneVersion 成型后生成 Summary / Handoff。

### 4. 记忆结库 / Memory Knot Vault

对应：`ChapterSummary / SceneSummary / Character / Relationship / Project / MemoryRecord〔规划〕`

目标：从写作产物中确认正史记忆。

交互：
- MemoryRecord〔规划〕 是规划中的正史结点；当前落地可先从 SceneSummary / ChapterSummary 提炼。
- 确认记忆时，散线收束成结。
- 关联 Character / Relationship 的线被拉亮。

### 5. 人物关系张力图 / Tension Atlas

对应：`Character / Relationship / MemoryRecord〔规划〕 / Scene / ChapterSummary`

目标：让关系成为剧情张力网络，而不是人物字段。

交互：
- 选择核心人物后，关系线逐条显影。
- 隐瞒 / 对立 / 绑定等关系可用不同线型表达。
- 关系详情展示来源 MemoryRecord〔规划〕 / Scene / ChapterSummary。

### 6. 连续性审线 / Continuity Review

对应：`SceneVersion / SceneSummary / SceneHandoff / ChapterVersion / ChapterSummary / Relationship / Character / Continuity Review〔规划〕 / MemoryRecord〔规划〕`

目标：把连续性问题变成可定位、可修复的断线。

交互：
- 断线不是表格红行，而是织幅上的结构缺口。
- 点击断线显示两端证据。
- 修复后断线重新接上。

## 全局导航

不用后台菜单：

- 项目管理
- 章节管理
- 场景管理
- 人物管理
- 记忆管理

改为创作工作轨：

- 织机总览
- 章节织幅
- 场景铸梭
- 记忆结库
- 张力图
- 连续性审线

底部/顶部可设计命令入口：`拉一根线…`，作为 Command K 的产品化表达。

## 视觉记忆点

最关键的不是 Logo，而是交互记忆：

- 写作是在接线。
- 摘要是在打结。
- 记忆是在定结。
- 审查是在找断线。
- 版本是在形成织幅。

## 动效原则

动效只服务功能流转：

- 过梭生成章节织幅。
- Scene 节点被线穿起来形成 ChapterVersion。
- GeneratedDraft 汇入 SceneVersion。
- SceneSummary / Handoff 打结。
- SceneSummary / ChapterSummary 先确认成结，后续沉淀为 MemoryRecord〔规划〕。
- Continuity Review〔规划〕断线定位与修复。

避免：

- 普通 hover 放大。
- 卡片淡入堆叠。
- AI 通用光圈。
- 管理后台式 Toast。

## Semi 组件迁移建议

Semi 可以保留，但要变形：

- Steps → 穿梭轨 / 工序轨。
- Card → 织带、梭子节点、记忆结点、关系线标。
- Table → 只用于审查证据和版本历史，避免主流程表格化。
- Drawer → 线头面板，展示来源、证据、上下文。
- Modal → 只用于危险动作，减少打断写作。
- Tag → 线标，只保留少量状态：正史、草稿、冲突、待承接、已装配。
- Timeline → 关系/记忆来源线，而不是操作日志。

## 后续真实产品落地优先级

1. Chapter Weave：替代章节 + 场景割裂体验。
2. Scene Shuttle：串起 ScenePlan / GeneratedDraft / SceneVersion / Summary / Handoff。
3. Continuity Review：做出“断线修复”的产品记忆点。
4. Memory Knot Vault：支撑长篇正史记忆。
5. Tension Atlas：强化人物关系张力。
6. Project Loom：最后作为强品牌入口。

## 补充：动效实验室

新增原型页：`动效实验室 / Motion system`。

目的：让评审者不用分别进入每个业务页，也能集中看到这套产品的动效语法。

包含 6 个动效：

1. 过梭：ChapterVersion 由多个 SceneVersion 穿起来。
2. 草稿汇入：GeneratedDraft 作为候选汇入 SceneVersion。
3. 打结：SceneSummary / MemoryRecord〔规划〕 从散线收束成正史结点。
4. 拉线显影：Relationship 从人物线束中显影。
5. 断线修复：Continuity Review 问题从断线恢复为稳定线。
6. 拉一根线：Command-first 写作入口。

这页用于约束后续真实实现：不要再回到普通卡片 hover / fade in，而要让动效表达写作流转。

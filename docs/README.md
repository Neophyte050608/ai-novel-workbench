# Docs

这个目录记录架构、模块边界、数据库变更、Prompt 版本和 API 契约。

## 当前入口

v6 原型逐页对齐的第一页面「小说卷宗」已实现原地编辑、整页执笔保留目录和字段 AI 建议，见 [卷宗前端对齐记录](development/dossier-v6-alignment-2026-12-06.md)。

第二页面「人物档案」已补原地编辑、居中新增、名帖与真实缺失字段补全，见 [人物前端对齐记录](development/character-v6-alignment-2026-12-06.md)。

第三页面「地点风物」已补原地编辑、整页执笔保留地点树、居中新增与真实补全，见 [地点前端对齐记录](development/location-v6-alignment-2026-12-06.md)。

第四页面「卷章规划」已补计划原地编辑、分卷参考与归属跟随、约束类型保护，见 [规划前端对齐记录](development/planning-v6-alignment-2026-12-06.md)。

第五页面「章节执笔」已补纸页内编辑、完整正文与交接阅读、版本独立激活和保存会话保护，见 [章节前端对齐记录](development/chapter-v6-alignment-2026-12-06.md)。本轮起每页验证后独立提交。

第六页面「场景工坊」已补基础项与资料原地编辑、跨章检索、完整阅读及独立正史确认，见 [场景前端对齐记录](development/scenes-v6-alignment-2026-12-06.md)。

第七页面「书灵推演台」已补六阶段导航、三拍引导、完整实体建议卡和逐卡保存/采用/丢弃，见 [推演台前端对齐记录](development/preparation-v6-alignment-2026-12-06.md)。

第八页面「关系脉络」已补人物图谱/台账双视图、关系原地编辑、阶段记录与真实证据回跳，见 [关系前端对齐记录](development/relationships-v6-alignment-2026-12-06.md)。

第九页面「势力关系」已补基础设定原地编辑、保留组织树的整页执笔、居中新增及独立阶段同步，见 [势力前端对齐记录](development/factions-v6-alignment-2026-12-06.md)。

主角建档、人物关系分类、字段补全和写作增补的行业参考见 [故事准备质量调研](research/story-preparation-industry-review-2026-12-05.md)。

新书与故事准备的流式预览、停止及恢复见 [流式生成](modules/streaming-generation.md)。

故事准备首版的作者流程、接口和上下文规则见 [故事准备模块](modules/story-preparation.md)，Prompt 见 [人物与地点构思](prompts/story-entities.md)。

如果要了解当前项目主线、优先级、已有计划分别记在哪里，先看：

```text
docs/development/project-progress-and-plan-2026-12-03.md
```

它包含最新模块进度、交付与验证边界、按依赖排序的开发计划表和里程碑，并导航到：

- 当前项目状态与后续路线
- Chapter Workspace / Scene / AI Draft / Context Builder / Generation / Memory 等模块文档
- 外部调研和历史计划
- P0 / P1 / P2 / P3 优先级

[架构优先级索引（2026-12-01）](development/architecture-priorities-2026-12-01.md) 保留架构依据与模块导航；最新任务状态以 [项目进度与开发计划](development/project-progress-and-plan-2026-12-03.md) 和 [任务拆分](development/task-breakdown.md) 为准。

下一阶段按 AI 全流程创作目标讨论业务，建议从新书方案展开人物与舞台，再进入规划、场景和正文。依据见 [全流程补充调研](research/ai-novel-full-workflow-review-2026-12-04.md)，业务拆分见 [创作计划](development/scene-ai-writing-roadmap-2026-12-04.md)。

当前选定故事准备，作者流程、业务任务和 AI 上下文规则见 [故事准备业务方案](development/story-preparation-business-flow-2026-12-04.md)，页面与采用行为见 [交互设计](../design-plans/story-preparation-interaction.md)。

## 目录分工

```text
docs/modules/       模块设计与边界
docs/development/   阶段计划、代码状态、执行记录
docs/research/      外部项目/相邻项目调研
docs/design/        交互原型与产品参考
docs/adr/           架构决策记录
docs/superpowers/   较重的实施计划/规格草稿归档
```

规则：重要代码改动必须同步更新对应文档。

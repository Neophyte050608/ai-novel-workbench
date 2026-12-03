# Docs

这个目录记录架构、模块边界、数据库变更、Prompt 版本和 API 契约。

## 当前入口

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

A1 已提交至 main。下一轮先做 A2 + A3 的模型输入包，后续生成/审阅/正文顺序见 [A1 之后的开发计划](development/next-development-plan-2026-12-03.md)；该计划尚未启动实施。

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

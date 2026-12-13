# 文档总导航

本目录维护项目的**现行架构、模块边界、数据库模型、Prompt 版本、设计原型与活跃开发计划**。已完成的历史执行记录均保留在 Git 历史中，不再堆积于工作树。

## 快速入口

| 你想了解什么 | 直达文档 |
| --- | --- |
| 当前阶段与活跃计划总览 | [开发任务与里程碑总览](development/task-breakdown.md) |
| 已完成的创作闭环收口（Track A/B/C） | [创作闭环收口计划（2026-12-13）](development/closure-tasks-plan-2026-12-13.md) |
| 主流程写作质量与共创升级（M2.5 · Track Q1～Q4） | [主流程写作质量与共创升级计划（2026-12-13）](development/writing-quality-plan-2026-12-13.md) |
| 下一阶段 M3 长期记忆与连贯性 | [M3 记忆开发计划（2026-12-13）](development/novel-memory-plan-2026-12-13.md) · [Novel Memory 规格](modules/novel-memory.md) |
| M4 独立 AI 审稿官与连续性审查 | [M4 连续性审查与 AI 审稿官计划（2026-12-13）](development/continuity-critic-plan-2026-12-13.md) |
| 系统分层与核心创作/生成链路 | [架构总览](architecture/overview.md) · [创作主流程](architecture/novel-writing-flow.md) · [生成链路](architecture/generation-flow.md) · [Context Builder](architecture/context-builder.md) |
| 数据库模型与迁移规范 | [Schema 总览](database/schema-overview.md) · [迁移记录](database/migrations/README.md) |
| 交互原则、UI 与实体 API 规范 | [交互原则](development/interaction-principles.md) · [UI 规范](development/ui-guidelines.md) · [实体 API 原则](development/entity-api-principles.md) |
| 视觉方向与正式交互原型 | [纸上有灵设计规范](design/book-spirit-paper-ink.md) · [纸墨原型](design/prototypes/book-spirit-paper-ink/README.md) |
| 行业与竞品调研沉淀结论 | [调研结论汇总](research/summary.md) |
| 本地启动与 Semi MCP 配置 | [本地一键启动](development/local-start.md) · [Semi MCP](development/semi-mcp.md) |

## 目录分工

```text
docs/
├── architecture/   系统总览、创作主流程、生成与追溯链路、Context Builder 架构
├── adr/            架构决策记录（0001–0009，不可变决策依据）
├── database/       Schema 总览与 Prisma 迁移说明
├── modules/        各业务与基础设施模块规格（projects / planning / chapters / scenes /
│                   story-preparation / ai-drafts / generation / sse / streaming-generation /
│                   context-builder / llm-provider / novel-memory / 各类世界资产与关系）
├── prompts/        Prompt 版本命名规则与各业务域 Prompt 规格
├── design/         纸上有灵设计规范、生成展示规范与正式交互原型
├── research/       行业/竞品调研沉淀结论汇总
└── development/    开发规范（交互/UI/API/启动）与当前活跃计划单
```

## 文档维护规则

1. **重要架构、接口、Prompt 或交互变更必须同步更新对应文档**，不要把过时描述留在主文档中误导后续开发。
2. 阶段性计划在完全落地并验收合入后，应把长期有效的规则沉淀回 `docs/architecture/`、`docs/modules/` 或 `docs/development/` 的规范文件中，再清理一次性任务单。

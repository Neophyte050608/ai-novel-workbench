# AI Novel Workbench

> A structured writing desk for long-form AI novels — plan stories, write by scene, review AI drafts, and keep continuity under control.

AI Novel Workbench 是一个面向长篇小说创作的 **AI 小说创作工作台（AI 小说 IDE）**。
它不是“输入一句话直接吐一章”的聊天框，而是把长篇创作拆解为可规划、可追踪、可审阅、可回滚的结构化书案：项目卷宗、故事准备、分卷章纲、场景与正文版本、摘要交接、上下文快照与 AI 草稿各司其职。

## 核心设计思想

```text
Project（新书构思 / 卷宗）
  -> Story Preparation（角色、地点、世界资产与关系推演）
  -> Volume / ChapterPlan（排卷与章纲）
  -> Chapter -> Scene -> ScenePlan -> SceneVersion
  -> SceneSummary / SceneHandoff
  -> ChapterVersion（装配或整章起草）/ ChapterSummary
  -> Context Builder -> GenerationTask -> SSE -> GeneratedDraft -> Author Review
```

- **草稿先审后用（Draft-first）**：AI 生成内容全部先落为 `GeneratedDraft`，作者通过「应用 / 编辑 / 丢弃 / 带反馈重生成」决定是否写入正式数据，绝不静默篡改正史。
- **正文版本不覆盖**：每次场景/章节正文写入均生成独立 `SceneVersion` / `ChapterVersion`，激活当前版本与确认正史摘要（`canonStatus = confirmed`）严格分离。
- **全链路可追溯**：每次 AI 生成持久化记录 `GenerationTask → ContextSnapshot → PromptVersion / PromptRender → GenerationTaskAttempt → GeneratedDraft`，并经进程内 `GenerationProgressBus` 零轮询 SSE 实时推送流式预览。
- **纸上有灵（Paper & Ink）**：基于 Semi Design 构建素纸浅色 / 松烟深色书案界面，灵光仅用于表达 AI 正在工作或待审草案。

## 当前进度（2026-12-13）

**已成型能力：**
- 书架层、AI 构思新书与已有卷宗原地编辑/修订（全量卷宗与写作夹页按 6 条纸墨排版规范收敛）
- 故事准备（书灵推演台）：角色名册识别、7 类世界资产（人物、地点、势力、物种、世界规则、能力、道具）与关系流式生成、缺失字段补全与材料提取
- 卷章规划：分卷与章纲人工维护 + AI 流式排卷/拆章/单章细纲
- 章节与场景执笔工作台：拆场景、场景计划、正文版本、摘要/交接、场景装配章节正文与摘要汇总，含零迁移 Stale 过期前情检测联动与 `SpiritTracingSheet` / `AiWorkflowSheet` 审阅
- 8 类世界观资产（人物、地点、势力、物种、道具、能力、世界规则、通用条目）与统一关系网络/人物关系图谱
- 零轮询 `GenerationProgressBus` SSE 推送、批处理 `ContextBuilder` 快照复用、`packages/shared-types` 共享契约与前端纸墨样式原语化

**正在推进与近期路线：**
1. **M2.5 主流程写作质量与共创升级（后端先行，8 个 Task，零迁移）**：正文纯文本流式协议 + 叙事简报输入、关系网络与别名优先召回、文风范文/去 AI 味红线与内置风格预设、`Scene Beats` 节拍与光标续写/局部选区改写后端（详见 [writing-quality-plan-2026-12-13.md](./docs/development/writing-quality-plan-2026-12-13.md)）。
2. **M3 长期记忆与上下文连贯性（后端先行，9 个 Task）**：L1 跨章尾段/交接接续 + L2 卷压缩与按章切片 + L3 极简 2 表活账本（`MemoryEntry` / `MemoryEntityLink`）与「本章收工单」（详见 [novel-memory-plan-2026-12-13.md](./docs/development/novel-memory-plan-2026-12-13.md)）。
3. **后续规划**：M4 独立 AI 审稿官与连续性审查（详见 [continuity-critic-plan-2026-12-13.md](./docs/development/continuity-critic-plan-2026-12-13.md)）、v8 新工作台前端统一落地、M5 全书阅读与成稿导出（TXT / Markdown / DOCX / EPUB）。

## 快速启动

依赖 Node.js、pnpm `9.15.0` 与 Docker Compose。详见 [本地一键启动](./docs/development/local-start.md)。

```sh
pnpm start:dev       # 自动补 .env、启 Docker、生成 Prisma Client、跑迁移并启动前后端
```

常用命令：

```sh
pnpm dev             # 启动 Web (5173) 与 API (3000)
pnpm typecheck       # 构建 shared-types 并执行全仓类型检查
pnpm lint            # Web ESLint 与前后端架构守卫检查
pnpm build           # 构建 API 与 Web
pnpm test:web        # 运行 Web 测试
(cd apps/api && pnpm exec tsx --test "src/**/*.spec.ts")  # 运行 API 单测与架构检查
pnpm db:migrate      # 创建并应用 Prisma 迁移
pnpm db:seed         # 填充类型/标签字典与示例小说
pnpm doctor          # 诊断本地依赖与服务状态
pnpm stop            # 停止 Compose 基础设施
```

本地端口：
- Web：`http://localhost:5173`（`/api` 代理至 API）
- API：`http://localhost:3000`（健康检查 `/api/health`）
- PostgreSQL：`localhost:55432` · Redis：`localhost:6380`

## 仓库结构

```text
apps/
  web/                 React 18 + Vite + Semi Design 前端工作台
  api/                 NestJS + Prisma 后端服务
packages/
  shared-types/        前后端共享传输契约与领域类型
  prompt-spec/         Prompt 规范定义
scripts/               本地启动、停止与环境诊断脚本
docs/
  README.md            文档总导航
  architecture/        系统总览、创作主流程、生成与上下文架构
  adr/                 架构决策记录（0001–0009）
  database/            Schema 总览与迁移记录
  modules/             各业务/基础设施模块规格
  prompts/             Prompt 版本规范与模板文档
  design/              纸上有灵设计规范与正式交互原型
  research/            行业/竞品调研结论汇总
  development/         开发规范与活跃计划单
AGENT.md               项目开发原则、草稿铁律与模块边界
CLAUDE.md              AI 协作开发指南与命令速查
```

## 关键文档入口

- [AGENT.md](./AGENT.md) — 总体原则、AI 草稿铁律、前后端/数据库/UI 约束
- [docs/README.md](./docs/README.md) — 完整文档导航
- [docs/development/task-breakdown.md](./docs/development/task-breakdown.md) — 当前里程碑与活跃任务索引
- [docs/architecture/overview.md](./docs/architecture/overview.md) — 系统分层与边界红线
- [docs/architecture/generation-flow.md](./docs/architecture/generation-flow.md) — 流式生成与追溯链路
- [docs/database/schema-overview.md](./docs/database/schema-overview.md) — 50 个 Prisma Model 总览

## License

TBD.

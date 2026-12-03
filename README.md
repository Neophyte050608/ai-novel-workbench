# AI Novel Workbench

> A structured writing desk for long-form AI novels — plan stories, write by scene, review AI drafts, and keep continuity under control.

AI Novel Workbench 是一个面向长篇小说创作的 AI 写作工作台。
它不是简单的“输入一句话，生成一章正文”，而是把小说拆成可规划、可追踪、可审核、可继续写的创作工程：项目设定、分卷、章节、场景、正文版本、摘要、交接、上下文和 AI 草稿都各有位置。

如果说普通 AI 写作工具更像一间聊天窗口，那这个项目更像一张小说家的工作书案：故事资产放在左手边，章节和场景摊在桌面上，AI 负责起草和补全，人负责判断、应用和定稿。

## Why this exists

长篇 AI 写作最难的地方通常不是“生成一段文字”，而是：

- 前后文容易漂移，角色动机和设定越写越散。
- 一章太大，模型很难稳定完成剧情推进、人物行动和读者体验。
- AI 输出如果直接覆盖正文，很难追溯、回滚和审稿。
- 人物、地点、势力、规则、道具等资产如果只是自由文本，后续很难进入上下文。
- 写到第 N 章时，真正需要的是“接住上一场发生了什么”，不是重新塞一大坨设定。

所以这个项目选择了另一条路：

```txt
Project
  -> Volume / Chapter Plan
  -> Chapter
  -> Scene
  -> Scene Plan
  -> Scene Version
  -> Scene Summary / Handoff
  -> Chapter Version / Chapter Summary
  -> Context Builder
  -> AI Draft
```

核心思路是：**让 AI 参与长篇创作流程，但不要让 AI 绕过结构、版本和人的确认。**

## Highlights

### Scene-first writing flow

章节不是直接生成一整块正文，而是拆成多个 Scene。
每个场景都有自己的计划、正文版本、摘要和交接卡，用来回答：这一场要推进什么、发生了什么、下一场必须接住什么。

### Chapter writing workspace

日常写作入口收敛到章节工作台。你不需要在“章节页建章节、场景页写场景、再回章节页装配正文”之间来回跳。

在一个章节里可以完成：

- 管理本章场景
- 编辑场景计划
- 保存场景正文版本
- 确认场景摘要
- 编写场景交接
- 从场景装配章节正文
- 汇总章节摘要
- 处理当前章节 / 场景相关的 AI 草稿

### AI drafts before canon

AI 生成内容不会直接写进正式数据。
它会先成为 `GeneratedDraft`，用户可以：

- 应用
- 编辑
- 丢弃
- 带反馈重生成

这让 AI 更像一个起草者，而不是一个会偷偷改正史的黑箱。

### Structured context builder

Context Builder 默认读取 confirmed 的正式数据，并记录来源、token 估算和上下文快照。
Pending draft 只有在用户显式选择时才会参与本次生成。

### Story assets as writing fuel

项目内已经有多个故事资产模块：

- Characters
- Locations
- Factions
- Species
- Story Items
- Abilities
- World Rules
- World Items
- Relationships

这些资产不是“资料库摆设”，而是后续生成、检索和连续性检查的上下文来源。

## Current status

进度更新于 **2026-12-03**，详见 [项目进度与开发计划](./docs/development/project-progress-and-plan-2026-12-03.md)。

这个仓库已经不是空骨架，但也还不是完整成品。

已成型的部分：

- 小说项目 / 书架
- 分卷与章节计划
- 章节写作工作台
- Scene / ScenePlan / SceneVersion / SceneSummary / SceneHandoff
- 多类故事资产基础模块
- 通用关系模型
- AI Draft / Proposal 最小闭环
- Context Builder
- LLM Provider 设置与 Adapter 地基

最近已完成「纸上有灵」已开发页面的原型对齐、前端样式与职责整理、保存期间的编辑保护，以及后端写入校验、版本历史、草稿应用事务和并发加固。实体关系面板与独立人物关系图已可用；小说记忆 T13 尚未开发。

正在补齐的核心链路：

```txt
GenerationTask
  -> ContextSnapshot
  -> PromptVersion / PromptRender
  -> LLMProvider
  -> GenerationEvent / SSE
  -> GeneratedDraft
  -> User Review
  -> SceneVersion / ChapterVersion / Summary / Memory
```

近期先跑通场景计划，再接 Scene 正文生成：

```txt
Current Scene
  -> generate_scene_plan
  -> ContextSnapshot / PromptRender / GenerationTask
  -> GeneratedDraft(scene_plan)
  -> User Review / Apply
  -> ScenePlan

Then: Current Scene
  -> Context Builder
  -> Prompt Render
  -> LLM Provider
  -> GeneratedDraft(scene_version)
  -> Apply
  -> SceneVersion
```

## Tech stack

- **Frontend**: React 18, TypeScript, Vite, Semi Design, React Query, Zustand
- **Backend**: NestJS, TypeScript
- **Database**: PostgreSQL, Prisma
- **Queue**: Redis, BullMQ
- **LLM layer**: Provider Adapter, Magpie-first, Mock Adapter
- **Context**: Structured Context Builder first
- **Monorepo**: pnpm workspace

## Quick start

### Requirements

- Node.js
- pnpm 9.x
- Docker
- curl / lsof

### Start everything

```bash
pnpm start:dev
```

This will:

1. Create `.env` and `apps/api/.env` from `.env.example` if needed.
2. Install dependencies if `node_modules` is missing.
3. Start PostgreSQL and Redis.
4. Generate Prisma Client.
5. Apply existing Prisma migrations.
6. Start Web and API dev servers.

Default URLs:

- Web: <http://localhost:5173>
- API: <http://localhost:3000/api>
- Health check: <http://localhost:3000/api/health>

### Manual setup

```bash
pnpm install
cp .env.example .env
cp .env.example apps/api/.env

docker compose up -d postgres redis
pnpm db:generate
pnpm --filter @ai-novel/api exec prisma migrate deploy
pnpm dev
```

### Diagnostics

```bash
pnpm doctor
```

### Stop local services

```bash
pnpm stop
```

## Common commands

```bash
pnpm dev             # Start web + api
pnpm dev:web         # Start frontend only
pnpm dev:api         # Start backend only
pnpm build           # Build all workspaces
pnpm typecheck       # Type check all workspaces
pnpm db:generate     # Generate Prisma Client
pnpm db:migrate      # Run local Prisma migration
pnpm db:deploy       # Apply existing migrations
pnpm db:seed         # Seed database
pnpm db:studio       # Open Prisma Studio
pnpm doctor          # Diagnose local environment
pnpm stop            # Stop local services
```

## Local ports

Docker services:

- PostgreSQL: `localhost:55432 -> container:5432`
- Redis: `localhost:6380 -> container:6379`

App services:

- API: `localhost:3000`
- Web: `localhost:5173`

Connection strings are documented in `.env.example`.

## Repository layout

```txt
apps/
  web/                 React + Vite frontend
  api/                 NestJS API + Prisma
packages/
  shared-types/        Shared types
  prompt-spec/         Prompt specification entry
scripts/
  dev.sh               Local dev bootstrap
  stop.sh              Stop local services
  doctor.sh            Environment diagnostics
docs/
  adr/                 Architecture decision records
  architecture/        System architecture and generation flow
  database/            Schema and migration notes
  development/         Current state, plans, interaction principles
  modules/             Module-level design docs
  prompts/             Prompt versioning docs
AGENT.md              Development rules and product principles
CLAUDE.md             Claude-related project notes
```

## Architecture at a glance

```txt
Frontend Workbench
  -> Project / Planning / Chapter / Scene / Entity UI
  -> AI Draft review surfaces

API Modules
  -> Projects / Planning / Chapters / Scenes
  -> Characters / Locations / Factions / Species / Items / Rules
  -> Relationships / AI Drafts
  -> Context Builder / LLM Provider / Generation

Persistence
  -> PostgreSQL + Prisma
  -> Versioned writing artifacts
  -> Traceable drafts and context snapshots
```

The long-term generation path is designed around traceability:

```txt
User intent
  -> GenerationTask
  -> ContextSnapshot
  -> PromptRender
  -> LLMProvider
  -> GeneratedDraft
  -> User review
  -> Domain object / version
```

## Key docs

Start here if you want to understand or extend the project:

- [`AGENT.md`](./AGENT.md) — development boundaries, AI draft principles, UI rules.
- [`docs/development/project-progress-and-plan-2026-12-03.md`](./docs/development/project-progress-and-plan-2026-12-03.md) — latest progress, verification scope, development schedule and milestones.
- [`docs/development/architecture-priorities-2026-12-01.md`](./docs/development/architecture-priorities-2026-12-01.md) — architecture priorities and module navigation.
- [`docs/modules/chapter-writing-workspace.md`](./docs/modules/chapter-writing-workspace.md) — chapter writing workspace design.
- [`docs/modules/scenes.md`](./docs/modules/scenes.md) — Scene model and writing methodology.
- [`docs/modules/ai-drafts.md`](./docs/modules/ai-drafts.md) — AI Draft / Proposal lifecycle.
- [`docs/modules/context-builder.md`](./docs/modules/context-builder.md) — structured context strategy.
- [`docs/modules/llm-provider.md`](./docs/modules/llm-provider.md) — model provider boundary.
- [`docs/modules/novel-memory.md`](./docs/modules/novel-memory.md) — novel memory design direction.
- [`docs/database/schema-overview.md`](./docs/database/schema-overview.md) — database model overview.

## Development principles

- Keep domain boundaries clear; do not bypass module services for database writes.
- Do not put business logic in controllers.
- Do not scatter prompt text through business code.
- Route LLM calls through the Provider Adapter.
- Store AI output as drafts before applying it to canon data.
- Save writing output as versions instead of overwriting current content.
- Use Prisma migrations for schema changes.
- Default Context Builder input should come from confirmed data.
- Prefer long-term traceability over quick one-off shortcuts.

## Roadmap

Near-term priorities:

- Complete generation traceability with indexed business references, application validation and Scene targets.
- Implement versioned prompt rendering and `generate_scene_plan` context.
- Connect Scene plan generation to GenerationTask, user review and transactional apply.
- Implement GenerationEvent / SSE, task recovery and real feedback regeneration.
- Extend the same pipeline to Scene body drafts, summaries and handoffs.
- Provide server-side chapter workspace progress and recommendations.
- Build MemoryRecord / EvidenceRef, then continuity review and later export.

## License

TBD.

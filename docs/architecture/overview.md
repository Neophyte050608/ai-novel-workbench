# 架构总览

## 定位与目标

AI Novel Workbench 是面向长篇小说创作者的 **AI 小说 IDE / 结构化创作工作台**（非普通 CRUD 后台，也非单次聊天生成器）。

核心设计目标：
- 让 AI 深度参与从立项、设定筹备、卷章规划、拆场执笔到摘要交接的全流程；
- 始终坚持**草稿先审后用（Draft-first）**、**正文版本不覆盖**、**正史确认（Canon）与文本激活分离**、**生成全链路可追溯**。

## 技术栈

| 层级 | 当前技术选型 | 说明 |
| --- | --- | --- |
| Frontend | React 18 + TypeScript + Vite + Semi Design + TanStack Query | 书架层 + 单项目工作台；样式归属遵守 [ADR 0008](../adr/0008-frontend-style-ownership-and-feature-entries.md) |
| Backend | NestJS + TypeScript | 按业务域划分模块，Controller 仅做路由与参数校验 |
| Database | PostgreSQL + Prisma | 强类型领域模型，全量结构变更经 Prisma Migrate |
| Shared Contracts | `packages/shared-types` | 前后端共享传输类型、进度契约、写作/筹备模型 |
| Streaming / Events | SSE + 进程内 `GenerationProgressBus`（RxJS Subject） | 单机零轮询实时推送；多实例水平扩展时可替换为 Redis Pub/Sub / 队列（Compose 保留 Redis 供本地脚本与未来扩展） |
| Context | Structured Context Builder first | 按 purpose 组装结构化上下文与快照复用；向量检索（`KnowledgeChunk` / pgvector）保留后置 |

## 系统分层

```text
apps/web (React + Vite + Semi Design)
  ├── app/                 全局壳层、designTokens.css、Provider
  ├── pages/               书架/工作台路由容器、设置页
  ├── features/            projects / story-preparation / planning / chapters /
  │                        entities / relationships / ai-drafts / llm-provider / settings
  └── shared/              shared/api、shared/query、shared/navigation、shared/ui、shared/i18n
        │  REST + SSE (/api/*)
        ▼
apps/api (NestJS + Prisma)
  ├── 创作与成稿主流程域    projects / planning / chapters / scenes / manuscript
  ├── 世界与关系资产域      characters / locations / factions / species /
  │                        story-items / abilities / world-rules / world-items / relationships / taxonomy
  ├── 记忆与全书检索域      novel-memory / search
  ├── AI 编排与追溯域       context-builder / prompts / generation（含审稿与用量分析）/
  │                        generation-references / ai-drafts / llm-provider（Magpie + 多协议直连）
  └── infrastructure/      prisma (PrismaService) / secrets (DatabaseSecretStore + LocalMasterKey)
```

## 模块边界红线

1. **后端依赖无环与表所有权**：`apps/api/src/architecture.spec.ts` 自动校验文件级与业务模块级无循环依赖，并约束 `ContextBuilder`、`ChaptersService`、`AiDraftsService` 仅直接操作自有 Prisma 模型，跨领域读写经目标模块服务完成。
2. **前端分层与样式边界**：`apps/web/scripts/check-architecture.mjs` 强制执行 `app → pages → features → shared` 方向、禁止跨 feature 引入 CSS、禁止在 `features/` 引入 `SideSheet`/`Drawer`、禁止新增常驻“手动刷新”按钮，并对 feature 文件行数施加预算门禁。
3. **生成引用一致性**：遵循 [ADR 0009](../adr/0009-generation-business-references.md)，生成追溯关联使用标量 ID + 索引 + `GenerationReferencesModule` 集中校验与短事务保护。
4. **模型隔离**：所有模型调用统一经 `LlmProviderService` 与 Provider Adapter，Prompt 统一收口于 `PromptsModule` 并同步记录在 `docs/prompts/`。

## 当前非目标（MVP / 现阶段不做）

- 多人协作、实时协同编辑、复杂多租户权限系统
- 可视化 DAG 工作流画布与自由黑盒多 Agent 集群
- 以向量 RAG 作为第一记忆来源
- 商业化计费与插件市场

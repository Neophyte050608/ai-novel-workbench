# Database Migrations

这里记录重要数据库 migration 的背景、风险和验证方式。

## 模板

```md
# Migration 000X: 变更标题

## 背景

为什么需要这次变更？

## 变更内容

新增/修改/删除了哪些表、字段、索引、关系？

## 数据迁移策略

是否需要 backfill？是否影响已有数据？

## 回滚策略

如何安全回滚？

## 风险

- 

## 验证方式

- [ ] Prisma migrate 成功
- [ ] Prisma generate 成功
- [ ] 相关类型检查/测试通过
```

- `20261205030000_story_preparation_quality`：为 `Character` 新增 `aliases`（`TEXT[]`）、`roleType`、`fieldStatus`（`JSONB`），为 `Location` 新增 `fieldStatus`（`JSONB`），为 `Relationship` 新增 `label`（`TEXT`），支撑角色别名识别、缺失字段状态标记与关系具体标签展示。无破坏性修改或数据回填；回滚为 DROP 新增列。
- `20261208150918_add_hot_query_indexes`：为最新 confirmed 章节摘要与八类实体热查询新增九个复合索引；全部实体都有 importance。无字段变更或数据回填，保留已有索引；回滚只需逐一 DROP 本迁移创建的索引。普通 CREATE INDEX 会占用空间并短暂阻塞写入，上线需选择维护窗口；已在工作区隔离 PostgreSQL 上执行 migrate dev/deploy、检查 pg_indexes 与 schema 差异，并运行 generate 和相关回归。

## `20261213161707_add_novel_memory_and_remove_legacy_fact`（MEM-2.1）

### 背景与变更

按 [Novel Memory 计划 §2.1](../../development/novel-memory-plan-2026-12-13.md) 一次落地极简长期活账本地基。本迁移由 Prisma 6.19.3 的 `migrate dev --create-only` 生成，SQL 未手写，所有 21 条历史迁移及 `migration_lock.toml` 原字节保留。

- 新增 `MemoryEntry` / `MemoryEntityLink` 两表与 `Project` 反向关系；新增四个枚举：`MemoryEntryType`（fact/thread/secret）、`MemoryEntryStatus`（active/closed）、`MemoryTrustState`（auto/confirmed/pinned）、`MemoryEntityRole`（about/knows）。计划文字的“三个”与代码不符，按四个具体定义实施。
- `MemoryEntry` 默认 active/confirmed/importance=3，含来源标量、章序、出处、JSON、`createdAt` / `updatedAt` / `deletedAt`；四个项目复合索引，项目外键 Cascade、自引用 `supersededById` 外键 SetNull。
- `MemoryEntityLink` 默认 about，含审计字段；一个 `(memoryEntryId, entityType, entityId, role)` 唯一索引、两个查询索引，项目与记忆条目外键均 Cascade。两表合计七个新增索引（不含主键）和四个外键。
- 删除 `Fact` 外键、表及 `FactType` 枚举，不新建知识表或证据表；`KnowledgeChunk` 保留。实际模型数由 51 变为 52（旧概览的 50 是误记），schema 正则与 Prisma DMMF 一致。
- `GenerationTaskType` 追加 `reviewWriting`，数据库枚举 15→16。运行时固定 13 项保持不变；continueChapter/extractFacts/reviewWriting 仍未激活，extractFacts 由 MEM-4.2、reviewWriting 由 M4 后续接入。

### 数据策略与风险

执行前提是待迁移数据库的旧 `Fact` 为空，且旧模型无业务引用。已重新检查 `apps/api/src` 和 `apps/api/prisma/seed.ts`：`Fact` / `FactType` 及 `.fact` / `.facts` 业务引用为零；全库原定义仅位于 schema 和历史迁移，文档/静态原型引用不属于业务调用，历史 SQL 必须保留。隔离升级库在迁移前通过真实 Prisma `fact.count()` 验证为零；这不代表用户数据库已经检查。

本迁移无 Fact 数据回填或旧数据兼容承诺，SQL 会永久删除任何实际存在的 Fact 行；Prisma 生成 SQL 已带非空表数据丢失警告。未来部署前必须核实目标库为空并备份，否则停止应用迁移并另行制定数据处理方案。运行期间有 DDL 锁与滚动版本不兼容风险，需要协调应用版本与维护窗口。

schema 的两个独立外键不保证 link/entry 或 supersededBy 同项目；实体、章场与来源 ID 只是标量，没有复合外键或存在性约束。importance 1–5、角色语义、软删除过滤与 pinned 保护亦非数据库保证，待 MEM-2.2 等领域实现。仅创建表与预增枚举不代表 CRUD、提炼或审稿业务已经上线。

### 回滚策略

Prisma Migrate 不自动提供 down migration。优先在应用前备份目标数据库；若应用后必须回到旧版本，停止相关写入，导出新增记忆数据并恢复迁移前数据库备份及匹配的应用版本，再核对迁移记录。直接恢复旧 Fact 表结构无法恢复已删除行，直接删除新表会丢失新记忆数据；不能靠改写历史 SQL 或删迁移记录回滚。需要保留新数据时应另行评审前向修复迁移，而非修改本迁移。

### 已执行验证与范围

本轮只使用原生 Homebrew PostgreSQL 17.10 的自有 cluster（`127.0.0.1:55174`，datadir `/tmp/ai-novel-mem21-pg-vmz9g7xz`），数据库 `mem21_upgrade` / `mem21_fresh`。所有 Prisma 命令使用显式子进程 `DATABASE_URL`；未连接、迁移或启动用户数据库，未运行 doctor/start:dev/seed/Compose。以下命令均实际退出 0：

```sh
# DATABASE_URL 仅在每个子进程中指向上述自有数据库
pnpm --filter @ai-novel/api exec prisma migrate deploy
pnpm --filter @ai-novel/api exec prisma migrate diff \
  --from-schema-datasource prisma/schema.prisma \
  --to-schema-datamodel prisma/schema.prisma --exit-code
pnpm --filter @ai-novel/api exec prisma validate
pnpm db:migrate --name add_novel_memory_and_remove_legacy_fact --create-only
pnpm db:migrate --name add_novel_memory_and_remove_legacy_fact
pnpm db:generate
pnpm --filter @ai-novel/shared-types build
pnpm --filter @ai-novel/shared-types test
pnpm typecheck
pnpm --filter @ai-novel/api exec tsx --test 'src/**/*.spec.ts'
pnpm lint
git diff --check
```

升级库先部署全部 21 条旧迁移，与旧 schema 零 diff，保存 Project/Chapter/ChapterVersion/GeneratedDraft/KnowledgeChunk/GenerationTask 六组固定数据；唯一新迁移应用后 deploy 复核和当前 schema 零 diff，所有 fixture（包括 current 正文与 pending 草稿）不变。第二个全新库从头 deploy 全部 22 条迁移，再与当前 schema 零 diff；两库迁移记录 checksum 均匹配当前 SQL。

两库均运行真实 Prisma 探针：四个枚举、索引/FK 目录、默认值、日期、软删字段形状、唯一键、缺失项目/条目 FK、跨项目标量边界、supersededBy SetNull、条目与项目 Cascade、reviewWriting 最小任务持久化、Fact/FactType 不存在。非法唯一键/FK 的独立进程真实退出 1（P2002/P2003），成功探针捕获这些预期错误后退出 0。

新增 schema 合同在旧 schema 上真实红测，生成当前 Client 后 shared 合同 18/18、完整 API 397/397（无 name/skip 过滤）、typecheck/lint 通过。API 全套清除所有条件数据库环境，未注册这些可选 DB 测试；真实数据库探针使用专用命令，未把隔离 DATABASE_URL 传入 API 全套。Web 测试/生产 build 留给主组合验证。

首次失败日志保留：根 `pnpm db:deploy` 退出 0 但提示无 prisma script、并未部署，随后旧 schema diff 非零；改用上述显式 exec 后完整部署、diff 通过，未修改 package。首次合同还暴露未生成 Client，generate 后仅剩两项预期 schema 红测；首次两库目录探针因 Prisma 不支持 regclass 反序列化失败，改为查询结果 `::text` 后通过，产品 SQL 未改。Prisma package 配置弃用警告、红测时 pnpm 的 package node_modules 提示及 API lint 占位均如实保留。

验证结束已 dropdb 两库、pg_ctl 精确停止自有 PID 44429、删除 datadir；核对 PID 不存在、55174 无监听、无 shadow database 残留。完整命令、真实退出和首次失败记录见 `/tmp/ai-novel-mem-2-1-logs/commands.jsonl` 与 `/tmp/ai-novel-mem-2-1-report.md`；报告和日志仅为本机验收材料，不代表用户库部署完成。

## `20261219183015_add_direct_llm_provider_types`（M56-4）

### 背景与变更

按 [M5 & M6 后端计划 §1 Task M56-4](../../development/m5-m6-backend-plan-2026-12-20.md) 为多协议直连模型 Provider 适配扩展数据库枚举。本迁移由 Prisma `migrate dev --name add_direct_llm_provider_types` 生成，未改写任何历史迁移。

- 扩展枚举 `LLMProviderType`：新增 `openai_compatible`、`anthropic`、`gemini`（与既有 `magpie`、`mock` 共 5 个值）。
- 不新增/删除表、列、索引或外键；模型总数保持 52 个不变。

### 数据策略与风险

- 纯增量枚举追加，零破坏性变更，无需数据回填，不影响既有 `magpie` / `mock` 记录。
- 风险极低：PostgreSQL `ALTER TYPE ... ADD VALUE` 为轻量元数据操作；注意同事务中不可立即引用刚添加的枚举值（Prisma 独立执行本迁移，应用启动后无影响）。

### 回滚策略

PostgreSQL 不支持直接 `DROP VALUE` 移除枚举成员。若需逻辑回滚，先确保 `LLMProvider` 表中无 `openai_compatible` / `anthropic` / `gemini` 活跃记录（或软删/迁移），再回退应用版本；如需彻底收缩枚举，应新建前向迁移重建类型，禁止修改或删除本历史迁移 SQL。

### 已执行验证

- [x] `pnpm --filter @ai-novel/api exec prisma migrate deploy` 先行应用本地库待执行迁移
- [x] `pnpm db:migrate --name add_direct_llm_provider_types` 生成并应用迁移
- [x] `pnpm db:generate` 重新生成 Prisma Client
- [x] 相关单元测试（`direct-adapters.spec.ts`、`llm-provider.service.spec.ts`、`architecture.spec.ts`）、全量 API / Web 测试、`typecheck`、`lint`、`build` 通过


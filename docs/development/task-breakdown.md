# 开发任务与里程碑总览

> 本文件作为当前项目进度、活跃计划与模块边界的唯一真相源（更新日期：**2026-12-13**）。详细可执行任务单见对应专题计划文件。

---

## 1. 当前开发阶段与活跃计划

| 阶段 / 主线 | 状态 | 权威文档 | 核心范围 |
| --- | --- | --- | --- |
| **底座与主流程（M0–M2）** | 已完成 | [架构总览](../architecture/overview.md) | 书架/新书构思、小说卷宗、故事准备（人物/地点/关系）、卷章规划、章节与场景工作台、8 类世界资产、统一关系与图谱、`GeneratedDraft` 事务应用、`ContextBuilder` 批处理复用、流式 SSE 事件总线、`AiWorkflowSheet` / `SpiritTracingSheet` 与纸墨样式原语化 |
| **创作闭环收口（Track A/B/C）** | 进行中（并行工作树） | [创作闭环收口计划](closure-tasks-plan-2026-12-13.md) | **Track A**：场景/章节夹页与卷宗按 6 条排版规范收敛；**Track B**：零迁移 Stale 过期检测与前情刷新联动；**Track C**：势力/物种/规则/能力/道具 5 类世界资产接入 AI 推演与补全 |
| **M3 长期记忆与上下文连贯性** | 规划已定型，待收口合入后启动 | [M3 记忆开发计划](novel-memory-plan-2026-12-13.md) · [模块规格](../modules/novel-memory.md) | **M3-1** L1 跨章尾段/交接 + L2 卷压缩与按章切片 → **M3-2** `MemoryEntry`/`MemoryEntityLink` 两表落地并移除空壳 `Fact` → **M3-3** 别名召回与上下文注入 → **M3-4** `extract_memory` 与「本章收工单」→ **M3-5** 写作页内联简报与轻量记忆册 |
| **M4 连续性审查（规划中）** | 待 M3 完成后细化 | [调研结论汇总](../research/summary.md) | 基于活账本与正史的连续性问题检查、角色/地点/时间冲突定位 |
| **M5 成稿阅读与导出（后置）** | 后置 | — | 全书阅读、缺失检查、TXT / Markdown / DOCX / EPUB 导出 |
| **M6 多实例队列与向量增强（后置）** | 后置 | [SSE 模块](../modules/sse.md) · [ADR 0004](../adr/0004-structured-context-builder-before-vector-rag.md) | 多实例 Redis Pub/Sub / 队列化、按实测需要评估 `KnowledgeChunk` 向量检索 |

---

## 2. 近期活跃子任务索引

### A. 创作闭环收口（零数据库迁移，详见 [closure-tasks-plan-2026-12-13.md](closure-tasks-plan-2026-12-13.md)）

- **Track A（UI 排版 6 条规范 v2）**：`A1` 拆场景/场景计划夹页、`A2` 章节正文/摘要夹页、`A3` 场景正文/摘要交接夹页、`A4` 小说卷宗字段编辑
- **Track B（版本与前情 Stale 联动）**：`B1` `shared-types` 判定函数与后端派生字段 → `B2` 进度告警与灯笼联动 / `B3` 摘要交接过期条与一键刷新 / `B4` ContextBuilder 过期标记与来源提示
- **Track C（世界资产 5 类 AI 筹备扩展）**：`C1` 7 类资产统一注册表 → `C2` ContextBuilder / `C4` AiDraftsService → `C3` Generation/Prompt/Parser → `C5` 书灵推演台 / `C6` 5 类实体档案页补全面板

### B. M3 长期记忆与连贯性（详见 [novel-memory-plan-2026-12-13.md](novel-memory-plan-2026-12-13.md)）

| 批次 | 职责 | 关键验收 |
| --- | --- | --- |
| **M3-1**（MEM-1.1～1.2） | L1 跨章尾段/交接接续 + L2 卷压缩与按章状态切片 | 跨章首场带入上章尾段与 `SceneHandoff`；回改旧章不倒灌后续状态 |
| **M3-2**（MEM-2.1～2.2） | L3 极简 2 表（`MemoryEntry`/`MemoryEntityLink`）与领域 API | Prisma 迁移落地并移除空壳 `Fact`；CRUD、取代链、`pinned` 保护单测通过 |
| **M3-3**（MEM-3.1～3.2） | 实体别名触发召回与写作上下文注入 | 按章序防倒灌 + `aliases` 扫描 + POV 秘密护栏 + `reason` 与 `excludedMemoryIds` |
| **M3-4**（MEM-4.1～4.3） | `extract_memory` 半自动提炼与「本章收工单」批量应用 | 复用 `extractFacts` 与 `GeneratedDraft`；单事务幂等入册；铁律保护 |
| **M3-5**（MEM-5.1～5.3） | 写作页内联「本场记忆简报」、收工单与轻量记忆册 | 先过交互图确认门禁（`AGENT.md §13.9`）；4 场景实写基准与全量回归通过 |

---

## 3. 新增/修改模块的硬性开发规则

1. **先定边界再写代码**：新增模块前必须先补对应 `docs/modules/<module>.md`，明确职责、不负责什么、接口契约与验收标准。
2. **实体 API 规范**：新增或调整世界观/业务实体接口必须遵守 [实体 API 原则](entity-api-principles.md)。
3. **交互与视觉门禁**：涉及新页面入口、导航变化、AI 生成流程或复杂表单，必须先出交互说明并确认，遵守 [交互原则](interaction-principles.md)（含 §9 排版 6 条规范）、[UI 规范](ui-guidelines.md) 与 [ADR 0008](../adr/0008-frontend-style-ownership-and-feature-entries.md)。
4. **数据库与 Prompt 纪律**：Schema 变更必须走 `pnpm db:migrate` 并在 [migrations/README.md](../database/migrations/README.md) 登记；Prompt 改动必须同步更新 `docs/prompts/`。
5. **交付前必跑门禁**：
   ```sh
   pnpm typecheck
   pnpm lint
   pnpm build
   pnpm test:web
   (cd apps/api && pnpm exec tsx --test "src/**/*.spec.ts")
   ```

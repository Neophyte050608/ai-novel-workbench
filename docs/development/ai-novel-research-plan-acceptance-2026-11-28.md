# AI 小说调研与计划文档验收清单（2026-11-28）

> 用于证明本轮目标已经完成到“可交给用户审查”的状态。

## 1. 产物校验

| 文件 | 行数 | 大小 bytes | sha256 |
|---|---:|---:|---|
| `docs/research/ai-novel-open-source-landscape-2026-11-28.md` | 462 | 16553 | `74dc8afb8a08350a359ccf613b7f6d5ffbd1e17a32fd8016aac8663924a0bd0f` |
| `docs/research/local-ai-novel-generator-analysis-2026-11-28.md` | 372 | 9111 | `bf3ff6fffb58a68ff6697c3ab27f99cd058f9dab5c58671ceda351ab8016953c` |
| `docs/development/ai-novel-workbench-current-state-2026-11-28.md` | 542 | 10557 | `6ff13b2cad6d6ae7c35ee6cda236f85d95f3493d6d42e54ac19a5a40761d18f4` |
| `docs/development/ai-novel-production-plan-review-2026-11-28.md` | 505 | 11364 | `dbf481f0aae824cbb4917b2663585ef37c63dacef29762962b114acdc6e5f999` |
| `docs/development/ai-novel-research-and-plan-index-2026-11-28.md` | 294 | 7043 | `13ee37d0a60e9314c209b8fbea77766ea4014522fbab5425fdb7e65c32ee2774` |
| `docs/development/ai-novel-research-plan-manifest-2026-11-28.json` | 118 | 3861 | `513b8567040ca7311becbbf4fd62c90b46b0fd23fda8be7195e6184c23e507ea` |

## 2. 验收项

| 验收项 | 证据文件 | 状态 |
|---|---|---|
| 收集目前开源 / source-available AI 小说项目 | `docs/research/ai-novel-open-source-landscape-2026-11-28.md` | 已完成 |
| 分析 My 目录下另一个本地 AI 小说项目 | `docs/research/local-ai-novel-generator-analysis-2026-11-28.md` | 已完成 |
| 结合当前项目已有规划与长期方向 | `docs/development/ai-novel-workbench-current-state-2026-11-28.md + docs/development/ai-novel-production-plan-review-2026-11-28.md` | 已完成 |
| 结合当前项目实际代码状态 | `docs/development/ai-novel-workbench-current-state-2026-11-28.md` | 已完成 |
| 分析后续制作计划 | `docs/development/ai-novel-production-plan-review-2026-11-28.md` | 已完成 |
| 记录需要注意的工程/产品风险 | `docs/development/ai-novel-workbench-current-state-2026-11-28.md + docs/development/ai-novel-production-plan-review-2026-11-28.md` | 已完成 |
| 记录每个合适思路点 / 借鉴点 | `docs/research/*.md + docs/development/ai-novel-production-plan-review-2026-11-28.md` | 已完成 |
| 整理成可审查文档 | `docs/development/ai-novel-research-and-plan-index-2026-11-28.md` | 已完成 |
| 提供机器可读验收 manifest | `docs/development/ai-novel-research-plan-manifest-2026-11-28.json` | 已完成 |

## 3. 待用户审查判断

1. 下一阶段是否优先做 Scene generation 最小闭环。
2. AI 输出是否必须先进入 GeneratedDraft。
3. Prompt 是否必须版本化并落 PromptRender。
4. 小说记忆是否新增 MemoryRecord / EvidenceRef。
5. 是否暂缓 DAG 画布、多 Agent、向量 RAG。
6. 是否先修 Draft apply 事务风险。

## 4. 推荐审查入口

先看：`docs/development/ai-novel-research-and-plan-index-2026-11-28.md`

再看：`docs/development/ai-novel-production-plan-review-2026-11-28.md`

## 5. 当前结论

本轮调研与计划整理已经完成，状态为：`ready_for_user_review`。

推荐下一步：确认是否进入 `Scene generation 最小闭环` 的具体实现计划。

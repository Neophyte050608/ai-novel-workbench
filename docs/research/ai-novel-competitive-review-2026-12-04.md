# AI 小说创作工具对比与改造建议

调研日期为 2026-12-04，项目基线为 `be9b8c1`。

后续按用户明确的“AI 覆盖全流程，作者审核与调整”目标补查了开书、人物、舞台和规划之间的关系，下一步优先级建议见 [全流程补充调研](ai-novel-full-workflow-review-2026-12-04.md)。本文保留本轮调研时的原有结论。

本项目面向用 AI 深度参与单人长篇创作的作者，由作者决定哪些正文和设定成为正式内容。

## 结论

**下一阶段继续推进场景计划和正文生成，尽快用同一部小说验证「写完一场，接得住下一场，也接得住下一章」。** 仓库已经能在章节内人工排场、写正文、保存版本和交接，也有项目档案 AI 草案。当前的主要差距是，这些能力尚未串成可用的场景 AI 写作链。外部样本里，书童 Pagekin 最接近我们的作者工作流，NovelGenerator（KazKozDev）最值得参考场景交接，Novelcrafter 和 Sudowrite 最值得参考上下文与正文的结合。 [当前排期](../development/next-development-plan-2026-12-03.md) · [新书方案与卷宗 AI 交付](../development/project-ai-intents-delivery-2026-12-04.md)

**过度设计最明确的例子是，未启用的 Redis 队列已经成为启动前置条件。** 章节侧栏逐章、逐场读取详情，以及后续若要求作者逐项维护摘要、交接和记忆，也会把复杂度带进日常写作。建议保留草稿审阅、正文版本和生成追溯，把这些能力收进作者正在写的场景里，按真实使用成本决定何时补队列、工作台聚合、长期记忆和高级自动化。 [启动脚本](../../scripts/dev.sh#L85) · [章节读取](../../apps/web/src/features/chapters/hooks/useChapterWorkspaceReads.ts) · [生成追溯交付](../development/generation-traceability-delivery-2026-12-03.md)

## 一、外部样本和本项目对比

共收录 15 项。样本包含中文长篇工作台、英文商业产品、自动生成器和写作 Agent。GitHub 样本由既有清单和本轮检索选出，表中的开源链接固定到复核时提交。重点样本交叉阅读了功能源码。商业产品以公开官方资料为依据。所有产品均未在同一模型、同一题材下实测，因此这里比较工作流和功能机制。 [前一轮开源清单](ai-novel-open-source-landscape-2026-11-28.md) · [本地相邻项目调研](local-ai-novel-generator-analysis-2026-11-28.md)

| 项目 | 核实的做法 | 和本项目的关系 | 来源 |
| --- | --- | --- | --- |
| **书童 Pagekin** | 章节蓝图走到正文、审稿、逐段采纳修订、定稿。按目标章节取人物状态，伏笔可按到期章提醒，重开已定稿章节时提示影响。 | 最接近我们的长篇工作台。它已经把审稿和续写做成作者日常流程，我们已有场景版本和交接模型，可用来形成粒度更细的交接体验。 | [功能与操作图](https://github.com/EthanYoQ/Pagekin/blob/29ea5c0d798324184fae8ae30494e028967eb40f/README.md) · [修订上下文源码](https://github.com/EthanYoQ/Pagekin/blob/29ea5c0d798324184fae8ae30494e028967eb40f/electron/services/review-revision-context.ts) |
| **OpenFic** | 写作编辑器内有 Agent；后端有改动前后差异预览，以及近处正文、中期摘要、远期摘要的分层上下文。 | 可参考差异预览和分层，尤其是复用已有场景草稿处理选段修订。自由 Agent 工具和向量检索按实写需要评估。 | [项目说明](https://github.com/syrizelink/OpenFic/blob/e2b7c4b0aa9b5183365a39307fa323bcb31172a3/README.md) · [差异预览](https://github.com/syrizelink/OpenFic/blob/e2b7c4b0aa9b5183365a39307fa323bcb31172a3/backend/app/agent_runtime/tools/impls/chapter/diff_preview.py) · [上下文构建](https://github.com/syrizelink/OpenFic/blob/e2b7c4b0aa9b5183365a39307fa323bcb31172a3/backend/app/memory/chapter/context_builder.py) |
| **MuMuAINovel** | 从开书向导到大纲、章节正文、分析后重写。章节上下文服务有上一章收尾、摘要、事件及接续点。 | 支持中文作者快速进入章节写作，适合对照我们从新书构思走到首场正文的断点。 | [功能说明](https://github.com/xiamuceer-j/MuMuAINovel/blob/81bcdeaecd8b2379b9e45f37f4b3e187edb3b18e/README.md) · [章节上下文](https://github.com/xiamuceer-j/MuMuAINovel/blob/81bcdeaecd8b2379b9e45f37f4b3e187edb3b18e/backend/app/services/chapter_context_service.py) |
| **AI_NovelGenerator（YILING0013）** | 按位置组装最近已写章片段、选定实体和编排资料，支持截断信息。常驻助手有候选变更审核。另有 DAG 编排。 | 同样重视候选确认。最直接的参考是前文片段边界和改动预览，工作流画布的价值取决于后续是否需要反复自定义流程。 | [写作上下文](https://github.com/YILING0013/AI_NovelGenerator/blob/3f1ce0f0028f35b29dafbfac6c9ea0646c153f2d/backend/services/novel/writing_context.py) · [变更审阅](https://github.com/YILING0013/AI_NovelGenerator/blob/3f1ce0f0028f35b29dafbfac6c9ea0646c153f2d/frontend/src/components/writing/assistant/ChangeReview.tsx) |
| **StoryForge 故事熔炉** | 章后整理事实、角色状态、关系和伏笔；正文可导出 Markdown/TXT，完整备份单独处理；有章节上下文预览。 | 可参考章后集中处理和导出边界。它的产品范围也覆盖短篇、剧本、漫画和可视节点。 | [长篇流程与导出](https://github.com/yuanbw2025/storyforge/blob/c7cbd54df0d75d70264cc0c7dcbedd6c6f69e97f/README.md) · [上下文预览](https://github.com/yuanbw2025/storyforge/blob/c7cbd54df0d75d70264cc0c7dcbedd6c6f69e97f/src/components/editor/ChapterContextPreview.tsx) |
| **AI Novel Writing Assistant（ExplosiveCoderflome）** | 公开文档展示全自动和按阶段确认两种导演模式，章节完成后同步人物、资源和伏笔状态。 | 适合观察作者在哪些节点需要暂停、改方向，以及阶段确认如何保持连续写作。我们已有草稿应用，可先验证单场操作。 | [导演模式与创作链](https://github.com/ExplosiveCoderflome/AI-Novel-Writing-Assistant/blob/658c8cc9fca4b536ba15f50ea2012a1afbfec373/README.md) |
| **Novelcrafter** | Codex 自动识别人物、地点、物件名称及别名，文稿出现处可回查，AI 写作可使用 Codex 上下文。 | 我们已有类型化资产。重点学习怎么让它们在当前场景被识别和调用，改善资产与正文之间的连接。 | [Codex 官方功能页](https://www.novelcrafter.com/features/codex) |
| **Sudowrite** | Story Bible 和场景提纲驱动正文；Quick Edit 面向选区；章节可关联前序文档；官方文档说明相关性筛选和隐藏剧透字段。 | 场景粒度本身已有同类做法。我们可借鉴选区入口、前章接续和隐藏信息，把现有版本与来源做成作者可见的控制。 | [Scenes & Draft](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/scenes--draft/49p5MTVxTKkVFEC5rVUzpY) · [Quick Edit](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/quick-edit/2asL35fds36oHAFJN7bYzz) · [Chapter Continuity](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/chapter-continuity/4KL8gFeLZQ6GSBjDWtSbV6) · [Saliency Engine](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/saliency-engine/4KL8gFeLZNvk8CEeXpfwB2) |
| **NovelAI** | Lorebook 支持关键词触发、常驻条目、搜索范围和条目 token 预算。 | 适合参考「什么条件下把设定放进模型」；先从本场显式关联和简单预算做起。 | [Lorebook 官方文档](https://docs.novelai.net/en/text/lorebook/) |
| **蛙蛙写作** | 官网公开介绍续写、大纲生成、去 AI 味、拆书和投稿场景。 | 可观察中文作者从续写到交稿的任务如何命名。公开资料只用于确认产品定位，审稿与正史机制证据不足。 | [官网公开介绍](https://wawawriter.com/) |
| **NovelGenerator（KazKozDev）** | 场景完成后提取带段落证据的变化，生成显式交接卡，并根据实际发生的事调整下一场计划。 | 与我们的 SceneHandoff 最接近。值得先借鉴「本场事实驱动下一场」，再验证是否需要细化到逐条证据。 | [机制说明](https://github.com/KazKozDev/NovelGenerator/blob/aa5d7b5303a32439535ed85219efca35579c9845/README.md) · [交接实现](https://github.com/KazKozDev/NovelGenerator/blob/aa5d7b5303a32439535ed85219efca35579c9845/utils/novel/v2/handoff.ts) · [生成流水线](https://github.com/KazKozDev/NovelGenerator/blob/aa5d7b5303a32439535ed85219efca35579c9845/utils/novel/v2/pipeline.ts) |
| **NovelClaw** | 主打动态记忆、章节生成过程、运行产物查看与续写会话。 | 适合参考任务怎么让作者看懂。我们已有 trace，作者入口可先提供可理解的任务状态、来源和结果。 | [公开工作流与运行产物](https://github.com/iLearn-Lab/NovelClaw/blob/eac2fda3534205f5c70732e653b6f07a575f5ac9/README.md) |
| **ainovel-cli** | 章前从伏笔、出场人物、状态变化和关系反找章节，审稿要求引用原文，提供手动修订后的同步流程。 | 借鉴「为什么选了这段旧文」和「正文改后哪些信息受影响」。CLI 的多 Agent 全自动编排可独立评估。 | [流程与上下文](https://github.com/voocel/ainovel-cli/blob/25bd75ccf9a413c86d8ee853a6406ff7914d7b51/README.md) · [上下文源码](https://github.com/voocel/ainovel-cli/blob/25bd75ccf9a413c86d8ee853a6406ff7914d7b51/internal/tools/novel_context_builders.go) |
| **oh-story-claudecode** | 文件与统一追踪状态生成续写状态卡，分开记录作者掌握的真相和读者已经知道的信息。 | 可参考写前状态卡和防剧透的表达。现有 `SceneHandoff.readerKnows` 可作为起点。 | [状态卡与追踪回写](https://github.com/zenstory-ai/oh-story-claudecode/blob/7f2eb1c11d61bc23c2ded5d2ee6ebf00dccb2cdf/README.md) |
| **chinese-novelist-skill** | 分层问答、创作偏好记忆、中断续写和自动校验。 | 新书构思可借鉴按需补问；当前项目已有保存说明和问题、带原要求回复的专用链，可先观察现有补问是否足够。 | [流程与创作记忆](https://github.com/PenglongHuang/chinese-novelist-skill/blob/3357582d95de9614aace7e16bc732e0ce822bb6a/README.md) · [本项目新书交付](../development/project-ai-intents-delivery-2026-12-04.md) |

### 本项目目前能做到哪一步

| 维度 | 已有能力 | 需要验证或补齐 |
| --- | --- | --- |
| 动笔与续写 | 人工卷章规划、章节内场景计划/正文/摘要/交接、章节装配；新书构思和已有小说修改走专用项目档案链。 | `generate_scene_plan` 尚未实现上下文构建，Prompt 服务已有版本读取和渲染记录，缺默认模板渲染与公开场景生成入口。场景正文生成、摘要/交接生成和真实反馈重生成待接。 [章节工作台](../modules/chapter-writing-workspace.md) · [上下文分发](../../apps/api/src/modules/context-builder/context-builder.service.ts#L241) · [Prompt 服务](../../apps/api/src/modules/prompts/prompts.service.ts) · [生成入口](../../apps/api/src/modules/generation/generation.controller.ts) |
| 审稿与回滚 | `GeneratedDraft` 审阅后事务应用。场景计划和场景版本已在应用支持列表内。A1 可以追溯任务、尝试、冻结输入、草稿与场景产物。 | 正文局部差异和具体问题定位是作者侧的差距。现有来源可以支撑这些体验。 [草稿应用](../../apps/api/src/modules/ai-drafts/ai-drafts.service.ts#L148) · [A1 交付](../development/generation-traceability-delivery-2026-12-03.md) |
| 长篇连续性 | 分开的场景摘要和交接，已有确认状态、来源引用、上下文快照和 token 估算。 | 当前场景输入只有同章前序，且按全书重要度取资产。按本场关联挑资料、跨章接续和旧稿修订后的有效性要优先验证。长期记忆、连续性审稿、伏笔和时间线仍待实现。 [场景上下文](../../apps/api/src/modules/context-builder/context-builder.service.ts#L394) · [项目进度](../development/project-progress-and-plan-2026-12-03.md) |
| 成稿 | 场景正文可装配为章节版本，章节可人工修改和激活。 | 全书阅读和导出尚未形成闭环。可先做当前正式章节版本的 TXT/Markdown，显示缺稿，确定作者以哪个版本交稿。 [章节装配](../../apps/api/src/modules/chapters/chapters.service.ts#L209) · [任务排期](../development/project-progress-and-plan-2026-12-03.md) |

场景拆分、草稿审阅和推理记录在市场中都有先例。本项目值得验证的组合是，**作者能审核本场改动、找回生成依据，并用采纳后的正文交接到下一场**。这三个动作串起来，才能体现已有架构对写作的价值。

## 二、最值得吸收的做法

1. **用上一场实际发生的事驱动下一场。** 先接最近有效的交接，跨章时补上一章确认摘要，必要时带有界的前文片段。用现有交接字段表达「发生了什么、读者知道什么、下一场必须接住什么」。先让这三个问题在一次章末到章首的生成中可查。 [NovelGenerator 场景流水线](https://github.com/KazKozDev/NovelGenerator/blob/aa5d7b5303a32439535ed85219efca35579c9845/utils/novel/v2/pipeline.ts) · [Sudowrite 跨章接续](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/chapter-continuity/4KL8gFeLZQ6GSBjDWtSbV6)
2. **让本场涉及的人物和地点先进模型。** 用 `povCharacterId`、`primaryLocationId` 和现有场景计划作为确定来源，接着再用资产名称或别名匹配补充。先分配给本场目标和前情，余量再给全书重点资产。预览写清「资料来源及入选原因」，区分已确认的信息与作者选用的参考草稿。 [Novelcrafter Codex](https://www.novelcrafter.com/features/codex) · [NovelAI Lorebook](https://docs.novelai.net/en/text/lorebook/) · [本项目上下文](../../apps/api/src/modules/context-builder/context-builder.service.ts#L403)
3. **把 AI 修订带回正文。** 先给场景草稿加原文/建议差异，必要时再支持选段改写。应用时生成新版本，并校验草稿所依据的正文版本。期间正文已变更时提示作者重新生成或合并，避免按旧选区覆盖新文。 [OpenFic 差异预览](https://github.com/syrizelink/OpenFic/blob/e2b7c4b0aa9b5183365a39307fa323bcb31172a3/backend/app/agent_runtime/tools/impls/chapter/diff_preview.py) · [Sudowrite Quick Edit](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/quick-edit/2asL35fds36oHAFJN7bYzz) · [本项目场景版本应用](../../apps/api/src/modules/ai-drafts/ai-drafts.service.ts#L268)
4. **按写作位置读状态，让审稿能指回原文。** 测试回写旧章时，模型只能拿到当时生效的角色状态和信息。正文版本变更后，旧摘要、交接和证据应能标明来源是否仍适用。先在测试小说验收一条人物状态或伏笔，再判断是否需要完整的时间线和长期记忆。 [Pagekin 修订上下文](https://github.com/EthanYoQ/Pagekin/blob/29ea5c0d798324184fae8ae30494e028967eb40f/electron/services/review-revision-context.ts) · [oh-story 状态卡](https://github.com/zenstory-ai/oh-story-claudecode/blob/7f2eb1c11d61bc23c2ded5d2ee6ebf00dccb2cdf/README.md) · [ainovel-cli 审稿与状态](https://github.com/voocel/ainovel-cli/blob/25bd75ccf9a413c86d8ee853a6406ff7914d7b51/README.md)

## 三、过度设计与改造点

| 判断 | 代码依据和影响 | 建议 |
| --- | --- | --- |
| **已确认的启动负担：Redis** | `start:dev` 默认启动并等待 Redis，未就绪会阻断启动。API 已声明 BullMQ 和 ioredis 依赖，当前没有启用队列执行。 | 将 Redis 变成队列功能的可选启动项，A4 按既有计划先接非流式模型调用和持久化任务。明确请求断开或进程退出后的任务查询和恢复语义，按实际需要决定何时启用队列。 [启动脚本](../../scripts/dev.sh#L85) · [API 依赖](../../apps/api/package.json#L16) · [生成排期](../development/next-development-plan-2026-12-03.md) |
| **已确认的读取放大：全书侧栏进度** | 全章进度为每章请求章节详情和场景列表，再为各场请求详情。章节详情还读取版本历史和摘要。仅该进度路径就约为 `2 × 章节数 + 场景数` 次客户端请求，100 章、300 场约 500 次，属于静态调用估算。调研时看到进行中的前端改动已加入限流和过期取消，请求规模仍随全书内容增长。 | 优先试「侧栏只取章节基础状态，当前章加载详情」。如果写作确实需要同时查看全书计数，再加一个窄聚合读取。用样本书记录进度路径请求数、传输量和首次可编辑时间，按数据决定 C1 的范围。 [工作台读取](../../apps/web/src/features/chapters/hooks/useChapterWorkspaceReads.ts) · [场景逐条读取](../../apps/web/src/features/chapters/sceneResourceOperations.ts) · [章节详情查询](../../apps/api/src/modules/chapters/chapters.service.ts#L347) |
| **已确认的连续性缺口：跨章和过期前情** | 场景构建只取同一章前序场景，并把最近一份可得交接同时附在交接列表和独立字段。确认摘要/交接的查询按场景和创建时间取记录，未与该场当前正文版本联动。资产最多按 8 个类别各取 12 条，`length / 4` 用于估算，当前构建中没有预算裁剪。 | 第一版优先处理跨章首场和旧稿替换两个用例。标记已绑定旧版本或未绑定版本的前情，明确降级规则。去掉交接重复；本场必需资料优先，并把预览来源与冻结输入对齐。 [上下文组装与估算](../../apps/api/src/modules/context-builder/context-builder.service.ts#L394) · [资产上限](../../apps/api/src/modules/context-builder/context-builder.service.ts#L529) |
| **待试写的操作负担：摘要、交接和记忆分开维护** | 章节工作台把计划、正文、摘要、交接都暴露为可编辑资源。模组各有职责，但若日常每写一场都要求作者补齐并逐项确认，流程可能出现重复劳动。实际操作成本尚未测量。 | 完成正文后先提供一处章内审阅，展示摘要和待接续信息；用户明确采纳后各自按现有业务语义保存。缺少非必要字段时允许继续写，并在试写中记录打断次数。 [章节工作台职责](../modules/chapter-writing-workspace.md) · [项目交互原则](../../AGENT.md) |
| **待解的版本权威问题：场景正文与章级正文** | 装配功能从各场当前版本复制正文生成章节版本。章节也能独立编辑并激活。装配产物当前没有记录各来源场景版本的结构化关系。作者可能在章级改了某段，之后重新装配得到场景端的旧内容。当前是代码推演，未做浏览器复现。 | 先约定「当前章节版本用于阅读和导出」「重新装配前提示章级修改并保留过去版本」，在第二轮真实编辑时验证来源追踪是否需要增补。 [装配实现](../../apps/api/src/modules/chapters/chapters.service.ts#L209) · [既有范围](../modules/chapter-writing-workspace.md) |
| **暂缓扩展：重复的记忆和编排边界** | 当前 Prisma schema 有 51 个 `model`，其中包含实际业务模型，也有 `Fact`、`KnowledgeChunk` 等未接写作主链的结构。路线又规划 `MemoryRecord / EvidenceRef`。数量只描述范围，重叠读写路径才会带来维护负担。 | 到 D1 用一条「正文事实带证据再用于下一章」走通输入、确认、读取和失效，确定 `Fact` 与 `MemoryRecord` 谁是正式事实来源。保留必要边界，暂缓为此同步建设图谱、向量检索、DAG 和多 Agent。 [Prisma schema](../../apps/api/prisma/schema.prisma) · [D1 排期](../development/project-progress-and-plan-2026-12-03.md) · [ADR 0006](../adr/0006-full-boundaries-incremental-implementation.md) |

另一个需要明确的契约是计划的「正式」和「当前」。现有场景输入可读到未归档的当前 `ScenePlan`，也可能回退到未确认的 `ChapterPlan` 或 `ScenePlan`。这类工作计划与 `GeneratedDraft` 是不同对象。建议 A2＋A3 明确把它们标成作者工作计划参考，对正式资产和摘要继续执行确认规则。这样来源预览和 Prompt 可以准确表达每条输入的含义。 [计划选择逻辑](../../apps/api/src/modules/context-builder/context-builder.service.ts#L492) · [A2＋A3 设计输入](../development/next-development-plan-2026-12-03.md)

**建议保留三条地基。** 用户确认才应用草稿，正文应用保留版本，生成冻结实际模型输入并记录尝试。它们分别对应作者的采纳、回滚和追溯。已做的实现可直接复用在本次场景流程，功能扩展按真实写作需求触发。 [草稿规则](../../AGENT.md) · [A1 交付](../development/generation-traceability-delivery-2026-12-03.md)

## 四、建议的开发顺序和验收

| 批次 | 范围 | 验收 |
| --- | --- | --- |
| **1 · A2＋A3** | 默认场景计划 Prompt、实际输入冻结、场景资料的最小分层。优先复用现有结构，在试写样本验证跨章边界与未确认工作计划。 | 从场景查到实际 messages、用途、来源和版本。在跨章首场能看到上一章有效摘要或明确缺失。缺失、过期和作者明确选用的参考各有可识别结果。 |
| **2 · A4＋A5＋B1** | 先接场景计划，再接正文。用任务查询、现有草稿审阅和已有版本应用完成非流式闭环；作者端入口的具体交互按项目规则确认。 | 在章节内生成、审阅、反馈重生成并应用。失败可查，重复提交不多写版本，生成或反馈失败时原文和原草稿可用。 |
| **3 · B2 与试写改造** | 在现有摘要和交接上接 AI 候选，集中作者审核。根据记录决定先做正文差异、侧栏轻量读取或 TXT/Markdown 导出。 | 写到第二章可接住情节。改旧场后，下场生成可解释前情是否仍有效。记录从动笔到采用正文所需时间、离开编辑区次数、处理的候选数和是否需补上下文。 |
| **4 · 按问题推进 C1、D1、E、F** | 用试写暴露的重复读取决定聚合范围，用早期伏笔或时序矛盾决定记忆需求，用等待与恢复问题评估 SSE 和队列。 | 每项先给出一个可复验的当前失败或操作成本，再验证变化，例如旧章修订后正确读取该章当时的人物状态。 |

建议用一本小型中文测试小说，至少两章、每章至少两场。安排四个用例：同章接场、跨章开场、重写旧场、保护尚未揭示的秘密。测请求数量时另用 100 章、300 场的合成书。对比上下文规则时固定模型、Prompt 版本与试写指令，记录漏用的关键事实、剧透、作者接受或返工原因、耗时和可得的 token 用量。首轮只建立基线，第二轮拿实际差值决定继续做哪些改造。

当前仍有未提交的前端审查改动，涉及限流和取消行为。上述实现状态以 `be9b8c1` 为准，进行中的读取改动单独注明。技术判断来自源码走读和公开资料，本轮没有启动外部产品、调用真实模型、跑性能压测或改动业务代码。具体 UI 交互和正式排期待后续确认，现有路线可从 A2＋A3 直接继续。 [既有开发计划](../development/next-development-plan-2026-12-03.md)

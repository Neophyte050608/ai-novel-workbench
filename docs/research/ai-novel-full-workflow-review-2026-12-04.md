# AI 全流程创作与下一步业务建议

调研日期为 2026-12-04，项目代码基线为 `8b14e35`。本轮依据用户明确的目标重新判断开发顺序。AI 应能从故事想法走到设定、规划、正文、审稿和接续，作者可以在过程中审核、编辑、采用和给出反馈。已建的手动入口为这些业务提供基础，也服务作者自己的修改和创作。

## 结论与原调研的关系

建议下一项交付为“把新书方案发展为可用于规划的故事准备”，覆盖核心人物、关系、关键地点与影响剧情的设定，随后进入故事和章节规划。当前新书方案已有主角简述、世界观摘要和故事雏形，后续要把这些内容发展为能被规划与写作持续使用的创作资料。

[原调研](ai-novel-competitive-review-2026-12-04.md) 建议先打通场景计划和正文，能较快利用已有场景写作能力。以作者主要靠 AI 完成全流程为目标，直接从已有章景进入会让作者仍需手工准备人物、舞台和章节。下一步应向前补齐这段准备，保留原调研关于场景审阅、版本和接续的后续安排。

## 核实的外部流程

| 产品 | 资料核实结果 | 对本项目下一步的启发 |
| --- | --- | --- |
| Sudowrite | 官方说明可从故事梗概生成全部主要角色。人物和世界设定影响大纲、场景和正文。大纲可整体或逐章生成，场景列表可根据章节摘要生成。世界设定可按需要补充。 | 从故事方案展开人物和舞台，再把它们用于规划和写作。同时支持逐项补充与局部修改。 |
| Pagekin | 开书架构包含故事前提、角色名单、世界观和情节大纲，每节可由 AI 生成。确认后进入章节蓝图。蓝图生成也可提出新人物与关系建议，由作者选择新建、对应已有角色或不采用。 | 早期准备和写作中的增补共同构成流程，审核需要保留故事与人物之间的联系。 |
| MuMuAINovel | 固定版本的开书向导源码包含世界构建、职业体系、角色和大纲。角色生成会读世界资料及已经生成的角色，构建关系与组织。大纲生成会读取角色。 | 设定资料参与后续剧情规划。其职业体系是该产品的具体安排，本项目可按题材需要决定。 |
| NovelGenerator | 固定版本的设计 Prompt 从前提提炼要求，选择足以支撑故事的人物，定义行动和后果，再安排结局和章节。设计包含人物、世界规则、因果事件及章节图。后续写作读取该设计和动态状态。 | AI 可共同构思人物与剧情，准备工作的成果应直接服务后续写作。其自动推进方式与本项目的作者审阅方式需按各自产品目标设计。 |
| Novelcrafter | 官方 Codex 页面展示人物、地点等条目的关联、自动提及识别和演变，并支持 AI 补充设定及人物访谈。 | 资料生成之后要在规划和正文中实际被使用，并支持随着创作继续发展。 |

Sudowrite 的关系与步骤来自官方帮助文档。其他三个创作流程分别核对了固定版本的项目说明或源码。Novelcrafter 只用于核实资料与写作的结合方式。[Sudowrite Story Bible](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/what-is-story-bible/jmWepHcQdJetNrE991fjJC) · [Characters](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/characters/a7tdE1ZB8KvAwMD3Mopwpd) · [Worldbuilding](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/worldbuilding/uc5NfWSz4x8Wm3S19LZeo8) · [Outline](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/outline/3owKyHXUm1bCdp41b2Npjk) · [Scenes & Draft](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/scenes--draft/49p5MTVxTKkVFEC5rVUzpY)

[Pagekin 开书与蓝图流程](https://github.com/EthanYoQ/Pagekin/blob/29ea5c0d798324184fae8ae30494e028967eb40f/README.md) · [MuMuAINovel 向导源码](https://github.com/xiamuceer-j/MuMuAINovel/blob/81bcdeaecd8b2379b9e45f37f4b3e187edb3b18e/backend/app/api/wizard_stream.py) · [NovelGenerator 设计 Prompt](https://github.com/KazKozDev/NovelGenerator/blob/aa5d7b5303a32439535ed85219efca35579c9845/prompts/P01_BOOK_DESIGN.md) · [写作流程](https://github.com/KazKozDev/NovelGenerator/blob/aa5d7b5303a32439535ed85219efca35579c9845/utils/novel/v2/pipeline.ts) · [Novelcrafter Codex](https://www.novelcrafter.com/features/codex)

## 本项目的实际起点

当前 AI 创作入口覆盖新书构思、已有小说卷宗修订和主线重构，结果可审阅，生成可追溯。人物、地点和关系等已有手动维护入口，尚未形成对应的 AI 生成和审核应用流程。卷章和场景也主要由作者添加，场景上下文和内部生成追溯已提供部分基础。[项目档案生成](../../apps/api/src/modules/generation/project-profile-draft-generation.service.ts) · [生成入口](../../apps/api/src/modules/generation/generation.controller.ts) · [人物入口](../../apps/api/src/modules/characters/characters.controller.ts) · [地点入口](../../apps/api/src/modules/locations/locations.controller.ts) · [草稿应用](../../apps/api/src/modules/ai-drafts/ai-drafts.service.ts)

## 下一项业务任务

**作者从已采用的新书方案出发，让 AI 构思主要人物、关系和关键舞台，并审阅为后续规划使用的故事准备。**

人物需要回答在故事中的作用、想要什么、为什么采取行动、与其他人有什么冲突或合作。地点需要回答哪些情节会发生在这里，环境如何影响行动。势力、规则、能力和道具按故事需要提出，例如一场政治争夺需要利益集团，一部日常小说可能主要需要人物关系和几个生活场所。方案同时给出开篇冲突建议，说明这些人物与舞台怎样产生行动。

作者可以保留自己已有的资料，要求 AI 补充缺口、提出替代方案或细化指定部分。新方案要让作者看得懂人物与舞台为何需要一起出现。采用后，后续故事规划能够使用这些资料。若只采用部分建议，相关人物与地点的引用也应有清楚的去向。

验收从一个刚创建、只有小说方案的项目开始。作者提出准备要求，经 AI 生成和审核得到一组人物、关系、舞台和开篇冲突建议。检查开篇建议是否使用这些人物、关系和舞台，是否遵守作者已经确定的故事方向。再修改一个人物动机，观察重新生成的建议能否体现这一变化。后续章节规划另行交付，并验证它实际使用作者采用的资料。

## 全流程的业务顺序

| 阶段 | AI 提供的创作成果 | 作者主要动作 |
| --- | --- | --- |
| 构思小说 | 故事方向、主角简述、世界观和主线雏形 | 选方向、调整、采用，当前已有 |
| 准备故事 | 核心人物、关系、关键舞台和必要设定 | 审阅人物与舞台，指定修改，建议下一项 |
| 规划故事 | 主要转折、分卷或篇章安排、章节目标 | 审阅走向，调整节奏与范围 |
| 展开章节 | 本章场景安排和每场写作计划 | 调整场景、选定当前要写的一场 |
| 写作与接续 | 正文候选、摘要与交接、后续情节建议 | 编辑、采用正文，确认后续使用的事实 |
| 修订与完成 | 审稿意见、修订候选、前情更新和成稿 | 决定修改，检查全书并完成作品 |

这是一条建议的默认顺序。人物、舞台和剧情在构思中相互影响，规划和写作也会提出新增或修订资料。AI 全流程的业务验收应检查从一个故事想法到下一阶段的成果能否连续使用，作者是否仍被迫手工补齐中间步骤。

## 调研范围

本轮读取公开文档和源码，核实功能及业务关系。没有在各产品中使用同一个模型和故事实测，也没有比较生成质量或长篇完成效果。上述开发顺序是结合项目目标作出的建议，公开产品流程提供参考。原调研保留原有结论，本补充记录说明了改变优先级的依据。

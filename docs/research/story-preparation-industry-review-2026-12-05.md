# 故事准备与生成质量的业内实践调研

调研日期为 2026-12-05。围绕《拾星纪》出现的主角遗漏、人物关系分类失效、人物地点字段缺失，以及写作中怎样继续补充资料展开。公开官方文档与固定版本源码为本轮依据。

## 建议的开发方向

优先完善故事准备中的已有角色建档、标准关系、字段补全和质量检查，再把同一套待审资料机制用于规划与正文。首次准备先核对卷宗已确定的人物，数量设置明确核心角色与额外新增角色的分配。

对《拾星纪》，砾应被识别为待建档主角，小七与昴宿七号应作为同一个核心角色的不同称呼。已采用的五位配角保留，通过补建核心角色、补字段和整理关系修复现有资料。

## 样本与证据范围

| 样本 | 选择依据 | 本次核实方式 |
| --- | --- | --- |
| Sudowrite | 商业小说创作产品，官方 Story Bible 文档覆盖人物与世界设定生成 | 2026-12-05 读取官方 Characters、Worldbuilding 文档 |
| Novelcrafter | 商业小说工作台，Codex 覆盖结构化资料、别名提及与时间演变 | 2026-12-05 读取官方 Codex 功能页 |
| MuMuAINovel | GitHub 页面显示 3,388 stars，中文小说全流程开源工作台 | 固定提交 `81bcdeaecd8b2379b9e45f37f4b3e187edb3b18e` 的向导、Prompt 与关系模型，公开页面同日复核 |
| Pagekin | GitHub 页面显示 3,058 stars，中文小说创作工作台 | 固定提交 `29ea5c0d798324184fae8ae30494e028967eb40f` 的人物提议、名册解析与审批源码。当前提交 `d682b292d76d9bbf9ac9dd153d760ec482a7402d` 的对应三份核心文件另行复核 |
| NovelGenerator | GitHub 页面显示 161 stars，作为生成校验机制的补充样本 | 固定提交 `aa5d7b5303a32439535ed85219efca35579c9845` 的书籍设计 Prompt 与校验源码 |

星数来自抓取时的公开项目页面，用于说明样本规模。商业产品用户量未核实。GitHub API 本轮触发限流，改从公开页面与固定版本源码获取资料。样本按与问题的相关性选择，未做全市场排名，也未使用同一模型进行跨产品生成质量实测。

[MuMuAINovel](https://github.com/xiamuceer-j/MuMuAINovel) · [Pagekin](https://github.com/EthanYoQ/Pagekin) · [NovelGenerator](https://github.com/KazKozDev/NovelGenerator)

## 主角与已有角色怎样进入档案

### Sudowrite

官方文档明确说明，Generate All Characters 根据 Synopsis 生成人物，简介中明确点名的角色自动包含。简介中的角色较少时，模型可以额外提出人物。也支持独立 Generate Character，作者可以要求为已有主角补导师、对手，或把已有人物笔记展开成完整卡片。

这个流程把已有故事中的角色和额外构思都纳入人物准备。对我们最直接的参考是覆盖已经确定的砾和小七，再补充剧情需要的角色。

[Characters 官方文档](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/characters/a7tdE1ZB8KvAwMD3Mopwpd)

### MuMuAINovel

开书向导首批明确要求一个主角，数量为一时只生成主角，数量大于一时包含一个主角及核心配角。后续批次读取已经生成的角色，继续补充配角、反派与互动。

它能提供“首批先有主角”的业务参考。但首批数量要求本身不能证明所有卷宗中已有姓名都得到保留，也不能代替针对既定主角的身份核对。

[向导批次要求](https://github.com/xiamuceer-j/MuMuAINovel/blob/81bcdeaecd8b2379b9e45f37f4b3e187edb3b18e/backend/app/api/wizard_stream.py#L713) · [人物 Prompt](https://github.com/xiamuceer-j/MuMuAINovel/blob/81bcdeaecd8b2379b9e45f37f4b3e187edb3b18e/backend/app/services/prompt_service.py#L198)

### Pagekin

人物生成先有身份名册，每项包含稳定标识、姓名、定位、叙事职责和关系。名册解析要求至少有一个主角，关系端点必须闭合。详情生成后核对姓名、定位与名册的一致性，还核对名册中每个角色都有对应详情。

规划材料提取单独要求只提取明确出现的人物，禁止在提取过程中虚构角色。我们可据此把“从卷宗识别角色”和“展开角色档案”分成内部步骤，作者仍可通过一次业务操作完成。

[名册及详情校验](https://github.com/EthanYoQ/Pagekin/blob/d682b292d76d9bbf9ac9dd153d760ec482a7402d/src/shared/character-proposal-parser.ts) · [规划材料提取 Prompt](https://github.com/EthanYoQ/Pagekin/blob/29ea5c0d798324184fae8ae30494e028967eb40f/src/shared/planning-material-prompts.ts)

### NovelGenerator

书籍设计 Prompt 要求保留前提中点名的人物，声明前提中的姓名与确定事实。代码另有姓名、既定事实遗漏检查。具体实现用声明、文本提取和内容匹配寻找缺口，部分检查范围覆盖整个设计，不能视为“每个姓名都已经建立角色档案”的严格证明。

可参考的是生成结果接受业务覆盖检查。我们应针对角色目录逐项核对人物候选，避免仅因为简介还出现砾这个字就认为主角建档完成。

[设计要求](https://github.com/KazKozDev/NovelGenerator/blob/aa5d7b5303a32439535ed85219efca35579c9845/prompts/P01_BOOK_DESIGN.md#L24) · [遗漏检查](https://github.com/KazKozDev/NovelGenerator/blob/aa5d7b5303a32439535ed85219efca35579c9845/utils/novel/v2/designer.ts#L20)

## 关系分类怎样保持可用

MuMuAINovel 设置独立关系类型表，类型包含 family、social、professional、hostile 分类、名称和反向名称。具体关系保存类型 ID、自由关系名称、说明、状态及故事时间。预设中有亲属、朋友、师徒、同事、合作伙伴、敌人、竞争对手等类型。

其向导把 AI 返回的名称与预设精确匹配，匹配失败时仍能保存自由名称。因此这种实现也可能留下未分类的 AI 关系。我们需要在生成解析与采用时校验标准类型，而不仅是在界面提供选项。

[关系类型预设](https://github.com/xiamuceer-j/MuMuAINovel/blob/81bcdeaecd8b2379b9e45f37f4b3e187edb3b18e/backend/app/init_relationship_types.py#L15) · [关系数据模型](https://github.com/xiamuceer-j/MuMuAINovel/blob/81bcdeaecd8b2379b9e45f37f4b3e187edb3b18e/backend/app/models/relationship.py#L8) · [向导关系保存](https://github.com/xiamuceer-j/MuMuAINovel/blob/81bcdeaecd8b2379b9e45f37f4b3e187edb3b18e/backend/app/api/wizard_stream.py#L1105)

Pagekin 的人物提议关系字段仍是自由 relation 文本，本轮核实的源码没有展示统一关系分类约束。Novelcrafter 官方展示标准标签、下拉字段及对象引用，也说明关系可随时间变化，但本轮页面未证明存在固定的内置人物关系词表。

这些样本说明资料可以兼顾结构化分类和自由表达，分类词表需要结合我们的筛选业务确定。

[Pagekin 人物提议结构](https://github.com/EthanYoQ/Pagekin/blob/d682b292d76d9bbf9ac9dd153d760ec482a7402d/src/shared/character-proposal.ts) · [Novelcrafter Codex](https://www.novelcrafter.com/features/codex)

建议我们采用标准类型、具体标签、说明和有效时间。第一轮沿用已有常用类型，补充雇佣、交易、监护等实际需要的分类，前后端和 AI 共享同一词表。

- “老主顾与运货人”可归为交易，保留具体标签与运输天线的说明。
- “旧日同伴与决裂的宿敌”可记录曾经的同伴及当前敌对，在确有时间依据时分别表达。
- “雇主与仇人”可产生雇佣与敌对两条关系，按标准类型筛选。两种关系各自带说明，AI 输出需核对依据。
- 旧自由文本先产生分类建议，经作者审阅再保存。无法确定的保留为其他，显示未分类状态。

## 字段完整度与缺失字段怎样处理

Sudowrite 人物卡片有默认 traits，例如代称、群组、其他名字、性格、背景、外貌和对话风格。可修改默认模板，按人物类型配置字段。新角色按模板生成，既有角色添加新字段后可以逐字段 Generate 或 Rewrite。世界设定也按 Setting、Clue、Item 等不同模板组织资料，并能逐字段补充。

我们应以相同的业务字段契约驱动 Prompt、校验、预览和采用。缺失核心字段时提供补全动作，条件字段允许待定或不适用，状态用独立元数据表达，数值与对象字段保持正常数据类型。已有资料补缺字段只作用于选定字段，保留原有内容。

[人物模板及逐字段生成](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/characters/a7tdE1ZB8KvAwMD3Mopwpd) · [世界设定模板](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/worldbuilding/uc5NfWSz4x8Wm3S19LZeo8)

Pagekin 详情校验要求明确的静态字段，并把 currentState 作为单独结构，带对应章节位置。Novelcrafter 的 Progressions 表达时间上的资料变化，官方页面同时列出手动 progressions。由此建议人物的固定设定与阶段状态分别维护，生成初始人物时以故事开篇为参考，避免把人物弧的结局变化写成当前状态。

[Pagekin 详情与阶段字段](https://github.com/EthanYoQ/Pagekin/blob/d682b292d76d9bbf9ac9dd153d760ec482a7402d/src/shared/character-proposal-parser.ts) · [Novelcrafter 时间演变](https://www.novelcrafter.com/features/codex)

## 后续写作怎样持续补人物

Pagekin 人物提议支持故事架构、规划材料、目录、导入和定稿生成等来源。作者可新建、映射已有角色或暂不处理，关系只能采用当前选择所支持的端点。它还保存别名与来源、章节有效范围，并检查来源材料是否变化。

Novelcrafter 自动识别正文中已有 Codex 条目的姓名、别名、昵称，并追踪提及位置。自动提及链接本身不能证明产品会自动创建新的正式人物。因此我们应分别支持已有角色提及关联与新角色建档建议。

[Pagekin 提议来源与选择](https://github.com/EthanYoQ/Pagekin/blob/d682b292d76d9bbf9ac9dd153d760ec482a7402d/src/shared/character-proposal.ts) · [作者采用与身份对应](https://github.com/EthanYoQ/Pagekin/blob/d682b292d76d9bbf9ac9dd153d760ec482a7402d/electron/services/character-proposal-service.ts) · [Novelcrafter 别名提及](https://www.novelcrafter.com/features/codex)

建议规划与正文中的新人物先进入待审，携带姓名、角色作用、来源章节、原文依据及可能对应的已有角色。采用正文时一起展示新增资料，作者可批量采用或映射。未采用的正文候选也保留与其资料建议的关联，后续参考身份明确。

新增资料未确认时，以候选身份参与当前写作链。确认后进入后续正式上下文。正文中的单次路人称呼可以只记录提及，反复出现或对情节有影响时再建议建立完整档案。

## 对本项目的业务方案

### 数量与入口

人物准备保留统一页面，提供“根据故事建立角色”和“新增人物”。

“根据故事建立角色”先展示识别到的主角、核心同行者和其他点名角色。已有角色名字与身份先有依据，展开档案时再补充性格、动机等内容。砾与小七在首次准备中默认选中，已有档案与待审候选可对应。

首次参考数量仍可为 5，但页面明确显示名额分配，例如“已有故事角色 2 个，本次额外构思 3 个，共生成 5 份档案”。作者可以调整本轮已有角色选择和新增数量。数量较小优先主角；未纳入本轮的角色继续显示待建档。核心角色超过参考数量时提示并允许扩大范围或分批处理。

日常“新增人物”只计算额外新增数，快捷入口默认 1。已有主角缺档案时，页面持续显示缺口并提供建立动作，避免已有五位配角使准备状态看起来齐备。

这套数量规则属于基于本项目作出的建议，外部样本没有提供统一的“5 个角色”行业标准。

### 上下文规则

每次调用包含作者本次要求、明确角色目录、已确认身份、所选候选、相关关系与世界约束。既定事实与本次可构思部分分别标明，简介里点名的角色作为建档依据，重复判断使用档案与候选身份。

结果逐项核对角色目录，检查姓名和别名对应、核心字段、关系标准类型、有效端点、数量及已定事实冲突。结构化检查可以确定缺字段、非法类型和遗漏目录项，语义矛盾需要模型复查与作者审阅。

数量大时可在内部按名册分批展开，每批读取已完成候选并保持同轮标识。作者通过一轮构思进入统一审阅。

### 开发任务

| 顺序 | 业务任务 | 交付给作者的结果 |
| --- | --- | --- |
| 1 | 故事角色识别与建档 | 主角、核心同行者和别名进入目录，按已知身份生成档案，缺口持续可见 |
| 2 | 关系分类与旧资料整理 | 可重复使用的关系筛选，独立具体标签与说明，旧关系可审阅分类 |
| 3 | 人物地点字段补全 | 默认字段范围一致，缺字段有原因与补全动作，已有字段有审阅保护 |
| 4 | 生成完整度与一致性审阅 | 展示角色遗漏、字段缺失、身份冲突、悬空关系及修复建议 |
| 5 | 规划正文中的资料增补 | 新人物、新地点、新关系随创作结果进入待审，附首次出现位置并可映射已有资料 |

第一轮以《拾星纪》验收，补建砾、小七，整理七条已有关系，补五个人物和三个地点的缺失字段。后续测试应覆盖非人主角、双主角、数量为 1、已有部分配角、别名重名、未知状态、历史关系、部分采用，以及新角色随正文出现。

## 调研的验证边界

本轮核实公开产品流程、源码结构和校验方式，未跨产品实测文风、人物鲜活程度或长篇完成质量。商业文档中的功能说明与代码实现证据分别使用。建议中的标准词表、数量分配与资料采用流程仍需结合我们的业务确认。

此前本项目的具体缺口见 [故事准备质量审查](../development/story-preparation-quality-review-2026-12-05.md)。

# 故事准备 Prompt

当前版本为 `novel.generateStoryEntities.v2.2.0`，源码位于 `apps/api/src/modules/prompts/story-entity.prompts.ts`。

业务动作包含故事角色识别、根据目录建档、新增资料、补全缺失字段、整理旧关系分类及从创作材料提取。人物定位、关系类型和完整字段由 `packages/shared-types/src/story-preparation.ts` 统一定义。核心字段有内容，条件字段缺少依据时以 `fieldStatus` 记录待定或不适用原因。完整建档保持目录姓名、别名和定位，材料提取保留逐字证据。

补全仅输出目标缺失字段和 `targetId`。若模型回传原姓名，校验一致后忽略定位字段。已有内容的改写会使结果校验失败。数量不足、角色遗漏、身份冲突、悬空关系和自由文本关系类型均在发布前校验。

输入为 Context Builder 结构化资料。`request.kind` 选择人物或地点，`request.count` 指定数量，`request.instruction` 提供作者要求。`confirmed` 包含已确认资料，`existingNames` 提供名称目录，显式选择的草稿带 `candidate` 标记。

反馈调整增加 `adjustmentSources` 和 `request.feedback`，使用作者编辑后的内容，保持人物 key 与关系引用一致。整轮反馈与单卡片重点调整共用本版本，单卡片重点调整会携带当前轮次的待审内容，保证关系引用连续。

`identityRequirements` 保留故事角色的姓名、别名、定位及 key，按意见调整也要满足这些身份约束。人物全部采用后，仅调整关系允许 `count` 为 0。提取关系需要独立的逐字证据，并对应两端人物。

输出为一个 JSON 对象，包含 `characters`、`locations`、`relationships` 数组。人物和地点模式分别读取对应数组，人物模式额外读取关系。人物 key 在本轮唯一，引用已有角色时使用其 ID。

解析器过滤领域外字段，校验姓名和字符串字段、重要度 0 到 10、地点别名数组和关系方向。关系两端必须存在于本轮人物或已确认名称目录中。原始模型输出保存在 attempt，作者后续编辑只影响草稿。

PromptVersion 保存固定 system 和 user 模板，PromptRender 保存每次实际渲染和请求 hash。上下文变化产生新的 render，模板内容变化需提升版本。

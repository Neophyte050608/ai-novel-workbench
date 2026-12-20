# 故事准备 Prompt

当前版本为 `novel.generateStoryEntities.v2.3.1`，源码位于 `apps/api/src/modules/prompts/story-entity.prompts.ts`。

业务动作包含故事角色识别、根据目录建档、新增资料、补全缺失字段、整理旧关系分类及从创作材料提取。人物定位、关系类型和完整字段由 `packages/shared-types/src/story-preparation.ts` 统一定义。核心字段有内容，条件字段缺少依据时以 `fieldStatus` 记录待定或不适用原因。完整建档保持目录姓名、别名和定位，材料提取保留逐字证据。

补全仅输出目标缺失字段和 `targetId`。若模型回传原姓名，校验一致后忽略定位字段。已有内容的改写会使结果校验失败。数量不足、角色遗漏、身份冲突、悬空关系和自由文本关系类型均在发布前校验。

输入为 Context Builder 结构化资料。`request.kind` 选择人物或地点，`request.count` 指定数量，`request.instruction` 提供作者要求。`confirmed` 包含已确认资料，`existingNames` 提供名称目录，显式选择的草稿带 `candidate` 标记。

反馈调整增加 `adjustmentSources` 和 `request.feedback`，使用作者编辑后的内容，保持人物 key 与关系引用一致。整轮反馈与单卡片重点调整共用本版本，单卡片重点调整会携带当前轮次的待审内容，保证关系引用连续。

`identityRequirements` 保留故事角色的姓名、别名、定位及 key，按意见调整也要满足这些身份约束。人物全部采用后，仅调整关系允许 `count` 为 0。提取关系需要独立的逐字证据，并对应两端人物。

输出为一个 JSON 对象，包含 `characters`、`locations`、`relationships` 数组。人物和地点模式分别读取对应数组，人物模式额外读取关系。人物 key 在本轮唯一，引用已有角色时使用其 ID。

解析器过滤领域外字段，校验姓名和字符串字段、重要度 0 到 10、地点别名数组和关系方向。关系两端必须存在于本轮人物或已确认名称目录中。原始模型输出保存在 attempt，作者后续编辑只影响草稿。

PromptVersion 保存固定 system 和 user 模板，PromptRender 保存每次实际渲染和请求 hash。上下文变化产生新的 render，模板内容变化需提升版本。

## 五类世界资产契约

人物、地点沿用 v2.2.0 的全部 system 和 user 消息文本。其余五类按 `storyEntityRegistry` 渲染单类别 system；字段、必填文字、数值与数组约束均来自注册表。五类仅支持 `add / complete / extract`，不支持人物的角色识别、目录建档或关系分类。

| request.kind | purpose | 唯一 JSON 数组键 | 草稿 targetType | 补全 sourceRef | 身份字段 |
| --- | --- | --- | --- | --- | --- |
| factions | generate_factions | factions | story_faction | faction | name |
| species | generate_species | species | story_species | species | name |
| world_rules | generate_world_rules | worldRules | story_world_rule | world_rule | title |
| abilities | generate_abilities | abilities | story_ability | ability | name |
| story_items | generate_story_items | storyItems | story_item | story_item | name |

输入使用 C2 的 `existingNames[spec.payloadKey]`、`completionTargets`、`sourceMaterial` 与作者反馈。WorldRule 的实体身份为 `title`，没有 `name`、`aliases` 或 `fieldStatus` 模型列；目录以 `name` 映射标题，仅供查重。

`add` 输出完整资料，数量严格等于 `request.count`。`complete` 按真实 `completionTargets` 数量覆盖唯一 `targetId`，仅输出 `missingFields` 允许的字段；若回传已填写身份，必须与当前身份完全相同且不会写入补丁。未知字段、其他类别、超范围字段和伪造目标均在发布前拒绝。补全 metadata 保留 `targetId`、真实 ISO `baselineUpdatedAt` 和 `fieldKeys`，应用仍检查项目、目标可用性、基线和范围。

`extract` 允许显式空数组，最多十项；缺少数组键、错误类型和无效结果不会伪装成成功空结果。每项 `evidence` 必须逐字包含在当前 `sourceMaterial.content` 中，并命中本项名称或合法别名；WorldRule 命中标题。新增与提取同时检查批内和完整目录的名称、别名冲突。证据与不含正文的材料身份保留在草稿 metadata，证据也可在 payload 中审阅；应用时再次核对材料版本和更新时间。原始输出保存在 attempt。

必填文字有明确内容；数值字段为 0–10 整数；数组字段为字符串数组并归并空白和重复别名。可选文字缺乏依据时明确返回 `null`，以 `fieldStatus` 提供 `undetermined / not_applicable` 和理由，不能用待定状态代替必填、数值或数组字段。补全的状态只能对应允许范围内显式返回的 null 字段。

例如：

```json
{"worldRules":[{"title":"潮汐禁令","ruleType":"自然法则","category":null,"summary":"夜潮期间不能远航","content":"夜潮会吞没离岸船只","condition":null,"effect":"限制夜间航行","cost":null,"exception":null,"violationConsequence":null,"importance":6,"fieldStatus":{"category":{"state":"undetermined","reason":"尚无分类依据"},"condition":{"state":"undetermined","reason":"触发条件待作者决定"},"cost":{"state":"not_applicable","reason":"规则本身不要求主动支付"},"exception":{"state":"undetermined","reason":"来源尚未提及例外"},"violationConsequence":{"state":"undetermined","reason":"具体后果尚无依据"}}}]}
```

```json
{"factions":[{"targetId":"上下文目标ID","summary":"仅当 summary 属于该目标 missingFields 时填写","fieldStatus":{}}]}
```

AI 内容先发布为 pending GeneratedDraft，保留 `sourceTaskId / sourceAttemptId / outputIndex` 与 snapshot、PromptRender、request hash 的真实来源关系。用户应用后才写领域模型，新增实体仍为 draft，补全保留现有 canonStatus。`fieldStatus / evidence / generationMetadata` 不会写入五类模型列。

## Prompt 持久化身份

所有类别的 `PromptVersion.version` 都是 `novel.generateStoryEntities.v2.3.1`。人物、地点继续共用 `builtin:story-entity:generate` 模板和 `builtin:novel.generateStoryEntities.v2.3.1` 版本 ID。每个新类别使用 `builtin:story-entity:generate:<kind>` 模板和 `builtin:novel.generateStoryEntities.v2.3.1:<kind>` 版本 ID，防止不同固定 system 复用同一不可变版本。

PromptsService 通过与 `storyEntityMessages({request:{kind}})` 固定 system 全文严格相等识别类别。未知或修改后的 system 直接失败，不能动态创建版本或修改已有内容；同类别固定版本内容被篡改仍触发原不可变校验。每次真实渲染分别保存 PromptRender，其他生成任务的默认版本身份保持原行为。

## 版本变更记录

- v2.3.1（2026-12-20，TOOL-5）：人物/地点与五类世界资产固定 system 均追加简短只读工具核查指引（对应 `story_entities.build` / `story_entities.extract` Profile），不改变输入/输出 JSON 契约。
- v2.3.0（2026-12-13）：新增五类单类别 Prompt 与独立模板/版本身份；扩展严格输出解析、补全范围与逐字抽取证据合同；保留人物地点消息字节和原业务模式。
- v2.2.0：人物地点支持作者反馈、身份保护、关系证据与材料抽取。

# 长期记忆提炼 Prompt

版本：`novel.extractMemory.v1.0.1`。实现位于 `apps/api/src/modules/prompts/memory.prompts.ts`，内置模板 ID 为 `builtin:memory:extract_memory`，版本 ID 为 `builtin:novel.extractMemory.v1.0.1`。

目标是从目标章或场的激活正文（无正文时使用最新确认摘要）提炼有跨章长期价值的既定事实、未收束伏笔与信息差秘密，输出待作者审核的提案。短暂动作、流水账和未经文本证实的推断不入账；无值得新增或更新的长期记忆时输出 `{"operations":[]}`。

输入变量只有 `{{extractMemoryInput}}`。固定 system 定义任务、五种 action、约束和 JSON 结构；动态输入全部在 user，以结构化 JSON 提供以下信息，JSON 解码后原文保持原字节内容：

- `chapterId/chapterOrder/sceneId/sourceVersionId`：可信提炼范围。章序必须为非负 Prisma Int；无有效正文时 `sourceVersionId` 为 null。
- `project/chapter/scene`：目标与项目资料。
- `source`：`{sourceType,id,content}`。类型为 `chapter_version/scene_version/chapter_summary/scene_summary`，ID 来自实际使用的正文或摘要记录。
- `currentVersion/confirmedSummary`：有效当前正文与最新非空确认摘要，对照摘要不替代正文。
- `existingMemories`：同项目、未删除、active、来源章序为空或不晚于当前章的记忆，包含 auto/confirmed/pinned；按 importance desc、id asc 截取 60 条，仅 id/type/title/content/trustState/payoffHintChapterOrder。
- `entityDirectory`：全书七类合法 confirmed 紧凑目录 `{entityType,id,name,aliases}`；Track C 按类型批量确认，不受写作资产 caps 限制，world_rule 的 name 为 title，aliases 为空。
- 可选 `userInput/userGuidance`：作者指令，不构成既定事实证据。

输出是完整 JSON 对象，`operations` 必须为数组。示例：

```json
{
  "operations": [
    {
      "action": "create",
      "targetMemoryId": null,
      "type": "fact",
      "title": "进入遗迹必须付出记忆",
      "content": "林眠开启第一道星门后失去了母亲的声音记忆。",
      "importance": 3,
      "readerKnows": null,
      "payoffHintChapterOrder": null,
      "evidenceSummary": "正文中开门成功后她无法再回忆母亲声音。",
      "entityLinks": [],
      "conflictReason": null
    }
  ]
}
```

该示例只演示结构；实际 title/content 必须来自本次文本，实体关联必须取自目录，禁止照抄示例或虚构 ID。

`action` 是 create/update/close/supersede/conflict；`type` 是 fact/thread/secret。每项必需非空 title/content 和 entityLinks 数组。importance 缺省为 3，显式值必须为 1–5 整数。readerKnows 仅 secret 可用 boolean，其他类型只允许省略或 null；payoffHintChapterOrder 仅 thread 可用 0–2147483647 整数，其他类型只允许省略或 null。evidenceSummary/conflictReason 可省略或为 string/null。

entityLinks 每项严格为 `{entityType,entityId,role}`，类型为 character/location/faction/species/world_rule/ability/story_item，role 是 about/knows，knows 仅 secret 合法。未知但 shape 合法的 typed ID 被过滤；重复 typed ID/role 去重，同裸 ID 的不同类型独立保留。非法 shape/type/role 返回 400。

create 的 targetMemoryId 只能省略或 null；其他 action 的 targetMemoryId 必须真实存在于本次 60 条 existingMemories 中，解析器不回查数据库。update/close/conflict 必须匹配目标 type，supersede 允许合法新 type。touchesPinned 根据真实目标 trustState 推算，模型值无效，不授予覆盖权限；conflict 仅产生草稿告警。

解析器 `parseMemoryExtractionOutput(text, context)` 导出 `MemoryProposalAction/MemoryProposalOperation/MemoryProposalDraftPayload`，返回标准 `GenerationDraftOutput`。payload 为 `{chapterId,chapterOrder,sceneId,sourceVersionId,operations}`，范围只取可信 Context payload，忽略模型伪造 scope。解析仅接受完整 JSON 或完整外层 JSON 围栏，拒绝截取非 JSON 文本中间片段。空数组是正常草稿，不制造默认操作。

Context 不缓存 extract_memory，确保同 ID 正文、摘要、记忆、目录变化在热预览、冷构建、快照一致；其他用途继续使用原缓存。所有提供的目录实体登记 sourceRefs，memory_record 只登记实际入选的 60 条；正文、确认摘要、章/场引用对应实际材料，不加载全章其他场景正文。写作 excludedMemoryIds 不影响提炼。

MEM-4.2 消费本 Context payload、messages、getMemoryVersion 与 parser 以落盘提案；MEM-4.3 消费导出提案类型并在属主事务中审核应用。本批仅注册 Prompt，不激活 extractFacts 类型、执行 registry、路由、异步触发或提案应用，不改旧 Prompt。

变更记录：
- `v1.0.1`（2026-12-20，TOOL-5）：在固定 system 中追加只读工具核查指引（对应 `memory.extract` Profile），不改变 JSON 提案契约。
- `v1.0.0`：首次定义固定 system、单 user 模板、五 action 严格 JSON 提案与可信范围/目录/铁律标记契约。

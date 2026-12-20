# 新书方案与卷宗修改 Prompt

## 版本与入口

- `novel.createProfile.v1.0.0`：故事想法生成新书方案（`project_profile.create`，默认不启用工具）。
- `novel.reviseProfile.v1.0.1`：依据当前小说修改指定档案字段（`project_profile.revise`，支持按需只读工具核对）。
- `novel.reimagineProfile.v1.0.1`：作者显式请求主线替代方案（`project_profile.revise`，支持按需只读工具核对）。

文本入口为 `apps/api/src/modules/prompts/project-profile.prompts.ts`。首次执行时按意图建立全局模板和不可变版本。实际发给模型的两条消息、输入哈希和参数随任务保存。`v1.0.1` 在 `revise` / `reimagine` 固定 system 提示中追加简短只读工具核查指引，不改变输入/输出 JSON 契约。

## 创建

输入：idea、userGuidance、Provider 参数；生成新书故事雏形与基础档案 JSON。候选不先写 Project；采用并编辑后才确认创建。保留原字段契约，包括 compressedStory 在确认时映射 mainPlot 的规则。

## 修改与重构

```json
{
  "intent": "revise",
  "instruction": "简介缩短至150字，突出悬疑感，不透露结局",
  "fieldKeys": ["summary"],
  "candidate": {"summary": "可选的当前建议参考"}
}
```

intent 默认 revise；instruction 和非空允许字段集合必填。reimagine 必须包含 mainPlot。不允许客户端决定 projectId、来源或正式状态。

模型输出：

```json
{
  "changes": {"summary": "建议简介"},
  "note": "压缩背景说明，保留调查动机。",
  "question": ""
}
```

changes 只保留本次允许字段，服务过滤模型越界输出，并对选中字段严格检查类型。数字字段为正整数；不从夹杂解释的文本中截取任意 JSON。接受完整 JSON 对象或包裹完整 JSON 的代码围栏。

有阻塞问题时 changes 必须为空，question 提最少的必要问题。note/question 和生成时的字段值存入 GeneratedDraft.generationMetadata；payload 只包含可应用修改。问题可作为待处理建议保存，但不能直接应用空 payload。

明确清空要求可产生 null；记录 clearFieldKeys，后续编辑/应用不能自行扩展清空范围。旧草稿的 null 占位不自动视为清空。

## 约束与变更

- 修改简介只返回 summary，不重写完整故事、主线、人物或章节。
- 要求与当前明确设定冲突时请求澄清，不擅自换设定。
- 补问回复带原始要求、原问题和作者回答；使用该建议的意图与字段集合。
- 反馈候选允许 null 作为已知参考，不能因此自动授权本次输出清空。
- reimagine 只提出所选主线/档案建议，应用不会改写正式章节、场景和其他实体。

本版本替代已有小说强制完整故事生成的旧行为；已有小说请求需要 instruction/fieldKeys，旧 idea/userGuidance 写法返回明确输入错误。旧 pending 草稿仍可查看、编辑与应用。

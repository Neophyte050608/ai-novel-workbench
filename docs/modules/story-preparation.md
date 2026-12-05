# 故事准备

人物与地点支持字段内逐步展示，停止及断线恢复规则见 [流式生成](streaming-generation.md)。

故事准备承接小说方向之后的人物与地点构思。工作台入口位于小说卷宗和卷章规划之间，人物档案、地点风物提供快捷入口。AI 新书创建后进入故事准备，手动创建进入小说卷宗。

## 作者流程

1. 人物可先识别卷宗已有角色，审核姓名、别名、定位与原文证据，再选择本轮建档人物。已有档案或待审建议会明确标记。
2. 填写可选要求，检查参考资料。手动草稿、待审建议经作者勾选后加入上下文。
3. 生成一轮建议，人物、地点、关系各保存为独立草稿。
4. 编辑卡片、选择采用内容，保存审阅进度。
5. 采用所选资料。人物和地点先采用，关系在端点明确后采用。未选择人物关联的关系自动暂缓。
6. 输入反馈调整建议。成功后旧一轮待审草稿标记为已替代，历史可查看。

按故事建档时，所选故事角色与额外新增人数分别设置，本轮合计 1 到 10 人，额外新增可为 0。角色目录的主角与核心配角优先选中，已建档或已有待审建议的角色除外。纯新增人物默认补足到 5 个，地点默认补足到 3 个。资料页快捷入口默认新增 1 个。

重名与别名冲突在解析和采用时校验。同一身份可对应已有角色，关系随之映射。已有资料支持缺失字段补全，采用时检查生成基线，资料已被人工修改则要求重新生成。

“整理已有资料与创作中新增资料”提供人物地点补全、旧人物关系分类、当前章或场景的规划及正文提取入口。提取保留来源版本、时间与原文证据。作者采用前会核对当前来源，切换版本或编辑来源后需要重新提取。

## 接口

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| POST | `/projects/:projectId/ai-drafts/generation/story-entities` | 生成或按反馈调整 |
| GET | `/projects/:projectId/ai-drafts` | 恢复待审和历史轮次 |
| PATCH | `/projects/:projectId/ai-drafts/:id` | 保存内容及审阅选择 |
| POST | `/projects/:projectId/ai-drafts/:id/apply` | 采用单张卡片 |
| POST | `/projects/:projectId/ai-drafts/:id/discard` | 丢弃单张卡片 |
| POST | `/projects/:projectId/context/preview` | 查看本次来源 |
| GET | `/projects/:projectId/generation-tasks/:taskId/trace` | 查看生成追溯 |

生成参数保留 `kind`、`count`、`instruction` 与候选选择。`mode` 支持 `cast`、`prepare`、`add`、`complete`、`classify`、`extract`。建档使用 `castDraftId`、`selectedCastKeys`、`newCount`。补全和分类使用 `targetIds`。材料提取使用 `chapterId`、可选 `sceneId` 和 `sourceType`（`planning` 或 `manuscript`）。可传 `providerId`、`model`、`temperature`。反馈参数为 `feedback` 和 `sourceDraftIds`。

`POST /projects/:projectId/ai-drafts/generation/story-entities/context` 与生成使用相同参数和上下文构建，预览所选角色、缺失字段及来源材料。

编辑请求可传 `payload` 和 `review`。`review` 保存 `selected` 与 `endpointMap`，服务端仅更新故事准备草稿的审阅元数据。生成来源和原始输出由生成链路维护。

采用关系传 `endpointMap`，键为模型临时人物 key 或已有角色 ID，值为当前小说已确认人物 ID。采用人物可传 `existingCharacterId`，将该候选对应到已有角色。服务端验证小说边界、人物状态、不同端点和关系方向。

项目响应的 `_count.generatedDrafts` 统计三个故事准备 targetType 的待审草稿，用于导航计数。页面通过现有人物、地点接口计算已确认资料数量。

## 上下文与生成

`generate_characters`、`generate_locations` 读取小说卷宗、类型与标签、已确认人物和地点、关系、势力、规则。详细资料按重要度最多读取 12 项，姓名目录读取全量已确认人物、地点及地点别名，用于避免重名。

手动人物、地点草稿和待审生成草稿在显式选择时作为内容参考，带 `candidate` 标记。待审人物地点的身份目录同时用于重复检查。来源通过 `sourceRefs` 保存。模型 key 只能引用本轮人物或已确认人物目录，悬空关系使本轮校验失败。

生成使用 `GenerationTask → ContextSnapshot → PromptVersion/PromptRender → GenerationTaskAttempt → GeneratedDraft`。新增数量与所选角色覆盖通过校验后发布，材料提取可无新增项。核心字段必填，条件字段使用 `fieldStatus` 记录待定或不适用原因。人物关系使用标准类型、具体标签和说明。

材料只揭示已建档人物之间的新关系时，仍保存带原文证据的关系草稿。故事准备上下文中的关系若包含人物端点，该人物必须仍存在且处于已确认状态。手工写入和草稿采用共用关系去重规则，交换端点顺序仍会匹配同一条双向关系。

反馈使用作者保存后的候选内容。一轮调整在发布新建议前锁定源草稿并核对 `updatedAt`，生成期间的编辑、采用、丢弃会使本次发布失败。新建议和源草稿的替代状态在同一事务中保存。

## 失败与恢复

每张卡片的领域写入与采用状态更新属于同一事务。批量采用为顺序调用，遇到失败时显示已完成数量，剩余卡片继续待审，重试处理未完成部分。

编辑、生成和采用期间离开页面触发现有未保存保护。异步返回不会继续更新已经离开的页面。生成请求已到服务端时，生成结果可在返回后通过草稿列表恢复。

## 验证

2026-12-05 已执行真实模型角色识别、按目录生成砾与昴宿七号、五位已有配角及三个地点补全、七条旧关系分类，输出保留待审。HTTP 固定样本验收覆盖采用、别名、补全、分类、正文提取和版本切换。完整记录见 [质量审查](../development/story-preparation-quality-review-2026-12-05.md)。

业务与交互依据见 [业务方案](../development/story-preparation-business-flow-2026-12-04.md)、[交互设计](../../design-plans/story-preparation-interaction.md)、[技术设计](../../design-plans/story-preparation-technical-design.md)。

# 新书方案与卷宗修改交付（2026-12-04）

## 行为变化

- 新建入口改为“AI 构思新书”；结果是单列方案，不展示空白原文。标题缺失时保留手动补写，创建要求已采用合法标题。
- 已有小说默认“AI 补全 / 修改卷宗”：修改要求与具体字段范围，结果只展示相关字段的原文/建议。
- 重新构思故事为显式更多操作；主线替代方案仍待审核，不重写正式章节或场景。
- note/question 作为审核说明和补问保存，不写小说字段；回复带原要求和问题。
- 共用 profile-ai 输入、参数、字段审阅与 CSS；修改入口复用 EditorDialog reading，队列收敛为紧凑选择。
- 创建与修改保持独立生命周期；生成/保存期间输入保留。请求期间禁用建议切换；应用期间暂时锁定建议编辑，避免后续编辑绑定已终态草稿。
- 新建议编辑和应用受字段范围限制；通用 mock regenerate 不可绕过范围；旧草稿继续兼容。

## 接口

保留 URL：`POST /projects/:projectId/ai-drafts/generation/project-profile`。

请求改为 intent、instruction、fieldKeys、可选 candidate 及 Provider 参数。intent 默认 revise，reimagine 必须选 mainPlot；无范围的旧请求返回 400。返回 pending GeneratedDraft，generationMetadata 记录说明、问题、范围和生成时字段值。

创建候选接口保留原请求。完整契约见 [项目档案 Prompt](../prompts/project-profile-intents.md)。

后续已接入持久化生成追溯。新书候选返回来源 ID，正式建书后可反查原候选。已有项目草稿保留生成任务和尝试来源。详见 [后续交付](backend-architecture-debt-delivery-2026-12-04.md)。

后端复审补充了应用保护。应用 scoped 草稿时，若采用字段的现值与生成时记录的值不同，`POST /projects/:projectId/ai-drafts/:draftId/apply` 返回 HTTP 409，草稿保留 pending。未采用字段的同期编辑保留。草稿 PATCH 将 `null`、空字符串和全空白字符串视为清空，只有生成审核元数据明确允许的字段可以清空；标题必须有值。旧草稿缺少生成时原值时保留原有应用行为。

## 验证与边界

自动测试覆盖字段范围、非法模型输出、补问/回复、旧 null、新清空建议、编辑反馈、标题恢复、过期响应、请求期间切换、生成期间编辑，以及保存/应用/丢弃。独立只读审查发现的问题已补回归。

当前完整工作区 Web 279/279、API 38/38 runner 项通过；前后端类型检查、构建及 Web lint/架构检查通过，lint 0 errors、28 warnings，构建保留既有 chunk 提示。计数包括工作区现有其他任务测试，不能把增量全部归因于本轮。

浏览器用正常入口检查新建页、已有小说弹窗及375px窄屏，未出现整页横向撑宽。结果态使用临时模拟 fetch 响应，仅检查 UI，reload 清除。没有创建小说、应用修改或调用真实模型，不把模拟结果称为模型质量验收。

reload 时出现过 ResizeObserver 通知警告，未复现为页面操作失败；没有执行完整深色、真实模型生成和保存/删除端到端矩阵。

本轮无 schema/migration，不迁移所有项目档案生成到 A1。其他实体/地点修改不计为本轮交付。源码、回归测试与文档随本轮提交。

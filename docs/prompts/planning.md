# 分卷与章节规划 Prompt

源码：`apps/api/src/modules/prompts/planning.prompts.ts`。

| 模板 ID | 当前版本 | 目标与输出 |
| --- | --- | --- |
| `builtin:planning:volumes` | `novel.generateVolumes.v1.0.1` | 顺着已有分卷规划后续故事单元；`{volumes:[{title,goal,summary}]}` |
| `builtin:planning:chapter_plans` | `novel.generateChapterPlans.v1.0.1` | 将当前卷或未分卷故事段落拆成章节序列；`{plans:[{title,goal,outline,pov,constraints}]}` |
| `builtin:planning:chapter_plan` | `novel.generateChapterPlan.v1.0.1` | 细化当前单章计划，保持同卷承前启后位置；`{title,goal,outline,pov,constraints}` |

## 输入变量与约束

三个 user 占位符分别为 `{{volumesInput}}`、`{{chapterPlansInput}}`、`{{chapterPlanInput}}`，运行期值用 `formatPlanningContextBrief(context)` 渲染。沿用[写作简报的九节规则](scene-writing.md#叙事简报输入)，只输出有内容的节，保留原文、有效 false/0、实体 ID 与候选标记。ContextSnapshot 继续保存结构化 JSON。

分卷入口保留 existingVolumes 与 existingChapterPlans，避免重复规划已有阶段。分章入口保留 volume、allVolumes、existingPlans、otherVolumePlans 与 characterDirectory/locationDirectory，供模型判断全书位置、递进关系及真实人物引用。单章入口保留 targetPlan、siblingPlans（含 isTarget）与 linkedChapter，不把前后章节的计划当成已经写出的正史。

所有入口保留 project、assets、previousChapterSummaries、数量/指导/反馈、adjustmentSource 和 selectedDrafts。候选标为 `[候选草稿，非正史]`；陈旧摘要提示核对当前正文。仅输入明确提供 writingCraft 时读取预设和偏好，仅显式启用 antiAi 时输出九条红线。真实 generate_volume purpose 不注入 writingCraft，formatter 不为它补造配置。

输出继续要求一个 JSON 对象，无 Markdown 代码块、注释或额外解释；生成结果保持待审草稿，由作者应用。system 与 userTemplate 常量不变，运行期中文简报不进入 PromptVersion 固定身份。

## 示例

分卷输入（省略无内容节）：

```text
【项目基调与执笔规范】
标题：雾港
主线：查清失踪货轮

【分卷与章纲定位】
已有分卷
[计划，非既成事实]
ID：vol-1
标题：潮起
目标：调查码头

【当前正文与本次指令】
本次请求
数量：2
作者指导：追查灯塔，避免重复码头调查
```

输出示例：

```json
{"volumes":[{"title":"孤灯","goal":"查明灯塔与货轮的联系","summary":"主角循账目抵达灯塔，遭遇隐瞒航线的守夜人。"}]}
```

## 变更记录

- 2026-12-20（v1.0.1，TOOL-5）：三个规划模板在固定 system 中追加只读工具按需核查指引（对应 `planning.structure` Profile），不改变输入/输出 JSON 契约。
- 2026-12-14（Q1-2）：三个 user 运行期变量改为中文叙事简报，覆盖实际 ContextBuilder 的分卷、分章与单章数据。system、占位符、语义版本及 JSON 输出协议未改；真实 PromptsService 测试验证同版本在不同项目配置下保持不可变身份。本次为独立待审交付，尚未主集成或部署。
- 2026-12-06（v1.0.0）：分卷规划、批量章纲与单章细化内置 Prompt。

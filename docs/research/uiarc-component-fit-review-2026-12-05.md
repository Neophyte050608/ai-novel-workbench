# Arc 组件与小说工作台适配审查

审查日期：2026-12-05。范围为组件筛选、源码依赖、业务状态及视觉兼容性。本轮没有安装依赖、引入组件、修改业务源码或安装仓库附带的 MCP/skill。

## 结论

存在适合参考的组件，最有价值的是 Agent status 的过程摘要、Source cards 的来源展开，以及 Text shimmer 的短状态动效。建议保持 Semi Design 和现有纸墨主题，按具体需求吸收交互，必要时提取少量组件。当前不建议引入完整 Arc 设计系统。

AI mascot 是身份与情绪展示组件，不能替代生成进度。项目已有书灵人物形象，其状态过渡和小尺寸处理值得参考，但直接加入另一只 mascot 会让产品出现两套助手形象。

## 来源与证据范围

- 官方 [AI mascot](https://uiarc.dev/components/ai-mascot)：查看实际页面、演示状态、API、可访问性及性能说明。
- 官方 [Agent status](https://uiarc.dev/components/agent-status)：查看实际页面并展开步骤面板。
- 官方 [Text shimmer registry](https://uiarc.dev/r/text-shimmer.json)：读取公开注册表。
- [WheatXie/uiarc-pro-reverse](https://github.com/WheatXie/uiarc-pro-reverse)：下载源码至 `/tmp/uiarc-source-review/`，读取组件、CSS、公共依赖、README、NOTICE、LICENSE 和验证报告。
- 本次源码快照：`d3332000e653196f36b12137e0a8d956e54351ef`。
- 本项目：检查 `StreamingPreview`、`BookSpiritPrimitives`、`GenerationProgress`、故事准备与来源展示、Context Builder、章节正文版本和纸墨设计规格。

仓库自报的像素一致度用于说明其复刻程度；本轮没有重新运行其测试，也没有将该得分视为业务稳定性或 React 18 兼容性的证明。

## 候选组件

| 组件 | 对应项目位置 | 可取之处 | 当前适配判断 |
|---|---|---|---|
| [Agent status](https://uiarc.dev/components/agent-status) | 新书构思、故事准备的生成预览顶部 | 收起时显示当前阶段与耗时，展开后显示记录、停止及错误恢复 | 优先参考；完整步骤记录需要后端补充数据 |
| [Source cards](https://uiarc.dev/components/source-cards) | 本次参考资料、ContextSnapshot 来源 | 把来源名称、摘录、数量和跳转放到可展开区域 | 优先参考；改为小说内部资料，不能照搬网站来源模型 |
| [Text shimmer](https://uiarc.dev/components/text-shimmer) | 等待模型/校验保存等短状态行 | 真实运行时轻扫光，完成时自然停止 | 可选；其功能可用现有 CSS 实现，单为它引入 motion 收益较小 |
| [AI mascot](https://uiarc.dev/components/ai-mascot) | 书灵状态图标 | 状态间从当前姿态过渡、小尺寸简化、离屏和后台停止 | 参考状态与生命周期；不直接替换既有书灵 |
| [Agent plan](https://uiarc.dev/components/agent-plan) | 将来的多步章节生成 | 待执行、执行中、完成、失败的可折叠清单 | 后置；当前没有真实可编辑执行计划、暂停或跳过能力 |
| [Context window](https://uiarc.dev/components/context-window) | Context Builder 的高级资料预览 | 分类显示上下文占用与输出预留 | 后置；当前只有粗略总 token 估算，缺少该组件所需的容量、类别占用和压缩能力 |
| [AI inline edit](https://uiarc.dev/components/ai-inline-edit) | 将来的正文局部改写 | 选区指令、流式差异、逐项接受与撤销 | 只参考交互；中文差异算法、编辑器及版本保存均需重做适配 |
| [Starter prompts](https://uiarc.dev/components/starter-prompts) | 新书想法、人物/地点构思输入 | 把例子做成一键填入的可编辑建议 | 可选，收益偏引导；用 Semi 按钮即可实现核心交互 |

### 不建议当前取用

- Reasoning block：项目当前没有独立推理文本流；不能把普通输出或前端编排说明展示成模型实际推理。
- Tool call、Agent run、Agent timeline、Agent orchestrator：主要服务工具调用、代码变更、多代理时间线；当前小说生成接口不提供这些过程事件。
- Task breakdown：侧重工期、负责人、依赖及 Linear/Jira 导出，与小说卷章规划的目标不同。
- Code suggestion：按代码行及 TypeScript 语法展示差异，不适合作为中文小说正文审阅组件。
- AI chat、AI composer、AI side panel 整块替换：包含会话、模型菜单、附件、侧边面板等完整布局，会改变目前的结构化工作台与居中审阅交互。
- Arc 的 Button、Dialog、Select、Tabs 等基础控件：Semi 已有相应能力，替换会增加第二套行为和主题维护。

## 生成过程可以映射到什么程度

当前 `apps/web/src/features/ai-drafts/streaming.ts` 的进度字段包括：

```text
taskId / sequence / status / text / startedAt / error / drafts / input
status = pending | running | saving | succeeded | failed | canceled
```

| 当前真实状态 | 可以显示的过程 | Agent status / Mascot 的对应 |
|---|---|---|
| pending | 准备本次资料 | working / thinking |
| running 且还没有 text | 等待模型返回 | working / thinking |
| running 且已有 text | 生成内容 | working / writing |
| saving | 校验并保存建议 | working / thinking（必须同时显示文字区分） |
| succeeded | 建议生成完成、等待作者审阅 | done / done |
| failed | 生成失败，展示原因和保留预览 | failed / error |
| canceled | 已停止，内容尚未完成 | stopped / 静止状态与文字 |
| connecting | 恢复进度连接 | 本地连接提示，不应显示为任务重新开始 |

现有 `StreamingPreview` 已有阶段文字、耗时、流式字段、自动跟随及“回到最新内容”。新增组件主要改善状态层级与查看历史的便利性，不会自动补全运行能力。

当前进度流没有每个阶段的开始/结束事件、工具调用、reasoning、完整步骤列表和逐阶段耗时。若只观察前端状态变化，刷新恢复后无法还原漏掉的阶段，因此不能称为完整历史。

当前支持取消，不支持暂停后继续同一次模型生成。新 UI 只应显示后端真实支持的操作。生成完成也不等于作者已经应用，更不等于 confirmed 正史；完成图标应停留在“生成完成/待审”的业务含义。

## 技术引入成本

### React 与依赖

本项目为 React 18、Vite 6、Semi Design、普通 CSS；没有直接依赖 `motion` 或 `lucide-react`。

该仓库 package.json 使用 React 19、Vite 8、CSS Modules、motion、lucide 和多个 Radix 包，也有 Tailwind 构建工具。单独组件不一定需要整个工具链：

- AI mascot 的实际源码只导入 React 与自己的 CSS Module，不需要 motion、Radix 或 Tailwind。
- Agent status 实际导入 motion、lucide、自有 Button、motion-tokens 与 CSS Module。
- Source cards 还带入自有 SegmentedControl、TextShimmer、Button 等。
- Context window 带入 Radix DropdownMenu、motion 和自有控件。
- Vite 本身支持 CSS Modules，采用它不要求升级 React/Vite，也不要求引入 Tailwind。

但需要逐个核实 React 18 兼容性。例如公共 Button 内部 `LabelPhase` 直接从 props 中接收 `ref`，并处于 AnimatePresence 的 popLayout 中；这是 React 19 风格，复制到 React 18 后应改为兼容的 ref 传递方式或换用现有 Semi 控件。不能因为最外层 Button 使用 forwardRef 就认定整个依赖链兼容。

仓库 catalog 某些组件把 dependencies 列为 `[]`，实际源码却导入 motion/lucide 等，依赖评估应以源码为准。

### 主题和全局 CSS

CSS Modules 隔离类名，但不隔离组件读取的变量。Arc 依赖 `--accent`、`--surface`、`--foreground`、`--radius-panel` 等全局变量，foundation.css 默认纸面圆角为约 26px，控件约 18px，并使用 Geist/Inter。

本项目使用 `--spirit-*`、纸页 6px 圆角、中文系统字体、墨色主按钮、AI 专用淡紫蓝。直接导入 Arc foundation.css 会产生视觉割裂。

foundation.css 还包含全局 `:focus` / `:focus-visible` 和 `outline: none !important`，会影响 Semi 与现有键盘焦点。Arc 深色主题以 `:root[data-theme=dark]` 驱动，本项目使用 `body[theme-mode=dark]` 与 `data-spirit-theme`，不能直接共享切换。

如果以后取用，宜把组件变量映射到纸墨 token，并局部定义，不向应用根部导入整套 foundation。包含 portal 的组件还要单独考虑变量继承。

### 动效、维护与验证

- 纸墨规格要求只有真实请求期间允许循环；mascot 默认 idle/done 也呼吸，默认跟随鼠标，未传 status 还会轮播演示。需要显式状态、禁用跟随，并让空闲/完成停止。
- mascot 用 rAF 直接更新 SVG，减少 React 每帧渲染，并有离屏/后台停止，值得参考。不过源码在 reduced motion 下仍先安排下一帧、再跳过绘制；不能照文档认定其 rAF 已完全停止。
- mascot 的形状是写在 SVG 路径和姿态函数中的，只有换色/尺寸等 props，没有更换任意人物形象的插槽。接入现有书灵插画不是简单替换一个 src。
- Agent status 约 1465 行、Agent plan 约 1206 行、AI mascot 约 917 行，且含演示或模拟部分；不是几行可以随意复制的小组件。
- 多个组件未传 status 默认跑模拟。取用必须显式传真实业务数据，分离演示代码。
- 主要内置文案为英文，适配需要中文标签、辅助文本与状态播报。
- AI inline edit 用 `text.match(/\S+\s*/g)` 分词、LCS 做差异。中文连续句子会成为一个大 token；长文本的二维 LCS 和编辑器光标、输入法、撤销也需验证。
- 复制源码后升级、bug 修复和测试由本项目承担；完整引入会扩大这部分成本。

## 来源和许可

官方 AI mascot、Agent status 等标为 Arc Pro。GitHub 仓库声明 MIT，但它是独立复刻项目，并非官方发行。

其 NOTICE 明确说明视觉语言、组件名、文档等来自 Arc，上游作者拥有相关版权；README 建议商业使用向原作者取得授权。mascot CSS 注释还说明来自上游构建 CSS，声明保持字节一致。

因此不能仅凭仓库根部 MIT 就认定其中所有上游内容都具有相同授权。若以后决定复制 Pro 组件，优先确认官方授权与来源；公开 Free registry 和独立实现交互模式是另外两种选择。本轮只是审查，没有复制其实现进入项目。

## 建议的决策顺序

1. 先决定生成过程中作者最需要知道什么：当前阶段、已耗时、是否可停止、使用了哪些资料、失败后怎么办。
2. 优先参考 Agent status，把这些信息组织进现有 StreamingPreview；保留结构化字段预览和草稿审核。
3. 将来源折叠区参考 Source cards 做清晰，使用内部实体、摘要及版本链接。
4. 在确有需要的位置选择短状态扫光，继续使用现有纸墨动效。
5. 多步清单、上下文容量与局部正文 diff 等能力，等后端数据与相应业务闭环具备后再评估组件。

是否安装 motion 应由具体选择的组件和保留的复杂动效决定；单独做轻扫光和阶段提示不构成引入它的充分理由。

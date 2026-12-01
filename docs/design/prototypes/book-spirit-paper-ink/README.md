# 书灵「纸上有灵」交互原型

这是静态 HTML 原型，**只用于对照视觉与交互**。它不是产品入口，也不会被 `apps/web` 引用。

## 打开方式

直接用浏览器打开本目录下的 `index.html`，无需构建，也无需起服务。图片引用的是仓库内的 `apps/web/src/assets/book-spirit/optimized/`，所以要在完整仓库里打开。

直达参数：

| 参数 | 作用 |
|---|---|
| `#lang` | 视觉语言页 |
| `#shelf` | 书架 |
| `#dossier` | 卷宗 |
| `#chapter` | 章节 |
| `#chars` | 人物 |
| `#locs` | 地点 |
| `#rel` | 关系 |
| `#memory` | 记忆册 |
| `?dark` | 深色主题 |
| `?open=review#dossier` | 打开卷宗的 AI 审阅 |
| `?tab=states#chars` | 人物阶段状态 |
| `?depth=2#rel` | 二度关系 |
| `?tab=index#memory` | 事实索引 |

## 文件

| 文件 | 内容 |
|---|---|
| `base.css` | 色板 token 与基础件 |
| `motion.css` | 动效词汇 |
| `pages.css`、`pages2.css` | 各页样式 |
| `data.js` | 规模化示例数据，字段对齐 Prisma schema |
| `shell.js` | 工作台壳与阅读块 |
| `v-*.js` | 各页 |
| `views-a.js` | 视觉语言与书架 |

## 与正式实现的差异

正式实现以 [设计规格](../../book-spirit-paper-ink.md) 和 [实施计划](../../book-spirit-paper-ink-implementation-plan.md) 为准。原型与正式实现有以下已知差异：

- **AI 审阅容器不同。** 原型里卷宗 AI 审阅是右侧滑出的抽屉。正式实现用居中的 `EditorDialog`，因为用户不喜欢侧边抽屉，见 `docs/development/centered-editor-dialogs.md`。
- **人物行不显示所属势力。** 原型的人物行显示了“所属势力”，但人物列表接口没有这个数据，正式实现不显示。
- **章节按卷分组需要前端补取分卷。** 原型的章节按卷分组，正式实现需要在 chapters 的 API 模块里补一个读取分卷的请求。

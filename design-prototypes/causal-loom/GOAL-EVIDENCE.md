# 目标验收证据：AI 小说工作台交互参考原型

目标原文：

> 设计好交互，动效都创新一些的参考页，不止有一页，所有的页面需要重新设计，可以参考市面上的一些交互设计的网站，你现在每次都是只干一分钟且内容和普通的管理后台一样

## 1. 不止一页

原型包含 8 个页面：

1. `/#redesign`：重设计地图
2. `/#project`：织机总览
3. `/#chapter`：章节织幅
4. `/#scene`：场景铸梭
5. `/#memory`：记忆结库
6. `/#tension`：人物关系张力图
7. `/#review`：连续性审线
8. `/#motion`：动效实验室

机器证据：`prototype-manifest.json` 中 `evidence.pageCount = 8`。

## 2. 所有页面重新设计，不是普通管理后台

旧后台范式被替换为因果织机工作场景：

| 旧后台页面 | 新交互页面 |
|---|---|
| Project dashboard | 织机总览 |
| 章节详情 + 场景表 | 章节织幅 |
| Scene CRUD | 场景铸梭 |
| 记忆列表 | 记忆结库 |
| 人物关系字段 | 张力图 |
| 审查报告 | 连续性审线 |

这个映射在 `/#redesign` 页面可见，并可点击 `点亮重设计路径` 验证。

## 3. 使用已实现 + 明确规划功能模块，不乱造无关功能

已映射模块：

- Project
- Chapter
- Scene
- ScenePlan
- GeneratedDraft
- SceneVersion
- SceneSummary
- SceneHandoff
- MemoryRecord〔规划〕
- Character
- Relationship
- Continuity Review〔规划〕
- ChapterVersion
- ChapterSummary

机器证据：`prototype-manifest.json` 每个页面都列出对应模块，并通过 `plannedModules` 标注规划模块边界。

## 4. 动效创新，不是 hover / fade in

原型包含业务语义动效：

| 动效 | 对应业务语义 |
|---|---|
| 过梭 | 多个 SceneVersion 穿成 ChapterVersion |
| 草稿汇入 | GeneratedDraft 审稿后汇入 SceneVersion |
| 打结 | SceneSummary 先收束，后续进入 MemoryRecord〔规划〕正史结点 |
| 拉线显影 | Character / Relationship 张力显现 |
| 断线修复 | Continuity Review〔规划〕问题被定位并修复 |
| 拉一根线 | Command-first 写作入口 |

集中展示页：`/#motion`。

自动巡演按钮：顶部 `播放全站动效巡演`。

## 5. 参考市面交互设计网站

参考来源和取舍在 `/#redesign` 与 `docs/design/interaction-reference-audit.md` 中可见：

| 参考 | 借鉴 | 不照搬 |
|---|---|---|
| AgentDock | 产品人格、流程可见 | 不照搬小猫 |
| Linear | 状态推进、快捷流 | 不做 issue 表 |
| Raycast | Command-first | 不做工具启动器 |
| Framer | 编辑现场感 | 不做设计工具 UI |
| FigJam | 空间关系 | 不做无限白板 |

## 6. 可访问与服务状态

当前预览服务：

```text
http://127.0.0.1:5177/
```

重点直达：

```text
http://127.0.0.1:5177/#redesign
http://127.0.0.1:5177/#motion
http://127.0.0.1:5177/#chapter
http://127.0.0.1:5177/#scene
```

## 7. 文件清单

```text
design-prototypes/causal-loom/index.html
design-prototypes/causal-loom/styles.css
design-prototypes/causal-loom/app.js
design-prototypes/causal-loom/prototype-manifest.json
design-prototypes/causal-loom/README.md
design-prototypes/causal-loom/GOAL-EVIDENCE.md
docs/design/causal-loom-interaction-prototype.md
docs/design/interaction-reference-audit.md
```

## 8. 一句话说明

这不是 AI 小说工作台的管理后台，而是一套“因果织机”交互参考：写作是在接线，摘要是在打结，记忆是在定结，审查是在找断线，版本是在形成织幅。

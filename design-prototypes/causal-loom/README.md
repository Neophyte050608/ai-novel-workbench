# 因果织机 · AI 小说工作台交互参考原型

这是一个多页面交互参考原型，用来回应：

> 设计好交互，动效都创新一些的参考页，不止有一页，所有页面需要重新设计，可以参考市面交互设计网站，不能像普通管理后台。

## 查看方式

```bash
cd design-prototypes/causal-loom
python3 -m http.server 5177
```

打开：

```text
http://127.0.0.1:5177/
```

## 逐页直达链接

- `/#redesign`：重设计地图，旧后台页面到新工作场景的映射
- `/#project`：织机总览
- `/#chapter`：章节织幅
- `/#scene`：场景铸梭
- `/#memory`：记忆结库
- `/#tension`：人物关系张力图
- `/#review`：连续性审线
- `/#motion`：动效实验室

## 可评审证据

- 8 个页面，不是一页。
- 页面基于已实现模块 + 明确规划链路：Project / Chapter / Scene / ScenePlan / GeneratedDraft / SceneVersion / SceneSummary / SceneHandoff / Character / Relationship / ChapterVersion / ChapterSummary 为已实现链路；MemoryRecord〔规划〕 / Continuity Review〔规划〕 为规划链路。
- 全局主题：因果织机，不是管理后台。
- 参考来源：AgentDock / Linear / Raycast / Framer / FigJam，并明确吸收点和不照搬点。
- 顶部有 `播放全站动效巡演`。
- 顶部 `拉一根线…` 是 Command-first 入口，不是装饰。
- `动效实验室` 集中展示 6 个动效：过梭、草稿汇入、打结、拉线显影、断线修复、命令入口。
- `prototype-manifest.json` 提供机器可读证据。

## 不是普通后台

旧后台会把页面组织成“项目管理 / 章节管理 / 场景管理 / 人物管理 / 记忆管理 / 审查管理”。

这个原型改成：

- 写作是在接线。
- 摘要是在打结。
- 记忆是在定结。
- 审查是在找断线。
- 版本是在形成织幅。

所以页面和动效都围绕叙事流转，不围绕数据表。

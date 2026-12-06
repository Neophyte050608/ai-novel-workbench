# 书灵推演台 v6 对齐实施计划

**Goal:** 将故事准备对齐六阶段创作入口和三拍推演节奏，使用真实角色目录、参考资料、实体建议卡与逐卡审阅。

**Architecture:** 保留 useStoryPreparation 和现有生成/采用接口，抽取阶段引导与建议卡；逐卡保存、丢弃及采用复用现有草稿 API。以草稿 ID 记录未保存改动，逐卡操作不得清除其他卡片的输入保护。现有角色识别目录作为可修订骨架，其他阶段用现有模块入口承接。

**Tech Stack:** React、Semi、TypeScript、现有 AI 草稿及角色目录 API、node:test、Testing Library。

用户已授权按 v6 逐页完善，每轮验证后单独提交。实现与文档在当前工作区完成。

- [x] 回归：逐卡保存不清除其他卡片 dirty；逐卡采用不影响未选草稿；未解析关系禁止采用；阶段/节拍切换保留输入。
- [x] 六阶段导航：立意卷宗、世界舞台、群像关系、卷章规划、场景拆解、章节执笔。地点和人物使用现有准备流程，其余以真实页面入口承接。
- [x] 三拍引导：纸笺要求与资料、角色识别/数量方向骨架、流式结果与审阅。点击节拍定位已有区域，保持同一编辑实例。
- [x] 提取建议卡，展示实体纸型和完整主要字段；原地编辑有保存与退出提醒，逐卡采用/丢弃，卡片反馈明确重拟本轮。
- [x] hook 支持逐卡保存/采用/丢弃；按 ID 保留未保存标记，部分操作失败保留已完成项；真实反馈与关系依赖逻辑继续沿用。
- [x] 资料来源区显示已确认人物/地点与默认读取范围，草稿参考显式选择；不提供接口无法执行的正史剔除或跨实体联动生成。
- [x] 完整前端 test/typecheck/lint/架构/build/diff，固定浏览器响应检查日夜主题和 1440/768/390px，不写入原有小说或调用模型。
- [x] 独立只读复核，交付/索引记录及本轮提交。

```sh
pnpm --filter @ai-novel/web exec tsx --test test/storyPreparationWorkflow.test.tsx test/planningResourceBehavior.test.tsx
pnpm --filter @ai-novel/web test
pnpm --filter @ai-novel/web typecheck
pnpm --filter @ai-novel/web lint
pnpm --filter @ai-novel/web build
git diff --check
```

边界：世界规则/势力/卷章通用生成尚无本页接口；场景与章节生成已存在独立流程。本轮不改后端，不添加原型模拟骨架生成、单卡重拟、记忆收录或跨类型联动包能力。

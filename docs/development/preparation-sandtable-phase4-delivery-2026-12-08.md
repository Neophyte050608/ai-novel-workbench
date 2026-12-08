# v7.2 宣纸推演沙盘 Phase 4 交付

日期：2026-12-08。依据 [实施计划](../superpowers/plans/2026-12-08-preparation-sandtable-phase4.md) 和正式 v7.2 原型，保持未提交 Phase 1–3 改动。

## 实现和边界

- `StoryPreparationWorkspace` 重构为三件结构：顶部约 40px 墨尺、满幅宣纸沙盘桌、底部悬浮递笺条。旧六阶段横幅、左表单右列表布局和 `PreparationStageGuide` 已移除。
- 墨尺左侧为「群像与关系 / 地点风物」切换与「全书脉络」入口；右侧为待审计数、骨架/灵光视角和批量落墨。世界法则 / 势力联动推演只显示「规划中」，卷宗、规则、势力、卷章、场景入口跳转真实模块。
- 沙盘桌同时铺陈真实演员表骨架卡与待审灵光卡。`computeSandtableEdges` 只从真实关系草稿的 `sourceKey` / `targetKey` / `appliedTargetId` / `endpointMap` 解析端点，不按名称猜测或按相邻位置伪造连线；孤立地点卡不画线。已采用人物作为只读「正史参考」来源牌加入桌面，使关系线能连到真实人物。
- SVG 金线为二次贝塞尔曲线，`ResizeObserver`、滚动和窗口缩放会重算路径；悬停纸牌高亮关联金线与纸牌，其余淡出。
- 点击纸牌在沙盘内展开 `min(780px, 92%)` 宣纸长卷，复用完整 `PreparationDraftCard` 与 `PreparationCardFeedback`：翻页、原位编辑、单卡批注重拟、保存、采用、丢弃，保留未保存修改保护。未使用 `SideSheet` / `Drawer`。
- 沙盘纸牌挂接 Phase 3 `data-spirit-drop-target`，拖放 Live2D 书灵到纸牌只打开已有草稿细审，不自动生成或采用。`bookSpiritDrop.ts` 登记 `preparation-card` 种类与 `story-draft` 命令校验。
- 递笺条集成识别演员表、推演新群像、数量、构思指令、金线来源勾选浮层、整理与轮次浮层、原有补全/分类/提取动作及生成/停止。来源浮层复用 `preparationSources.ts` 与 `GenerationSources`。
- 流式生成时 `StreamingPreview` 留在沙盘内；生成状态通过 `bookSpiritBus` 通知书灵执笔态，草稿变化触发待审更新。
- 递笺条订阅共享总线发布的书灵位置，仅在与默认纸笺位置水平、垂直同时重叠时上移，限制在沙盘内，并在滚动和缩放时重算。书灵位置发布在 `bookSpiritBus`，不跨 feature 导入业务 Hook。
- 未修改 `useStoryPreparation.ts`、`api.ts`、后端接口、数据库、Live2D 加载器、目光跟随与歪头限制。

## 实际验证

四项门禁从仓库根目录执行，全部退出 0：

| 门禁 | 结果 |
 --- | --- |
| `pnpm typecheck` | `apps/api` 与 `apps/web` 均通过 |
| `pnpm lint` | Web ESLint 0 warnings / 0 errors，`Architecture checks passed` |
| `pnpm test:web` | 459 / 459 通过，0 fail |
| `pnpm build` | Vite 约 4.18 秒，仅保留既有大于 500kB chunk 提示 |

新增 `preparationSandtable.test.ts` 验证真实关系端点解析、无伪造连线、卡片边缘贝塞尔锚点；`preparationSandtableBehavior.test.tsx` 验证沙盘渲染、悬停高亮、长卷展开与拖放命令；`bookSpiritDrop.test.ts` 覆盖 `preparation-card` 校验。

真实浏览器使用本地 API 与「拾星纪」已有 PostgreSQL 数据，不使用业务 mock：

- 首屏仅墨尺、沙盘、递笺条三件结构；真实演员表骨架卡正常铺牌。
- 成稿视角下 12 张纸牌、6 条真实关系金线、4 张已采用人物来源牌、2 张新人物待审牌、6 张关系待审牌；悬停人物卡时 4 条关联金线高亮，非关联纸牌淡出，SVG 路径无 `NaN` / `Infinity`。
- 长卷展开后完整字段可见；真实鼠标拖放 Live2D 到纸牌后打开细审，未自动生成或采用。
- 390×844 窄屏无横向溢出，递笺条上移到书灵上方，三个采样点均命中递笺条内部；金线路径重算。
- 「整理与轮次」浮层打开 Semi `Select` 后，真实鼠标点击轮次选项，浮层保持打开且轮次切换成功。
- 夜读模式颜色使用既有主题 Token。

## 已知限制

已发起一次真实地点推演，后端真实生成待审地点草稿「盐语礁」（draft `cmxebb2li000sjp3v4vcrmy49`，状态 `pending`）。但该任务 `GET /api/projects/{projectId}/generation-tasks/{taskId}/progress` 持续返回 500，SSE 返回 200 但前端因进度恢复失败停在「正在恢复进度连接」。因此真实流式生成 → 自动铺牌的完整前端闭环尚未验证通过；本阶段未修改后端绕过。

## 本轮审查修复

- 跨轮次打开真实草稿时保留目标详情；取消未保存修改确认后保留当前详情和编辑内容。
- 书灵移动至页面上方不再抬高纸笺；实际重叠时避让保持稳定，上移不会越过沙盘顶部。
- `preparationSandtableBehavior.test.tsx` 增加跨轮次打开、取消切换、远离/重叠/超高书灵和滚动缩放回归测试。

修复后验证：`pnpm typecheck`、`pnpm lint`、`pnpm test:web`、`pnpm build` 均退出 0；Web 464/464 测试通过。API lint 仍为既有占位脚本，构建仍保留既有大 chunk 提示。

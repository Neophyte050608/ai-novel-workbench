# v7.2 环身灵签 Phase 1 交付与验证记录

日期：2026-12-08。

本阶段依据 [Phase 1 计划](../superpowers/plans/2026-12-08-book-spirit-orbit-phase1.md) 与 [v7.2 正式原型](../design/prototypes/book-spirit-paper-ink/README.md)，迁移工作台外壳和案头书灵入口。实施范围是 projects/workspace 的组件、模型、局部 CSS、对应测试，以及共享工作台状态行 CSS。

## 行为和边界

- 轻点书灵或使用 Ctrl/Cmd+K 呼出最多三枚上下文灵签；原方盒浮窗改为各签独立纸面。
- 全书待审灵签默认折叠，展开后跳转到草稿所属真实审阅模块；全部能力目录默认折叠。
- 交代条匹配现有命令入口。进入对应模块后填写生成要求，书灵入口本身不提交生成或保存请求。
- 待审数据来自现有 `listAiDrafts(projectId, { status: 'pending' })`；生成活动和跨模块命令沿用 `bookSpiritBus`。
- 新草稿通过活动事件更新并短暂报信；采纳反馈只表示原模块完成采纳，不把正文激活或摘要确认统称为写入正史。
- 移除工作台顶栏重复书灵入口和侧栏静态头像；侧栏保留状态行与归位动作，推演台导航继续存在。
- 保留位置偏好、自由拖拽和角落灵印。6px 阈值区分点击与拖动，灵签按视口内侧展开并限制高度。
- 使用既有宣纸、墨色 Token。淡紫蓝用于书灵、AI 灵签和待审草稿；普通输入与能力目录仍使用纸墨色。
- 不修改后端接口、数据库 schema、Live2D 加载器或目光跟随实现。沙盘、拖放指读和灵光夹页属于后续阶段，本次不宣称已交付。

## 环境修复

初次根类型检查发现生成任务枚举与已提交 schema 不一致。执行 `pnpm db:generate` 后 API 类型检查通过；仅重新生成 Prisma Client，没有执行迁移或修改 API 源码。

随后发现 Web 的既有 Live2D 依赖尚未安装。执行 `pnpm install --frozen-lockfile`，按已有锁文件补齐 76 个包；没有修改 package.json 或锁文件。Prisma 生成过程有既有 `package.json#prisma` 配置弃用提示，该提示不属于 ESLint。

## 门禁记录

以下结果来自两处浏览器问题修正后的候选，四项命令均重新执行并读取完整结束状态。此前的 effect 清理告警已用捕获请求生命周期对象修正；旧侧栏类名契约已改为检查轻量状态行和无重复头像。没有禁用 lint 规则或删除业务断言。

| 命令 | 最终实际结果 |
| --- | --- |
| `pnpm typecheck` | 退出 0，API 与 Web 均通过 |
| `pnpm lint` | 退出 0，Web ESLint 0 warnings / 0 errors，`Architecture checks passed` |
| `pnpm test:web` | 退出 0，437 tests / 437 pass / 0 fail，约 19.58 秒 |
| `pnpm build` | 退出 0，API 与 Web 均构建成功；Vite 4.04 秒，另提示存在大于 500kB 的压缩后 JS chunk |

对应日志：`/tmp/novel-phase1-{typecheck,lint,test-web,build}-final.log`。若浏览器验收引起后续代码修改，再重跑受影响门禁。

首轮另行执行 `node apps/web/scripts/check-architecture.mjs` 与 `git diff --check`，两者均通过。检查 API、Live2D、事件总线、designTokens 和锁文件均无 diff。

Web 测试日志包含既有 Semi/React `findDOMNode` 弃用提示及测试环境 `act(...)` 提示。项目 API lint 脚本目前仍为占位命令；根 lint 的实际静态分析覆盖 Web ESLint 和架构检查。上述限制与 ESLint 的 0 warnings / 0 errors 要求分别记录，不以忽略告警或调整门槛让门禁通过。

首轮新增灵签测试曾实际失败（11 项中 5 通过、6 失败），覆盖新界面、真实命令与旧入口的差异。最终套件继续保护头部角度限制、自由拖动、待审 API 路径、跨项目过期响应及归位行为。未知或尚未接入的指令现在保留输入并提示选择现有能力。

## 浏览器验收

浏览器验收由独立会话执行，使用 `http://localhost:5173/` 与已有本地 PostgreSQL 数据库，没有迁移或 seed。实际小说为「拾星纪」（`cmx977mso000ajp7qo5uxzo8q`），待审列表为真实 14 份 pending。正常动效模式下 Live2D 状态为 `ready`。

- 昼读 1440×900：查看势力关系页和环身三签，侧栏仅保留状态行、待审计数及归位。
- 夜读 1440×900：同时展开真实待审列表与全部能力，纸墨底色和灵签文字可见。
- 减弱动效：实测 `matchMedia('(prefers-reduced-motion: reduce)').matches === true`，Live2D 降为 `fallback`，观察元素 `animationName === 'none'`。
- 窄屏首次检查发现 320×240 默认书灵 `y=-6` 越顶，以及 375×640 在同时展开待审、能力目录与提示后立绘截获关闭/能力按钮。主实现方已修正实际舞台尺寸与默认位置约束、灵签层级，并更新提示布局测量。
- 修后复查 320×240：书灵约 169.47×210，顶部 12px、底部 222px；灵签为 `(12, 12)`、296×216，可内部滚动，无横向溢出。
- 修后复查 375×640：同时展开 14 份待审、15 个目录入口和蓝图指令提示时，关闭及能力按钮的 `elementFromPoint` 命中均为 true，输入保持。查看最终窄屏截图确认纸条在视口内。
- 真实拖拽至左上 `(129, 44)` 后重新加载，偏好和坐标保持；Ctrl+K 呼出灵签为 `is-v-below is-h-right`，右下默认为 `is-v-above is-h-left`。
- 点击真实关系待审条跳转到 `preparationKind=characters`，没有触发生成或应用。

最终截图位于 `/var/folders/4n/fs6lmwmx6mq9f20n1_c_27000000gn/T/orca-browser-screenshots/`：

| 视口 / 主题 | 截图文件 |
| --- | --- |
| 1440×900 昼读 | `422b4b0c-de32-471d-a741-8680648cffe2-screenshot.png` |
| 1440×900 夜读 | `65382fb3-5f58-458f-bd43-5b8a594b4979-screenshot.png` |
| 375×640 窄屏 | `c920b6ef-5561-480f-9091-fa24a2fa33ae-screenshot.png` |
| 320×240 短窗口 | `0ef1ae0e-932e-4088-ba21-be532b6a5895-screenshot.png` |

上述最终视口验收使用 Orca 的 headless 页面，避免内嵌 native 页面被宿主重置视口。测试没有发起新的生成或应用，轻语由源码及行为测试验证。待审跳转后恢复的历史任务 `cmx97qrzr001wjp7qfehm3ify` 的 progress GET 返回 500，页面显示恢复连接；因此只验证了真实模块跳转，没有验证该历史任务的最终审阅。该请求属于原有任务恢复路径，本阶段未增加其接口。

## 工作区协作

发现多个会话同时接手同目录后，已确定唯一源码写入方；其他会话只读审查、浏览器验收与运行门禁，本记录由独立验证会话维护。未覆盖其他会话的源码修改。

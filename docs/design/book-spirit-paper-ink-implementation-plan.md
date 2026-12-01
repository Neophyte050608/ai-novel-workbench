# 书灵「纸上有灵」实施计划

本计划交给执行代理（Codex 或其他 AI）逐项实施，由 Claude 审查。设计依据见 [book-spirit-paper-ink.md](book-spirit-paper-ink.md)，视觉对照用 [原型](prototypes/book-spirit-paper-ink/README.md)。

---

## 0. 执行代理必读（每个任务都适用）

1. **一次只做一个任务**（T0、T1……），不要顺手做下一个任务的内容。任务之间有依赖，按第 3 节顺序执行。
2. **开工前读**：`AGENT.md`、`CLAUDE.md`、本计划的“全局决定”（第 2 节）和你这个任务的全部条目。只读任务里列出的文件，其余文件不要改。
3. **不要做的事（所有任务通用）**
   - 不改后端（`apps/api`）、Prisma、接口契约。唯一例外：本计划明确写了要在前端 API 模块里加一个请求函数。
   - 不新增页面入口或导航项。“记忆册”不做。
   - 不显示未实现功能的可点击按钮，不伪造数字或状态（例如没有真实的待审草案数，就不要显示数字）。
   - 不用 `SideSheet` / `Drawer`（用户明确不喜欢侧边抽屉，`check-architecture.mjs` 也会拦）。
   - 不删测试来求通过。测试只能按任务里写明的方式修改。
   - 不 `git commit` / `git push`，改动留给审查。
   - 不引入新的 npm 依赖，也不引入 Web 字体。
4. **环境**：PATH 里没有 pnpm，统一用 `npx -y pnpm@9.15.0 <命令>`。下文简写为 `PNPM`。
5. **每个任务结束都要跑一遍的验收命令**（在仓库根目录执行）：
   ```
   PNPM typecheck
   PNPM --filter @ai-novel/web build
   PNPM --filter @ai-novel/web lint
   PNPM --filter @ai-novel/api exec tsx --test "../web/test/*.test.ts" "../web/test/*.test.tsx"
   ```
   这些命令在 T0 里都会跑一次基线，之后与基线对比：**不允许新增失败**。
6. **报告**：每个任务完成后，在 `docs/development/book-spirit-paper-ink-progress.md` 末尾追加一节，格式如下：
   ```
   ## T<编号> <标题> — <日期>
   - 改动文件：…
   - 新增/修改的测试：…
   - 验收命令结果：typecheck ✅/❌，build ✅/❌，lint ✅/❌，测试 通过 N / 失败 M（失败项与基线是否一致）
   - 与计划不一致之处及原因：…
   - 未完成项：…
   ```
7. **CSS 放置规则**：全局 CSS（`app/*.css`）只放外壳、token 和全局 Semi 修正。共享组件样式放 `shared/ui/**` 自己的 css。领域样式放对应 `features/**` 的 css。
8. **文案**：新增的界面文案加到 `apps/web/src/shared/i18n/zh-CN.ts`，用 `t('…')` 取。已有的硬编码中文不要顺手迁移，因为有测试按字面断言这些中文。

---

## 1. 现状要点（已核实，供理解）

| 事项 | 现状 |
|---|---|
| CSS 加载顺序 | `main.tsx` 依次加载 `semi.min.css`、`designTokens.css`、`app.css`、`completion.css`、`prototypeTheme.css`、`businessLayout.css` |
| 主题切换 | `useSystemTheme` 设置 `body[theme-mode=dark]`；`App.tsx` 在 `.book-spirit-app` 上设置 `data-spirit-theme` |
| 写死旧色板的测试 | `designTokens.test.ts`、`bookSpiritVisualParity.test.ts` |
| 测试路径错误 | `architectureChecks.test.ts` 把根目录写死成别人的 macOS 路径，在本机必然失败 |
| SideSheet 限制 | `check-architecture.mjs` 禁止 features 源码中出现 `SideSheet`/`Drawer` 字样（子串匹配，注释里出现也算） |
| 卷宗 AI 工作区 | `ProjectDossier.tsx` 里的 Semi `Modal`。测试 `projectAiUiContract.test.ts:14` 断言 `<Modal title="AI 故事雏形与基础草案工作区"` |
| AI 忙碌标志 | `useProjectProfileDrafts` 只有一个 `aiBusy`，生成、保存、丢弃、应用共用，**分不出真实模型请求** |
| 待审草案数 | 工作台壳拿不到项目级待审草案数 |
| 人物/地点列表接口 | 一次返回全部，没有分页。前端人物每页 10 条，是纯前端分页 |
| 地点/势力层级 | 接口返回了 `parentId`，但 `adapters.ts` 没把它放进记录 |
| 人物所属势力 | 人物列表不含所属势力 |
| 关系图 | vis-network，关闭了物理引擎，所有人物排成一个圆，人多了看不清 |
| 章节页分卷 | 拿不到分卷（`listVolumes` 在 planning feature 里），章节列表平铺 |
| 章节进度请求 | 进入章节页会为每章发约 2 个请求，100 章约 200 个（性能隐患，本计划不改，只记录） |
| 虚拟滚动 | 没有虚拟滚动库 |
| 字体 | 没有加载任何 Web 字体 |

---

## 2. 全局决定（执行时不要再讨论）

| 编号 | 决定 |
|---|---|
| G1 | 保留所有 `--spirit-*` 变量名，只改值；需要时新增变量。紫色变量 `--spirit-lilac*` 保留，语义改为“只用于 AI / 书灵”。 |
| G2 | Semi 主色映射到墨色：浅色 `#2b2a30`，深色 `#ece5d8`。深色下主按钮文字要改成深色（见 T1）。 |
| G3 | 纸页圆角统一用新变量 `--spirit-radius-paper: 6px`。`≤4px` 的小圆角和 `999px` 的胶囊不动。 |
| G4 | 卷宗 AI 审阅**继续用居中 `Modal`**，外观改成“夹页”（加 className，左缘一道灵光）。不换成 SideSheet，也不换成 EditorDialog。 |
| G5 | 长文折叠**按字数判断**（超过 260 字折叠），不测量行高。折叠处必须显示“展开全文 · N 字”。 |
| G6 | 大列表不引入虚拟滚动库，用 CSS `content-visibility: auto; contain-intrinsic-size: auto 48px` 加分组折叠解决。 |
| G7 | 人物行**不显示所属势力**（拿不到数据）。 |
| G8 | 书灵头像情绪只接真实信号。壳层拿不到待审数时固定显示 `idle`（“候笔”），不显示数字。 |
| G9 | 章节页通过在 `features/chapters/api.ts` 新增 `listVolumes` 请求拿到分卷（与 planning 的同名函数调用同一接口）。**不要**跨 feature 导入 planning。 |
| G10 | 关系图继续用 vis-network，改成“聚焦一人”的布局。节点位置由纯函数算出，物理引擎保持关闭。 |
| G11 | 动效全部写成 CSS class，通过加类名或重新加类名来触发。`prefers-reduced-motion: reduce` 下一律 `animation: none`。 |

### 2.1 色板值（T1 使用）

以下是 `designTokens.css` 两个主题块里各变量的新值。

| 变量 | 浅色 | 深色 |
|---|---|---|
| `--spirit-canvas` | `#f3eee5` | `#1a1917` |
| `--spirit-canvas-soft` | `#ece5d8` | `#23211e` |
| `--spirit-surface` | `#fbf8f1` | `#26231f` |
| `--spirit-paper` | `#fdfaf4` | `#2a2722` |
| `--spirit-paper-2` **(新)** | `#f6f1e6` | `#2d2a25` |
| `--spirit-rail` | `#f7f3ea` | `#221f1c` |
| `--spirit-surface-glass` | `rgba(251,248,241,.94)` | `rgba(38,35,31,.94)` |
| `--spirit-surface-hover` | `#f1ebdf` | `#322e28` |
| `--spirit-ink` | `#2b2a30` | `#ece5d8` |
| `--spirit-ink-2` | `#5d5a63` | `#b9b0a2` |
| `--spirit-ink-3` | `#76717c` | `#9a9184` |
| `--spirit-ink-wet` **(新，只用于边框和占位文字)** | `#a29d96` | `#6f685f` |
| `--spirit-lilac` | `#7963b3` | `#b6a2ee` |
| `--spirit-lilac-2` **(新)** | `#8d9be8` | `#9fb0ff` |
| `--spirit-lilac-soft` | `rgba(121,99,179,.10)` | `rgba(182,162,238,.12)` |
| `--spirit-lilac-border` | `rgba(121,99,179,.35)` | `rgba(182,162,238,.35)` |
| `--spirit-lilac-glow` **(新)** | `rgba(141,155,232,.35)` | `rgba(159,176,255,.40)` |
| `--spirit-gold` | `#a58449` | `#d4b170` |
| `--spirit-gold-text` **(新，小号金色文字用)** | `#86672f` | `#d4b170` |
| `--spirit-gold-bright` | `#b79961` | `#e5c78f` |
| `--spirit-gold-soft` | `rgba(165,132,73,.13)` | `rgba(212,177,112,.13)` |
| `--spirit-gold-border` | `rgba(165,132,73,.35)` | `rgba(212,177,112,.35)` |
| `--spirit-cinnabar` | `#b5473a` | `#e07a6a` |
| `--spirit-cinnabar-deep` | `#963a2f` | `#c4604f` |
| `--spirit-cinnabar-soft` | `rgba(181,71,58,.10)` | `rgba(224,122,106,.13)` |
| `--spirit-cinnabar-border` | `rgba(181,71,58,.32)` | `rgba(224,122,106,.35)` |
| `--spirit-jade` / `-soft` / `-border` | 不变 | 不变 |
| `--spirit-border` | `#e3dccf` | `#3a352e` |
| `--spirit-border-strong` | `#cfc5b3` | `#4d463c` |
| `--spirit-shadow-sm` | `0 1px 0 rgba(255,255,255,.7) inset,0 10px 30px -18px rgba(70,52,30,.35)` | `0 10px 30px -16px rgba(0,0,0,.7)` |
| `--spirit-shadow-md` | `0 18px 40px -20px rgba(70,52,30,.40)` | `0 18px 40px -16px rgba(0,0,0,.75)` |
| `--spirit-shadow-gold` | `0 12px 40px -20px rgba(165,132,73,.35)` | `0 12px 40px -20px rgba(212,177,112,.30)` |
| `--spirit-shadow-lilac` | `0 18px 40px -18px rgba(90,80,170,.45)` | `0 18px 44px -16px rgba(120,110,230,.45)` |
| `--spirit-sheen-color` | `rgba(165,132,73,.08)` | `rgba(212,177,112,.08)` |
| `--spirit-font-serif` | `'Noto Serif SC','Source Han Serif SC','Songti SC','STSong','SimSun',serif` | 同左 |
| `--semi-color-primary` / `-hover` / `-active` | `#2b2a30` / `#3d3b44` / `#1e1d22` | `#ece5d8` / `#f6f0e4` / `#fffaf0` |
| `--semi-color-primary-light-default` / `-hover` / `-active` | `rgba(43,42,48,.06)` / `.10` / `.14` | `rgba(236,229,216,.08)` / `.12` / `.16` |
| `--semi-color-text-0` / `1` / `2` / `3` | `#2b2a30` / `#5d5a63` / `#5d5a63` / `#76717c` | `#ece5d8` / `#b9b0a2` / `#b9b0a2` / `#9a9184` |
| `--semi-color-bg-0` / `1` / `2` | `#fbf8f1` / `#fbf8f1` / `#fdfaf4` | `#26231f` / `#26231f` / `#2a2722` |
| `--semi-color-border` | `#e3dccf` | `#3a352e` |
| `--semi-color-fill-0` | `rgba(43,42,48,.04)` | `rgba(236,229,216,.06)` |

另外在 `:root` 的公共块（第 33 行那一行）里新增：
- `--spirit-radius-paper:6px`
- `--spirit-font-body:'Noto Sans SC','PingFang SC','Microsoft YaHei',sans-serif`（替换原值）

---

## 3. 任务顺序与依赖

```
T0 ─► T1 ─► T2 ─► T3 ─┬─► T4（壳）
                      ├─► T5（卷宗只读）─► T6（AI 夹页）
                      ├─► T7（人物名录）─► T8（通用实体）─► T9（地点/势力树）
                      ├─► T10（章节执笔）
                      └─► T11（关系脉络）
T4–T11 全部完成 ─► T12（全站巡检）
T13（记忆册）：阻塞，等用户确认导航位置并另行设计数据接口
```

| 期 | 任务 |
|---|---|
| P1 | T0–T6 |
| P2 | T7–T9 |
| P3 | T10–T11 |
| P4 | T12（T13 另议） |

每个任务交付后由 Claude 审查，通过后再开下一个。

---

## T0 环境与基线

**目标**：能跑起全部验收命令，并记录改造前的基线。

**步骤**
1. 仓库根目录执行 `npx -y pnpm@9.15.0 install`。
2. 修复 `apps/web/test/architectureChecks.test.ts`：把写死的 `root = '/Users/bytedance/…'` 改为根据测试文件位置计算仓库根：
   ```ts
   import { fileURLToPath } from 'node:url';
   const root = fileURLToPath(new URL('../../..', import.meta.url));
   ```
   测试里其余拼路径的写法相应调整为 `path.join(root, …)`。不要改断言内容。
3. 在根 `package.json` 的 `scripts` 里新增：
   ```json
   "test:web": "pnpm --filter @ai-novel/api exec tsx --test \"../web/test/*.test.ts\" \"../web/test/*.test.tsx\""
   ```
   同时在 `CLAUDE.md` 的“Development commands”表格里加一行说明。
4. 依次运行第 0 节第 5 条的四条命令（测试用 `PNPM test:web`）。
5. 新建 `docs/development/book-spirit-paper-ink-progress.md`，写入“基线”一节：
   - 每条命令的结果
   - 测试的通过数与失败数
   - **失败测试的完整名单**

**验收**：`architectureChecks.test.ts` 在本机通过（若仍因其它原因失败，写清原因）；基线记录完整。

---

## T1 色板 token 与深色主按钮

**依赖**：T0

**改动文件**
- `apps/web/src/app/designTokens.css`
- `apps/web/src/app/prototypeTheme.css`
- `apps/web/test/designTokens.test.ts`
- `apps/web/test/bookSpiritVisualParity.test.ts`

**步骤**
1. 按第 2.1 节表格替换 `designTokens.css` 里浅色、深色两个块的值，并加入标“新”的变量。第 1 行注释改为：
   ```
   /* Paper & ink palette (docs/design/book-spirit-paper-ink.md); lilac is reserved for AI / book spirit. */
   ```
2. `prototypeTheme.css`：把对 `.book-spirit-app` 写死的 `font-family:'Noto Sans SC','PingFang SC',sans-serif` 和 `--semi-font-family` 改为 `var(--spirit-font-body)`。
3. 深色主按钮文字：在 `prototypeTheme.css` 增加一条规则：
   ```css
   .book-spirit-app[data-spirit-theme=dark] .semi-button-primary.semi-button-solid,
   body[theme-mode=dark] .semi-button-primary.semi-button-solid { color: var(--spirit-canvas); }
   ```
   浅色不需要处理，Semi 默认白字。
4. 找出主按钮样式 `.spirit-primary-button` 用到 `--spirit-lilac` 的地方（`prototypeTheme.css:5`），改为墨色：
   - `background: var(--spirit-ink)`
   - 文字色 `var(--spirit-canvas)`
5. 修改测试：
   - `designTokens.test.ts`：第 9、10 行的 `#ece9f3`、`#181622` 改为 `#f3eee5`、`#1a1917`。
   - `bookSpiritVisualParity.test.ts`：
     - 测试名改为 `runtime declares the paper & ink palette in both themes`。
     - 第 7 行数组改为 `['#f3eee5','#fbf8f1','#fdfaf4','#2b2a30','#b5473a','#1a1917','#26231f','#2a2722','#ece5d8']`。
     - 再加一条断言 `css.includes('#7963b3')`，确保 AI 紫色仍然声明着。

**不要做**：不改任何组件、不改其它 CSS 文件里的颜色（留给 T2）。

**验收**：四条命令全部通过，或失败项与基线一致。在报告里写一句：浅色主按钮为墨底白字，深色主按钮为米白底墨字。

---

## T2 写死颜色清扫与圆角统一

**依赖**：T1

**步骤**
1. 把下列写死颜色改为 token（逐条处理，每条在报告里列出旧值和新值）：

   | 位置 | 改为 |
   |---|---|
   | `app/prototypeTheme.css:27-29`，书脊 `#696189`、`#466f71`、`#9d7585`、`#fff5e9`、`#302d42` | 在 `designTokens.css` 两个主题块新增 `--spirit-spine-1:#3b3a40; --spirit-spine-2:#5b6b62; --spirit-spine-3:#4a4f6b; --spirit-spine-text:#f6efe2`（深色同值），这里引用它们 |
   | `app/app.css:125`、`:413`、`:585`、`:673` 的纸色渐变 | `var(--spirit-paper)` / `var(--spirit-paper-2)` / `var(--spirit-surface)` |
   | `app/app.css:543` 的金色 rgba | `var(--spirit-gold-border)` |
   | `app/app.css:615` 的紫色阴影 | `var(--spirit-shadow-lilac)` |
   | `app/app.css:719` 的朱砂阴影 | 删除该阴影（主按钮已改为墨色） |
   | `shared/ui/workbench/workbenchShell.css:24`，`#fffaf5` | `var(--spirit-paper)` |
   | `features/projects/projectSurfaces.css:10、23、26、49、99、106、159` | 金色 → `--spirit-gold-soft` / `--spirit-gold-border`；白色/纸色 → `--spirit-paper` / `--spirit-surface`；阴影 → `--spirit-shadow-sm` |
   | `features/entities/entitySurfaces.css:114、156、161` | 金色 → `--spirit-gold-soft`；青绿 → `--spirit-jade-soft` |
   | `features/projects/ProjectProfileAiWorkspace.tsx` 内联样式里的 7 处 rgba | 纸色 → `var(--spirit-paper)`；阴影 → `var(--spirit-shadow-sm)`；`rgba(0,100,250,…)` → `var(--spirit-lilac-soft)`；diff 的红/绿 → `var(--spirit-cinnabar-soft)` / `var(--spirit-jade-soft)` |
   | `features/relationships/CharacterRelationCanvas.tsx:50-52` 的回退色 | 改为新色板对应的浅色值：`#fbf8f1`、`#2b2a30`、`#76717c`、`#cfc5b3`、`#a58449`、`#b5473a` |
   | `shared/ui/book-spirit/BookSpiritPrimitives.tsx:68`，`stroke="var(--spirit-lilac)"` | 保留（属于 AI 语义） |

   **注意**：`bookSpiritSecondBatch.test.ts` 要求 `sceneWorkspace.css` 第 1 行注释之后那一段**不能出现任何 hex/rgba 字面量**，并且仍要包含 `var(--spirit-lilac-soft)`。改这些文件时只用 `var(...)`。
2. 圆角：在全部 `apps/web/src/**/*.css` 中，把 `border-radius` 的 `10px`–`18px` 改为 `var(--spirit-radius-paper)`。
   - 在全部 `apps/web/src/**/*.tsx` 内联样式中，把 `borderRadius: 10`、`12`、`14` 改为 `'var(--spirit-radius-paper)'`。
   - `2px`–`4px`、`999px`、`50%`，以及书脊那种不对称写法（如 `2px 5px 5px 2px`）不动。
3. `docs/development/ui-guidelines.md` 第 7 行“卡片圆角统一 `12px`”改为“纸页圆角统一 `var(--spirit-radius-paper)`（6px）”。

**不要做**：不改布局、不改类名、不把单行规则拆成多行（`bookSpiritSecondBatch.test.ts` 和 `bookSpiritUiContract.test.ts:159-162` 对部分规则按原格式匹配）。

**验收**：
- 执行 `grep -rnE "#[0-9a-fA-F]{3,8}\b|rgba?\(" apps/web/src --include=*.css`，结果中除 `designTokens.css` 外只剩上表明确保留的项。
- 四条命令通过，或失败项与基线一致。

---

## T3 材质与动效基础组件

**依赖**：T2

**新增文件**
- `apps/web/src/shared/ui/book-spirit/PaperPrimitives.tsx`
- `apps/web/src/shared/ui/book-spirit/paperPrimitives.css`（在 `PaperPrimitives.tsx` 顶部 import）
- `apps/web/src/shared/ui/book-spirit/bookSpiritMotion.css`（同样在 `PaperPrimitives.tsx` 顶部 import）
- `apps/web/test/paperPrimitives.test.tsx`

在 `book-spirit/index.ts` 里加上 `export * from './PaperPrimitives'`。

### 组件与 props（照此签名实现）

```ts
export type CanonStatusLike = 'draft' | 'confirmed' | 'archived' | string | null | undefined;
export function CanonMark(props: { status: CanonStatusLike; withLabel?: boolean }): JSX.Element;
```
- `confirmed`：朱印。class `spirit-canon spirit-canon--confirmed`，文字“正史”，不带文字时显示“印”。
- `archived`：褪墨。`--archived`，“归档”/“档”。
- 其余（含空值）：未干墨。`--draft`，“草稿”/“稿”。
- 根元素都带 `aria-label`，取完整文字。

```ts
export function ImportanceTicks(props: { value?: number | null; max?: number }): JSX.Element;
```
- 默认 `max = 10`，`value` 先夹在 `0..max` 之间，非数字当 0。
- 渲染 `max` 个 `<i>`，前 `value` 个带 `is-on`。
- 根元素 `title` 和 `aria-label` 都是“重要度 N”。

```ts
export function SpiritLightCard(props: { settled?: boolean; className?: string; children: ReactNode }): JSX.Element;
```
- class `spirit-light-card`。`settled=true` 时加 `is-settled`，样式变为纸面并播放一次落墨动画。

```ts
export function ReadingField(props: {
  id?: string;               // 用于目录跳转，渲染到根元素 id
  label: string;
  value?: string | number | null;
  foldAfterChars?: number;   // 默认 260
  expanded?: boolean;        // 受控；不传则组件内部管理
  onExpandedChange?: (next: boolean) => void;
  emptyActions?: ReactNode;  // 空值时右侧动作（只传已实现的动作）
  highlighted?: boolean;     // true 时播放一次 just-inked 高亮
}): JSX.Element;
```
- **空值**（`null`、`undefined`、去空格后为空字符串）：渲染一行 class `spirit-reading spirit-reading--empty`，左侧标签，中间文字“未落笔”（i18n），右侧放 `emptyActions`。**数字 0 不算空**。
- **非空**：左列是标签和“N 字”（N 为 `[...String(value)].length`），右列是衬线正文（`white-space: pre-wrap`）。
- **折叠**：字数大于 `foldAfterChars` 且未展开时，加 class `is-folded`（CSS 限高 7 行并渐隐），下方是 Semi `Button theme="borderless"`，文字“展开全文 · N 字”。展开后按钮文字为“收起”。

```ts
export function EmptyFieldsFold(props: { labels: string[]; children?: ReactNode }): JSX.Element | null;
```
- `labels` 为空时返回 `null`。
- 否则渲染 `<details class="spirit-empty-fold">`，`<summary>` 为“未填写 N 项 · 甲、乙、丙”，`children` 放在 details 里。

```ts
export function VersionSourceMark(props: { source?: string | null }): JSX.Element;
```
- `user`→“笔”，`ai`→“灵”（class `is-ai`，灵光色），`imported`→“卷”，其它→“笔”。

```ts
export const spiritMotion = {
  inkSettle: 'spirit-anim-ink-settle', dissipate: 'spirit-anim-dissipate', stamp: 'spirit-anim-stamp',
  lamp: 'spirit-anim-lamp', pageTurn: 'spirit-anim-page-turn', reveal: 'spirit-anim-reveal', justInked: 'spirit-anim-just-inked',
} as const;
export function replayAnimation(el: Element | null, className: string): void; // 移除类 → 强制重排 → 再加类
```

### 样式

- `paperPrimitives.css`：从原型 `pages2.css` 的 `.cmark`、`.ticks`、`.rd`、`.empty-fold` 和 `motion.css` 的 `.light-card` 改写，类名换成上面的 `spirit-*` 前缀，颜色全部用 token。
- `bookSpiritMotion.css`：从原型 `motion.css` 移植以下动画，keyframes 统一加 `spirit-` 前缀：
  - `ink-settle`、`ink-bloom`、`dissipate`、`stamp`（含 `stamp-ring`）
  - `lamp-on`、`page-turn`（含 `page-sweep`）、`char-in`（墨字显影）、`just-inked`
  - `converge` / `core-breathe`（凝墨）、`thread-draw`
- 文件末尾写：
  ```css
  @media (prefers-reduced-motion: reduce) { [class*="spirit-anim-"], .spirit-light-card, .spirit-reading { animation: none !important; transition: none !important; } }
  ```

### 改造 `BookSpiritRitualStage`

- 视觉换成原型的“凝墨”：中心头像 + 汇聚光点 + 呼吸墨核，参考原型 `motion.css` 的 `.condense`。
- 只在 `active=true` 时播放循环动画。
- props 不变；“凝墨中 / 候笔”文字改走 i18n。

### 测试（`paperPrimitives.test.tsx`）

开头照 `entityModuleBehavior.test.tsx` 引入 `./setupDom.ts`，用 `@testing-library/react` 的 `render`。需覆盖：
1. `CanonMark`：三种状态加 `null` 输出正确的类名和 aria-label。
2. `ImportanceTicks`：`value=12` 夹到 10；`value=-1` 当 0；`value=3` 时恰好 3 个 `is-on`。
3. `ReadingField`：
   - 空字符串和 `null` 显示“未落笔”；`0` 不显示“未落笔”。
   - 300 字默认折叠且按钮文字含“300 字”，点击后不再有 `is-folded`。
   - 100 字不折叠且没有按钮。
   - 受控 `expanded={true}` 时不折叠。
4. `EmptyFieldsFold`：空数组渲染为空；三个标签时 summary 为“未填写 3 项 · 甲、乙、丙”。

**验收**：四条命令通过；新测试全部通过。

---

## T4 工作台壳

**依赖**：T3

**改动文件**
- `shared/ui/workbench/WorkbenchShell.tsx`
- `shared/ui/workbench/workbenchShell.css`
- `features/projects/workspace/ProjectWorkspace.tsx`
- `app/prototypeTheme.css` 中 `.spirit-workbench-*` 相关覆盖

**步骤**
1. 导航项 glyph 做成 22×22 小方印：
   - 默认：边框 `--spirit-border-strong`，圆角 3px，字色 `--spirit-ink-3`。
   - 选中：底色 `--spirit-cinnabar`，字色 `--spirit-paper`，`transform: rotate(-4deg)`。
   - 选中项左侧加 2px 金线竖条（`::before`），首次出现播放 `spirit-thread-draw`。
2. 分组标题：`--spirit-gold-text`，衬线，11px，`letter-spacing: .2em`。
3. 计数：右对齐，11px，`--spirit-ink-3`，`font-variant-numeric: tabular-nums`。
4. 保留 `spirit-workbench-thread` 元素和类名（`bookSpiritUiContract.test.ts:166-168` 依赖它）。
5. 删除顶部 `.spirit-workbench-focus-card`（那个写死的“灵”印和“书灵案台”文字）。改为在 `ProjectWorkspace.tsx` 给壳传 `companion`：
   ```tsx
   <div className="spirit-workbench-companion"><BookSpiritAvatar size="sm" mood="idle" /><span>{t('workspace.spirit.idle')}</span></div>
   ```
   - i18n 新增 `workspace.spirit.idle: '书灵在侧 · 候笔'`。
   - 壳里把 `companion` 渲染在 rail 底部（`margin-top: auto` 推到底）。
   - **不要显示任何数字。**
6. rail 背景 `--spirit-rail`，右侧 1px `--spirit-border`。导航项悬停背景 `--spirit-gold-soft`，选中背景 `--spirit-paper-2`。
7. 1080px 以下保持现有的横向滚动导航，只换样式。

**不要做**：不增删导航项，不改 `workspaceNavigation.ts` 的数据。

**验收**：四条命令通过；在报告中附浅色、深色的截图，或说明无法启动的原因。

---

## T5 小说卷宗只读页

**依赖**：T3

**改动文件**
- `features/projects/dossier/ProjectDossier.tsx`
- `features/projects/dossier/projectDossierModel.ts`
- 新增 `features/projects/dossier/DossierToc.tsx`
- 新增 `features/projects/dossier/useDossierScrollSpy.ts`
- `features/projects/projectSurfaces.css`（卷宗样式写在这里）
- `app/businessLayout.css`（只在必要时改）
- 测试：`dossierDisplayParity.test.ts`、`dossierDensity.test.ts`，新增 `dossierModel.test.ts`

### 模型（`projectDossierModel.ts` 新增纯函数）

```ts
export type DossierTocItem = { key: string; label: string; filled: boolean; chars: number; target: 'banner' | 'field' };
export type DossierTocGroup = { title: string; filledCount: number; total: number; items: DossierTocItem[] };
export function getDossierTocGroups(project: Project): DossierTocGroup[];
```
- 分组与顺序完全按 `projectInfoGroups`。
- `title`、`subtitle`、`status`、`language`、`estimatedChapters`、`wordsPerChapter` 的 `target` 为 `'banner'`，其余为 `'field'`。
- `filled` 用现有的 `hasDisplayValue` 判断。
- `chars` 只对 `long` 字段计算，其余为 0。

```ts
export function getDossierCompleteness(project: Project): { filled: number; total: number }; // total 恒为 20
```

### 页面结构（只读态）

```
ModuleShell（标题、描述、右侧按钮保持现状）
└ div.spirit-dossier（两列网格：210px 目录 | 内容）
   ├ DossierToc（sticky，top: 16px）
   │   每组：组标题 + “已填/总数”；每项：灯（已填为金点，未填为空心）+ 标签 + 字数
   │   点击：banner 类跳到页头，field 类滚动到 id="dossier-field-<key>"
   │   当前可见字段高亮（useDossierScrollSpy）
   │   底部两个按钮：全部展开 / 折叠长文
   └ 内容列
      ├ <SheenCard className="spirit-dossier__banner">   ← 保留此类名，内部不得放 Button
      │   状态印（SpiritStamp）· 完整度点阵（20 个点）+ “完整度 N/20”
      │   h2 书名 + 副标题
      │   类型与标签：主类型（isPrimary）用 SpiritSealTag tone="cinnabar"，其他类型 tone="gold"，Tag 用 tone="default"
      │   <dl className="spirit-dossier__metadata">   ← 保留此类名和元素：状态、语言、预计章节、单章字数
      └ 三个分组卡片（基础信息 / 创意设定 / 风格与篇幅），每组标题 + “已填 x/y”
          组内按 projectInfoGroups 顺序，跳过 banner 类字段，每个字段用
          <ReadingField id={`dossier-field-${key}`} label value expanded onExpandedChange
                        emptyActions={<Button theme="borderless" size="small" onClick={startEdit}>补写</Button>} />
```

- 展开状态：`ProjectDossier` 持有 `const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set())`。
  - “全部展开”放入全部长字段的 key。
  - “折叠长文”清空。
- 卷宗完全为空时，保留现有的 `BookSpiritEmptyState`。
- **删除**底部的 `<details className="spirit-dossier__missing">`，空字段已在原位显示。
- `useDossierScrollSpy(ids: string[])`：用 `IntersectionObserver`（`rootMargin: '-30% 0px -60% 0px'`）返回当前 id。环境里没有 `IntersectionObserver`（例如 jsdom）时直接返回 `undefined`，不报错。
- 600px 以下：目录改为内容上方的横向可滚动条。

### 测试

- `dossierDisplayParity.test.ts:12`：把对 `<details className="spirit-dossier__missing"` 的断言改为对 `<ReadingField` 和 `emptyActions` 的断言。测试标题同步改为说明“空字段原位显示”。
- `dossierDensity.test.ts`：保持通过，必要时只改选择器匹配方式，不删断言。
- 新增 `dossierModel.test.ts`：
  - 20 个字段都出现在目录里，分组数为 3。
  - 6 个字段的 `target` 为 `'banner'`。
  - 空字符串算未填，`0` 算已填。
  - `chars` 对长字段计数正确。

**验收**：四条命令通过；附卷宗页截图（浅色加深色，最好包含一个超过 260 字的长字段）。

---

## T6 卷宗 AI 补全“夹页”

**依赖**：T5

**改动文件**
- `features/projects/dossier/ProjectDossier.tsx`
- `features/projects/dossier/useProjectProfileDrafts.ts`
- `features/projects/ProjectProfileAiWorkspace.tsx`
- `features/projects/projectSurfaces.css`
- 测试

**步骤**
1. **容器**：保持 `<Modal title="AI 故事雏形与基础草案工作区" …>`（测试断言这一行），只加 `className="spirit-folio-dialog"`。CSS 做三件事：
   - 左缘 3px 灵光渐变（`--spirit-lilac` → `--spirit-lilac-2`）。
   - 纸面背景。
   - 标题衬线。
2. **区分真实请求**：在 `useProjectProfileDrafts` 新增并返回 `aiGenerating: boolean`。
   - 只在 `handleGenerateProjectProfile` 和 `handleRegenerateDraft` 的请求期间为 `true`。
   - 必须在 `finally` 中复位，关闭或重开工作区时也要复位。
   - `aiBusy` 语义不变。
   - `ProjectProfileAiWorkspace` 中 `BookSpiritRitualStage active` 改为 `aiGenerating`。
3. **审阅字段块**：在 `ProjectProfileDraftReviewColumn` 中，同时作用于卷宗和新建页。
   - 删除每个字段的状态 Tag（将应用 / 已跳过 / 无变化）和“应用此建议 / 跳过”两个按钮。
   - 改为 Semi `RadioGroup type="button"`，两个选项：“采用灵稿”（值 `use_ai`）、“保留原文”（值 `keep_current`），`onChange` 调用现有 `onDecisionChange(key, value)`。
   - “编辑”按钮保留。
   - 字段内容改为左右两栏：
     - 左“当前”：纸面卡，显示 `currentValues[key]`，空值显示“（未填写）”。
     - 右“灵稿”：`SpiritLightCard`，显示 `values[key]`；处于编辑态时沿用现有编辑控件。
   - 两栏各自限高约 220px，内容可滚动。
   - 选“保留原文”时，右栏降饱和、半透明，左栏加金色左边线。
   - `getProjectProfileDraftFieldStatus` 结果为 `unchanged` 的字段只渲染一行：“{label} · 与当前一致，无需处理”。
   - `LongChangeDiff` / `ShortChangeDiff` 的红绿对照由上面的左右两栏取代；若测试依赖这两个组件名，保留组件名，改它们的内部实现。
4. **应用后高亮**：`useProjectProfileDrafts.handleApplyDraft` 在调用前，算出决定为 `use_ai` 且有变化的字段 key 列表；应用成功后写入新返回值 `recentlyAppliedKeys: string[]`，1.5 秒后清空。
   - `ProjectDossier` 对这些 key 对应的 `ReadingField` 传 `highlighted`。
   - 草稿字段 key 与卷宗字段 key 同名时才高亮，`compressedStory` 等对不上的忽略。
5. 把 `ProjectProfileAiWorkspace.tsx` 内联样式里 T2 没处理到的颜色全部换成 token。

**不要做**：不改接口、不改草稿状态机、不改三栏网格的 `gridTemplateColumns`（`projectAiUiContract.test.ts:26` 断言了它）、不显示上下文来源纸签（拿不到数据）。

**测试**
- `projectAiUiContract.test.ts` 必须继续通过。
- 新增或扩展测试，覆盖：
  - `aiGenerating` 只在生成或重生成时为 true，保存编辑、应用、丢弃时为 false。用 mock 的 `draftApi` 加 `renderHook`，参照 `projectDraftWorkflow.test.tsx`。
  - 切换 RadioGroup 会调用 `onDecisionChange`。

**验收**：四条命令通过；附截图：生成中（凝墨）、审阅态（含一条“与当前一致”的字段）。

---

## T7 人物分层名录

**依赖**：T3

**改动文件**
- `features/entities/EntityModule.tsx`
- `features/entities/model.ts`
- 新增 `features/entities/CharacterRoster.tsx`
- `features/entities/characterDirectory.css`
- `test/characterDirectory.test.ts`
- 相关 i18n

### 模型（`model.ts`）

```ts
export type ImportanceTier = { key: 'core' | 'major' | 'minor' | 'extra'; min: number; max: number };
export const importanceTiers: ImportanceTier[] = [
  { key: 'core', min: 8, max: 10 }, { key: 'major', min: 5, max: 7 }, { key: 'minor', min: 1, max: 4 }, { key: 'extra', min: 0, max: 0 },
];
export function groupByImportanceTier(records: EntityRecord[]): Array<{ tier: ImportanceTier; records: EntityRecord[] }>;
// importance 为空当 0，大于 10 归入 core；空分组不返回；组内保持传入顺序
export type RosterSort = 'importance' | 'name' | 'updated';
export function sortRoster(records: EntityRecord[], sort: RosterSort): EntityRecord[];
// importance：降序，同分按名字 localeCompare(zh)；name：名字升序；updated：updatedAt 降序，空值排最后
```

删除 `entityDirectoryPage` 及其测试，它会变成无用代码。

### 名录 UI（只对 `config.kind === 'characters'` 生效）

- 筛选条在现有基础上，最右侧加一个“排序”Select（三个选项，文案走 i18n）。
- 去掉 Semi `Pagination` 和“每页 10 位”的文字。
- 列表区为一个滚动容器（`max-height: calc(100vh - 240px); overflow: auto`），顶部一行写“{总数} 位人物”，有筛选时追加“· 筛出 {n}”和一个“清除”按钮。
- 排序为 `importance` 时按分层渲染：
  - 每层标题 `position: sticky; top: 0`，内容为层名（核心 / 要角 / 配角 / 路人）、“重要度 a–b · n 位”和折叠箭头。
  - “路人”层默认折叠。有搜索词时所有层展开。
  - 折叠状态存在组件 state 里，不持久化。
- 其他排序：不分层的平铺列表。
- 每行固定 48px：
  - 左：圆形首字（核心层加金边）。
  - 中：两行，名字（衬线）加生命状态小标（只在非“存活”时显示：已故 / 失踪 / 未知），第二行“定位 · 类型”。
  - 右：`ImportanceTicks` 和 `CanonMark`。
  - 行 CSS 加 `content-visibility: auto; contain-intrinsic-size: auto 48px`。
  - 选中行背景 `--spirit-paper-2`，左侧 2px 金线。
  - `archived` 行半透明。
- 搜索命中的子串用 `<mark>` 包起来（用文本拆分实现，**不要用 `dangerouslySetInnerHTML`**）。
- 键盘：列表容器 `tabIndex=0`，按 ↑/↓ 切换选中项并 `scrollIntoView({ block: 'nearest' })`。
- 选中某人时，若他所在的层是折叠的，自动展开该层。

### 详情区（人物）

- 头部：首字圆章（大号）、名字、“定位 · 类型 · 更新于”、`CanonMark withLabel`、编辑/删除按钮（保持现有逻辑）。
- 标签页（概览 / 身份 / 阶段状态 / 关系记录）改为下划线标签页样式：选中金线，衬线文字。数量能拿到就显示，拿不到不显示。
- 概览：
  - 顶部 3×2 属性格：类型、定位、重要度（刻度加数字）、生命状态、正史，第六格留给“当前状态”的位置字段；没有就显示“—”。
  - “人物设定”组：`personality`、`motivation`、`background`、`appearance`、`voiceStyle`、`arc`，有值的用 `ReadingField`，空的进 `EmptyFieldsFold`。
  - “当前状态”：`currentState` 若为对象，渲染为键值网格。
- 阶段状态（`SubResourceSection` 渲染 `characterStates` 时）：改为竖向时间线样式。
  - 按 `orderIndex` 倒序，最新在上，最新一条标“当前”。
  - 每项显示阶段名、关联章节、位置 / 情绪 / 目标；`knownSecrets` 有值时显示一行。
  - 只改展示，增删改逻辑不动。

### 测试（`characterDirectory.test.ts`）

- 去掉对 `<Pagination` 和分页函数的断言。
- 新增：
  - `groupByImportanceTier` 的边界：0、1、4、5、7、8、10、`null`、11。
  - `sortRoster` 三种排序，包括同分和 `updatedAt` 为空的情况。
  - `EntityModule.tsx` 中不再包含 `Pagination`。
- 保留对 `setDetailTab('identities')`、`setDetailTab('states')` 的断言。

**验收**：四条命令通过；附截图：名录（核心层展开、路人层折叠）、搜索命中、阶段状态时间线。

---

## T8 通用实体列表与详情

**依赖**：T7

**适用范围**：`EntityModule` 渲染的 `locations`、`factions`、`species`、`worldItems`、`rules`，以及 `AssetsModule` 中的 `storyItems`、`abilities`。

**步骤**
1. 列表行复用 T7 的行组件，不分层：
   - 第一行：名字加生命周期状态小标（存续以外的值）。
   - 第二行：`type` · `summary` 前 30 字。
   - 右侧：`ImportanceTicks` 和 `CanonMark`（若 `fields.canonStatus` 存在）。
2. 列表默认按 `sortRoster(records, 'importance')` 排序，也提供排序 Select。
3. 详情区：
   - 头部与 T7 一致，首字章换成类型 glyph：地点“地”、势力“势”、物种“物”、规则“界”、通用设定“设”、道具“器”、能力“能”。
   - 概览中短字段（非 long）放属性格，长字段用 `ReadingField`，空字段进 `EmptyFieldsFold`。
   - 改造 `GroupedFields.tsx` 的 `GroupedDetails`：保留 `collapseEmpty` 参数和 `<details` 写法（测试断言）；内部的长字段渲染换成 `ReadingField`。
4. 题头纸型（只是视觉）：详情头部下方一条 4px 的题头色带。
   - 名帖：人物，朱色淡底渐变。
   - 舆图：地点，金色斜纹。
   - 律令：规则，双线下边框。
   - 谱牒：物种，金色淡底渐变。
   - 器物签：道具、能力，金色淡底。
   - 通用设定、势力：无色带。
   - 写成 class `spirit-entity-band--<kind>`。

**验收**：四条命令通过；附地点、规则详情截图各一张。

---

## T9 地点与势力层级树

**依赖**：T8

**改动文件**
- `features/entities/adapters.ts`
- `features/entities/model.ts`
- 新增 `features/entities/EntityTree.tsx`
- `features/entities/EntityModule.tsx`
- 测试：新增 `entityTree.test.ts`

**步骤**
1. `adapters.ts`：`locationToRecord`、`factionToRecord` 把 `parentId` 写进 `fields.parentId`。`EntityRecord` 不新增顶层字段。
2. `model.ts` 新增：
   ```ts
   export type EntityTreeNode = { record: EntityRecord; children: EntityTreeNode[]; descendantCount: number; depth: number };
   export function buildEntityTree(records: EntityRecord[]): EntityTreeNode[];
   // parentId 指向不存在的记录时当根；检测环：成环节点当根且只出现一次；同级按传入顺序
   export function filterTree(nodes: EntityTreeNode[], match: (r: EntityRecord) => boolean): { nodes: EntityTreeNode[]; matchedIds: Set<string> };
   // 保留命中节点及其全部祖先；祖先未命中时也保留（UI 用浅色显示）
   export function getAncestorPath(records: EntityRecord[], id: string): EntityRecord[]; // 从根到自身
   ```
3. `EntityTree.tsx`：当 `config.kind` 为 `locations` 或 `factions` 时，用它替代平铺列表。
   - 每个节点一行（32px）：缩进 16px/层，左侧有竖向细线；有子节点时显示折叠箭头（点击箭头只展开或折叠，不选中）；类型小方块；名字；生命周期小标；草稿 `CanonMark`；右侧下辖总数。
   - 默认展开：根节点，以及当前选中节点的全部祖先。
   - 顶部有“全部展开 · 收起”两个文字按钮。
   - 搜索或筛选生效时用 `filterTree`：全部展开，未命中的祖先降低透明度，命中项名字加粗并用 `<mark>`。
4. 详情区（地点、势力）：
   - 头部上方显示面包屑（`getAncestorPath`），祖先可点击，点击即选中。
   - 概览末尾显示“下辖地点 / 下属势力”：直属子节点为卡片网格（名字、类型、下辖数、危险等级），点击选中该节点并展开祖先。
5. 地点 `dangerLevel` 用 4 个菱形刻度展示（安全 0 / 低 1 / 中 2 / 高 3 / 致命 4，未知值显示原文）。

**测试**（`entityTree.test.ts`）：
- 三层树的 `descendantCount` 正确。
- 孤儿节点和成环节点不丢失、不重复。
- `filterTree` 保留祖先。
- `getAncestorPath` 的顺序正确。

**验收**：四条命令通过；附地点树截图（展开三层，含面包屑）。

---

## T10 章节执笔

**依赖**：T3

**改动文件**
- `features/chapters/api.ts`
- `features/chapters/ChapterWorkspace.tsx`
- `features/chapters/ChapterFlowPanel.tsx`
- 新增 `features/chapters/ChapterNavigator.tsx`
- 新增 `features/chapters/chapterNavigatorModel.ts`
- `app/app.css` 中章节布局相关规则（注意 `app.css` 不得超过 900 行）
- 测试

**步骤**
1. `features/chapters/api.ts` 新增 `listVolumes(projectId)`，调用与 `features/planning/api.ts:5` 相同的接口，返回值类型在 chapters 的 `types.ts` 里定义最小类型 `{ id; title; orderIndex }`。**不要从 planning 导入。**
2. `chapterNavigatorModel.ts`：
   ```ts
   export type ChapterGroup = { volumeId: string | null; title: string; chapters: Chapter[]; withCurrent: number; blocked: number };
   export function groupChaptersByVolume(chapters: Chapter[], volumes: VolumeLite[], progress: Record<string, SceneProgress | undefined>): ChapterGroup[];
   // 卷按 orderIndex 排序；volumeId 为空或找不到的章节归入末尾“未分卷”组（仅当存在这类章节）；组内按 orderIndex 排序
   export type ProgressDot = 'full' | 'partial' | 'missing' | 'none';
   export function chapterProgressDots(chapter: Chapter, progress?: SceneProgress): [ProgressDot, ProgressDot, ProgressDot, ProgressDot];
   // 依次为：场景正文、已确认摘要、已确认交接、当前正文
   // 规则：sceneCount = 0 → 前三个为 'none'；n == sceneCount → 'full'；0 < n < sceneCount → 'partial'；n == 0 → 'missing'
   //      当前正文：有 currentVersionId → 'full'，否则 'none'
   //      progress 未加载时前三个为 'none'
   export function matchChapterQuery(chapter: Chapter, query: string): boolean; // 纯数字时按 orderIndex 精确匹配，否则标题包含
   ```
3. `ChapterNavigator.tsx` 替换现有的“章节切换”卡片：
   - 布局改为三列：左 290px 章节导航 | 中 主区 | 右 280px 书灵旁注。1280px 以下旁注移到主区下方，760px 以下单列。
   - 导航顶部：搜索框（占位“章号或标题，如 47”）和筛选（全部 / 有阻塞 / 未完成），再加一行四点图例。
   - 分卷组标题 sticky：卷名、“第 a–b 章 · 当前正文 x/n · k 阻塞”、2px 进度条、折叠箭头。默认只展开当前选中章所在卷；有搜索或筛选时展开全部。
   - 章节行 34px：右对齐章号（等宽数字）、标题（衬线，单行省略，`title` 属性给全称）、四个进度点。
     - 点的样式：full 为朱实心，partial 为墨实心，missing 为朱色虚线空心，none 为灰空心。
     - 点的 `title`：“场景正文 a/n · 摘要 b/n · 交接 c/n · 当前正文 有/无”。
     - 有硬阻塞的行左侧 2px 朱线。
   - 输入纯数字章号时，滚动到该章并高亮（不自动切换选中）。
4. 主区保持现有的 5 个标签和全部面板逻辑，只换样式：
   - 标签换成下划线标签页样式。
   - 章节头部用 `InfoTag` 风格的小签（状态、当前正文、场景正文 x/n、已确认摘要 x/n、交接 x/n），替换原来那行长文字。
   - 切换章节时对主区容器调用 `replayAnimation(el, spiritMotion.pageTurn)`。
5. `ChapterFlowPanel`：
   - 场景列表从左侧竖列改为主区上方横向滚动的“场景纸条”。每张约 190px 宽：`#序号 · POV`、标题、四盏灯（计划 / 正文 / 摘要 / 交接）。
   - 相邻纸条之间画一段金线 SVG：前一场交接已确认为实线，否则为虚线。
   - 场景详情在下方。
   - 筛选按钮（全部 / 有阻塞 / 缺正文 / 缺摘要 / 缺交接）保留，放在纸条上方。
6. 版本面板：每个版本加 `VersionSourceMark`。当前版本用书签丝带（右上角金色 12×26 的燕尾形），**不要**用朱印表示当前。
7. 摘要/交接卡片：草稿态为虚线边框加“草稿”灯，已确认显示 `CanonMark withLabel`。在确认操作成功后的回调里，对该卡片的印章调用 `replayAnimation(el, spiritMotion.stamp)`。
8. 书灵旁注：保留现有内容和顺序（待处理草稿入口、本章目标、装配硬阻塞、软提醒、下一步建议）。
   - 硬阻塞条目为朱色左边线加淡朱底，软提醒为墨色左边线。
   - “待处理草稿”入口用 `SpiritLightCard` 外观。
9. **不要改** `refreshAllChapterProgress` 的请求策略。在进度报告“未完成项”里记录这一性能风险，作为后续后端任务。

**测试**
- 新增 `chapterNavigatorModel.test.ts`：
  - 分卷排序和“未分卷”归组。
  - 四点规则：sceneCount 为 0、部分、全部、progress 缺失。
  - `matchChapterQuery` 的数字与标题两种匹配。
- `chapterWorkspaceBehavior.test.tsx` 必须继续通过。若因 DOM 结构变化失败，只调整选择器，不删断言。
- `bookSpiritUiContract.test.ts` 中“落印化章”“书灵旁注”等字面量必须保留。

**验收**：四条命令通过；附截图：章节导航（两卷，一卷折叠）、写作流（场景纸条）、版本记录。

---

## T11 关系脉络（聚焦式）

**依赖**：T3

**改动文件**
- `features/relationships/graphModel.ts`
- `features/relationships/CharacterRelationCanvas.tsx`
- `features/relationships/RelationshipWorkspace.tsx`
- `features/relationships/relationships.css`
- 测试

**步骤**
1. `graphModel.ts` 新增纯函数：
   ```ts
   export type EgoOptions = { focusId: string; depth: 1 | 2; minImportance: number; relationTypes: Set<string> | null; confirmedOnly: boolean; ring2Limit?: number /* 默认 28 */ };
   export type EgoNode = { id: string; tier: 0 | 1 | 2; x: number; y: number };
   export function buildEgoGraph(characters: Character[], relationships: Relationship[], opts: EgoOptions): { nodes: EgoNode[]; edgeIds: string[]; hiddenRing2: number };
   ```
   - 第 0 层：焦点，坐标 (0,0)。
   - 第 1 层：与焦点直接相连、满足筛选、且 `importance ≥ minImportance` 的人物。按关系类型分组排序，组内按重要度降序；均匀分布在椭圆 rx=260、ry=220 上，起始角 -90°。
   - 第 2 层（仅 depth=2）：与第 1 层相连、不在 0/1 层、满足重要度门槛的人物。按重要度降序取前 `ring2Limit` 个，其余计入 `hiddenRing2`；按其所连第 1 层节点的角度排序，分布在椭圆 rx=480、ry=380 上。
   - 边：至少一端在第 0 或第 1 层，且两端都在图中。**第 2 层之间的边不画。**
   - `relationTypes` 为 `null` 表示不过滤类型。
2. `CharacterRelationCanvas.tsx`：
   - 只把 `buildEgoGraph` 返回的节点和边放进 vis 数据集，节点用 `x/y` 并设 `fixed: true`，物理引擎保持关闭。
   - 节点样式按层级：
     - 第 0 层：墨底、米白字，字号 16。
     - 第 1 层：纸底、金色边框。
     - 第 2 层：纸底、灰边框、字号 11，透明度 0.8。
   - 草稿人物节点虚线边框。
   - 边：连焦点的边金色，粗细 `0.6 + strength*0.22`（strength 为空当 5），并显示关系类型标签；其他边为灰色细线、不显示标签；草稿关系为虚线。
   - 单击节点时把它设为新焦点（调用上层传入的 `onFocusChange`），然后 `network.fit({ animation: { duration: 400 } })`。双击节点保留现有行为（若有）。
   - 鼠标悬停：只高亮该节点相连的边和节点，其余降透明度。
3. `RelationshipWorkspace.tsx`：
   - 工具条：
     - 聚焦人物：Semi `Select filter`，选项为全部人物名。
     - 一度 / 二度：`RadioGroup type="button"`。
     - 只看已确认：`Checkbox`。
     - 重要度门槛：`Slider` 0–8。
     - 关系类型：`CheckboxGroup`，选项从数据里的 `relationType` 去重得到。
   - 默认焦点：重要度最高的人物，同分取名字排序第一。
   - 右侧面板（280px）：焦点人物卡（首字章、名字、定位、关系数），下方按关系类型分组列出对方名字的小签（草稿为虚线），点击即切换焦点。
   - 画布下方图例：实线已确认、虚线草稿、“线越粗关系越强”；当 `hiddenRing2 > 0` 时显示“另有 N 位二度人物未显示，可提高重要度门槛或切换焦点”。
   - 现有的“全部人物与关系”`<details>` 兜底列表保留。
4. 画布高度改为 `clamp(480px, 70vh, 760px)`。

**测试**：新增或扩展 `relationshipGraphModel.test.ts`：
- depth=1 只含直接关系。
- depth=2 截断到 28 个并正确计算 `hiddenRing2`。
- 第 2 层之间的边被排除。
- `confirmedOnly`、`minImportance`、`relationTypes` 三种筛选。
- 焦点不存在时返回空图，不抛错。

**验收**：四条命令通过；附截图：一度、二度。

---

## T12 全站视觉巡检

**依赖**：T4–T11 全部通过审查。

**范围**：书架、新建页（手动 / AI）、卷章规划、场景工坊、设置页、所有 `EditorDialog`。

**清单**（逐项检查，在报告中逐条打勾或说明）：
1. 浅色、深色下没有紫色大面积底色。紫色只出现在 AI 入口按钮、灵光卡、生成中状态和书灵头像。
2. 主按钮为墨色；破坏性确认为朱色描边按钮；AI 入口按钮为灵光渐变（新增 `.spirit-ai-button`，用于“AI 生成 / 请书灵补全”这类入口）。
3. 写作区（章节正文编辑、场景正文编辑）内没有立绘、常驻动效、光点。
4. 书架书脊颜色已用 `--spirit-spine-*`；欢迎区仍是全站唯一的大幅立绘。
5. 所有正文文字与背景对比度不低于 4.5:1（重点检查 `--spirit-ink-3`、`--spirit-gold-text` 用作小字的地方）。
6. 打开系统“减少动态效果”后，没有任何循环动画。
7. 600px 宽度下没有整页横向溢出。

**验收**：四条命令通过；按页面附浅色、深色截图（最少：书架、新建 AI、卷章规划、场景工坊、设置）。

---

## T13 记忆册（阻塞）

不在本轮执行范围内。启动前需要满足：
1. 用户确认导航位置（信息架构变化，按 `interaction-principles.md` 需要先确认）。
2. 补一份数据接口设计：Fact 列表与按类型计数、按章汇总的摘要/交接/状态变化、上下文快照引用。按 `docs/development/entity-api-principles.md` 编写，并在 `docs/modules/` 写模块文档。
3. 原型参考 `#memory` 页。

---

## 附录 A：常见坑

- `check-architecture.mjs` 对 features 源码做 `SideSheet|Drawer` 子串匹配，**注释里也不要写这两个词**。
- `bookSpiritSecondBatch.test.ts` 用一行注释把 CSS 切段，并在该段里要求“不出现 hex/rgba 字面量、每个选择器恰好一条规则、规则在第一个 `@media` 之前”。改 `sceneWorkspace.css`、`app.css`、`projectSurfaces.css`、`entitySurfaces.css` 时先读这个测试。
- `bookSpiritUiContract.test.ts:159-162` 按多行原格式匹配 `.project-create-inner`、`.project-create-form-card`，**不要重排这两条规则**。
- `app.css` 不能超过 900 行（`architectureChecks.test.ts`）。新样式优先放到对应 feature 或 shared 的 css 里。
- jsdom 里没有 `IntersectionObserver`，也没有布局尺寸。依赖它们的逻辑必须有降级。
- Semi 组件 API 不确定时，查 `semi-design` MCP 或官方文档，不要凭记忆写属性。

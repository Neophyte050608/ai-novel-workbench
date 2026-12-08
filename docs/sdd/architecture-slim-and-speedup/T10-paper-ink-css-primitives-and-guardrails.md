# T10 — 纸墨 CSS 原语化瘦身与架构护栏升级

- **波次**：Wave 4（P3 收官，依赖 Wave 2 & Wave 3 全部合入）
- **核心收益**：将 29 个 CSS 文件 / **9,310 行**（238 个重复顶层选择器、多处重复导入）压降至 **≤ 4,500 行**（净减 **≥ 4,800 行**），同时保持「纸上有灵」视觉美学 100% 一致；升级 `check-architecture.mjs` 防止未来代码再度膨胀。
- **允许新增文件**：仅允许新增 **1 个文件**：`apps/web/src/shared/ui/paper/paperPrimitives.css`（≤ 350 行）。

---

## 1. 防过度设计禁令（DO NOT）

- ❌ **禁止引入 Tailwind / UnoCSS / CSS-in-JS / PostCSS 插件 / SCSS**——继续 100% 原生 CSS + `designTokens.css` 已有 `--spirit-*` 变量！
- ❌ **禁止发明原子化工具类库（如 `.mt-1`, `.mt-2`, `.p-4`, `.flex-col` 写几百个）**——只提炼 **6 组语义化的纸墨组件原语**（`.paper-split` / `.paper-card` / `.paper-header` / `.paper-list` / `.paper-empty` / `.paper-form-grid`），总计 ≤ 350 行！
- ❌ **禁止修改 `app/designTokens.css` 的视觉色板**（素纸、松烟、墨黑、朱砂、鎏金、丁香仅用于 AI 语义，严格遵守 `AGENT.md` 第 14 节）。
- ❌ **禁止在 `app/*.css` 里写任何业务选择器名**（会被 `checkGlobalStyles` 拦住）。
- ❌ **每瘦身 1 个 feature CSS，必须核对对应 `.tsx` 中所有 `className` 都有样式承接**，严禁把正在使用的选择器误删导致页面排版塌陷！

---

## 2. 精确实现蓝图（Step-by-Step）

### Step 1：先清掉所有重复 CSS `import`（零风险、立刻见效）
1. 全局搜索 `workbenchShell.css`、`formLayout.css`、`bookSpiritMotion.css`、`semiTheme.css` 的全部导入点；
2. 保证每份共享样式只在唯一所有权入口导入 **1 次**：
   - `semiTheme.css`、`workbenchShell.css`、`paperPrimitives.css`：只在 `apps/web/src/main.tsx` 导入 1 次，删除 `ModuleShell`、`WorkbenchShell`、`ChapterWorkspace`、`PlanningWorkspace` 等处的重复 import；
   - `bookSpiritMotion.css`：只在 `BookSpiritPrimitives.tsx` 导入 1 次；
   - `formLayout.css`：合并入 `paperPrimitives.css` 后删除旧文件及 4 处重复 import。

### Step 2：创建 `apps/web/src/shared/ui/paper/paperPrimitives.css`（≤ 350 行）
提取 6 个重型 feature CSS 里反复拷贝粘贴的 6 组公共骨架（严格使用 `--spirit-*` token）：
1. `.paper-split` / `.paper-split--2col` / `.paper-split--3col`（主工作区多栏 Grid + 窄屏自适应折叠）；
2. `.paper-card` / `.paper-card--interactive` / `.paper-card--ai`（素纸底、1px 细边框、柔和纸影、hover 抬起、AI 丁香微边）；
3. `.paper-header` / `.paper-toolbar` / `.paper-meta-row`（标题栏 + 右侧动作组 + 元数据标签行）；
4. `.paper-list` / `.paper-list-item` / `.paper-list-item.is-active`（左侧章节/实体目录项与选中态朱砂竖条）；
5. `.paper-empty` / `.paper-section-title`（居中空态与小节标题）；
6. `.paper-form-grid` / `.paper-form-row`（表单栅格与标签间距，取代 `formLayout.css`）。

### Step 3：逐个瘦身 6 大重型 Feature CSS（遵循先替换 className、再删冗余 CSS 规则）
在对应 JSX 组件上叠加 `.paper-*` 基础类名，然后删掉各 feature CSS 中重复定义的边框/背景/阴影/栅格/卡片规则与文件内重复选择器：
1. `apps/web/src/features/entities/entityPaper.css`（1,722 → **≤ 650 行**）
2. `apps/web/src/features/chapters/chapterWorkspace.css`（1,683 → **≤ 650 行**；同步合并 L289 与 L316 重复的 `.spirit-chapter-aside`）
3. `apps/web/src/features/projects/shelf/shelfPaper.css`（699 → **≤ 320 行**；同步合并 L10 与 L125 重复的 `.project-shelf-sidebar`）
4. `apps/web/src/features/planning/planningPaper.css`（594 → **≤ 260 行**）
5. `apps/web/src/features/projects/dossier/dossier.css`（583 → **≤ 260 行**）
6. `apps/web/src/features/chapters/chapterTracingSheet.css`：合并入共享 `AiWorkflowSheet` 样式并删除跨弹窗泄漏规则。

### Step 4：升级 `apps/web/scripts/check-architecture.mjs`（≤ 40 行新增代码）
在现有检查循环里顺手加 3 条硬护栏（简单直接，不引入任何新依赖）：
1. **禁止 feature 重复导入全局共享 CSS**：若 `features/**/*` 导入了 `workbenchShell.css` / `semiTheme.css` / `paperPrimitives.css`，直接报错；
2. **单文件防膨胀红线**：
   - `features/**/*.tsx` 行数 > **550** → 报错（明确提示需拆分或复用共享组件）；
   - `features/**/*.css` 行数 > **750** → 报错（明确提示需复用 `paperPrimitives.css`）；
3. **孤立白名单检测**：遍历 `architectureRules.mjs` 的 `publicTargets`，验证每个允许入口对应的 `.ts` / `.tsx` 文件在磁盘上真实存在（防止未来删模块后留僵尸规则）。

---

## 3. 验收标准与验证命令

1. **CSS 总量硬断言**：
   - `apps/web/src/**/*.css` 总行数从 9,310 行压至 **≤ 4,500 行**；
   - 单个 feature CSS 文件均 **≤ 750 行**；
   - 单个 feature `.tsx` 文件均 **≤ 550 行**。
2. **全量门禁 + 最终代码量账本**：
   ```sh
   pnpm typecheck
   pnpm lint
   pnpm build
   pnpm test:web
   (cd apps/api && pnpm exec tsx --test "src/**/*.spec.ts")
   ```
   运行 [ACCEPTANCE-RUBRIC.md](./ACCEPTANCE-RUBRIC.md) 第 3 节的代码量统计脚本，核对 `prodTotal ≤ 28,000–31,500` 后提交给我进行最终验收。

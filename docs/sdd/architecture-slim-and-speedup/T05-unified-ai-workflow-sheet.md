# T05 — 统一 `AiWorkflowSheet` 合并 4 个千行 AI 描红抽屉

- **波次**：Wave 2（P1 前端减重，依赖 T04 完成，可与 T06 并行）
- **核心收益**：将 4 个千行 AI 抽屉及模型文件（3,929 行）收口为 1 个薄壳 UI + 1 个通用工作流 hook，净精简 **≥ 1,800–2,400 行** 代码，交互行为 100% 等价。
- **允许新增文件**：严格只允许新增 **3 个文件**：
  1. `apps/web/src/shared/ui/workbench/AiWorkflowSheet.tsx`（≤ 180 行）
  2. `apps/web/src/features/ai-drafts/useAiDraftWorkflow.ts`（≤ 220 行）
  3. `apps/web/src/features/chapters/writingDraftRouting.ts`（≤ 60 行）

---

## 1. 防过度设计禁令（DO NOT）

- ❌ **禁止发明 JSON Schema Form Engine / 动态表单渲染器！** 各抽屉独有的参数区（如目标字数输入框、场景列表字段编辑器）直接作为 JSX `children` / `renderParams` / `renderDraftEditor` slot 传给 `<AiWorkflowSheet />` 即可，千万不要写一个 500 行的“通用动态表单引擎”！
- ❌ **禁止把 4 个弹窗硬揉成一个带 100 个条件判断的超级组件**——保留 4 个对外导出组件名与 Props 签名不变，让它们各自变成 200–300 行的薄配置壳，复用同一个 hook 和外壳！
- ❌ **禁止新增 React Context 或状态管理库**——`useAiDraftWorkflow` 就是一个普通的单层自定义 Hook。
- ❌ **禁止在 `features/` 中直接引入 `SideSheet` / `Drawer`**（外壳必须包在 `SpiritTracingSheet` 里，保持 `check-architecture.mjs` 通过）。
- ❌ **不要破坏任何现有测试里用到的中文按钮文案、Popconfirm 确认文案、`data-testid` 或键盘交互**。

---

## 2. 精确实现蓝图（Step-by-Step）

### Step 1：编写纯状态机 Hook `apps/web/src/features/ai-drafts/useAiDraftWorkflow.ts`（≤ 220 行）
先通读 `ChapterSceneBodyRecapDialog.tsx`、`ChapterChapterAiDialog.tsx`、`ChapterSceneAiDialog.tsx`、`PlanningAiDialog.tsx` 提取公共重复逻辑，仅把**四个弹窗 100% 共同拥有**的 4 件事放进 hook：
1. **上下文预览**：`preview` / `previewLoading` / `previewError` + `reloadPreview()`（打开抽屉或依赖 key 变化时自动加载一次，带卸载/scope 取消保护）；
2. **流式生成**：内部组合现有 `useGenerationStream({ storageKey, onSucceeded, ... })`，暴露 `generating`, `streamText`, `streamStatus`, `start(params)`, `cancel()`；
3. **草稿编辑与动作锁**：管理 `busyAction: 'save' | 'apply' | 'discard' | 'regenerate' | null`，统一封装 `saveDraft(draftId, patch)` / `discardDraft(draftId)` / `applyDraft(draft)`（调用 `updateAiDraft` / `discardAiDraft` / `applyAiDraft`，统一 `Notification.success / error` 和 `await onDraftsChanged()` / `await onApplied(...)`）；
4. **反馈重生成状态**：`feedback` / `setFeedback`（应用或丢弃后自动清空）。

精确签名骨架：
```ts
export interface UseAiDraftWorkflowOptions<TPreview, TStartParams> {
  visible: boolean;
  scopeKey: string;
  storageKey: string;
  loadPreview: () => Promise<TPreview>;
  startStream: (params: TStartParams) => Promise<{ taskId: string }>;
  onDraftsChanged: () => Promise<void>;
  onApplied: (draft: GeneratedDraft, appliedDraft: GeneratedDraft) => Promise<void>;
}

export function useAiDraftWorkflow<TPreview, TStartParams>(opts: UseAiDraftWorkflowOptions<TPreview, TStartParams>) {
  // 返回精简扁平对象：
  // { preview, previewLoading, previewError, reloadPreview,
  //   stream, generating, startGenerate, cancelGenerate,
  //   feedback, setFeedback, busyAction,
  //   saveDraft, discardDraft, applyDraft }
}
```
在 `apps/web/scripts/architectureRules.mjs` 的 `chapters:ai-drafts` 和 `planning:ai-drafts` 白名单中追加 `'useAiDraftWorkflow'`。

### Step 2：编写薄外壳组件 `apps/web/src/shared/ui/workbench/AiWorkflowSheet.tsx`（≤ 180 行）
仅封装所有 AI 描红抽屉共有的视觉壳层（严格只依赖 `shared/*` 和 Semi Design）：
```tsx
export interface AiWorkflowSheetProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  modeSwitcher?: ReactNode;      // 顶部模式切换条（可选）
  contextSection?: ReactNode;    // 上下文来源预览（GenerationSources）
  paramsSection: ReactNode;      // 指令/字数/选项输入区
  streamingSection?: ReactNode;  // StreamingPreview / BookSpiritRitualStage
  draftSection?: ReactNode;      // 草稿编辑卡片区
  footerActions: ReactNode;      // 底部按钮栏
}
```
内部直接渲染 `<SpiritTracingSheet ...>`，统一排版间距、滚动容器与区块标题，**不包含任何业务 API 调用**。

### Step 3：精简 `apps/web/src/features/chapters/sceneGenerationModel.ts`（595 → ≤ 250 行）
打开 `sceneGenerationModel.ts`，抽 1 个 15 行泛型 helper 合并重复的 payload 文本数组字段编解码：
```ts
export function normalizeStringListField(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.map((x) => String(x ?? '').trim()).filter(Boolean) : [];
}
export function normalizeRecordFields<K extends string>(
  raw: Record<string, unknown> | undefined,
  textKeys: readonly K[],
  listKeys: readonly K[],
): Record<K, string | string[]> { ... }
```
删除重复的手写逐字段归一化/序列化代码，保持所有导出函数名与行为完全一致。

### Step 4：逐个将 4 个巨型抽屉替换为薄壳（每改完 1 个立刻跑一次 `pnpm test:web`！）
按从易到难顺序依次替换，**每个组件 Props 签名与外部行为保持 100% 不变**：
1. `ChapterSceneAiDialog.tsx`（566 → ≤ 220 行）
2. `PlanningAiDialog.tsx`（720 → ≤ 260 行）
3. `ChapterChapterAiDialog.tsx`（959 → ≤ 280 行）
4. `ChapterSceneBodyRecapDialog.tsx`（1,089 → ≤ 320 行）

### Step 5：抽离重复的草稿路由映射表 `writingDraftRouting.ts`（≤ 60 行）
将 `ChapterWorkspace.tsx:250-291` 与 `:458-493` 中重复两次的 8 个 `targetType` switch 抽为纯函数 `resolveDraftDialogTarget(draft, context)` 放到 `apps/web/src/features/chapters/writingDraftRouting.ts`（若与 T06 并行，仅在 `writingDraftRouting.ts` 写好纯函数和单测，避免同时改 `ChapterWorkspace.tsx` 造成冲突；若串行则顺手替换 `ChapterWorkspace.tsx` 两处调用）。

---

## 3. 验收标准与验证命令

1. **硬行数验收**：
   - `ChapterSceneBodyRecapDialog.tsx` ≤ 350 行；`ChapterChapterAiDialog.tsx` ≤ 320 行；`ChapterSceneAiDialog.tsx` ≤ 250 行；`PlanningAiDialog.tsx` ≤ 300 行；
   - 涉及文件总行数净减 **≥ 1,800 行**。
2. **新增单测**：在 `apps/web/test/` 新增 `useAiDraftWorkflow.test.tsx`，覆盖预览加载/错误重试、生成/取消、草稿编辑保存、丢弃、应用 5 条路径。
3. **必跑命令**：
   ```sh
   pnpm typecheck
   pnpm lint
   pnpm test:web
   ```

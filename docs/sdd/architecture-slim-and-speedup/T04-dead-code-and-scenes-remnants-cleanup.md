# T04 — 场景合并残骸收口、前后端死代码清理与首屏资源/分包优化

- **波次**：Wave 1（P0 止血减重，可与 T01/T02/T03 并行）
- **核心收益**：收口提交 `e14044a` 遗留的跨模块残留；净删除 **~2,200 行**确认无引用的死代码与依赖；删除 **~4 MB** 冗余 PNG 并配置 Vite `manualChunks`。
- **允许新增文件**：仅允许迁移重命名得到的 `apps/web/src/features/chapters/sceneApi.ts`、`apps/web/src/features/chapters/sceneTypes.ts`、1 个 10 行以内文件 `apps/web/src/shared/ui/forms/formTypes.ts`（统一 `SemiFormApi`）。

---

## 1. 防过度设计禁令（DO NOT）

- ❌ 这是一个**纯做减法**的任务！不要借机重做目录结构、不要发明“统一资源管理器”、不要修改业务逻辑。
- ❌ 删除任何函数/文件前，**必须先用全局搜索（grep）确认 0 处生产代码引用**；如果某个后端方法仍有 HTTP 路由（如 `GenerationTraceController` 的 `/trace`）或被主链路调用，**严禁误删**！
- ❌ 不要碰 `apps/web/src/features/chapters/api.ts`（归属 T01，避免合并冲突）。
- ❌ 不要碰 `apps/api/prisma/schema.prisma`（归属 T01）。

---

## 2. 精确实现蓝图（Step-by-Step）

### Step 1：把 `apps/web/src/features/scenes/` 收口进 `features/chapters/`
1. 将 `apps/web/src/features/scenes/api.ts` 移动为 `apps/web/src/features/chapters/sceneApi.ts`；
2. 将 `apps/web/src/features/scenes/types.ts` 移动为 `apps/web/src/features/chapters/sceneTypes.ts`；
3. 删除空目录 `apps/web/src/features/scenes/`；
4. 在 `sceneApi.ts` 中，逐个 grep 全仓（含 `apps/web/test/`），确认 0 引用的函数直接删除（候选清单：`reorderScenes`, `confirmScene`, `archiveScene`, `restoreScene`, `getScenePlan`, `getSceneVersion`, `getSceneSummary`, `getSceneHandoff`——**仅删确认为 0 生产引用的，若测试专用且测试已无意义则连同死测试一起删，否则保留**）；
5. 全局替换所有导入路径：
   - `features/chapters/` 内文件：`from '../scenes/api'` → `from './sceneApi'`，`from '../scenes/types'` → `from './sceneTypes'`（子目录 `hooks/` 用 `from '../sceneApi'` / `from '../sceneTypes'`）；
   - `features/story-preparation/PreparationActions.tsx` 与 `features/relationships/RelationshipEvidenceButton.tsx`：`from '../scenes/api'` → `from '../chapters/sceneApi'`；
   - 同步更新 `apps/web/test/` 中引用 `features/scenes` 的路径；
6. 更新 `apps/web/scripts/architectureRules.mjs`（L4-27）：
   - 删除 `'chapters:scenes'`、`'relationships:scenes'`、`'story-preparation:scenes'`；
   - 在 `'relationships:chapters'` 中改为 `['api', 'sceneApi']`；
   - 在 `'story-preparation:chapters'` 中改为 `['api', 'sceneApi']`；
   - 在 `'entities:chapters'` 确认无需额外改动；
7. 清理 `apps/web/src/shared/query/keys.ts:7`：删除未使用的 `scenes: (projectId: string) => ...`。
8. 检查 `apps/web/src/shared/navigation/workspaceLocation.ts`：保留将旧 hash `/scenes` 重定向到 `chapters` 的 2 行兼容逻辑（如果 `workspaceLocation` 测试覆盖它），仅删掉无任何引用方的 `__all_scene_chapters__` 死分支。

### Step 2：统一 8 处重复的 `FormApi` 类型
1. 新建 `apps/web/src/shared/ui/forms/formTypes.ts`（不超过 5 行）：
   ```ts
   import type { ComponentProps } from 'react';
   import type { Form } from '@douyinfe/semi-ui';

   export type SemiFormApi = Parameters<NonNullable<ComponentProps<typeof Form>['getFormApi']>>[0];
   ```
2. 替换以下 8 个文件内重复定义的 `type FormApi = ...` 为 `import type { SemiFormApi as FormApi } from '.../shared/ui/forms/formTypes'`：
   - `ChapterSummaryForm.tsx`、`ChapterWorkspace.tsx`、`hooks/useChapterSceneResources.ts`、`hooks/useChapterSummarySession.ts`、`SceneResourceForm.tsx`、`entities/SubResourceSection.tsx`、`planning/PlanEditorForm.tsx`、`planning/PlanningWorkspace.tsx`。

### Step 3：删除前端死代码与死依赖
1. 删除 `apps/web/src/features/entities/useCharacterCompletion.ts`（先 grep 确认 0 引用）；
2. 删除 `apps/web/src/features/relationships/relationshipData.ts` 中的 `filterCharacterRelationships`（若删除后文件无其他导出则整文件删除）；
3. 从 `apps/web/package.json` 移除 `uuid`（及 `@types/uuid` 如有；先 grep 确认 0 导入）。

### Step 4：清理 4 MB 冗余图 + 配置 Vite `manualChunks`
1. 删除 `apps/web/src/assets/book-spirit/book-spirit-character-companion.png`（1.76 MB，先 grep 确认 0 引用）；
2. 打开 `apps/web/src/shared/ui/book-spirit/BookSpiritPrimitives.tsx:6-8`：
   - 删除 `import bookSpiritHeroFull from '../../../assets/book-spirit/book-spirit-character-hero.png'`（2.23 MB 未压缩原图），所有使用处统一改用已优化的 `bookSpiritHero`（`optimized/book-spirit-character-hero.png`）；
   - 检查 `book-spirit-character-hero.png`（原图）若全仓再无引用则直接删除（或仅确认不打入 `dist`）；
3. 打开 `apps/web/vite.config.ts`，在 `defineConfig` 中只加一个清晰的 `build.rollupOptions.output.manualChunks`（不超过 15 行）：
   ```ts
   build: {
     rollupOptions: {
       output: {
         manualChunks(id) {
           if (!id.includes('node_modules')) return;
           if (id.includes('@douyinfe/semi')) return 'vendor-semi';
           if (id.includes('pixi')) return 'vendor-pixi';
           if (id.includes('vis-network') || id.includes('vis-data')) return 'vendor-vis';
           if (id.includes('react') || id.includes('@tanstack/react-query')) return 'vendor-react';
         },
       },
     },
   },
   ```

### Step 5：删除后端已证实的死代码（逐项先 grep 验证 0 生产调用！）
1. `apps/api/src/modules/generation/generation.controller.ts:49-52`：删除 `GET generation-tasks/placeholder` 端点及 `generation.service.ts` 对应的 `createPlaceholderTask`；
2. `apps/api/src/modules/generation/generation.service.ts`：删除无任何路由/服务调用的 `createSceneTask` 及仅服务于 `auditReferences` 的死 helper；
3. `apps/api/src/modules/generation/generation-trace.service.ts:115-219`：删除无任何路由调用的 `auditReferences` 方法（**必须保留** `getProjectCreationTrace` 和 `getTrace`！）；
4. `apps/api/src/modules/prompts/prompts.service.ts:118`：删除 TODO 占位方法 `getVersioningRule()`；
5. `apps/api/src/modules/llm-provider/llm-provider.service.ts:182,187`：删除零调用的 `generateText` 和 `generateGlobalText`；
6. `apps/api/src/modules/ai-drafts/ai-drafts.service.ts:89`：删除零调用的 `listStoryCatalogs`；
7. 同步清理仅为上述已删死方法编写的孤立单元测试（不影响任何真实业务测试）。

---

## 3. 验收标准与验证命令

1. `apps/web/src/features/scenes` 不存在；`apps/web/dist/assets/` 不再打包 2.23 MB 原图与 1.76 MB 死图，且产出 `vendor-semi-*.js`、`vendor-react-*.js`。
2. `git diff --stat` 显示明显净删行。
3. **必跑命令**：
   ```sh
   pnpm typecheck
   pnpm lint
   pnpm build
   pnpm test:web
   (cd apps/api && pnpm exec tsx --test "src/**/*.spec.ts")
   ```

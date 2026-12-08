# T09 — `packages/shared-types` 单一契约打通（消除前后端双写类型）

- **波次**：Wave 3（P2 契约统一，依赖 T04 完成，可与 T07/T08 并行）
- **核心收益**：消除前后端重复手写的领域类型，净精简 **≥ 1,000–1,500 行**，由 TypeScript 编译期保证前后端契约零漂移。
- **允许新增文件**：仅允许在 `packages/shared-types/src/` 下新增 **5 个纯类型文件**：`common.ts`、`generation.ts`、`drafts.ts`、`writing.ts`、`entities.ts`。

---

## 1. 防过度设计禁令（DO NOT）

- ❌ **禁止引入 Zod / io-ts / OpenAPI 代码生成器 / tRPC**——本任务只用纯 TypeScript `interface` / `type` + 极少量 `as const` 枚举数组，**0 运行时三方依赖**！
- ❌ **禁止在 `packages/shared-types` 中导入 `@prisma/client`、NestJS 或 React**。
- ❌ **禁止在 `packages/shared-types/src/index.ts` 使用 `export *`**（看原文件 L16-17 注释：Node ESM 消费 CJS 构建产物时无法静态识别 `export *` 的具名运行时导出，必须显式 `export { ... }` 与 `export type { ... }`！）。
- ❌ **禁止修改任何 REST API 的实际 JSON 字段名**——以当前前后端真实运行字段为准，只搬运和去重类型，不顺带改字段名。

---

## 2. 精确实现蓝图（Step-by-Step）

### Step 1：在 `packages/shared-types/src/` 建立 5 个精简领域契约文件
1. `common.ts`（≤ 50 行）：
   ```ts
   export type CanonStatus = 'draft' | 'confirmed' | 'archived';
   export interface EntityBaseRecord {
     id: string;
     projectId: string;
     name: string;
     summary?: string | null;
     importance?: number;
     canonStatus: CanonStatus;
     sourceType?: string | null;
     sourceId?: string | null;
     createdAt: string;
     updatedAt: string;
   }
   export interface EntityStateRecord {
     id: string;
     projectId: string;
     chapterId?: string | null;
     stage?: string | null;
     orderIndex: number;
     summary?: string | null;
     createdAt: string;
     updatedAt: string;
   }
   export interface EntityRuleLinkRecord {
     id: string;
     projectId: string;
     worldRuleId: string;
     isPrimary: boolean;
     enforcementLevel?: string | null;
     notes?: string | null;
     orderIndex: number;
   }
   ```
2. `entities.ts`（≤ 180 行）：所有 8 大实体类型直接 `extends EntityBaseRecord`，子资源直接 `extends EntityStateRecord` / `EntityRuleLinkRecord`——原本 `apps/web/src/features/entities/types.ts` 501 行重复写 8 遍的公共字段瞬间压缩到 ≤ 180 行！
3. `writing.ts`（≤ 160 行）：合并 `VolumeLite`、`Chapter`、`ChapterVersion`、`ChapterSummary`、`ChapterProfile`、`ChapterProgressItem`、`Scene`、`ScenePlan`、`SceneVersion`、`SceneSummary`、`SceneHandoff`、`SceneProfile`。
4. `drafts.ts`（≤ 160 行）：收敛 `GeneratedDraft`、`DraftStatus` 及各类结构化 `*DraftPayload`（从 `apps/web/src/features/ai-drafts/types.ts` 351 行去重公共字段后迁入）。
5. `generation.ts`（≤ 80 行）：收敛 `GENERATION_TASK_TYPES`、`GenerationTaskType`、`GenerationProgress`、`GenerationSseEvent`、`SceneRecapScope`、`SceneVersionAiMode`、`ChapterVersionGenerationMode`。
6. 更新 `packages/shared-types/src/index.ts`：全部使用显式 `export { ... }`（运行时常量）与 `export type { ... }`（纯类型）。

### Step 2：前端 feature `types.ts` 收敛为薄 re-export
依次替换以下文件，改为从 `@ai-novel/shared-types` `export type { ... }`（文件内只保留纯前端表单/UI 专用类型，如 `EntityFilterState` 等）：
- `apps/web/src/features/entities/types.ts`（501 → **≤ 90 行**，同时干掉 L17,36 丑陋的内联 `import('@ai-novel/shared-types').StoryFieldStatus`）
- `apps/web/src/features/ai-drafts/types.ts`（351 → **≤ 60 行**）
- `apps/web/src/features/chapters/types.ts` + `sceneTypes.ts`（239 → **≤ 50 行**）
- `apps/web/src/features/planning/types.ts`（保留纯前端 UI 辅助类型）

### Step 3：后端接入共享枚举与关键响应契约
- `apps/api/src/modules/generation/generation.types.ts`：直接 `export { GENERATION_TASK_TYPES, type GenerationTaskType } from '@ai-novel/shared-types'`（消除后端重复声明）；
- `apps/api/src/modules/generation/generation-progress.service.ts`：直接复用 `@ai-novel/shared-types` 的 `GenerationProgress`；
- `apps/api/src/modules/chapters/chapters.service.ts`：`listChaptersProgress` 返回类型显式注解为 `{ items: ChapterProgressItem[] }`，由编译器强制校验后端返回值与前端消费类型严丝合缝！

---

## 3. 验收标准与验证命令

1. **编译与模块双端验证**：
   - `pnpm build` 通过（验证 `packages/shared-types` 的 CJS/ESM 双侧兼容）；
   - `apps/web/scripts/check-architecture.mjs` 通过。
2. **代码量硬指标**：
   - `apps/web/src/features/*/types.ts` 合计净减 **≥ 1,000 行**；
   - `packages/shared-types/src/` 总行数保持精悍（**≤ 800 行**，不臃肿）。
3. **必跑命令**：
   ```sh
   pnpm typecheck
   pnpm lint
   pnpm build
   pnpm test:web
   (cd apps/api && pnpm exec tsx --test "src/**/*.spec.ts")
   ```

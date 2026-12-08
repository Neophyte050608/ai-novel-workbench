# T07 — 后端 `GenerationRegistry` 与 `AiDrafts` 写入管线统一

- **波次**：Wave 3（P2 后端减重，依赖 T02 & T03 完成，可与 T08/T09 并行）
- **核心收益**：消灭 11 层嵌套三元表达式、4 处重复定义的 taskType、13 个雷同的 `create*GenerationOutput` 方法以及 6 个重复 DTO 与编排样板，净精简 **≥ 1,800–2,400 行** 后端生产代码。
- **允许新增文件**：严格只允许新增 **1 个文件**：`apps/api/src/modules/generation/generation-pipeline.helper.ts`（≤ 180 行）。

---

## 1. 防过度设计禁令（DO NOT）

- ❌ **禁止搞动态插件系统 / Decorator 反射注册表 / AbstractGenerationStrategy 继承树**！只需要一张**纯静态 `Record<GenerationTaskType, DraftOutputRule>` 映射对象** + **2 个普通函数（`publishGenerationDrafts` 和 `runGenerationPipeline`）**！
- ❌ **禁止改动任何 HTTP 路由路径、请求参数名、错误码（`OUTPUT_TRUNCATED` / `409 Conflict`）或返回 JSON 结构**。
- ❌ **禁止删减任何溯源落库步骤**（`GenerationTask`、`ContextSnapshot`、`PromptRender`、`GenerationTaskAttempt`、`GeneratedDraft`、`validateDraftSource` 一个都不能少）。
- ❌ **禁止修改 `prompts/` 下的 Prompt 文本内容**。

---

## 2. 精确实现蓝图（Step-by-Step）

### Step 1：统一 `generation.types.ts`（单一事实源）
打开 `apps/api/src/modules/generation/generation.types.ts`，集中定义：
```ts
export const GENERATION_TASK_TYPES = [
  'generateProjectProfile',
  'generateStoryEntities',
  'generateVolumes',
  'generateChapterPlans',
  'generateChapterPlan',
  'generateChapterScenes',
  'generateScenePlan',
  'generateScene',
  'summarizeScene',
  'generateChapter',
  'polishChapter',
  'rewriteChapter',
  'summarizeChapter',
] as const;

export type GenerationTaskType = (typeof GENERATION_TASK_TYPES)[number];

export class BaseGenerationInputDto {
  instruction?: string;
  feedback?: string;
  sourceDraftId?: string;
  selectedDraftIds?: string[];
  previousChapterCount?: number;
  providerId?: string;
  model?: string;
  temperature?: number;
  requestKey?: string;
}
```
删除 `traced-generation-execution.service.ts:18-31`、`generation-progress.service.ts:11-24`、`generation-trace.service.ts:98-107, 170` 中重复定义的联合类型，统一从 `./generation.types` 导入。

### Step 2：在 `ai-drafts.service.ts` 用 1 个通用方法 + 1 张映射表替换 13 个重复写入方法
打开 `apps/api/src/modules/ai-drafts/ai-drafts.service.ts`（参考 L340–465，它们本质完全一致！）：
1. 新增 1 个通用方法 `publishGenerationOutputs`（约 35 行）：
   ```ts
   export interface DraftOutputRecordInput {
     targetType: string;
     targetId: string | null;
     draftType: string;
     payload: Prisma.InputJsonObject;
     textPreview: string;
     previousDraftId?: string | null;
     metadata?: Prisma.InputJsonObject;
   }

   async publishGenerationOutputs(
     client: Prisma.TransactionClient,
     meta: { projectId: string | null; taskId: string; attemptId: string },
     records: DraftOutputRecordInput[],
   ) {
     const results = [];
     for (const [outputIndex, rec] of records.entries()) {
       const source = {
         sourceTaskId: meta.taskId,
         sourceAttemptId: meta.attemptId,
         outputIndex,
         targetType: rec.targetType,
         targetId: rec.targetId,
       };
       await this.generationReferences.withClient(client).validateDraftSource(meta.projectId, source, true);
       results.push(await client.generatedDraft.create({
         data: {
           projectId: meta.projectId,
           ...source,
           draftType: rec.draftType,
           payload: rec.payload,
           textPreview: rec.textPreview,
           previousDraftId: rec.previousDraftId ?? null,
           generationMetadata: rec.metadata,
           status: 'pending',
         },
       }));
     }
     return results;
   }
   ```
2. 用 1 张静态 `Record<GenerationTaskType, (ctx, output) => DraftOutputRecordInput[]>`（约 45 行，可直接写在 `traced-generation-execution.service.ts` 或 `ai-drafts.service.ts` 顶部）映射全部 13 种 `taskType`（精确保留原每个方法对 `targetType`、`targetId`、`draftType`、`roundId`、`previousDraftId` 以及返回单条还是数组的行为！）；
3. **删除 `traced-generation-execution.service.ts:190-210` 的 11 层嵌套三元**，改为 3 行查表调用；
4. **删除 `ai-drafts.service.ts` 中已无调用方的 11–13 个旧 `create*GenerationOutput` 重复方法**（先 grep 确认测试中无直接调用；若有直接调用该旧方法的 spec，改为测试 `publishGenerationOutputs` 或通过上层 Service 测试）。
5. 顺手修复 `ai-drafts.service.ts:687-699`（apply volumes）与 `:810-850`（apply scenes）里的循环前置查询，先批量查已有记录再写。

### Step 3：抽 1 个普通 helper `generation-pipeline.helper.ts`（≤ 180 行）收口 3 个编排 Service
先读 `scene-writing-generation.service.ts`（880 行）、`planning-generation.service.ts`（393 行）、`story-preparation-generation.service.ts`（184 行），你会发现每个 `preview*` 和 `generate*` 都在重复 4 件事：
1. 公共 DTO 字段校验（`temperature` 范围、`requestKey`、`selectedDraftIds`、`sourceDraftId` 校验与批量读取——**顺带修复 `scene-writing-generation.service.ts:694-698` 的循环逐条 `findFirst` 为 1 次 `findMany({ id: { in } })`！**）；
2. 计算 `requestHash`（`generationRequestHash(...)`）；
3. 调 `contextBuilder.preview(...)`（预览模式直接返回）或调用 `tracedExecution.execute(...)`（流式/非流式统一处理）；
4. 组装 prompt messages 与 `parse` 回调。

把这 4 步收敛成 `generation-pipeline.helper.ts` 里的 2 个普通函数：
- `resolveSourceDraftsBatch(draftsService, projectId, ids)`（批量查源草稿）
- `validateCommonGenerationInput(dto)`（复用现有 `validateWrite` 校验公共字段）

然后重构：
- `scene-writing-generation.service.ts`：6 个 DTO 全部 `extends BaseGenerationInputDto`（只留自己多出的 1–2 个字段，如 `chapterId` / `sceneId` / `mode` / `scope`）；6 组 `preview*` / `generate*` 通过 1 个内部 `runSceneWritingTask(spec, projectId, dto, stream)` 收口（880 → **≤ 360 行**）；
- `planning-generation.service.ts`：同理用 `BaseGenerationInputDto` + 1 个内部 `runPlanningTask` 收口（393 → **≤ 180 行**）；
- `story-preparation-generation.service.ts`：同理收口（184 → **≤ 110 行**）。

---

## 3. 验收标准与验证命令

1. **量化验收**：
   - `apps/api/src/modules/generation/` + `apps/api/src/modules/ai-drafts/` 生产代码净减 **≥ 1,800 行**；
   - `traced-generation-execution.service.ts` 不再存在嵌套三元分发；
   - `GenerationTaskType` 全 API 仅定义 1 次。
2. **穷尽映射测试**：新增单测遍历 `GENERATION_TASK_TYPES` 全部 13 个值，断言每个类型都能正确映射出与基线一致的 `targetType` / `draftType` / `targetId` / 单条或数组返回形态。
3. **必跑命令**：
   ```sh
   pnpm typecheck
   pnpm lint
   (cd apps/api && pnpm exec tsx --test "src/modules/generation/*.spec.ts")
   (cd apps/api && pnpm exec tsx --test "src/modules/ai-drafts/*.spec.ts")
   ```

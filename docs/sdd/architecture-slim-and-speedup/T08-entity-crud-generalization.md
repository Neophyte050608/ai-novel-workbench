# T08 — 八大世界观实体模块 CRUD 泛化（API + Web，不动库表）

- **波次**：Wave 3（P2 实体层减半，依赖 T04 完成，可与 T07/T09 并行）
- **核心收益**：零数据库迁移风险、零 REST URL 改动前提下，后端 8 大实体模块（71 文件 / 3,994 行）压至 **≤ 2,100 行 / ≤ 35 文件**，前端 `features/entities` API/Adapter 压至 **≤ 650 行**，合计净精简 **~3,000–4,000 行**。
- **允许新增文件**：仅允许后端新增 `apps/api/src/common/entity-crud/entity-crud.helpers.ts`（**1 个文件，≤ 220 行**，包含 3 个小 helper 函数/类，不要拆成 10 个文件！）；前端 **0 个新增文件**。

---

## 1. 防过度设计禁令（DO NOT）

- ❌ **禁止写复杂的 TypeScript 深度条件类型体操或 GenericControllerFactory**！NestJS 的 8 个 `@Controller` 继续保留各自薄 Controller（路由清晰、Swagger/调试友好），只把 Service 里的重复 CRUD 和 40+ 个 8 行碎片 DTO 文件合并收口！
- ❌ **禁止修改 `apps/api/prisma/schema.prisma` 或合并任何数据库表**！
- ❌ **禁止在前端发明复杂 Schema-UI 引擎**——前端 `api.ts` 就是 3 个 10 行以内的工厂函数（`makeEntityApi` / `makeStateApi` / `makeRuleApi`），`adapters.ts` 用对象映射替代重复 switch-case，简单直白！
- ❌ **禁止破坏对外导出函数名**（如 `listCharacters`, `createLocation`, `updateFaction` 等必须原名导出，避免影响跨 feature 调用方）。

---

## 2. 精确实现蓝图（Step-by-Step）

### Step 1：后端新增单文件 `apps/api/src/common/entity-crud/entity-crud.helpers.ts`（≤ 220 行）
采用**组合式简单 helper（非深继承）**，只封装 8 个实体模块真正 100% 相同的 3 块逻辑：

```ts
// 1. 通用实体读写与状态流转 helper（不覆盖模块特有校验）
export function createEntityCrudHelper<TDelegate extends PrismaCrudDelegate>(config: {
  entityLabel: string;                 // e.g. 'Faction'
  getDelegate: (prisma: PrismaClientLike) => TDelegate;
  defaultOrderBy?: unknown;
  contextOrderBy?: unknown;            // 默认 [{ importance: 'desc' }, { updatedAt: 'desc' }]
}) {
  return {
    listForContext(prisma: PrismaClientLike, projectId: string, take = 20) { ... },
    async getActive(prisma: PrismaClientLike, projectId: string, id: string) {
      const row = await config.getDelegate(prisma).findFirst({ where: { id, projectId, deletedAt: null } });
      if (!row) throw new NotFoundException(`${config.entityLabel} ${id} not found in project ${projectId}`);
      return row;
    },
    async softDelete(prisma: PrismaClientLike, projectId: string, id: string) { ... },
    async setCanonStatus(prisma: PrismaClientLike, projectId: string, id: string, status: 'confirmed' | 'archived' | 'draft') { ... },
  };
}

// 2. 通用 *State 时间线子资源 CRUD helper（服务 CharacterState / LocationState / FactionState / StoryItemState）
export function createEntityStateHelper(config: {
  parentField: 'characterId' | 'locationId' | 'factionId' | 'storyItemId';
  getDelegate: (prisma: PrismaClientLike) => PrismaCrudDelegate;
}) {
  return { list, create, update, remove };
}

// 3. 通用 *Rule 规则关联子资源 CRUD helper（服务 LocationRule / FactionRule / SpeciesRule / StoryItemRule / AbilityRule）
export function createEntityRuleLinkHelper(config: {
  parentField: 'locationId' | 'factionId' | 'speciesId' | 'storyItemId' | 'abilityId';
  getDelegate: (prisma: PrismaClientLike) => PrismaCrudDelegate;
}) {
  return { list, create, update, remove };
}

// 4. 公共规则关联 DTO（取代 5 个模块里 10 个重复的 Create*RuleDto / Update*RuleDto）
export class EntityRuleLinkDto {
  worldRuleId?: string;
  isPrimary?: boolean;
  enforcementLevel?: string | null;
  notes?: string | null;
  orderIndex?: number;
}
```

### Step 2：合并后端 8 个实体模块的碎片 DTO 并重构 Service
依次处理 8 个模块（每改完 1 个模块立刻跑该模块 `*.spec.ts`！）：
`abilities` → `world-items` → `world-rules` → `story-items` → `characters` → `species` → `locations` → `factions`
对每个模块只做 2 件事：
1. **合并 DTO 碎片**：把该模块 `dto/` 下 5–11 个几行小文件合并成 1 个 `<module>.dto.ts`（删除旧 `dto/` 目录及碎文件），规则关联 DTO 直接 `export { EntityRuleLinkDto as ... }` 复用；
2. **委托通用 helper**：把 `listForContext`、`getActive`、`softDelete`、`confirm/archive/restore`、以及 `*State` / `*Rule` 子资源 CRUD 全部 1 行委托给 Step 1 的 helper；**模块特有校验（如字段白名单、重名检查、`CharacterRelation`、`FactionMembership`、`SpeciesTrait`）原样留在各 Service 中**。

### Step 3：重构前端 `apps/web/src/features/entities/api.ts`（501 → ≤ 180 行）
在 `api.ts` 顶部写 3 个极简 10 行工厂函数：
```ts
function makeEntityApi<T, TInput>(segment: string) {
  return {
    list: (projectId: string) => apiGet<T[]>(`/projects/${projectId}/${segment}`),
    create: (projectId: string, input: TInput) => apiPost<T>(`/projects/${projectId}/${segment}`, input),
    update: (projectId: string, id: string, input: TInput) => apiPatch<T>(`/projects/${projectId}/${segment}/${id}`, input),
    remove: (projectId: string, id: string) => apiDelete<T>(`/projects/${projectId}/${segment}/${id}`),
    profile: <P = unknown>(projectId: string, id: string) => apiGet<P>(`/projects/${projectId}/${segment}/${id}/profile`),
    confirm: (projectId: string, id: string) => apiPost<T>(`/projects/${projectId}/${segment}/${id}/confirm`, {}),
    archive: (projectId: string, id: string) => apiPost<T>(`/projects/${projectId}/${segment}/${id}/archive`, {}),
    restore: (projectId: string, id: string) => apiPost<T>(`/projects/${projectId}/${segment}/${id}/restore`, {}),
  };
}

function makeSubResourceApi<T, TInput>(parentSegment: string, subSegment: string) {
  return {
    list: (projectId: string, parentId: string) => apiGet<T[]>(`/projects/${projectId}/${parentSegment}/${parentId}/${subSegment}`),
    create: (projectId: string, parentId: string, input: TInput) => apiPost<T>(`/projects/${projectId}/${parentSegment}/${parentId}/${subSegment}`, input),
    update: (projectId: string, parentId: string, subId: string, input: TInput) => apiPatch<T>(`/projects/${projectId}/${parentSegment}/${parentId}/${subSegment}/${subId}`, input),
    remove: (projectId: string, parentId: string, subId: string) => apiDelete<T>(`/projects/${projectId}/${parentSegment}/${parentId}/${subSegment}/${subId}`),
  };
}
```
然后用解构直接导出原有全部具名函数（`export const { list: listCharacters, create: createCharacter, ... } = makeEntityApi<Character, CharacterInput>('characters');`），调用方 **0 改动**！

### Step 4：精简 `adapters.ts`（507 → ≤ 220 行）与 `entityRecordEffects.ts` / `subResourceEffects.ts`
- 把 8 种实体相同的表单值裁剪（`trimOrNull`、`parseStringArray`、公共字段 `name`/`summary`/`importance`/`canonStatus`）抽成 1 个通用 `normalizeCommonEntityInput(values, fieldKeys)`；
- `adapters.ts` 中每种实体只声明自身特有字段映射，删除大段重复的拷贝赋值。

---

## 3. 验收标准与验证命令

1. **体量硬指标**：
   - 后端 8 大实体模块（含 `common/entity-crud/`）生产代码从 3,994 行压至 **≤ 2,100 行**，文件数从 71 个压至 **≤ 35 个**；
   - 前端 `features/entities/{api,adapters,entityRecordEffects,subResourceEffects}.ts` 从 1,418 行压至 **≤ 650 行**。
2. **新增单测**：新增 `apps/api/src/common/entity-crud/entity-crud.helpers.spec.ts`，验证项目隔离 404、软删过滤、canon 状态流转、`*State` 和 `*Rule` CRUD。
3. **必跑命令**：
   ```sh
   pnpm typecheck
   pnpm lint
   pnpm test:web
   (cd apps/api && pnpm exec tsx --test "src/common/entity-crud/*.spec.ts")
   (cd apps/api && pnpm exec tsx --test "src/modules/{characters,locations,factions,species,story-items,world-rules,world-items,abilities}/**/*.spec.ts")
   ```

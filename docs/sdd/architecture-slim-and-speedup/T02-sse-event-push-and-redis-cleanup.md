# T02 — SSE 事件推送改造、消除 DB 轮询与 Redis 死依赖决断

- **波次**：Wave 1（P0 性能起飞，可与 T01/T03/T04 并行）
- **核心收益**：消除流式生成期间每 200ms 轮询 PostgreSQL 和每 150ms `FOR UPDATE` 事务写；流式推送延迟从 0–200ms 降至 **< 1ms**，单任务生成期 DB QPS 从 15–20 降至 **0**；卸载未使用的 `ioredis`/`bullmq`。
- **允许新增文件**：仅允许 1 个文件 `apps/api/src/modules/generation/generation-progress-bus.ts`（**≤ 80 行**），严禁多建文件。

---

## 1. 防过度设计禁令（DO NOT）

- ❌ 不要设计多层 `TransportAdapter` / `RedisPubSubAdapter` / `BrokerFactory` / `EventBusRegistry`——只需要 1 个 **60 行以内的 `GenerationProgressBus` 简单类**（内部就是 `Map<string, { state: GenerationProgress; subject: Subject<GenerationProgress>; timer?: NodeJS.Timeout }>`）。
- ❌ 不要自己写复杂的背压队列、分片重排缓冲或心跳管理器——RxJS 原生 `merge(subject, interval(15_000))` 或简单 `Subject` 即可。
- ❌ 不要修改 `traced-generation-execution.service.ts:190-210` 的业务分发逻辑（那是 T07 的任务）。
- ❌ 不要改动前端 `useGenerationStream.ts`（后端 SSE 协议保持 100% 字节级兼容）。
- ❌ 不要删除 `docker-compose.yml` 中的 redis 服务（防止 `pnpm doctor` / `pnpm start:dev` 报脚本错误），仅从 `apps/api/package.json` 移除未使用的 `bullmq` 与 `ioredis`。

---

## 2. 精确实现蓝图（Step-by-Step）

### Step 1：新增极简 `generation-progress-bus.ts`（≤ 80 行）
创建 `apps/api/src/modules/generation/generation-progress-bus.ts`，直接照抄以下精简设计：

```ts
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Observable, Subject } from 'rxjs';
import type { GenerationProgress } from './generation-progress.service';

const TERMINAL_STATUSES = new Set(['succeeded', 'failed', 'canceled']);
const FINISHED_TTL_MS = 60_000;

interface TaskChannel {
  state: GenerationProgress;
  subject: Subject<GenerationProgress>;
  cleanupTimer?: ReturnType<typeof setTimeout>;
}

@Injectable()
export class GenerationProgressBus implements OnModuleDestroy {
  private readonly channels = new Map<string, TaskChannel>();

  get(taskId: string): GenerationProgress | undefined {
    return this.channels.get(taskId)?.state;
  }

  publish(state: GenerationProgress): void {
    let channel = this.channels.get(state.taskId);
    if (!channel) {
      channel = { state, subject: new Subject<GenerationProgress>() };
      this.channels.set(state.taskId, channel);
    } else {
      channel.state = state;
    }
    channel.subject.next(state);

    if (TERMINAL_STATUSES.has(state.status)) {
      channel.subject.complete();
      if (channel.cleanupTimer) clearTimeout(channel.cleanupTimer);
      channel.cleanupTimer = setTimeout(() => {
        this.channels.delete(state.taskId);
      }, FINISHED_TTL_MS);
      channel.cleanupTimer.unref?.();
    }
  }

  subscribe(taskId: string, initial: GenerationProgress): Observable<GenerationProgress> {
    return new Observable<GenerationProgress>((subscriber) => {
      const current = this.channels.get(taskId)?.state ?? initial;
      subscriber.next(current);
      if (TERMINAL_STATUSES.has(current.status)) {
        subscriber.complete();
        return;
      }
      let channel = this.channels.get(taskId);
      if (!channel) {
        channel = { state: current, subject: new Subject<GenerationProgress>() };
        this.channels.set(taskId, channel);
      }
      const sub = channel.subject.subscribe({
        next: (nextState) => {
          subscriber.next(nextState);
          if (TERMINAL_STATUSES.has(nextState.status)) subscriber.complete();
        },
        complete: () => subscriber.complete(),
      });
      return () => sub.unsubscribe();
    });
  }

  onModuleDestroy(): void {
    for (const channel of this.channels.values()) {
      if (channel.cleanupTimer) clearTimeout(channel.cleanupTimer);
      channel.subject.complete();
    }
    this.channels.clear();
  }
}
```
在 `apps/api/src/modules/generation/generation.module.ts` 的 `providers` 中注册 `GenerationProgressBus`。

### Step 2：改造 `generation-progress.service.ts`
打开 `apps/api/src/modules/generation/generation-progress.service.ts`：
1. 构造器注入 `private readonly bus: GenerationProgressBus = new GenerationProgressBus()`（保留默认值以兼容已有直接 `new GenerationProgressService(prisma)` 的旧单测！）。
2. **`create()`**：保持现有写库逻辑不变；事务提交后调用 `this.bus.publish(initialState)`。
3. **新增 `emitDelta(taskId: string, text: string)`（纯内存，0 次 DB 访问！）**：
   ```ts
   emitDelta(taskId: string, text: string): void {
     const current = this.bus.get(taskId);
     if (!current || ['saving', 'succeeded', 'failed', 'canceled'].includes(current.status)) return;
     this.bus.publish({
       ...current,
       status: 'running',
       sequence: current.sequence + 1,
       text,
     });
   }
   ```
4. **改造 `write(tx, state)` / `update()`**：
   - 当阶段跃迁（`running` 开始、`saving`、`succeeded`、`failed`、`canceled`）写 DB 成功后，同步调用 `this.bus.publish(nextState)`，注意 `sequence` 取 `Math.max(dbState.sequence, busState?.sequence ?? 0) + 1`，保证客户端看到的 `sequence` 单调递增！
5. **改造 `get(projectId, taskId)`**：
   - 先做项目/任务归属权限校验（1 次 `requireTask`），若 `this.bus.get(taskId)` 命中内存活跃快照则直接返回（如任务已终态且需要带 `drafts` 列表，走 DB 补充 `drafts`，保持与原 `get()` 返回结构完全一致！）。
6. **新增 `stream(projectId: string | null, taskId: string): Observable<GenerationProgress>`**：
   - 先 `const initial = await this.get(projectId, taskId);`（只做这一次权限校验和首帧加载！）；
   - 再直接返回 `this.bus.subscribe(taskId, initial)`，并在终态 `succeeded` 时确保附带 `drafts`（在 `traced-generation-execution.service.ts` 终态 publish 时或 `write` 时把已创建的 `drafts` 带入终态 state，避免订阅者拿不到 `drafts`——**务必核对原 `get()` 终态如何组装 `drafts` 字段，100% 对齐！**）。

### Step 3：改造 `generation.controller.ts`（仅 `GenerationProgressController.events`）
打开 `apps/api/src/modules/generation/generation.controller.ts:247-255`，删掉 `interval(200)` 轮询，替换为：
```ts
private events(projectId: string | null, taskId: string): Observable<MessageEvent> {
  return from(this.progress.stream(projectId, taskId)).pipe(
    mergeAll(),
    distinctUntilChanged((a, b) => a.sequence === b.sequence && a.status === b.status),
    map((state) => ({ type: 'progress', id: String(state.sequence), data: state })),
  );
}
```
（用 `from(asyncPromise).pipe(mergeAll())` 或 `defer` 包装异步 `stream()`，并确保非法 `taskId` / 越权 `projectId` 仍抛出原 404/400 异常。）

### Step 4：改造 `traced-generation-execution.service.ts` 的流式 flush
打开 `apps/api/src/modules/generation/traced-generation-execution.service.ts` 的 `consumeStream`（约 L290-330）：
- 将每 150ms 调 `await this.progress.update(task.id, { status: 'running', text })` 改为**直接调用 `this.progress.emitDelta(task.id, text)`**（可保留 40ms 简单节流 `now - lastEmit >= 40`，但完全不 `await` DB！）；
- 仅在 `saving`、`succeeded`、`failed` 终态写 DB，并确保终态 `publish` 携带与原 `progress.get()` 完全一致的 `drafts` 数组。

### Step 5：卸载死依赖与补充文档
- 从 `apps/api/package.json` 删除 `bullmq` 和 `ioredis`（先全仓 `grep -rn "bullmq\|ioredis" apps/api` 确认 0 引用）；
- 在 `docs/modules/sse.md` 补一段简短说明：单机默认使用进程内 `GenerationProgressBus` 实时推送，未来多实例水平扩展时将 `GenerationProgressBus` 替换为 Redis Pub/Sub 即可。

---

## 3. 验收标准与验证命令

1. **0 轮询单测**（`apps/api/src/modules/generation/generation-progress.service.spec.ts`）：
   - 模拟 1 个任务连续调用 50 次 `emitDelta`，再进入 `saving` -> `succeeded`：
     - 断言订阅者完整收到流式文本与终态（含 `drafts`）；
     - 断言 50 次 `emitDelta` 期间 `prisma.$transaction` 调用次数为 **0**；
   - 模拟中途 `cancel()`：断言订阅者在 **< 50ms** 内收到 `status: 'canceled'` 且流自动 `complete`，后续 `emitDelta` 被忽略。
2. **必跑命令**：
   ```sh
   pnpm typecheck
   pnpm lint
   (cd apps/api && pnpm exec tsx --test "src/modules/generation/*.spec.ts")
   ```

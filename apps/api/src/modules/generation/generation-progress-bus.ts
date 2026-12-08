import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Observable, Subject } from 'rxjs';
const TERMINAL_STATUSES = new Set(['succeeded', 'failed', 'canceled']);
const FINISHED_TTL_MS = 60_000;
type TaskChannel<State> = {
  state: State;
  subject: Subject<State>;
  cleanupTimer?: ReturnType<typeof setTimeout>;
};

@Injectable()
export class GenerationProgressBus<State extends { taskId: string; sequence: number; status: string }> implements OnModuleDestroy {
  private readonly channels = new Map<string, TaskChannel<State>>();

  get(taskId: string) { return this.channels.get(taskId)?.state; }

  publish(state: State): void {
    let channel = this.channels.get(state.taskId);
    if (channel && (TERMINAL_STATUSES.has(channel.state.status) || channel.state.sequence > state.sequence)) return;
    if (channel?.state.status === 'saving' && state.status === 'running') return;
    if (!channel) {
      channel = { state, subject: new Subject<State>() };
      this.channels.set(state.taskId, channel);
    } else channel.state = state;
    if (TERMINAL_STATUSES.has(state.status)) {
      channel.cleanupTimer = setTimeout(() => this.channels.delete(state.taskId), FINISHED_TTL_MS);
      channel.cleanupTimer.unref?.();
    }
    channel.subject.next(state);
    if (TERMINAL_STATUSES.has(state.status)) channel.subject.complete();
  }

  subscribe(taskId: string, initial: State): Observable<State> {
    return new Observable((subscriber) => {
      const cached = this.get(taskId);
      const current = cached && cached.sequence > initial.sequence ? cached : initial;
      if (TERMINAL_STATUSES.has(current.status)) {
        subscriber.next(current);
        subscriber.complete();
        return;
      }
      let channel = this.channels.get(taskId);
      if (!channel) {
        channel = { state: current, subject: new Subject<State>() };
        this.channels.set(taskId, channel);
      }
      const subscription = channel.subject.subscribe(subscriber);
      subscriber.next(current);
      return subscription;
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

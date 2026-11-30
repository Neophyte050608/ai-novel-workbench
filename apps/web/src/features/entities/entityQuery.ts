/** Latest request wins; failures never publish an empty replacement for existing data. */
export function createEntityQuery() {
  let generation = 0;
  return {
    invalidate() { generation += 1; },
    async run<T>(load: (cancelled: () => boolean) => Promise<T | null>, callbacks: {
      loading: (value: boolean) => void;
      error: (message: string | undefined) => void;
      data: (value: T) => void;
    }) {
      const request = ++generation;
      const cancelled = () => request !== generation;
      callbacks.loading(true);
      callbacks.error(undefined);
      try {
        const data = await load(cancelled);
        if (!cancelled() && data !== null) callbacks.data(data);
      } catch (error) {
        if (!cancelled()) callbacks.error(String((error as Error).message ?? error));
      } finally {
        if (!cancelled()) callbacks.loading(false);
      }
    },
  };
}

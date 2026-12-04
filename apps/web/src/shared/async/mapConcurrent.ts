/** Bounded reads; cancellation returns null so partial results cannot be published. */
export async function mapConcurrent<T, R>(
  items: readonly T[],
  limit: number,
  read: (item: T) => Promise<R>,
  cancelled: () => boolean = () => false,
): Promise<R[] | null> {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError('Concurrency must be a positive integer');
  const results = new Array<R>(items.length);
  let cursor = 0;
  let failed = false;
  async function worker() {
    while (!failed && !cancelled() && cursor < items.length) {
      const index = cursor++;
      try {
        results[index] = await read(items[index]);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return cancelled() ? null : results;
}

/** Runs jobs a few at a time, keeping their results in order. */
export interface QueueOptions {
  limit?: number;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

type Job<T> = () => Promise<T>;

export class QueueError<T> extends Error {
  constructor(readonly index: number, readonly results: readonly T[], cause: unknown) {
    super(`Job ${index} failed`, { cause });
    this.name = 'QueueError';
  }
}

export async function runAll<T>(jobs: readonly Job<T>[], { limit = 4, signal, onProgress }: QueueOptions = {}): Promise<T[]> {
  const results = new Array<T>(jobs.length);
  let next = 0;
  let done = 0;

  const worker = async (): Promise<void> => {
    while (next < jobs.length) {
      signal?.throwIfAborted();
      const index = next++;
      try {
        results[index] = await jobs[index]!();
      } catch (cause) {
        throw new QueueError(index, results, cause);
      }
      onProgress?.(++done, jobs.length);
    }
  };

  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, worker));
  return results;
}

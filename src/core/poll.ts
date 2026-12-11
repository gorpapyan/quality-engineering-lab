import { setTimeout as delay } from 'node:timers/promises';

type PollOptions = Readonly<{
  timeoutMs: number;
  intervalMs: number;
  maxAttempts: number;
}>;

/** Report exhausted observation attempts without including the last observed payload. */
export class PollTimeoutError extends Error {
  constructor(attempts: number) {
    super(`Condition not met after ${attempts} polling attempts`);
    this.name = 'PollTimeoutError';
  }
}

/**
 * Repeat observations, never the action being tested. Exceptions propagate immediately.
 * AbortSignal lets an observer cancel its I/O if it supports cancellation.
 */
export async function pollUntil<T>(
  observe: (signal: AbortSignal) => Promise<T>,
  accept: (result: T) => boolean,
  options: PollOptions,
): Promise<T> {
  const { timeoutMs, intervalMs, maxAttempts } = options;
  if (
    ![timeoutMs, intervalMs, maxAttempts].every(Number.isSafeInteger) ||
    timeoutMs < 1 ||
    timeoutMs > 60_000 ||
    intervalMs < 1 ||
    maxAttempts < 1
  ) {
    throw new Error('Invalid polling budget');
  }

  const startedAt = performance.now();
  const abort = new AbortController();
  let attempts = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new PollTimeoutError(attempts));
        abort.abort();
      }, timeoutMs);
    });
    const polling = async (): Promise<T> => {
      while (!abort.signal.aborted && attempts < maxAttempts) {
        attempts += 1;
        const value = await observe(abort.signal);
        if (abort.signal.aborted || performance.now() - startedAt >= timeoutMs) {
          break;
        }
        if (accept(value)) {
          return value;
        }
        const remaining = timeoutMs - (performance.now() - startedAt);
        if (attempts >= maxAttempts || remaining <= intervalMs) {
          break;
        }
        await delay(intervalMs, undefined, { signal: abort.signal });
      }
      throw new PollTimeoutError(attempts);
    };

    return await Promise.race([deadline, polling()]);
  } finally {
    clearTimeout(timer);
    abort.abort();
  }
}

import { expect, test } from '@playwright/test';

import { pollUntil, PollTimeoutError } from '../../src/core/poll.js';

test('returns the first observation meeting the condition', async () => {
  let checks = 0;
  const result = await pollUntil(
    () => Promise.resolve(++checks),
    (value) => value === 3,
    { timeoutMs: 1_000, intervalMs: 1, maxAttempts: 4 },
  );
  expect(result).toBe(3);
  expect(checks).toBe(3);
});

test('limits repeated reads and does not hide errors', async () => {
  let checks = 0;
  await expect(
    pollUntil(
      () => Promise.resolve(++checks),
      () => false,
      {
        timeoutMs: 1_000,
        intervalMs: 1,
        maxAttempts: 2,
      },
    ),
  ).rejects.toThrow(PollTimeoutError);
  expect(checks).toBe(2);
  await expect(
    pollUntil(
      () => Promise.reject(new Error('observation failed')),
      () => false,
      {
        timeoutMs: 1_000,
        intervalMs: 1,
        maxAttempts: 2,
      },
    ),
  ).rejects.toThrow('observation failed');
});

test('times out a stuck observation and signals cancellation', async () => {
  let wasAborted = false;
  await expect(
    pollUntil(
      (signal) =>
        new Promise<number>((_, reject) => {
          signal.addEventListener('abort', () => {
            wasAborted = true;
            reject(new Error('cancelled'));
          });
        }),
      () => true,
      { timeoutMs: 30, intervalMs: 1, maxAttempts: 2 },
    ),
  ).rejects.toThrow(PollTimeoutError);
  expect(wasAborted).toBe(true);
});

import { expect, test } from '@playwright/test';

import { releaseAfter } from '../../src/core/resource.js';

test('returns the operation value only after releasing the resource', async () => {
  const stages: string[] = [];

  const result = await releaseAfter(
    () => {
      stages.push('use');
      return Promise.resolve('observed');
    },
    () => {
      stages.push('release');
      return Promise.resolve();
    },
    () => new Error('cleanup failed'),
  );

  expect(result).toBe('observed');
  expect(stages).toEqual(['use', 'release']);
});

test('releases an owned resource even when the operation rejects', async () => {
  const primary = new Error('operation failed');
  let releaseCalls = 0;

  await expect(
    releaseAfter(
      () => Promise.reject(primary),
      () => {
        releaseCalls += 1;
        return Promise.resolve();
      },
      () => new Error('cleanup failed'),
    ),
  ).rejects.toBe(primary);

  expect(releaseCalls).toBe(1);
});

test('retains the primary error first and substitutes a bounded cleanup error', async () => {
  const primary = new Error('operation failed');
  const safeCleanup = new Error('cleanup failed');

  const outcome = releaseAfter(
    () => Promise.reject(primary),
    () => Promise.reject(new Error('unchecked internal cause')),
    () => safeCleanup,
  );

  const failure: unknown = await outcome.catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(AggregateError);
  expect(failure).toMatchObject({ errors: [primary, safeCleanup] });
});

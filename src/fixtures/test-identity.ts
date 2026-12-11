import { createHash } from 'node:crypto';

import type { TestInfo } from '@playwright/test';

export type TestIdentity = Readonly<{
  runId: string;
  workerIndex: number;
  testId: string;
  attemptId: string;
}>;

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Preserve a stable opaque test ID and distinguish retries and repeats in attempt evidence. */
export function identifyTest(
  runId: string,
  testInfo: Pick<TestInfo, 'testId' | 'workerIndex' | 'repeatEachIndex' | 'retry'>,
): TestIdentity {
  const { testId: playwrightId, workerIndex, repeatEachIndex, retry } = testInfo;
  const testId = digest(playwrightId);
  return Object.freeze({
    runId,
    workerIndex,
    testId,
    attemptId: digest(JSON.stringify([runId, workerIndex, testId, repeatEachIndex, retry])),
  });
}

import { randomUUID } from 'node:crypto';

import { identifyTest } from '../../src/fixtures/test-identity.js';
import { expect, test } from '../../src/fixtures/test.fixture.js';

test('exposes an immutable unlabelled identity for the current Playwright attempt', ({
  testIdentity,
}, testInfo) => {
  expect(testIdentity.runId).toMatch(/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/u);
  expect(testIdentity.workerIndex).toBe(testInfo.workerIndex);
  expect(testIdentity.testId).toMatch(/^[\da-f]{64}$/u);
  expect(testIdentity.attemptId).toMatch(/^[\da-f]{64}$/u);
  expect(Object.isFrozen(testIdentity)).toBe(true);
});

test('separates distinct runs, workers, tests, repetitions and retries', () => {
  const runId = randomUUID();
  const scope = { testId: 'opaque-fixture', workerIndex: 0, repeatEachIndex: 0, retry: 0 };
  const baseline = identifyTest(runId, scope);
  const alternatives = [
    identifyTest(randomUUID(), scope),
    identifyTest(runId, { ...scope, workerIndex: 1 }),
    identifyTest(runId, { ...scope, testId: 'different-opaque-test' }),
    identifyTest(runId, { ...scope, repeatEachIndex: 1 }),
    identifyTest(runId, { ...scope, retry: 1 }),
  ];
  expect(identifyTest(runId, scope)).toEqual(baseline);
  expect(new Set([baseline, ...alternatives].map((identity) => identity.attemptId)).size).toBe(6);
  expect(alternatives[4]?.testId).toBe(baseline.testId);
  expect(alternatives[2]?.testId).not.toBe(baseline.testId);
});

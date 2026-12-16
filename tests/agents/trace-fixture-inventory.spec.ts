import { expect, test } from '@playwright/test';

import { fixtures } from '../../evals/trace-fixture-dataset.ts';
import {
  assertReviewedTraceFixtures,
  matchesReviewedTraceResults,
  reviewedTraceFixtures,
} from '../../evals/trace-fixture-manifest.ts';
import { buildFixtureManifest, runTraceFixtureStudy } from '../../evals/trace-fixture-study.ts';

const first = reviewedTraceFixtures[0]!;
const duplicate = reviewedTraceFixtures[1]!;

test('trace fixture admission rejects empty, missing, duplicate, substituted and changed outcomes', () => {
  expect(() => assertReviewedTraceFixtures(fixtures)).not.toThrow();
  const remainder = reviewedTraceFixtures.slice(1);
  for (const candidate of [
    [],
    remainder,
    [duplicate, ...remainder],
    [{ ...first, id: 'unreviewed-fixture' }, ...remainder],
    [{ ...first, terminal: { ...first.terminal, reason: 'workflow-error' } }, ...remainder],
    [{ ...first, terminal: { ...first.terminal, stage: 'plan' } }, ...remainder],
  ] as const) {
    expect(() => assertReviewedTraceFixtures(candidate)).toThrow(
      'trace-fixture-inventory-mismatch',
    );
  }
});

test('real scripted replay passes exactly the seven reviewed outcomes', async () => {
  const hash = 'a'.repeat(64);
  const result = await runTraceFixtureStudy(buildFixtureManifest('b'.repeat(40), hash, hash, hash));
  expect(result.passed).toBe(true);
  expect(result.externalModelCalls).toBe(0);
  expect(result.results).toHaveLength(7);
  expect(matchesReviewedTraceResults(result.results)).toBe(true);
  const firstResult = result.results[0]!;
  const secondResult = result.results[1]!;
  const remainder = result.results.slice(1);
  for (const invalid of [
    [],
    remainder,
    [secondResult, ...remainder],
    [{ ...firstResult, id: 'unreviewed-fixture' }, ...remainder],
    [{ ...firstResult, reason: 'workflow-error' }, ...remainder],
    [{ ...firstResult, outcome: 'stopped' }, ...remainder],
    [{ ...firstResult, passed: false }, ...remainder],
  ]) {
    expect(matchesReviewedTraceResults(invalid)).toBe(false);
  }
});

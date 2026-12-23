import { writeFile } from 'node:fs/promises';

import { expect, test } from '@playwright/test';

import { classifyDeclarativeEvidence } from '../../scripts/run-executable-plan.ts';

const cleanup = 'Independent database cleanup audit: 0 remaining test-owned rows';
const base = { code: 1, interruption: null, output: cleanup } as const;

function report(status: string, message: string) {
  return {
    stats: { expected: 0, unexpected: 1, skipped: 0, flaky: 0 },
    errors: [],
    suites: [
      {
        specs: [
          {
            title: 'trusted declarative evaluation',
            file: 'tests/evaluation/declarative-plan.spec.ts',
            tests: [
              {
                projectName: 'evaluation',
                expectedStatus: 'passed',
                results: [{ status, workerIndex: 0, errors: [{ message }] }],
              },
            ],
          },
        ],
      },
    ],
  };
}

test('trusted runner distinguishes bounded failure causes from an exact seeded assertion', async ({}, info) => {
  const path = info.outputPath('synthetic-result.json');
  await writeFile(path, '{');
  expect(await classifyDeclarativeEvidence(base, path)).toEqual({
    status: 'skipped',
    reason: 'invalid-evidence',
  });
  expect(await classifyDeclarativeEvidence({ ...base, output: '' }, path)).toEqual({
    status: 'skipped',
    reason: 'infrastructure',
  });
  expect(
    await classifyDeclarativeEvidence(
      { ...base, output: 'Independent database cleanup audit failed' },
      path,
    ),
  ).toEqual({ status: 'skipped', reason: 'cleanup' });
  expect(await classifyDeclarativeEvidence({ ...base, interruption: 'deadline' }, path)).toEqual({
    status: 'skipped',
    reason: 'deadline',
  });

  await writeFile(path, JSON.stringify(report('failed', 'raw internal failure')));
  expect(await classifyDeclarativeEvidence(base, path)).toEqual({
    status: 'skipped',
    reason: 'infrastructure',
  });
  await writeFile(path, JSON.stringify(report('timedOut', 'raw internal failure')));
  expect(await classifyDeclarativeEvidence(base, path)).toEqual({
    status: 'skipped',
    reason: 'deadline',
  });
  await writeFile(path, JSON.stringify(report('failed', 'Error: QE_EVAL_ASSERTION:replay-id')));
  expect(await classifyDeclarativeEvidence(base, path)).toEqual({
    status: 'failed',
    observedFailureId: 'replay-id',
  });
});

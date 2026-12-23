import { expect, test, type TestInfo } from '@playwright/test';
import { isAllowedPublicArtifact } from '../../scripts/artifact-policy.ts';
import { summarizeReport } from '../../scripts/report-metrics.ts';
import { observedRun, observedRunner } from './evidence-provenance.fixture.ts';

import {
  annotateBusinessAttempt,
  attachBusinessFailure,
} from '../../src/fixtures/business-diagnostics.js';
import { identifyTest } from '../../src/fixtures/test-identity.js';

const identity = identifyTest('bdf5808c-ff5f-4803-aee4-7854eb09a475', {
  testId: 'example private test title',
  workerIndex: 2,
  repeatEachIndex: 0,
  retry: 0,
});

function info(
  status: NonNullable<TestInfo['status']>,
  expectedStatus: TestInfo['expectedStatus'] = 'passed',
) {
  const annotations: TestInfo['annotations'] = [];
  const recorded: Parameters<TestInfo['attach']>[] = [];
  const attach: TestInfo['attach'] = (...args) => {
    recorded.push(args);
    return Promise.resolve();
  };
  return {
    diagnostics: {
      status,
      expectedStatus,
      annotations,
      errors: Array.from({ length: 40 }, () => ({
        message: 'private payload with cookies and Authorization header',
        stack: 'private filesystem path',
      })),
      attach,
    },
    recorded,
  };
}

test('annotates every valid attempt with only its opaque identity', () => {
  const { diagnostics } = info('passed');
  annotateBusinessAttempt(diagnostics, identity);
  expect(diagnostics.annotations).toEqual([
    {
      type: 'qe-attempt',
      description: JSON.stringify({ schemaVersion: 1, ...identity }),
    },
  ]);
});

test('retains bounded structured evidence without copying original error data', async () => {
  const { diagnostics, recorded } = info('failed');
  await attachBusinessFailure(diagnostics, identity);
  expect(recorded).toEqual([
    [
      'qe-failure-diagnostics',
      {
        contentType: 'application/json',
        body: JSON.stringify({ schemaVersion: 1, identity, status: 'failed', errorCount: 32 }),
      },
    ],
  ]);
});

test('ignores successful, skipped, expected failure and invalid identity evidence', async () => {
  const successful = info('passed');
  const skipped = info('skipped');
  const expected = info('failed', 'failed');
  const invalid = info('timedOut');
  await attachBusinessFailure(successful.diagnostics, identity);
  await attachBusinessFailure(skipped.diagnostics, identity);
  await attachBusinessFailure(expected.diagnostics, identity);
  await attachBusinessFailure(invalid.diagnostics, { ...identity, runId: 'unsafe string' });
  expect([successful.recorded, skipped.recorded, expected.recorded, invalid.recorded]).toEqual([
    [],
    [],
    [],
    [],
  ]);
});

test('records attachment unavailability without masking the original failure', async () => {
  const { diagnostics } = info('timedOut');
  await expect(
    attachBusinessFailure(
      {
        ...diagnostics,
        attach: () => Promise.reject(new Error('private attachment exception')),
      },
      identity,
    ),
  ).resolves.toBeUndefined();
  expect(diagnostics.annotations).toEqual([{ type: 'qe-diagnostics-unavailable' }]);
});

test('keeps annotations, step text and attachment bytes out of public summaries', () => {
  const id = 'aaaaaaaaaaaaaaaaaaaa-bbbbbbbbbbbbbbbbbbbb';
  const summary = summarizeReport(
    {
      config: { shard: { current: 1, total: 2 } },
      stats: { duration: 1, expected: 0, unexpected: 1, flaky: 0, skipped: 0 },
      errors: [],
      suites: [
        {
          specs: [
            {
              id,
              tests: [
                {
                  projectName: 'api',
                  status: 'unexpected',
                  expectedStatus: 'passed',
                  annotations: [{ type: 'qe-attempt', description: 'private identity' }],
                  results: [
                    {
                      retry: 0,
                      status: 'failed',
                      duration: 1,
                      errors: [{ message: 'private original failure' }],
                      steps: [{ title: 'private step value' }],
                      attachments: [{ name: 'qe-failure-diagnostics', body: 'private attachment' }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    { run: observedRun([{ id, project: 'api' }]), runner: observedRunner },
  );
  expect(isAllowedPublicArtifact(summary)).toBe(true);
  expect(isAllowedPublicArtifact({ ...summary, provenance: null })).toBe(false);
  expect(JSON.stringify(summary)).not.toMatch(/private|qe-attempt|qe-failure-diagnostics/u);
  expect(summary.tests).toEqual([
    {
      id,
      project: 'api',
      status: 'unexpected',
      expectedStatus: 'passed',
      attempts: [{ retry: 0, status: 'failed', durationMs: 1, errorCount: 1 }],
    },
  ]);
});

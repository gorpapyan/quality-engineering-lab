import { expect, test } from '@playwright/test';

import { validateQuarantine } from '../../scripts/quarantine-policy.ts';
import { buildReliabilityHistory } from '../../scripts/reliability-history.ts';
import { summarizeReport } from '../../scripts/report-metrics.ts';
import { mergeFixtureSummaries } from './evidence-provenance.fixture.ts';

const id = (character: string): string => `${character.repeat(20)}-${character.repeat(20)}`;
const a = { project: 'api', id: id('a') };
const b = { project: 'ui', id: id('b') };
const c = { project: 'ui', id: id('c') };

function shard(current: number, identity: typeof a, retry = false) {
  return summarizeReport({
    config: { shard: { current, total: 2 } },
    stats: {
      duration: 150 * current,
      expected: retry ? 0 : 1,
      unexpected: 0,
      flaky: retry ? 1 : 0,
      skipped: 0,
    },
    suites: [
      {
        specs: [
          {
            id: identity.id,
            tests: [
              {
                projectName: identity.project,
                expectedStatus: 'passed',
                status: retry ? 'flaky' : 'expected',
                results: retry
                  ? [
                      {
                        retry: 0,
                        status: 'failed',
                        duration: 20,
                        errors: [{ message: 'never emit raw details' }],
                      },
                      { retry: 1, status: 'passed', duration: 10, errors: [] },
                    ]
                  : [{ retry: 0, status: 'passed', duration: 10, errors: [] }],
              },
            ],
          },
        ],
      },
    ],
    errors: [],
  });
}

const good = () => mergeFixtureSummaries({ tests: [a, b] }, [shard(1, a), shard(2, b)]);
const now = new Date('2026-12-20T12:00:00Z');
const entry = {
  ...a,
  owner: 'qe-maintainer',
  issue: 42,
  reason: 'Owned timing investigation',
  recorded: '2026-12-11',
  expires: '2027-01-05',
};
const manifest = (tests: unknown[]) => ({ schemaVersion: 1, tests });

test('aggregates comparable observations using the required inventory denominator', () => {
  const incomplete = mergeFixtureSummaries(
    { tests: [a, b] },
    [shard(1, a, true), shard(2, c)],
    '102',
  );
  expect(buildReliabilityHistory([good(), incomplete])).toMatchObject({
    schemaVersion: 2,
    runs: [
      { gatePassed: true, expectedTests: 2, firstAttemptPassRate: 1, maxShardWallDurationMs: 300 },
      {
        gatePassed: false,
        expectedTests: 2,
        firstAttemptPasses: 0,
        firstAttemptPassRate: 0,
        retryAttempts: 1,
        recoveredToPass: 1,
        missing: 1,
        unexpected: 1,
        failedAttempts: 1,
        globalErrors: 0,
      },
    ],
    rollup: { gatePasses: 1, expectedTestExecutions: 4, firstAttemptPassRate: 0.5 },
  });
});

test('rejects unsafe historical metadata and internally inconsistent outcomes', () => {
  const baseline = good();
  expect(() => buildReliabilityHistory([baseline])).toThrow('two to 100');
  expect(() => buildReliabilityHistory([baseline, { ...baseline, raw: 'private' }])).toThrow(
    'not screened',
  );
  expect(() => buildReliabilityHistory([baseline, { ...baseline, gatePassed: false }])).toThrow(
    'disagrees',
  );
  expect(() =>
    buildReliabilityHistory([baseline, { ...baseline, missing: [`${a.project}/${a.id}`] }]),
  ).toThrow('disagrees');
});

test('valid triage-only record cannot turn a retried result green', () => {
  const flaky = mergeFixtureSummaries({ tests: [a, b] }, [shard(1, a, true), shard(2, b)]);
  expect(validateQuarantine(manifest([entry]), [a, b], now)).toBe(1);
  expect(flaky.gatePassed).toBe(false);
  expect(flaky.metrics.recoveredToPass).toBe(1);
});

test('rejects missing owners, issues, expiry and stale inventory references', () => {
  for (const row of [
    { ...entry, owner: '' },
    { ...entry, issue: 0 },
    { ...entry, reason: '' },
    { ...entry, expires: '2026-12-20' },
    { ...entry, expires: '2027-02-01' },
    { ...entry, recorded: '2026-12-21' },
    { ...entry, id: c.id },
  ]) {
    expect(() => validateQuarantine(manifest([row]), [a, b], now)).toThrow();
  }
  expect(() => validateQuarantine(manifest([entry, entry]), [a, b], now)).toThrow('duplicate');
});

test('counts distinct attempts with identical outcomes, but rejects duplicate attempts even with different source', () => {
  const first = good();
  const rerun = mergeFixtureSummaries({ tests: [a, b] }, [shard(1, a), shard(2, b)], '101', '2');
  expect(buildReliabilityHistory([first, rerun]).rollup).toEqual({
    gatePasses: 2,
    expectedTestExecutions: 4,
    firstAttemptPassRate: 1,
  });
  expect(() => buildReliabilityHistory([first, first])).toThrow('Duplicate historical run attempt');
  expect(() =>
    buildReliabilityHistory([
      first,
      { ...first, run: { ...first.run, sourceCommit: 'c'.repeat(40) } },
    ]),
  ).toThrow('Duplicate historical run attempt');
});

test('requires a versioned inventory digest and does not treat legacy evidence as a fresh observation', () => {
  const first = good();
  expect(() =>
    buildReliabilityHistory([
      first,
      { ...first, run: { ...first.run, inventorySha256: '0'.repeat(64) } },
    ]),
  ).toThrow('Historical inventory digest disagrees');
  expect(() => buildReliabilityHistory([first, { ...first, schemaVersion: 1 }])).toThrow(
    'not screened',
  );
});

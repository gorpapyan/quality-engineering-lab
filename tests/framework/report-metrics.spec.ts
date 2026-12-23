import { expect, test } from '@playwright/test';
import { mergeSummaries, summarizeReport } from '../../scripts/report-metrics.ts';
import {
  mergeFixtureSummaries,
  observedRun,
  observedRunner,
} from './evidence-provenance.fixture.ts';

type ObservedStatus = 'passed' | 'failed' | 'timedOut' | 'skipped' | 'interrupted';
type Outcome = 'expected' | 'unexpected' | 'flaky' | 'skipped';
const protectedText = 'Sensitive test diagnostic example deliberately omitted';
const a = { id: 'a', project: 'api' };
const b = { id: 'b', project: 'ui' };
const c = { id: 'c', project: 'ui' };

function observed(retry: number, status: ObservedStatus | undefined, duration: number, errors = 0) {
  return {
    retry,
    ...(status === undefined ? {} : { status }),
    duration,
    errors: Array.from({ length: errors }, () => ({ message: protectedText })),
    stdout: [{ text: protectedText }],
    attachments: [{ body: protectedText }],
  };
}

function spec(
  identity: typeof a,
  status: Outcome,
  results: ReturnType<typeof observed>[],
  expectedStatus: ObservedStatus = 'passed',
) {
  return {
    id: identity.id,
    title: protectedText,
    tests: [{ projectName: identity.project, status, expectedStatus, results }],
  };
}

function report(
  current: number,
  specs: ReturnType<typeof spec>[],
  options: { duration?: number; globalErrors?: number; total?: number } = {},
) {
  const outcomeCounts = { expected: 0, unexpected: 0, flaky: 0, skipped: 0 };
  for (const item of specs) {
    for (const entry of item.tests) outcomeCounts[entry.status] += 1;
  }
  return {
    config: { shard: { current, total: options.total ?? 2 } },
    stats: { duration: options.duration ?? 110, ...outcomeCounts },
    suites: specs.length === 0 ? [] : [{ specs: [], suites: [{ specs }] }],
    errors: Array.from({ length: options.globalErrors ?? 0 }, () => ({ message: protectedText })),
  };
}

function cleanShard(current: number, identity: typeof a) {
  return summarizeReport(
    report(current, [spec(identity, 'expected', [observed(0, 'passed', 20)])]),
  );
}

test('reports first attempts, recovered passes, and only observed failure signals', () => {
  const shard = summarizeReport(
    report(
      1,
      [
        spec(a, 'flaky', [observed(0, 'failed', 10, 1), observed(1, 'passed', 3)]),
        spec(b, 'unexpected', [observed(0, 'timedOut', 30, 2)]),
        spec(c, 'skipped', [observed(0, 'interrupted', -1)]),
      ],
      { globalErrors: 1 },
    ),
  );
  const payload = JSON.stringify(shard);

  expect(shard.metrics).toMatchObject({
    firstAttempt: { passed: 0, failed: 1, timedOut: 1, interrupted: 1 },
    retryAttempts: 1,
    testsRetried: 1,
    recoveredToPass: 1,
    failureSignals: {
      reportedFailed: 1,
      reportedTimedOut: 1,
      reportedInterrupted: 1,
      globalErrors: 1,
    },
    timing: { knownAttemptDurationMs: 43, attemptsWithDuration: 3, attemptsWithoutDuration: 1 },
  });
  expect(shard.tests[0]?.attempts[0]?.errorCount).toBe(1);
  expect(payload).not.toContain(protectedText);
  expect(payload).not.toMatch(/stdout|attachment|message|title/u);
});

test('keeps skipped, absent, and unknown attempt status distinct from failures', () => {
  const shard = summarizeReport(
    report(1, [
      spec(a, 'skipped', [observed(0, 'skipped', 0)], 'skipped'),
      spec(b, 'skipped', []),
      spec(c, 'unexpected', [observed(0, undefined, -1)]),
    ]),
  );
  expect(shard.metrics.firstAttempt).toMatchObject({
    failed: 0,
    skipped: 1,
    missing: 1,
    notReported: 1,
  });
  expect(shard.metrics.failureSignals).toMatchObject({
    noAttempts: 1,
    statusNotReported: 1,
    reportedFailed: 0,
  });
  expect(shard.metrics.timing.knownAttemptDurationMs).toBe(0);
});

test('merges measured durations and exact identities regardless of shard ordering', () => {
  const merged = mergeFixtureSummaries({ tests: [a, b] }, [cleanShard(2, b), cleanShard(1, a)]);
  expect(merged).toMatchObject({
    schemaVersion: 2,
    gatePassed: true,
    expectedTests: 2,
    tests: 2,
    firstAttemptPasses: 2,
    failuresOrFlakes: 0,
    skipped: 0,
    missing: [],
    unexpected: [],
    shardWallDurationsMs: [
      { shard: 1, durationMs: 110 },
      { shard: 2, durationMs: 110 },
    ],
    metrics: { retryAttempts: 0, timing: { knownAttemptDurationMs: 40 } },
  });
});

test('keeps inventory discrepancies in evidence but fails the gate', () => {
  const merged = mergeFixtureSummaries({ tests: [a, b] }, [cleanShard(1, a), cleanShard(2, c)]);
  expect(merged).toMatchObject({ gatePassed: false, missing: ['ui/b'], unexpected: ['ui/c'] });
});

test('retry passes and global errors cannot make the gate green', () => {
  const recovered = summarizeReport(
    report(2, [spec(b, 'flaky', [observed(0, 'failed', 8, 1), observed(1, 'passed', 5)])], {
      globalErrors: 1,
    }),
  );
  const merged = mergeFixtureSummaries({ tests: [a, b] }, [cleanShard(1, a), recovered]);
  expect(merged).toMatchObject({
    gatePassed: false,
    firstAttemptPasses: 1,
    failuresOrFlakes: 2,
    metrics: { retryAttempts: 1, recoveredToPass: 1 },
  });
});

test('an expected failure can be a Playwright expected outcome but is not a first-attempt pass', () => {
  const expectedFailure = summarizeReport(
    report(2, [spec(b, 'expected', [observed(0, 'failed', 8, 1)], 'failed')]),
  );
  expect(
    mergeFixtureSummaries({ tests: [a, b] }, [cleanShard(1, a), expectedFailure]),
  ).toMatchObject({
    gatePassed: false,
    firstAttemptPasses: 1,
    failuresOrFlakes: 0,
  });
});

test('rejects malformed reports and repeated or noncontiguous retry metadata', () => {
  expect(() => summarizeReport({ config: { shard: null }, suites: [] })).toThrow(
    'invalid or unsupported schema',
  );
  const passed = spec(a, 'expected', [observed(0, 'passed', 1)]);
  const broken = report(1, [passed]);
  expect(() => summarizeReport({ ...broken, suites: [{ irrelevant: true }] })).toThrow(
    'Playwright suite',
  );
  expect(() =>
    summarizeReport(
      report(1, [spec(a, 'flaky', [observed(0, 'failed', 1), observed(0, 'passed', 1)])]),
    ),
  ).toThrow('contiguous zero-based retry indexes');
  expect(() =>
    summarizeReport(report(1, [spec(a, 'expected', [observed(2, 'passed', 1)])])),
  ).toThrow('contiguous zero-based retry indexes');
  expect(() =>
    summarizeReport(report(1, [spec(a, 'expected', [observed(0, 'passed', -2)])])),
  ).toThrow('invalid or unsupported schema');
});

test('rejects forged counters, outcomes, metrics and fields outside the artifact schema', () => {
  const one = cleanShard(1, a);
  const two = cleanShard(2, b);
  const inventory = { tests: [a, b] };
  expect(() =>
    mergeFixtureSummaries(inventory, [{ ...one, stats: { ...one.stats, expected: 3 } }, two]),
  ).toThrow('counters disagree');
  expect(() =>
    summarizeReport(report(1, [spec(a, 'expected', [observed(0, 'failed', 3)])])),
  ).toThrow('outcome disagrees');
  expect(() =>
    mergeFixtureSummaries(inventory, [
      { ...one, metrics: { ...one.metrics, retryAttempts: 100 } },
      two,
    ]),
  ).toThrow('metrics disagree');
  expect(() =>
    mergeFixtureSummaries(inventory, [{ ...one, console: { text: protectedText } }, two]),
  ).toThrow('invalid or unsupported schema');
});

test('rejects absent, duplicate and inconsistent shard slots', () => {
  const inventory = { tests: [a, b] };
  const one = cleanShard(1, a);
  const two = cleanShard(2, b);
  expect(() => mergeFixtureSummaries(inventory, [one])).toThrow('At least two');
  expect(() =>
    mergeFixtureSummaries(inventory, [one, { ...two, shard: { current: 2, total: 3 } }]),
  ).toThrow('do not cover');
  expect(() => mergeFixtureSummaries(inventory, [one, cleanShard(1, b)])).toThrow(
    'Duplicate shard coordinate',
  );
  expect(() => mergeFixtureSummaries(inventory, [one, { ...two, shard: null }])).toThrow(
    'coordinates are missing',
  );
});

test('rejects duplicate test identities within and across summaries or inventory', () => {
  const repeated = spec(a, 'expected', [observed(0, 'passed', 1)]);
  expect(() => summarizeReport(report(1, [repeated, repeated]))).toThrow('Duplicate test identity');
  expect(() =>
    mergeFixtureSummaries({ tests: [a, b] }, [cleanShard(1, a), cleanShard(2, a)]),
  ).toThrow('Duplicate test identity');
  expect(() =>
    mergeFixtureSummaries({ tests: [a, a] }, [cleanShard(1, a), cleanShard(2, b)]),
  ).toThrow('Duplicate test identity');
});

test('permits an empty correctly identified shard but never invents timings', () => {
  const empty = summarizeReport(report(2, []));
  expect(empty.metrics.timing).toEqual({
    knownAttemptDurationMs: null,
    attemptsWithDuration: 0,
    attemptsWithoutDuration: 0,
  });
  expect(mergeFixtureSummaries({ tests: [a] }, [cleanShard(1, a), empty]).gatePassed).toBe(true);
});

test('rejects a different run, attempt, commit, or tree even with the same inventory and counts', () => {
  const inventory = { tests: [a, b] };
  const run = observedRun(inventory.tests);
  const first = { ...cleanShard(1, a), provenance: { run, runner: observedRunner } };
  const second = cleanShard(2, b);
  for (const different of [
    observedRun(inventory.tests, '102'),
    observedRun(inventory.tests, '101', '2'),
    { ...run, sourceCommit: 'c'.repeat(40) },
    { ...run, sourceTree: 'd'.repeat(40) },
  ]) {
    expect(() =>
      mergeSummaries(inventory, [
        first,
        { ...second, provenance: { run: different, runner: observedRunner } },
      ]),
    ).toThrow('different run attempts');
  }
  expect(() => mergeSummaries(inventory, [first, second])).toThrow('provenance is missing');
});

test('validates independent discovery digest and current checkout and retains distinct shard environments', () => {
  const inventory = { tests: [a, b] };
  const run = observedRun([b, a]);
  const changedRunner = { ...observedRunner, imageVersion: '20261218.2.0' };
  const shards = [
    { ...cleanShard(2, b), provenance: { run, runner: changedRunner } },
    { ...cleanShard(1, a), provenance: { run, runner: observedRunner } },
  ];
  expect(mergeSummaries(inventory, shards, run)).toMatchObject({
    run,
    shardRunners: [
      { shard: 1, runner: observedRunner },
      { shard: 2, runner: changedRunner },
    ],
    gatePassed: true,
  });
  expect(() => mergeSummaries({ tests: [a, c] }, shards)).toThrow('independent discovery');
  expect(() => mergeSummaries(inventory, shards, observedRun(inventory.tests, '102'))).toThrow(
    'current run and checkout',
  );
});

import { expect, test } from '@playwright/test';

import { isAllowedPublicArtifact } from '../../scripts/artifact-policy.ts';
import { summarizeReport } from '../../scripts/report-metrics.ts';
import { mergeFixtureSummaries } from './evidence-provenance.fixture.ts';
import {
  appendRiskEvidence,
  createRiskReport,
  loadRiskManifest,
  parseRiskManifest,
} from '../../scripts/risk-inventory.ts';

const first = 'a'.repeat(20) + '-' + 'b'.repeat(20);
const second = 'c'.repeat(20) + '-' + 'd'.repeat(20);
const catalog = 'api/catalog.spec.ts';
const manifest = {
  version: 1,
  risks: [
    {
      id: 'CAT-1',
      status: 'automated',
      statement: 'Valid catalog price changes persist',
      oracle: 'Independent GET observes committed update',
      owners: [{ project: 'api', file: catalog, minTests: 1 }],
    },
    {
      id: 'PAY-5',
      status: 'planned',
      statement: 'Retry after provider outage recovers',
      oracle: 'Independent order read verifies exactly one effect',
      reason: 'Availability recovery is not in the synthetic workflow',
    },
  ],
  defects: [
    {
      defect: 'price-not-persisted',
      riskId: 'CAT-1',
      file: catalog,
      grep: 'CAT-1 durable price',
      marker: 'CAT-1 durable price',
    },
  ],
};

function discoverOne(
  title = 'CAT-1 durable price observed',
  id = first,
  file = catalog,
  expectedStatus = 'passed',
) {
  return { title, id, file, tests: [{ projectName: 'api', expectedStatus }] };
}

function report(...specs: ReturnType<typeof discoverOne>[]) {
  return { errors: [], suites: [{ suites: [{ specs }] }] };
}

test('maps Playwright leaf identities without upgrading discovery to execution', () => {
  const result = createRiskReport(
    manifest,
    report(discoverOne(), discoverOne('CAT-1 distinct second assertion', second)),
  );
  expect(result.risks).toEqual([
    { id: 'CAT-1', status: 'discovered', testCount: 2 },
    { id: 'PAY-5', status: 'uncovered', testCount: 0, reason: manifest.risks[1]?.reason },
  ]);
  expect(result.tests).toEqual([
    { id: first, project: 'api', file: catalog, riskId: 'CAT-1' },
    { id: second, project: 'api', file: catalog, riskId: 'CAT-1' },
  ]);
  expect(result.defects).toEqual([
    {
      id: 'price-not-persisted',
      riskId: 'CAT-1',
      testId: first,
      expectedFailure: 'CAT-1 durable price',
    },
  ]);
  expect(result.observed).toBeUndefined();
});

test('rejects bad title ownership, duplicate leaves, and expected skips', () => {
  expect(() => createRiskReport(manifest, report(discoverOne('no risk assigned')))).toThrow();
  expect(() => createRiskReport(manifest, report(discoverOne('CAT-1 PAY-1 collision')))).toThrow(
    'Multiple leading risk IDs',
  );
  expect(() => createRiskReport(manifest, report(discoverOne('ORD-1 unregistered')))).toThrow(
    'Unregistered risk',
  );
  expect(() => createRiskReport(manifest, report(discoverOne('PAY-5 premature claim')))).toThrow(
    'undisclosed test ownership',
  );
  expect(() =>
    createRiskReport(manifest, report(discoverOne(undefined, first, 'api/orders.spec.ts'))),
  ).toThrow('Unexpected test owner');
  expect(() => createRiskReport(manifest, report(discoverOne(), discoverOne()))).toThrow(
    'Duplicate discovered test identity',
  );
  expect(() =>
    createRiskReport(manifest, report(discoverOne(), discoverOne(undefined, second))),
  ).toThrow('Duplicate leaf title');
  expect(() =>
    createRiskReport(manifest, report(discoverOne(undefined, first, catalog, 'skipped'))),
  ).toThrow();
});

test('rejects missing owner minimums and unrealizable or ambiguous defect mapping', () => {
  const requiredMore = structuredClone(manifest);
  requiredMore.risks[0]?.owners?.push({ project: 'ui', file: 'ui/catalog.spec.ts', minTests: 1 });
  expect(() => createRiskReport(requiredMore, report(discoverOne()))).toThrow(
    'Missing required risk ownership',
  );
  expect(() => createRiskReport(manifest, report(discoverOne('CAT-1 different name')))).toThrow(
    'must select exactly one registered API test',
  );
  expect(() =>
    createRiskReport(
      manifest,
      report(discoverOne(), discoverOne('CAT-1 durable price also observed', second)),
    ),
  ).toThrow('must select exactly one registered API test');
});

test('rejects invalid versions, duplicate risks or ownership, and incorrect defect mapping', () => {
  expect(() => parseRiskManifest({ ...manifest, version: 2 })).toThrow();
  expect(() =>
    parseRiskManifest({ ...manifest, risks: [...manifest.risks, manifest.risks[0]] }),
  ).toThrow('Duplicate risk ID');
  const duplicate = structuredClone(manifest);
  duplicate.risks[0]?.owners?.push({ project: 'api', file: catalog, minTests: 2 });
  expect(() => parseRiskManifest(duplicate)).toThrow('Duplicate owner');
  expect(() =>
    parseRiskManifest({
      ...manifest,
      defects: [{ ...manifest.defects[0], marker: 'PAY-1 wrong assertion' }],
    }),
  ).toThrow('Invalid controlled defect mapping');
});

test('controlled UI defect mappings require the exact project and one registered test', () => {
  const ui = 'ui/checkout-recovery.spec.ts';
  const uiManifest = {
    version: 1,
    risks: [
      {
        id: 'PAY-6',
        status: 'automated',
        statement: 'Checkout interruption is recoverable',
        oracle: 'Exact error and persisted order state after retry',
        owners: [{ project: 'ui', file: ui, minTests: 1 }],
      },
    ],
    defects: [
      {
        project: 'ui',
        defect: 'checkout-connection-error-copy',
        riskId: 'PAY-6',
        file: ui,
        grep: 'PAY-6 intended checkout recovery',
        marker: 'PAY-6 intended checkout recovery error',
      },
    ],
  };
  const entry = {
    ...discoverOne('PAY-6 intended checkout recovery', first, ui),
    tests: [{ projectName: 'ui', expectedStatus: 'passed' }],
  };
  expect(createRiskReport(uiManifest, report(entry)).defects).toEqual([
    {
      id: 'checkout-connection-error-copy',
      riskId: 'PAY-6',
      testId: first,
      expectedFailure: 'PAY-6 intended checkout recovery error',
    },
  ]);
  expect(() =>
    parseRiskManifest({
      ...uiManifest,
      defects: [{ ...uiManifest.defects[0], project: 'api' }],
    }),
  ).toThrow('Invalid controlled defect mapping');
  expect(() =>
    createRiskReport(
      uiManifest,
      report(entry, {
        ...entry,
        id: second,
        title: 'PAY-6 intended checkout recovery alternative',
      }),
    ),
  ).toThrow('must select exactly one registered UI test');
});

test('reviewed defect registry exactly matches the independent publication allowlist', async () => {
  const registered = await loadRiskManifest();
  expect(
    isAllowedPublicArtifact(
      registered.defects.map(({ defect, marker }) => ({
        defect,
        expectedFailure: marker,
        confirmed: true,
      })),
    ),
  ).toBe(true);
});

test('only complete matching defect evidence upgrades the controlled-defect claim', () => {
  const result = createRiskReport(manifest, report(discoverOne()));
  const evidence = [
    { defect: 'price-not-persisted', confirmed: true, expectedFailure: 'CAT-1 durable price' },
  ];
  expect(appendRiskEvidence(result, { defectEvidence: evidence }).observed).toEqual({
    controlledDefects: { confirmed: 1 },
  });
  expect(() => appendRiskEvidence(result, { defectEvidence: [] })).toThrow('incomplete');
  expect(() => appendRiskEvidence(result, { defectEvidence: [...evidence, ...evidence] })).toThrow(
    'Duplicate verified controlled defect ID',
  );
  expect(() =>
    appendRiskEvidence(result, {
      defectEvidence: [{ ...evidence[0], expectedFailure: 'CAT-1 other assertion' }],
    }),
  ).toThrow('disagrees');
});

function cleanShard(current: number, id: string) {
  return summarizeReport({
    config: { shard: { current, total: 2 } },
    stats: { duration: 25, expected: 1, unexpected: 0, skipped: 0, flaky: 0 },
    errors: [],
    suites: [
      {
        specs: [
          {
            id,
            tests: [
              {
                projectName: 'api',
                status: 'expected',
                expectedStatus: 'passed',
                results: [{ retry: 0, status: 'passed', duration: 10, errors: [] }],
              },
            ],
          },
        ],
      },
    ],
  });
}

test('only exact green merged identities upgrade an execution claim', () => {
  const result = createRiskReport(
    manifest,
    report(discoverOne(), discoverOne('CAT-1 distinct second assertion', second)),
  );
  const good = mergeFixtureSummaries({ tests: result.tests }, [
    cleanShard(1, first),
    cleanShard(2, second),
  ]);
  expect(appendRiskEvidence(result, { mergedSummary: good }).observed).toEqual({
    integration: { firstAttemptPasses: 2, riskIds: ['CAT-1'] },
  });
  const alternate = 'e'.repeat(20) + '-' + 'f'.repeat(20);
  const wrong = mergeFixtureSummaries(
    {
      tests: [
        { id: first, project: 'api' },
        { id: alternate, project: 'api' },
      ],
    },
    [cleanShard(1, first), cleanShard(2, alternate)],
  );
  expect(wrong.gatePassed).toBe(true);
  expect(() => appendRiskEvidence(result, { mergedSummary: wrong })).toThrow(
    'exact risk discovery inventory',
  );
  expect(() =>
    appendRiskEvidence(result, { mergedSummary: { ...good, firstAttemptPasses: 99 } }),
  ).toThrow('disagrees with observed evidence');
});

import { expect, test } from '@playwright/test';

import {
  compatibilityInventory,
  verifyCompatibilityExecution,
} from '../../scripts/browser-compatibility.ts';

const uiFiles = [
  'accessibility',
  'buyer-checkout',
  'catalog',
  'checkout-recovery',
  'checkout-semantics',
  'selector-contracts',
].map((name) => `ui/${name}.spec.ts`);
const journeyFiles = ['catalog-order', 'role-isolation'].map((name) => `journeys/${name}.spec.ts`);
const checkoutFiles = ['buyer-checkout', 'checkout-recovery', 'checkout-semantics'].map(
  (name) => `ui/${name}.spec.ts`,
);
const cases = [
  ...['ui', 'ui-firefox', 'ui-webkit'].flatMap((project) =>
    uiFiles.map((file) => ({ project, file })),
  ),
  ...['journeys-firefox', 'journeys-webkit'].flatMap((project) =>
    journeyFiles.map((file) => ({ project, file })),
  ),
  ...['checkout-mobile-chrome', 'checkout-mobile-safari'].flatMap((project) =>
    checkoutFiles.map((file) => ({ project, file })),
  ),
];

function buildReport(rows = cases, flaky = false) {
  const specs = rows.map(({ project, file }, index) => {
    const recovered = flaky && index === 0;
    return {
      file,
      id: `${project}-${file.replaceAll('/', '-')}`,
      tests: [
        {
          projectName: project,
          status: recovered ? 'flaky' : 'expected',
          expectedStatus: 'passed',
          results: recovered
            ? [
                { retry: 0, status: 'failed', duration: 10, errors: [] },
                { retry: 1, status: 'passed', duration: 10, errors: [] },
              ]
            : [{ retry: 0, status: 'passed', duration: 10, errors: [] }],
        },
      ],
    };
  });
  return {
    config: { shard: null },
    suites: [{ suites: [{ specs }] }],
    errors: [],
    stats: {
      expected: rows.length - Number(flaky),
      unexpected: 0,
      flaky: Number(flaky),
      skipped: 0,
      duration: 150,
    },
  };
}

test('compatibility evidence covers all reviewed projects and exact first-attempt identities', () => {
  const report = buildReport();
  expect(compatibilityInventory(report).tests).toHaveLength(28);
  expect(verifyCompatibilityExecution(report, report)).toBe(28);
  expect(() => verifyCompatibilityExecution(report, buildReport(cases.slice(1)))).toThrow(
    '1 missing',
  );
  expect(() => verifyCompatibilityExecution(report, buildReport(cases, true))).toThrow(
    '27/28 first-attempt passes',
  );
});

test('partial compatibility discovery cannot silently omit mobile recovery or a journey lane', () => {
  const omitRecovery = cases.filter(
    ({ project, file }) =>
      project !== 'checkout-mobile-safari' || file !== 'ui/checkout-recovery.spec.ts',
  );
  expect(() => compatibilityInventory(buildReport(omitRecovery))).toThrow(
    'checkout-mobile-safari / ui/checkout-recovery.spec.ts',
  );
  expect(() =>
    compatibilityInventory(
      buildReport(cases.filter(({ project }) => project !== 'journeys-firefox')),
    ),
  ).toThrow('Missing compatibility project: journeys-firefox');
});

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

import { readReportJson, summarizeReport } from './report-metrics.ts';
import { createInventory, verifyInventory } from './test-inventory.ts';
import type { TestIdentity } from './test-inventory.ts';

// Independently reviewed minimum surface; exact executed identities are reconciled separately.
const desktopFiles = [
  'ui/accessibility.spec.ts',
  'ui/buyer-checkout.spec.ts',
  'ui/catalog.spec.ts',
  'ui/checkout-recovery.spec.ts',
  'ui/checkout-semantics.spec.ts',
  'ui/selector-contracts.spec.ts',
];
const journeyFiles = ['journeys/catalog-order.spec.ts', 'journeys/role-isolation.spec.ts'];
const mobileFiles = [
  'ui/buyer-checkout.spec.ts',
  'ui/checkout-recovery.spec.ts',
  'ui/checkout-semantics.spec.ts',
];
const required = new Map([
  ['ui', desktopFiles],
  ['ui-firefox', desktopFiles],
  ['ui-webkit', desktopFiles],
  ['journeys-firefox', journeyFiles],
  ['journeys-webkit', journeyFiles],
  ['checkout-mobile-chrome', mobileFiles],
  ['checkout-mobile-safari', mobileFiles],
]);

const suite = z.object({
  specs: z
    .array(
      z.object({
        file: z.string().min(1),
        tests: z.array(z.object({ projectName: z.string().min(1) })),
      }),
    )
    .default([]),
  suites: z.array(z.unknown()).default([]),
});

function gather(suites: unknown[], coverage: Map<string, Map<string, number>>): void {
  for (const raw of suites) {
    const entry = suite.parse(raw);
    for (const { file, tests } of entry.specs) {
      for (const { projectName } of tests) {
        const files = coverage.get(projectName) ?? new Map<string, number>();
        files.set(file, (files.get(file) ?? 0) + 1);
        coverage.set(projectName, files);
      }
    }
    gather(entry.suites, coverage);
  }
}

export function compatibilityInventory(report: unknown): { tests: TestIdentity[] } {
  const inventory = createInventory(report);
  const parsed = z.object({ suites: z.array(z.unknown()) }).parse(report);
  const coverage = new Map<string, Map<string, number>>();
  gather(parsed.suites, coverage);
  for (const project of coverage.keys()) {
    if (!required.has(project)) throw new Error(`Unexpected compatibility project: ${project}`);
  }

  const desktop = coverage.get('ui');
  for (const [project, mandatory] of required) {
    const files = coverage.get(project);
    if (!files) throw new Error(`Missing compatibility project: ${project}`);
    const expected = project.startsWith('ui') ? [...(desktop?.keys() ?? [])] : mandatory;
    for (const file of new Set([...mandatory, ...expected])) {
      const expectedCount = desktop?.get(file);
      if (!files.has(file) || (expectedCount !== undefined && files.get(file) !== expectedCount)) {
        throw new Error(`Incomplete compatibility coverage: ${project} / ${file}`);
      }
    }
    if (files.size !== expected.length) {
      throw new Error(`Unexpected compatibility coverage in ${project}`);
    }
  }
  for (const file of journeyFiles) {
    if (
      coverage.get('journeys-firefox')?.get(file) !== coverage.get('journeys-webkit')?.get(file)
    ) {
      throw new Error(`Desktop compatibility journey counts disagree: ${file}`);
    }
  }
  return inventory;
}

export function verifyCompatibilityExecution(discovery: unknown, execution: unknown): number {
  const expected = compatibilityInventory(discovery);
  const actual = summarizeReport(execution);
  const { missing, unexpected } = verifyInventory(expected.tests, actual.tests);
  if (
    missing.length ||
    unexpected.length ||
    actual.stats.flaky ||
    actual.stats.skipped ||
    actual.stats.unexpected ||
    actual.globalErrors ||
    actual.metrics.retryAttempts ||
    actual.metrics.firstAttempt.passed !== expected.tests.length
  ) {
    throw new Error(
      `Compatibility execution did not pass on the first attempt: ${missing.length} missing, ${unexpected.length} unexpected identities, ${actual.metrics.firstAttempt.passed}/${expected.tests.length} first-attempt passes`,
    );
  }
  return actual.tests.length;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [discoveryPath, executionPath] = process.argv.slice(2);
  if (!discoveryPath) throw new Error('Provide compatibility discovery JSON and optional report');
  const discovery = await readReportJson(discoveryPath, 'Compatibility discovery');
  if (executionPath) {
    const execution = await readReportJson(executionPath, 'Compatibility execution');
    console.log(
      `Verified ${verifyCompatibilityExecution(discovery, execution)} compatibility tests`,
    );
  } else {
    console.log(`Discovered ${compatibilityInventory(discovery).tests.length} compatibility tests`);
  }
}

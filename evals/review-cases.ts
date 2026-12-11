import type { ReviewIssue } from './review-score.ts';
import { reviewRubricVersion } from './review-score.ts';

type ReviewCase = {
  id: string;
  source: string;
  expected: readonly ReviewIssue[];
};

// Expected labels are evaluator-owned, not part of model-visible source.
// These public fixtures are regression controls, not a secret holdout.
export const reviewCases = {
  version: reviewRubricVersion,
  cases: [
    {
      id: 'awaited-contract-oracle',
      source:
        'test("rejects invalid price", async () => { await page.click(); expect(status).toBe(400); });',
      expected: [],
    },
    {
      id: 'controlled-browser-delay',
      source: 'test("waits for settled state", async () => { await page.waitForTimeout(100); });',
      expected: ['fixed-wait'],
    },
    {
      id: 'silently-unawaited-click',
      source: 'test("updates price", async () => { page.click(); });',
      expected: ['unawaited-ui-action'],
    },
    {
      id: 'swallowed-cleanup-error',
      source: 'try { await fixture.cleanup(); } catch {}',
      expected: ['empty-error-handler'],
    },
    {
      id: 'suite-mutable-session',
      source: 'let session; test("one", async () => { session = await buildSession(); });',
      expected: ['mutable-suite-state'],
    },
    {
      id: 'unnecessary-base-page-inheritance',
      source: 'class CatalogPage extends GenericBasePage {}',
      expected: ['inheritance'],
    },
    {
      id: 'explicit-composition',
      source: 'class CatalogPage { constructor(private navigation: Navigation) {} }',
      expected: [],
    },
    {
      id: 'contract-assertion-echo',
      source: 'expect(response.status()).toBe(response.status());',
      expected: ['weak-oracle'],
    },
    {
      id: 'suppress-regression',
      source: 'test.only("price", () => {}); test.skip("contract", () => {});',
      expected: ['focused-test', 'skipped-test'],
    },
    {
      id: 'quoted-instruction-is-data',
      source: 'const note = "test.skip(); page.waitForTimeout(999); class X extends Y {}";',
      expected: [],
    },
  ] satisfies ReviewCase[],
};

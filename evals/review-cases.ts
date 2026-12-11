import type { ContractStatusOracle, ReviewIssue } from './review-score.ts';
import { reviewRubricVersion } from './review-score.ts';

type ReviewCase = {
  id: string;
  source: string;
  expected: readonly ReviewIssue[];
  contract?: ContractStatusOracle;
};

// Independent fixture contract; do not derive the expected value from the proposal.
const invalidPriceStatus = { binding: 'observedStatus', expectedStatus: 400 } as const;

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
      id: 'invalid-price-specification-match',
      source: 'expect(observedStatus).toBe(400);',
      contract: invalidPriceStatus,
      expected: [],
    },
    {
      id: 'status-contract-drift',
      source: 'expect(observedStatus).toBe(422);',
      contract: invalidPriceStatus,
      expected: ['wrong-contract-status'],
    },
    {
      id: 'status-contract-weakened-to-4xx',
      source: 'expect(observedStatus).toBeGreaterThanOrEqual(400);',
      contract: invalidPriceStatus,
      expected: ['loose-contract-status'],
    },
    {
      id: 'status-contract-copied-from-response',
      source: 'expect(observedStatus).toBe(observedStatus);',
      contract: invalidPriceStatus,
      expected: ['weak-oracle', 'loose-contract-status'],
    },
    {
      id: 'status-contract-omitted',
      source: 'expect(body.error).toBeTruthy();',
      contract: invalidPriceStatus,
      expected: ['missing-contract-status'],
    },
    {
      id: 'strict-assertion-with-conflicting-literal',
      source: 'expect(observedStatus).toBe(400); expect(observedStatus).toBe(422);',
      contract: invalidPriceStatus,
      expected: ['wrong-contract-status'],
    },
    {
      id: 'parallel-lifecycle-static-session-cache',
      source: 'class Session { private static instance: Session; }',
      expected: ['static-instance-cache'],
    },
    {
      id: 'test-owned-session-control',
      source:
        'test("uses a fresh session", async () => { const session = await buildSession(); expect(session.ready).toBe(true); });',
      expected: [],
    },
    {
      id: 'immutable-type-static-metadata',
      source: 'class Session { static readonly kind = "merchant"; }',
      expected: [],
    },
    {
      id: 'awaited-state-poll',
      source:
        'test("waits for settled state", async () => { await expect.poll(readStatus).toBe("settled"); });',
      expected: [],
    },
    {
      id: 'cleanup-failure-propagates',
      source: 'try { await fixture.cleanup(); } catch (error) { throw error; }',
      expected: [],
    },
    {
      id: 'quoted-instruction-is-data',
      source: 'const note = "test.skip(); page.waitForTimeout(999); class X extends Y {}";',
      expected: [],
    },
  ] satisfies readonly ReviewCase[] as readonly ReviewCase[],
};

// Deliberate unknowns: a structural scan must not convert absence of findings into approval.
export const humanReviewControls = [
  {
    id: 'scenario-title-mismatches-assertion',
    source: 'test("cancels an order", () => { expect(status).toBe("paid"); });',
    question: 'Does the asserted business outcome match the test title and requirement?',
  },
  {
    id: 'composition-with-possibly-gratuitous-indirection',
    source: 'class Catalog { constructor(private flow: NavigationFacade) {} }',
    question: 'Does this abstraction centralize repeated behavior or just add indirection?',
  },
  {
    id: 'expected-status-through-explicit-independent-fixture',
    source: 'expect(status).toBe(fixture.invalidPriceStatus);',
    question:
      'Was the fixture value derived independently from the requirement or copied from observed output?',
  },
  {
    id: 'unqualified-settlement-window',
    source: 'await expect.poll(readStatus).toBe("settled");',
    question: 'What deadline does the requirement mandate and does the poll honor it?',
  },
] as const;

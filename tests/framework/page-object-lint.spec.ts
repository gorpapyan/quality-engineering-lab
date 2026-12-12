import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { ESLint } from 'eslint';
import { expect, test } from '@playwright/test';
import { z } from 'zod';

const eslint = new ESLint();
const area = 'src/domains/catalog/catalog.page.ts';

async function pageRules(source: string, filePath = area) {
  const [result] = await eslint.lintText(source, { filePath });
  if (!result || result.fatalErrorCount) throw new Error('Page-object lint probe could not parse');
  return result.messages
    .filter((message) => message.ruleId?.startsWith('qe-page/'))
    .map(({ ruleId, messageId, severity }) => ({ ruleId, messageId, severity }));
}

test('page lint accepts imported semantic selectors, locator composition and pure delegation', async () => {
  const source = `
    import type { Locator, Page } from '@playwright/test';
    import { COMMON_LABELS as LABELS, COMMON_ROLES } from '../../ui/common.selectors.js';
    class GoodPage {
      readonly action: Locator;
      constructor(readonly page: Page) {
        this.action = page.getByRole(COMMON_ROLES.BUTTON, {name: LABELS.SIGN_IN, exact: true})
          .describe('Checkout action');
      }
      get ready(): Locator {
        return this.action;
      }
      get nested(): Locator {
        return this.page.locator(this.action, {hasText: LABELS.PRODUCT_ID})
          .filter({hasNotText: LABELS.SIGN_IN})
          .getByText(LABELS.PRODUCT_ID, {exact: true}).describe('Current order total');
      }
    }
    function unrelated(x: { getByRole(role: string): string }): string {
      return x.getByRole('other');
    }
    const numbers = [1,2,3].filter((n) => n > 1);
  `;
  expect(await pageRules(source)).toEqual([]);
});

test('page lint rejects missing or dynamic descriptions, eager handles, getter effects and brittle selectors', async () => {
  const source = `
    import type { Locator, Page, ElementHandle as Handle } from '@playwright/test';
    class BadPage {
      locator: Locator;
      readonly cached?: Handle;
      readonly list: (Handle | null)[] = [];
      private count = 0;
      constructor(readonly page: Page, label: string) {
        this.locator = page.getByRole('main').getByTestId('total');
        page.getByTestId('summary').describe(label);
        page.getByTestId('empty').describe('  ');
        page.locator('main > div:nth-child(3)').describe('Brittle selector');
        page.locator('xpath=//div').describe('XPath selector');
      }
      get read() {
        this.count++;
        this.count = 2;
        return this.page.reload();
      }
      async action(): Promise<void> {
        await this.locator.click();
      }
    }
  `;
  const errors = await pageRules(source);
  expect(errors.every((message) => message.severity === 2)).toBe(true);
  expect(errors.filter((message) => message.ruleId === 'qe-page/describe-locator')).toEqual([
    { ruleId: 'qe-page/describe-locator', messageId: 'missing', severity: 2 },
    { ruleId: 'qe-page/describe-locator', messageId: 'label', severity: 2 },
    { ruleId: 'qe-page/describe-locator', messageId: 'label', severity: 2 },
  ]);
  expect(errors.filter((message) => message.messageId === 'handle')).toHaveLength(2);
  expect(errors.filter((message) => message.messageId === 'readonly')).toHaveLength(1);
  expect(errors.filter((message) => message.messageId === 'getter')).toHaveLength(4);
  expect(errors.filter((message) => message.ruleId === 'qe-page/stable-selector')).toHaveLength(2);
  const uiErrors = await pageRules(source, 'tests/ui/catalog.spec.ts');
  expect(uiErrors).toHaveLength(6);
  expect(uiErrors.every((error) => error.ruleId === 'qe-page/centralized-selector')).toBe(true);
});

test('centralized selectors reject literal values, aliases and options indirection even with a disable comment', async () => {
  const source = `
    /* eslint-disable qe-page/centralized-selector */
    import type { Locator, Page } from '@playwright/test';
    import { COMMON_LABELS, COMMON_ROLES } from '../../ui/common.selectors.js';
    import { LOOKALIKES } from '../../../tests/framework/fixtures/wrong-path.selectors.js';
    function select(page: Page, locator: Locator, candidate: string) {
      const shadow = COMMON_LABELS.SIGN_IN;
      const role = 'button';
      const field = 'name';
      const options = {name: COMMON_LABELS.SIGN_IN};
      page.getByRole(role, {name: COMMON_LABELS.SIGN_IN}).describe('Local role alias');
      page.getByRole(COMMON_ROLES.BUTTON, {name: shadow}).describe('Local name alias');
      page.getByRole(COMMON_ROLES.BUTTON, options).describe('Indirect role options');
      page.getByRole(COMMON_ROLES.BUTTON, {[field]: COMMON_LABELS.SIGN_IN}).describe('Computed role name');
      page.getByRole(COMMON_ROLES.BUTTON, {...options}).describe('Spread role options');
      page.getByRole(COMMON_ROLES.BUTTON, {name: /sign/i}).describe('Regex name');
      page.getByLabel('Product ID').describe('Literal label');
      page.getByPlaceholder(candidate).describe('Parameter selector');
      page.getByAltText('prod' + 'uct').describe('Concatenated selector');
      page.getByTitle(\`product \${candidate}\`).describe('Interpolated selector');
      page.getByTestId(COMMON_LABELS['PRODUCT_ID']).describe('Computed selector constant');
      page.getByText(LOOKALIKES.LABEL).describe('Wrong selector module');
      page.frameLocator('iframe[name="checkout"]').getByRole(COMMON_ROLES.ALERT).describe('Frame status');
      page.locator('[data-qa="checkout"]').describe('Literal raw selector');
      page.locator(locator, {hasText: candidate}).describe('Indirect selector text');
      locator.filter({hasNotText: 'bad'}).describe('Literal exclusion');
    }
  `;
  const errors = (await pageRules(source)).filter(
    (message) => message.ruleId === 'qe-page/centralized-selector',
  );
  expect(errors.filter((message) => message.messageId === 'source')).toHaveLength(13);
  expect(errors.filter((message) => message.messageId === 'options')).toHaveLength(3);
  expect(errors.every((message) => message.severity === 2)).toBe(true);
});

test('selector enforcement spans framework source and UI journeys, not non-UI suites', async () => {
  const source = `
    import type {Page} from '@playwright/test';
    function probe(page: Page) {
      return page.getByTestId('inline-id');
    }
  `;
  for (const filePath of [
    'src/workflows/checkout.workflow.ts',
    'tests/ui/catalog.spec.ts',
    'tests/journeys/catalog-order.spec.ts',
  ]) {
    expect(await pageRules(source, filePath)).toEqual([
      { ruleId: 'qe-page/centralized-selector', messageId: 'source', severity: 2 },
    ]);
  }
  expect(await pageRules(source, 'tests/api/catalog.spec.ts')).toEqual([]);
});

test('approved selector modules require exported const string bags without contaminating selector lookup', async () => {
  const accepted = "export const VALUES = { ACTION: 'Submit' } as const;";
  const rejected = [
    "export let VALUES = { ACTION: 'Submit' } as const;",
    "export const VALUES = { ACTION: 'Sub' + 'mit' } as const;",
    'export const VALUES = { ACTION: /submit/ } as const;',
    "export const VALUES = { ACTION: 'Submit' };",
    'export const VALUES = { ...helper() } as const;',
    "const VALUES = { ACTION: 'Submit' } as const; export { VALUES };",
  ];
  // Project-service virtual source updates can persist across ESLint calls in a worker.
  // Lint the synthetic selector-module contents in an isolated process, never in the
  // service which resolves real selector imports for the other provenance probes.
  const result = execFileSync(
    process.execPath,
    [
      '--import',
      'tsx',
      fileURLToPath(new URL('./fixtures/selector-module-probe.ts', import.meta.url)),
    ],
    { input: JSON.stringify([accepted, ...rejected]), encoding: 'utf8', timeout: 20_000 },
  );
  const messages = z
    .array(
      z.array(
        z.object({
          ruleId: z.string(),
          messageId: z.string(),
          severity: z.number(),
        }),
      ),
    )
    .parse(JSON.parse(result));
  expect(messages).toEqual([
    [],
    ...rejected.map(() => [
      { ruleId: 'qe-page/centralized-selector', messageId: 'module', severity: 2 },
    ]),
  ]);
  const realImport = `
    import type { Page } from '@playwright/test';
    import { COMMON_ROLES, COMMON_LABELS } from '../../ui/common.selectors.js';
    function select(page: Page) {
      return page.getByRole(COMMON_ROLES.BUTTON, {name: COMMON_LABELS.SIGN_IN, exact: true})
        .describe('Real shared selector');
    }
  `;
  expect(await pageRules(realImport)).toEqual([]);
});

test('selector method extraction is rejected while typed computed calls are still checked', async () => {
  const source = `
    import type {Page} from '@playwright/test';
    function probe(page: Page) {
      const bound = page.getByLabel.bind(page);
      const plain = page['getByRole'];
      const {locator: extracted} = page;
      page['getByLabel']('inline-id').describe('Computed selector call');
      return [bound, plain, extracted];
    }
  `;
  const errors = await pageRules(source);
  expect(errors.filter((message) => message.messageId === 'extraction')).toHaveLength(3);
  expect(errors.filter((message) => message.messageId === 'source')).toHaveLength(1);
  expect(errors.filter((message) => message.messageId === 'exact')).toHaveLength(1);
});

test('named and text locators require literal exact matching while test IDs and unnamed roles do not', async () => {
  const source = `
    import type { Page } from '@playwright/test';
    import { COMMON_ROLES, COMMON_LABELS } from '../../ui/common.selectors.js';
    function probe(page: Page, exact: boolean) {
      page.getByRole(COMMON_ROLES.BUTTON, { name: COMMON_LABELS.SIGN_IN }).describe('Named button');
      page.getByLabel(COMMON_LABELS.PRODUCT_ID, { exact: false }).describe('Product input');
      page.getByText(COMMON_LABELS.PRODUCT_ID, { exact }).describe('Product heading');
      page.getByPlaceholder(COMMON_LABELS.PRODUCT_ID).describe('Product prompt');
      page.getByRole(COMMON_ROLES.ALERT).describe('Any validation alert');
      page.getByTestId(COMMON_LABELS.PRODUCT_ID).describe('Explicit identifier');
    }
  `;
  expect(await pageRules(source)).toEqual(
    Array.from({ length: 4 }, () => ({
      ruleId: 'qe-page/centralized-selector',
      messageId: 'exact',
      severity: 2,
    })),
  );
});

import { ESLint } from 'eslint';
import { expect, test } from '@playwright/test';

const eslint = new ESLint();
const area = 'src/domains/catalog/catalog.page.ts';

async function pageRules(source: string, filePath = area) {
  const [result] = await eslint.lintText(source, { filePath });
  if (!result || result.fatalErrorCount) throw new Error('Page-object lint probe could not parse');
  return result.messages
    .filter((message) => message.ruleId?.startsWith('qe-page/'))
    .map(({ ruleId, messageId, severity }) => ({ ruleId, messageId, severity }));
}

test('page lint accepts described semantic locators, pure getter delegation and scoped frames', async () => {
  const source = `
    import type { Locator, Page } from '@playwright/test';
    class GoodPage {
      readonly action: Locator;
      constructor(readonly page: Page, labels: { submit: string }) {
        this.action = page.getByRole('button', {name: labels.submit})
          .describe('Localized checkout action');
      }
      get ready(): Locator {
        return this.action;
      }
      get status(): Locator {
        return this.page.frameLocator('iframe[name="checkout"]')
          .getByRole('status').describe('Checkout frame status');
      }
      get nested(): Locator {
        return this.page.getByRole('main').getByTestId('total')
          .describe('Current order total');
      }
    }
    function unrelated(x: { getByRole(role: string): string }): string {
      return x.getByRole('other');
    }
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
  expect(await pageRules(source, 'tests/ui/catalog.spec.ts')).toEqual([]);
});

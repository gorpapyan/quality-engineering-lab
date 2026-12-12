import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { ESLint } from 'eslint';

// Give each typed probe its own actual included file and run the real flat config.
const typedDir = await mkdtemp('tests/ui/lint-probe-');
try {
  const typed = [
    {
      source: 'expect(await catalogPage.price.isVisible()).toBe(true);',
      rules: ['playwright/prefer-web-first-assertions', 'snapshot'],
    },
    {
      source: 'expect(await catalogPage.price.count()).toBe(1);',
      rules: ['playwright/prefer-to-have-count', 'snapshot'],
    },
    {
      source: `const verify = expect;
      const locator = catalogPage.price;
      const observed = (await locator.innerText()).trim();
      const actual = observed;
      verify(actual).not.toBe('pending');`,
      rules: ['snapshot'],
    },
    {
      source: `async function observed(): Promise<number> { return catalogPage.price.count(); }
      expect(await observed()).toBe(1);`,
      rules: ['snapshot'],
    },
    {
      source: `const observed = await catalogPage.price.innerText();
      const state = { observed };
      expect(state).toEqual({ observed: '$15.00' });`,
      rules: ['snapshot'],
    },
    {
      source: `const stored = await catalogClient.getProduct(product.id);
      expect(stored.priceInCents).toBe(Number(await catalogPage.price.innerText()));`,
      rules: ['snapshot'],
    },
    {
      source: `await expect(catalogPage.error).toBeVisible();
      const observed = await catalogPage.price.innerText();
      expect(observed).toMatch(/^[$][0-9]/u);`,
      rules: ['snapshot'],
    },
    {
      source:
        'const price = (await catalogClient.getProduct(product.id)).priceInCents; expect(price).toBe(price);',
      rules: ['tautology'],
    },
    {
      source: 'expect(true).toBe(true);',
      rules: ['tautology'],
    },
    {
      source: 'expect(await catalogClient.getProduct(product.id)).toMatchObject({});',
      rules: ['weak'],
    },
    {
      source: 'expect(catalogPage.price).toBeDefined();',
      rules: ['locator', 'weak'],
    },
    {
      source:
        "const { soft: verify } = expect; await verify(catalogPage.price).toHaveText('$15.00');",
      rules: ['soft'],
    },
    {
      source:
        "const verify = expect.configure({ ['soft']: true }); await verify(catalogPage.price).toHaveText('$15.00');",
      rules: ['soft'],
    },
    {
      source:
        'expect.soft(await catalogClient.getProduct(product.id)).toMatchObject({ id: product.id });',
      rules: ['soft'],
    },
    {
      source: "test.skip(true, 'not reviewed'); await expect(catalogPage.price).toBeVisible();",
      rules: ['playwright/no-skipped-test', 'excluded'],
    },
    {
      source: "test.fail(true, 'not reviewed'); await expect(catalogPage.price).toBeVisible();",
      rules: ['excluded'],
    },
    {
      source: `try {
        await expect(catalogPage.price).toHaveText('$15.00');
      } catch { /* failure suppressed */ }`,
      rules: ['swallowed'],
    },
    {
      source: `await catalogClient.updatePrice(product.id, 2500);
      expect((await catalogClient.getProduct(product.id)).priceInCents).toBe(product.priceInCents);`,
      rules: ['input'],
    },
    {
      source: `try {
        await expect(catalogPage.price).toHaveText('$15.00');
      } finally { await catalogPage.reload(); }`,
      rules: [],
      clean: true,
    },
    {
      source: 'await catalogPage.price.click();',
      rules: ['playwright/expect-expect'],
    },
    {
      source: "await expect(catalogPage.price).toHaveText('$15.00', { timeout: 800 });",
      rules: ['timeout'],
    },
    {
      source: `function retryBudget(timeout = 600): number { return timeout; }
      expect(retryBudget(500)).toBeGreaterThan(250);`,
      rules: ['timeout', 'threshold'],
    },
    {
      source: `// eslint-disable-next-line qe-assertions/governance
      expect(true).toBe(true);`,
      rules: ['tautology', 'inline'],
    },
    {
      source: `const locator = catalogPage.price;
      await expect(locator).toHaveText(/^[$][0-9]/u);
      const observed = await locator.innerText();
      expect(observed).toMatch(/^[$][0-9]/u);
      await expect(locator).toHaveCount(1);
      const responseStatus = await catalogClient.getProductStatus(product.id);
      expect(responseStatus).toBe(200);
      const updated = await catalogClient.getProduct(product.id);
      expect(updated.priceInCents).toBe(product.priceInCents);
      const optional: string | undefined = updated.id.split('-')[0];
      expect(optional).toBeDefined();`,
      rules: [],
      clean: true,
    },
    {
      source: `await expect(catalogPage.price).toHaveText('$15.00', { timeout: BUDGET_MS });
      const measured = Math.ceil(Math.random() * BUDGET_MS);
      expect(measured).toBeLessThanOrEqual(BUDGET_MS);`,
      rules: [],
      clean: true,
    },
  ];
  const paths = await Promise.all(
    typed.map(async (probe, index) => {
      const path = join(typedDir, `assertion-${index}.spec.ts`);
      const useClient = probe.source.includes('catalogClient');
      const usePage = probe.source.includes('catalogPage');
      const fixtures = [useClient ? 'catalogClient, product' : '', usePage ? 'catalogPage' : '']
        .filter(Boolean)
        .join(', ');
      await writeFile(
        path,
        `import { test, expect } from '../../../src/fixtures/test.fixture.js';
    ${probe.source.includes('BUDGET_MS') ? 'const BUDGET_MS = 800;\n' : ''}
    test('governed assertion', ${probe.source.includes('await ') ? 'async ' : ''}(${fixtures ? `{ ${fixtures} }` : ''}) => {
      ${probe.source}
    });`,
      );
      return path;
    }),
  );
  const reports = await new ESLint().lintFiles(paths);
  for (const [index, probe] of typed.entries()) {
    const report = reports.find((item) => item.filePath === resolve(paths[index] ?? ''));
    if (!report || report.messages.some((message) => message.fatal))
      throw new Error(`Typed assertion probe ${index} did not parse`);
    if (probe.clean && report.messages.length)
      throw new Error(
        `Positive assertion probe ${index} failed: ${JSON.stringify(report.messages)}`,
      );
    for (const rule of probe.rules) {
      const matches = report.messages.some((message) =>
        rule === 'inline'
          ? message.ruleId === null && message.message.includes('no effect')
          : message.severity === 2 &&
            (rule.includes('/')
              ? message.ruleId === rule
              : message.ruleId === 'qe-assertions/governance' && message.messageId === rule),
      );
      if (!matches)
        throw new Error(
          `Typed assertion probe ${index} missed ${rule}: ${JSON.stringify(report.messages)}`,
        );
    }
  }
  const positive = typed.filter((probe) => probe.clean).length;
  console.log(
    `All ${typed.length - positive} typed assertion violations detected; ${positive} positive controls passed`,
  );
} finally {
  await rm(typedDir, { recursive: true, force: true });
}

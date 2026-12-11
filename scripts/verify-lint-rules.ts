import { ESLint } from 'eslint';

const eslint = new ESLint();
const filePath = 'tests/framework/architecture.spec.ts';
const probes = [
  {
    rule: '@typescript-eslint/no-explicit-any',
    body: 'const unsafe: any = {}; expect(unsafe).toBeTruthy();',
  },
  {
    rule: '@typescript-eslint/no-unsafe-type-assertion',
    body: "const external: unknown = 'text'; expect((external as { id: string }).id).toBeDefined();",
  },
  {
    rule: '@typescript-eslint/no-floating-promises',
    body: 'Promise.resolve(42);',
  },
  {
    rule: 'playwright/missing-playwright-await',
    body: "expect(page.getByRole('button')).toBeVisible();",
  },
  {
    rule: 'playwright/no-wait-for-timeout',
    body: 'await page.waitForTimeout(1000);',
  },
  {
    rule: 'playwright/no-focused-test',
    body: 'expect(true).toBeTruthy();',
    focused: true,
  },
];

for (const probe of probes) {
  const [report] = await eslint.lintText(
    `import { test, expect } from '@playwright/test';
    ${probe.focused ? 'test.only' : 'test'}('lint probe', async ({ page }) => {
      ${probe.body}
    });`,
    { filePath },
  );
  if (
    !report?.messages.some((message) => message.ruleId === probe.rule && message.severity === 2)
  ) {
    throw new Error(`Missing negative-lint evidence for: ${probe.rule}`);
  }
}
console.log(`All ${probes.length} seeded code-style violations detected`);

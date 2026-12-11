import { ESLint } from 'eslint';
const eslint = new ESLint();
const sample = `
import { test, expect } from '@playwright/test';
test.only('bad test', async ({ page }) => {
  const unsafe: any = {};
  page.getByRole('button').click();
  await page.waitForTimeout(1000);
  expect(unsafe).toBeTruthy();
});
`;
const [report] = await eslint.lintText(sample, {
  filePath: 'tests/framework/architecture.spec.ts',
});
const ids = new Set(report?.messages.map((message) => message.ruleId) ?? []);
const required = [
  '@typescript-eslint/no-explicit-any',
  '@typescript-eslint/no-floating-promises',
  'playwright/no-focused-test',
  'playwright/no-wait-for-timeout',
];
const missing = required.filter((id) => !ids.has(id));
if (missing.length) throw new Error(`Missing negative-lint evidence for: ${missing.join(', ')}`);
console.log(`All ${required.length} seeded code-style violations detected`);

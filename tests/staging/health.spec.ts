import { test, expect } from '@playwright/test';
import { checkStagingHealth } from '../../src/adapters/staging-health.ts';

test('authorized staging health endpoint satisfies its read-only contract', async ({
  playwright,
}) => {
  const result = await checkStagingHealth(playwright.request, process.env);
  expect(result).toEqual({ status: 200, healthy: true });
});

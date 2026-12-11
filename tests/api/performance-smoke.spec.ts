import { performance } from 'node:perf_hooks';

import { test, expect } from '../../src/fixtures/test.fixture.js';

test('PERF-1 local readiness response stays within a 1500ms smoke budget', async ({ request }) => {
  const start = performance.now();
  const result = await request.get('/health', { timeout: 1500 });
  const elapsed = performance.now() - start;
  try {
    expect(result.status()).toBe(200);
    expect(elapsed).toBeLessThan(1500);
  } finally {
    await result.dispose();
  }
});

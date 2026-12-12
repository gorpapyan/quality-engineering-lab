import { performance } from 'node:perf_hooks';

import { releaseAfter } from '../../src/core/resource.js';
import { test, expect } from '../../src/fixtures/test.fixture.js';

const readinessBudgetMs = 1_500;
const readinessRequestTimeoutMs = 5_000;

test('PERF-1 local readiness response stays within a 1500ms smoke budget', async ({
  request,
  frameworkConfig,
}) => {
  expect(frameworkConfig.local, 'Smoke budget applies only to local loopback').toBe(true);

  await test.step('Measure one local readiness request', async () => {
    const startMs = performance.now();
    const result = await request.get('/health', {
      timeout: readinessRequestTimeoutMs,
      maxRedirects: 0,
      maxRetries: 0,
    });
    const elapsedMs = performance.now() - startMs;
    await releaseAfter(
      async () => {
        expect(result.status()).toBe(200);
        const body: unknown = await result.json();
        expect(body).toEqual({ status: 'ok' });
        expect(elapsedMs, 'Local readiness request round-trip time in milliseconds').toBeLessThan(
          readinessBudgetMs,
        );
      },
      () => result.dispose(),
      () => new Error('Could not dispose local readiness response'),
    );
  });
});

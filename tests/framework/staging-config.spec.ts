import { test, expect } from '@playwright/test';
import { readStagingTarget } from '../../src/adapters/staging-health.ts';

const approved = {
  QE_STAGING_MODE: 'read-only',
  QE_STAGING_URL: 'https://staging.example.test',
  QE_STAGING_ALLOWED_ORIGIN: 'https://staging.example.test',
};

test('staging mode requires explicit opt in and exact allowlisted HTTPS origin', () => {
  expect(readStagingTarget(approved)).toEqual({
    origin: 'https://staging.example.test',
    timeoutMs: 5000,
  });
  expect(() => readStagingTarget({})).toThrow('Explicit');
  expect(() =>
    readStagingTarget({ ...approved, QE_STAGING_URL: 'https://other.example.test' }),
  ).toThrow('not allowlisted');
});

test('staging adapter prohibits credentials, non-HTTPS and arbitrary paths', () => {
  expect(() => readStagingTarget({ ...approved, QE_CONTROL_TOKEN: 'synthetic' })).toThrow(
    'prohibited',
  );
  expect(() =>
    readStagingTarget({ ...approved, QE_STAGING_URL: 'http://staging.example.test' }),
  ).toThrow('HTTPS');
  expect(() =>
    readStagingTarget({ ...approved, QE_STAGING_URL: 'https://user:pass@staging.example.test' }),
  ).toThrow('HTTPS');
  expect(() =>
    readStagingTarget({ ...approved, QE_STAGING_URL: 'https://staging.example.test/admin' }),
  ).toThrow('HTTPS');
});

test('read-only health adapter uses a fixed GET, rejects redirects and releases its resources', async () => {
  const { checkStagingHealth } = await import('../../src/adapters/staging-health.ts');
  const calls: string[] = [];
  const result = await checkStagingHealth(
    {
      newContext: (options) => {
        expect(options).toEqual({
          baseURL: 'https://staging.example.test',
          timeout: 5000,
          ignoreHTTPSErrors: false,
        });
        return Promise.resolve({
          get: (path, options) => {
            calls.push(path);
            expect(options).toEqual({ maxRedirects: 0 });
            return Promise.resolve({
              status: () => 302,
              json: () => Promise.reject(new Error('redirect body must not be read')),
              dispose: () => {
                calls.push('response disposed');
                return Promise.resolve();
              },
            });
          },
          dispose: () => {
            calls.push('context disposed');
            return Promise.resolve();
          },
        });
      },
    },
    approved,
  );
  expect(result).toEqual({ status: 302, healthy: false });
  expect(calls).toEqual(['/health', 'response disposed', 'context disposed']);
});

test('read-only health adapter rejects non-contract data even with HTTP 200', async () => {
  const { checkStagingHealth } = await import('../../src/adapters/staging-health.ts');
  const result = await checkStagingHealth(
    {
      newContext: () =>
        Promise.resolve({
          get: () =>
            Promise.resolve({
              status: () => 200,
              json: () => Promise.resolve({ status: 'maybe' }),
              dispose: () => Promise.resolve(),
            }),
          dispose: () => Promise.resolve(),
        }),
    },
    approved,
  );
  expect(result).toEqual({ status: 200, healthy: false });
});

import { expect, test } from '@playwright/test';

import {
  COMPATIBILITY_GLOBAL_TIMEOUT_MS,
  readPlaywrightEnvironment,
  SUITE_GLOBAL_TIMEOUT_MS,
} from '../../scripts/playwright-environment.ts';

test('Playwright environment defaults to two workers and a disposable loopback target', () => {
  expect(readPlaywrightEnvironment({})).toEqual({
    workers: 2,
    baseURL: 'http://127.0.0.1:3100',
    chromiumExecutable: undefined,
    blob: false,
    crossBrowser: false,
    staging: false,
    evaluation: false,
  });
  expect(SUITE_GLOBAL_TIMEOUT_MS).toBeLessThan(COMPATIBILITY_GLOBAL_TIMEOUT_MS);
  expect(COMPATIBILITY_GLOBAL_TIMEOUT_MS).toBeLessThan(10 * 60_000);
});

test('Playwright worker input accepts only validated bounded integer counts', () => {
  expect(readPlaywrightEnvironment({ QE_WORKERS: '9' }).workers).toBe(9);
  for (const invalid of ['', '01', '10', '0', '-2', '2.5', '50%', '2e0', ' 2 ', 'NaN']) {
    expect(() => readPlaywrightEnvironment({ QE_WORKERS: invalid })).toThrow('QE_WORKERS');
  }
});

test('Playwright rejects mistyped flag values without echoing them', () => {
  for (const key of [
    'QE_BLOB',
    'QE_CROSS_BROWSER',
    'QE_EXTERNAL',
    'QE_LOCAL_DIAGNOSTICS',
    'QE_STAGING_MODE',
    'QE_EVAL_MODE',
    'QE_BASE_URL',
  ]) {
    expect(() => readPlaywrightEnvironment({ [key]: 'not-an-option' })).toThrow(
      `Invalid Playwright environment variable(s): ${key}`,
    );
  }
  expect(readPlaywrightEnvironment({ QE_CROSS_BROWSER: '0', QE_BLOB: '1' })).toMatchObject({
    crossBrowser: false,
    blob: true,
  });
});

test('Playwright guards staging and evaluation from compatibility runs', () => {
  expect(readPlaywrightEnvironment({ QE_STAGING_MODE: 'read-only' }).staging).toBe(true);
  expect(readPlaywrightEnvironment({ QE_EVAL_MODE: 'declarative' }).evaluation).toBe(true);
  expect(() =>
    readPlaywrightEnvironment({ QE_CROSS_BROWSER: '1', QE_STAGING_MODE: 'read-only' }),
  ).toThrow('cannot be combined');
  expect(() =>
    readPlaywrightEnvironment({ QE_STAGING_MODE: 'read-only', QE_EVAL_MODE: 'declarative' }),
  ).toThrow('cannot be combined');
});

test('Playwright does not enable raw traces or allow credentials in the base URL', () => {
  expect(() => readPlaywrightEnvironment({ QE_LOCAL_DIAGNOSTICS: '1' })).toThrow(
    'Raw diagnostics are disabled',
  );
  expect(() => readPlaywrightEnvironment({ QE_BASE_URL: 'http://user@127.0.0.1:3100' })).toThrow(
    'must not contain credentials',
  );
});

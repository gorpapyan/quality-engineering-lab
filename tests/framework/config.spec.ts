import { expect, test } from '@playwright/test';

import {
  LOCAL_BASE_URL,
  LOCAL_CONTROL_TOKEN,
  LOCAL_PROVIDER_TOKEN,
  readConfig,
  requireLocalCapability,
} from '../../src/core/config.js';

test('default disposable loopback target has synthetic capabilities', () => {
  const config = readConfig({});
  expect(config.baseURL).toBe(LOCAL_BASE_URL);
  expect(requireLocalCapability(config, 'controlToken')).toBe(LOCAL_CONTROL_TOKEN);
  expect(requireLocalCapability(config, 'providerToken')).toBe(LOCAL_PROVIDER_TOKEN);
  expect(Object.isFrozen(config)).toBe(true);
});

test('explicit HTTPS target cannot use local control capabilities', () => {
  const remote = readConfig({ QE_BASE_URL: 'https://staging.example.com' });
  expect(remote.local).toBe(false);
  expect(remote.controlToken).toBeUndefined();
  expect(() => requireLocalCapability(remote, 'controlToken')).toThrow('Test-only capability');
  expect(() =>
    readConfig({
      QE_BASE_URL: 'https://staging.example.com',
      QE_CONTROL_TOKEN: LOCAL_CONTROL_TOKEN,
    }),
  ).toThrow('require an explicit loopback target');
});

test('revalidates the actual target even if an override claims to be local', () => {
  const forged = {
    ...readConfig({}),
    baseURL: 'https://staging.example.com',
  };
  expect(() => requireLocalCapability(forged, 'controlToken')).toThrow('Test-only capability');
});

for (const [label, base] of Object.entries({
  'remote HTTP': 'http://staging.example.com',
  'suffix spoofing': 'http://127.0.0.1.example.com',
  'embedded credentials': 'http://user:secret@127.0.0.1',
  'base URL path': 'http://127.0.0.1/private',
  'query parameter': 'http://127.0.0.1/?secret=redacted',
})) {
  test(`unsafe target is rejected: ${label}`, () => {
    expect(() => readConfig({ QE_BASE_URL: base })).toThrow('QE_BASE_URL must be an HTTPS origin');
  });
}

test('bad budgets and bearer tokens fail without echoing their values', () => {
  expect(() => readConfig({ QE_REQUEST_TIMEOUT_MS: '99999' })).toThrow(
    'QE_REQUEST_TIMEOUT_MS must be an integer',
  );
  expect(() => readConfig({ QE_CONTROL_TOKEN: 'invalid secret token' })).toThrow(
    /^QE_CONTROL_TOKEN is not a valid bearer token$/,
  );
});

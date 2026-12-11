import { test, expect } from '@playwright/test';
import { scanText } from '../../scripts/check-secrets.ts';
import { runtimeTypeMismatch } from '../../scripts/check-toolchain.ts';

test('secret guard identifies high-confidence synthetic token shapes without returning their values', () => {
  const fakeGithub = 'ghp_' + 'A'.repeat(36);
  const fakePrivateKey = '-----BEGIN ' + 'PRIVATE KEY-----';
  expect(scanText(fakeGithub)).toEqual(['github-token']);
  expect(scanText(fakePrivateKey)).toEqual(['private-key-pem']);
  expect(scanText('qe-local-control-token')).toEqual([]);
});

test('toolchain guard rejects runtime and type-definition major mismatch', () => {
  expect(runtimeTypeMismatch('24.24.0', '24.19.5')).toBe(false);
  expect(runtimeTypeMismatch('24.24.0', '26.6.11')).toBe(true);
});

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import { expect, test } from '@playwright/test';

import { canRunDeclarativeLab } from '../../scripts/run-executable-plan.ts';

const runProbe = promisify(execFile);

test('trusted runner admits only the local configuration and owns evaluation settings', () => {
  expect(canRunDeclarativeLab({ QE_EXTERNAL: '0', QE_BASE_URL: 'http://127.0.0.1:3100' })).toBe(
    process.platform !== 'win32',
  );
  const blocked = [
    { QE_BASE_URL: 'https://example.invalid' },
    { QE_BASE_URL: 'http://127.0.0.1:3100/unexpected' },
    { QE_EXTERNAL: '1' },
    { DATABASE_URL: '' },
    { QE_DISPOSABLE_DATABASE: '' },
    { QE_VERIFY_DB_URL: '' },
    { QE_STAGING_MODE: 'read-only' },
    { QE_EVAL_MODE: 'declarative' },
    { QE_EVAL_PLAN: '{}' },
    { QE_DEFECT: 'duplicate-payment-effect' },
  ];
  for (const env of blocked) {
    expect(canRunDeclarativeLab(env), Object.keys(env).join(',')).toBe(false);
  }
});

test('trusted runner refuses invalid, cancelled and external requests before reservation', async () => {
  const probe = fileURLToPath(new URL('./support/runner-boundary-probe.ts', import.meta.url));
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const inheritedVerifier = process.env.QE_VERIFY_DB_URL;
  const inheritedExternal = process.env.QE_EXTERNAL;
  expect(
    process.env.QE_EXPECT_INTEGRATION_LAB !== '1' || inheritedVerifier !== undefined,
    'The mixed-project regression must receive the integration verifier configuration',
  ).toBe(true);
  const { stdout } = await runProbe(process.execPath, ['--import', 'tsx', probe], {
    cwd: root,
    // Intentionally never spread process.env. The probe owns its synthetic configuration.
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, QE_EXTERNAL: '0' },
    timeout: 15_000,
    maxBuffer: 16_384,
  });
  const observed: unknown = JSON.parse(stdout);
  const supported = process.platform !== 'win32';
  expect(observed).toEqual({
    admitted: supported,
    invalid: {
      status: 'skipped',
      reason: supported ? 'invalid-plan' : 'invalid-runner-configuration',
    },
    unsupportedDefect: { status: 'skipped', reason: 'invalid-runner-configuration' },
    cancelled: { status: 'skipped', reason: 'cancelled' },
    external: { status: 'skipped', reason: 'invalid-runner-configuration' },
    inheritedDatabaseAdmitted: false,
    inheritedDatabase: { status: 'skipped', reason: 'invalid-runner-configuration' },
    restoredAdmission: supported,
    reservations: 0,
  });
  // The parent worker receives the launcher's configuration unchanged.
  expect(process.env.QE_VERIFY_DB_URL === inheritedVerifier).toBe(true);
  expect(process.env.QE_EXTERNAL === inheritedExternal).toBe(true);
});

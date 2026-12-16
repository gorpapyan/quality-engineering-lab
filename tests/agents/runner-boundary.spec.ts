import { Server } from 'node:net';
import { mock } from 'node:test';

import { expect, test } from '@playwright/test';

import type { DeclarativePlan } from '../../evals/executable-plan.ts';
import { canRunDeclarativeLab, runDeclarativePlan } from '../../scripts/run-executable-plan.ts';

function restoreExternal(previous: string | undefined): void {
  if (previous === undefined) delete process.env.QE_EXTERNAL;
  else process.env.QE_EXTERNAL = previous;
}

const validPlan: DeclarativePlan = {
  steps: [
    { action: 'create-order' },
    { action: 'read-order' },
    { action: 'assert-status', expected: 'pending' },
  ],
};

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
  const original = process.env.QE_EXTERNAL;
  process.env.QE_EXTERNAL = '0';
  const signal = new AbortController().signal;
  // Independent canary: reserving a port is the runner's first resource side effect.
  const listen = mock.method(Server.prototype, 'listen', () => {
    throw new Error('Unexpected reservation');
  });
  const invalidOrder: DeclarativePlan = {
    steps: [
      { action: 'read-order' },
      { action: 'create-order' },
      { action: 'assert-status', expected: 'pending' },
    ],
  };
  try {
    expect(canRunDeclarativeLab()).toBe(process.platform !== 'win32');
    expect(await runDeclarativePlan(invalidOrder, undefined, signal)).toEqual({
      status: 'skipped',
    });
    expect(await runDeclarativePlan(validPlan, 'unexpected', signal)).toEqual({
      status: 'skipped',
    });
    expect(await runDeclarativePlan(validPlan, undefined, AbortSignal.abort())).toEqual({
      status: 'skipped',
    });
    process.env.QE_EXTERNAL = '1';
    expect(await runDeclarativePlan(validPlan, undefined, signal)).toEqual({ status: 'skipped' });
    expect(listen.mock.callCount()).toBe(0);
  } finally {
    listen.mock.restore();
    restoreExternal(original);
  }
});

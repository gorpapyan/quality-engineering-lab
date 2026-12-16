import { Server } from 'node:net';
import { mock } from 'node:test';

import type { DeclarativePlan } from '../../../evals/executable-plan.ts';
import { canRunDeclarativeLab, runDeclarativePlan } from '../../../scripts/run-executable-plan.ts';

const validPlan: DeclarativePlan = {
  steps: [
    { action: 'create-order' },
    { action: 'read-order' },
    { action: 'assert-status', expected: 'pending' },
  ],
};
const invalidOrder: DeclarativePlan = {
  steps: [
    { action: 'read-order' },
    { action: 'create-order' },
    { action: 'assert-status', expected: 'pending' },
  ],
};
const signal = new AbortController().signal;
const admitted = canRunDeclarativeLab();
// Independent canary: port reservation is the runner's first resource side effect.
const listen = mock.method(Server.prototype, 'listen', () => {
  throw new Error('Unexpected reservation');
});
try {
  const invalid = await runDeclarativePlan(invalidOrder, undefined, signal);
  const unsupportedDefect = await runDeclarativePlan(validPlan, 'unexpected', signal);
  const cancelled = await runDeclarativePlan(validPlan, undefined, AbortSignal.abort());
  process.env.QE_EXTERNAL = '1';
  const external = await runDeclarativePlan(validPlan, undefined, signal);
  process.env.QE_EXTERNAL = '0';
  // Synthetic sentinel, never used as a database connection string.
  process.env.QE_VERIFY_DB_URL = 'inherited-verifier-fixture';
  const inheritedDatabaseAdmitted = canRunDeclarativeLab();
  const inheritedDatabase = await runDeclarativePlan(validPlan, undefined, signal);
  delete process.env.QE_VERIFY_DB_URL;
  const restoredAdmission = canRunDeclarativeLab();
  console.log(
    JSON.stringify({
      admitted,
      invalid,
      unsupportedDefect,
      cancelled,
      external,
      inheritedDatabaseAdmitted,
      inheritedDatabase,
      restoredAdmission,
      reservations: listen.mock.callCount(),
    }),
  );
} finally {
  listen.mock.restore();
}

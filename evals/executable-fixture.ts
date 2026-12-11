import type { ExecutableProvider, ExecutableRequest } from './executable-comparison.ts';
import type { DeclarativePlan } from './executable-plan.ts';

const fixtures = new Map<string, DeclarativePlan>([
  [
    'ORD-1',
    {
      steps: [
        { action: 'create-order' },
        { action: 'replay-order' },
        { action: 'assert-replay-id' },
      ],
    },
  ],
  [
    'PAY-1',
    {
      steps: [
        { action: 'create-order' },
        { action: 'deliver-payment', status: 'paid' },
        { action: 'replay-payment' },
        { action: 'read-order' },
        { action: 'assert-payment-effects', expected: 1 },
      ],
    },
  ],
  [
    'PAY-2',
    {
      steps: [
        { action: 'create-order' },
        { action: 'deliver-payment', status: 'failed' },
        { action: 'read-order' },
        { action: 'assert-status', expected: 'failed' },
      ],
    },
  ],
]);

/** A known scripted proposer for exercising the harness, never evidence of model efficacy. */
export const executableFixtureProvider: ExecutableProvider = {
  mode: 'scripted',
  modelId: 'executable-fixture-v1',
  propose: (request: ExecutableRequest) => {
    if (request.role === 'analyst') {
      return Promise.resolve({
        requirementId: request.requirement.id,
        risk: 'Verify the requirement with observed order state or returned replay identity.',
      });
    }
    if (request.role === 'reviewer')
      return Promise.resolve({ accepted: request.plan !== undefined });
    return Promise.resolve(structuredClone(fixtures.get(request.requirement.id)));
  },
};

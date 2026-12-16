import { expect, test } from '@playwright/test';

import { coordinate } from '../../agents/coordinator.ts';
import {
  approvalDigest,
  isAllowedProposalPath,
  permitsHostAction,
  permitsProviderRole,
  permitsTransition,
  resolveBudget,
} from '../../agents/guardrails/coordinator-policy.ts';

const testPath = 'tests/api/orders.spec.ts';
const fixturePath = 'src/fixtures/isolated.fixture.ts';

test('policy grants only the provider role associated with the current stage', () => {
  expect(permitsProviderRole('propose', 'engineer')).toBe(true);
  expect(permitsProviderRole('propose', 'maintainer')).toBe(false);
  expect(permitsProviderRole('validate', 'engineer')).toBe(false);
  expect(permitsProviderRole('plan', 'unknown')).toBe(false);
  expect(permitsTransition('plan', 'plan-approval')).toBe(true);
  expect(permitsTransition('plan', 'propose')).toBe(false);
  expect(permitsTransition('unknown', 'plan')).toBe(false);
});

test('proposal paths default to deny and respect the role scope', () => {
  expect(isAllowedProposalPath(testPath, 'engineer')).toBe(true);
  expect(isAllowedProposalPath(fixturePath, 'engineer')).toBe(true);
  expect(isAllowedProposalPath('src/core/context.ts', 'maintainer')).toBe(true);
  expect(isAllowedProposalPath('src/core/context.ts', 'engineer')).toBe(false);
  expect(isAllowedProposalPath(testPath, 'reviewer')).toBe(false);
  expect(isAllowedProposalPath('evals/benchmark.ts', 'maintainer')).toBe(false);
  expect(isAllowedProposalPath(testPath + '\n', 'engineer')).toBe(false);
});

test('approval digests are bound to run, stage, exact artifact and policy revision', () => {
  const digest = approvalDigest('run-a', 'plan', { plan: 1 });
  expect(approvalDigest('run-a', 'plan', { plan: 1 })).toBe(digest);
  expect(approvalDigest('run-b', 'plan', { plan: 1 })).not.toBe(digest);
  expect(approvalDigest('run-a', 'merge', { plan: 1 })).not.toBe(digest);
  expect(approvalDigest('run-a', 'plan', { plan: 2 })).not.toBe(digest);
  expect(approvalDigest('run-a', 'plan', { plan: 1 }, 'previous-policy')).not.toBe(digest);
});

test('invalid requested budgets fail instead of becoming valid through clamping', async () => {
  expect(resolveBudget({ maxCalls: Number.POSITIVE_INFINITY })).toBeNull();
  expect(resolveBudget({ maxCalls: 2.5 })).toBeNull();
  expect(resolveBudget({ maxCalls: 100 })?.maxCalls).toBe(5);
  const callbacks: string[] = [];
  const result = await coordinate(
    { requirements: [{ id: 'REQ-1', text: 'One order is persisted.' }] },
    { propose: () => Promise.resolve(callbacks.push('propose')) },
    {
      approve: ({ digest }) => {
        callbacks.push('approve');
        return Promise.resolve({ approved: true, digest });
      },
      validate: () => {
        callbacks.push('validate');
        return Promise.resolve({ status: 'pass' });
      },
    },
    { maxCalls: Number.POSITIVE_INFINITY },
  );
  expect(result).toMatchObject({ status: 'stopped', reason: 'invalid-workflow-budget' });
  expect(callbacks).toEqual([]);
});

for (const scenario of [
  {
    path: testPath,
    expected: { status: 'approved-proposal' },
    calls: ['analyst', 'plan-approval', 'engineer', 'validate', 'reviewer', 'merge-approval'],
  },
  {
    path: 'evals/benchmark.ts',
    expected: { status: 'stopped', reason: 'forbidden-proposal' },
    calls: ['analyst', 'plan-approval', 'engineer'],
  },
]) {
  test(`trusted validator and final approval respect admission for ${scenario.path}`, async () => {
    const callbacks: string[] = [];
    const result = await coordinate(
      { requirements: [{ id: 'REQ-1', text: 'One order is persisted.' }] },
      {
        propose: ({ role }) => {
          callbacks.push(role);
          if (role === 'analyst')
            return Promise.resolve({
              risks: [{ id: 'R-1', requirement: 'REQ-1', claim: 'Duplicate order' }],
              questions: [],
            });
          if (role === 'engineer')
            return Promise.resolve({
              edits: [{ path: scenario.path, content: '// supported proposal' }],
              riskIds: ['R-1'],
            });
          return Promise.resolve({ verdict: 'accept', findings: [] });
        },
      },
      {
        approve: ({ stage, digest }) => {
          callbacks.push(stage + '-approval');
          return Promise.resolve({ approved: true, digest });
        },
        validate: () => {
          callbacks.push('validate');
          return Promise.resolve({ status: 'pass' });
        },
      },
    );
    expect(result).toMatchObject(scenario.expected);
    expect(callbacks).toEqual(scenario.calls);
  });
}

test('role and host action authorization covers the complete stage matrix', () => {
  const stages = [
    'plan',
    'plan-approval',
    'propose',
    'validate',
    'investigate',
    'repair',
    'review',
    'merge-approval',
    'done',
    'stopped',
    'unknown',
  ];
  const roles = ['analyst', 'engineer', 'investigator', 'maintainer', 'reviewer', 'unknown'];
  const actions = ['approve-plan', 'validate-proposal', 'approve-merge', 'unknown'];
  const providerCases = new Set([
    'plan/analyst',
    'propose/engineer',
    'investigate/investigator',
    'repair/maintainer',
    'review/reviewer',
  ]);
  const hostCases = new Set([
    'plan-approval/approve-plan',
    'validate/validate-proposal',
    'merge-approval/approve-merge',
  ]);
  for (const stage of stages) {
    for (const role of roles) {
      const pair = `${stage}/${role}`;
      expect(permitsProviderRole(stage, role), pair).toBe(providerCases.has(pair));
    }
    for (const action of actions) {
      const pair = `${stage}/${action}`;
      expect(permitsHostAction(stage, action), pair).toBe(hostCases.has(pair));
    }
  }
});
